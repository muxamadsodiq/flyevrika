#!/usr/bin/env python3
import json
import os
import threading
import time
import uuid
from datetime import datetime
from email.generator import _make_boundary
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib import parse, request


BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("BACKUP_DATA_DIR", BASE_DIR / "backup_data"))
SNAPSHOT_PATH = DATA_DIR / "latest_snapshot.json"
HISTORY_DIR = DATA_DIR / "history"
META_PATH = DATA_DIR / "meta.json"
BOT_TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
CONFIGURED_CHAT_IDS = [item.strip() for item in os.environ.get("TELEGRAM_CHAT_IDS", "").split(",") if item.strip()]
DAILY_SEND_HOUR = int(os.environ.get("BACKUP_DAILY_SEND_HOUR", "9"))
BIND_HOST = os.environ.get("BACKUP_BIND_HOST", "127.0.0.1")
PORT = int(os.environ.get("BACKUP_PORT", "8787"))
REPLY_KEYBOARD = {
    "keyboard": [[{"text": "Hozir yuklash"}]],
    "resize_keyboard": True,
    "one_time_keyboard": False,
}


def now_iso():
    return datetime.now().isoformat(timespec="seconds")


def ensure_dirs():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    HISTORY_DIR.mkdir(parents=True, exist_ok=True)


def normalize_meta(meta):
    meta = meta or {}
    subscribed = meta.get("subscribed_chat_ids") or []
    return {
        "last_delivery_date": meta.get("last_delivery_date"),
        "last_delivery_at": meta.get("last_delivery_at"),
        "last_snapshot_at": meta.get("last_snapshot_at"),
        "telegram_offset": meta.get("telegram_offset"),
        "subscribed_chat_ids": [str(item) for item in subscribed if str(item) in CONFIGURED_CHAT_IDS],
    }


def load_meta():
    if not META_PATH.exists():
        return normalize_meta({})
    try:
        return normalize_meta(json.loads(META_PATH.read_text(encoding="utf-8")))
    except json.JSONDecodeError:
        return normalize_meta({})


def save_meta(meta):
    META_PATH.write_text(json.dumps(normalize_meta(meta), indent=2), encoding="utf-8")


def active_chat_ids():
    meta = load_meta()
    subscribed = meta.get("subscribed_chat_ids") or []
    return [chat_id for chat_id in subscribed if chat_id in CONFIGURED_CHAT_IDS]


def read_snapshot():
    if not SNAPSHOT_PATH.exists():
        return None
    return json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8"))


def snapshot_info():
    if not SNAPSHOT_PATH.exists():
        return None
    stat = SNAPSHOT_PATH.stat()
    return {
        "path": str(SNAPSHOT_PATH),
        "size": stat.st_size,
        "updated_at": datetime.fromtimestamp(stat.st_mtime).isoformat(timespec="seconds"),
    }


def save_snapshot(payload):
    ensure_dirs()
    if "exportedAt" not in payload:
        payload["exportedAt"] = now_iso()
    serialized = json.dumps(payload, ensure_ascii=False, indent=2)
    SNAPSHOT_PATH.write_text(serialized, encoding="utf-8")
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    history_name = f"backup-{stamp}-{uuid.uuid4().hex[:6]}.json"
    (HISTORY_DIR / history_name).write_text(serialized, encoding="utf-8")
    meta = load_meta()
    meta["last_snapshot_at"] = now_iso()
    save_meta(meta)


def encode_multipart(fields, file_field, filename, content_bytes):
    boundary = _make_boundary()
    lines = []
    for key, value in fields.items():
        lines.extend([
            f"--{boundary}".encode(),
            f'Content-Disposition: form-data; name="{key}"'.encode(),
            b"",
            str(value).encode("utf-8"),
        ])

    lines.extend([
        f"--{boundary}".encode(),
        f'Content-Disposition: form-data; name="{file_field}"; filename="{filename}"'.encode(),
        b"Content-Type: application/json",
        b"",
        content_bytes,
        f"--{boundary}--".encode(),
        b"",
    ])
    body = b"\r\n".join(lines)
    return f"multipart/form-data; boundary={boundary}", body


def telegram_url(method):
    if not BOT_TOKEN:
        raise RuntimeError("Telegram bot token topilmadi.")
    return f"https://api.telegram.org/bot{BOT_TOKEN}/{method}"


def telegram_request(method, payload=None):
    body = None
    headers = {}
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = request.Request(telegram_url(method), data=body, headers=headers, method="POST")
    with request.urlopen(req, timeout=40) as response:
        data = json.loads(response.read().decode("utf-8"))
    if not data.get("ok"):
        raise RuntimeError(data.get("description") or "Telegram API xatosi")
    return data["result"]


def send_text_message(chat_id, text):
    return telegram_request("sendMessage", {
        "chat_id": chat_id,
        "text": text,
        "reply_markup": REPLY_KEYBOARD,
    })


def send_document_to_telegram(chat_id, payload_bytes, filename):
    content_type, body = encode_multipart(
        {
            "chat_id": chat_id,
            "caption": f"Fly Evrika backup {now_iso()}",
            "reply_markup": json.dumps(REPLY_KEYBOARD, ensure_ascii=False),
        },
        "document",
        filename,
        payload_bytes,
    )
    req = request.Request(
        telegram_url("sendDocument"),
        data=body,
        headers={"Content-Type": content_type},
        method="POST",
    )
    with request.urlopen(req, timeout=40) as response:
        data = json.loads(response.read().decode("utf-8"))
    if not data.get("ok"):
        raise RuntimeError(data.get("description") or "Telegram yuborish xatosi")


def subscribe_chat(chat_id):
    chat_id = str(chat_id)
    if chat_id not in CONFIGURED_CHAT_IDS:
        return False
    meta = load_meta()
    subscribed = meta.get("subscribed_chat_ids") or []
    if chat_id not in subscribed:
        subscribed.append(chat_id)
        meta["subscribed_chat_ids"] = subscribed
        save_meta(meta)
    return True


def send_snapshot_to_chat(chat_id):
    if not SNAPSHOT_PATH.exists():
        raise FileNotFoundError("Backup snapshot hali mavjud emas.")
    payload_bytes = SNAPSHOT_PATH.read_bytes()
    filename = f"fly-evrika-backup-{datetime.now().strftime('%Y-%m-%d_%H-%M-%S')}.json"
    send_document_to_telegram(chat_id, payload_bytes, filename)


def deliver_snapshot(force=False, target_chat_ids=None):
    if not SNAPSHOT_PATH.exists():
        raise FileNotFoundError("Backup snapshot hali mavjud emas.")

    recipients = [str(item) for item in (target_chat_ids or active_chat_ids()) if str(item) in CONFIGURED_CHAT_IDS]
    if not recipients:
        return {"delivered": False, "reason": "no_started_users", "sent": [], "failed": []}

    meta = load_meta()
    today = datetime.now().date().isoformat()
    if not force and target_chat_ids is None and meta.get("last_delivery_date") == today:
        return {"delivered": False, "reason": "already_sent_today", "sent": [], "failed": []}

    sent = []
    failed = []
    for chat_id in recipients:
        try:
            send_snapshot_to_chat(chat_id)
            sent.append(chat_id)
        except Exception as exc:
            failed.append({"chat_id": chat_id, "error": str(exc)})

    if sent and target_chat_ids is None:
        meta["last_delivery_date"] = today
        meta["last_delivery_at"] = now_iso()
        save_meta(meta)

    return {"delivered": bool(sent), "sent": sent, "failed": failed}


def build_status():
    meta = load_meta()
    return {
        "ok": True,
        "latest": snapshot_info(),
        "last_delivery_date": meta.get("last_delivery_date"),
        "last_delivery_at": meta.get("last_delivery_at"),
        "recipients": active_chat_ids(),
        "configured_recipients": CONFIGURED_CHAT_IDS,
    }


def process_telegram_update(update):
    message = update.get("message") or {}
    chat = message.get("chat") or {}
    chat_id = str(chat.get("id", ""))
    text = (message.get("text") or "").strip()
    if not chat_id or not text:
        return

    lowered = text.lower()
    if chat_id not in CONFIGURED_CHAT_IDS:
        try:
            send_text_message(chat_id, "Sizga bu backup botdan foydalanish ruxsati berilmagan.")
        except Exception:
            pass
        return

    if lowered == "/start":
        subscribe_chat(chat_id)
        send_text_message(chat_id, "Bot tayyor. `Hozir yuklash` tugmasini bossangiz, oxirgi backupni yuboraman.".replace("`", ""))
        return

    if lowered == "hozir yuklash":
        subscribe_chat(chat_id)
        try:
            send_snapshot_to_chat(chat_id)
        except FileNotFoundError:
            send_text_message(chat_id, "Hali backup yo'q. Sayt ma'lumot yuborgandan keyin shu yerdan olasiz.")
        except Exception as exc:
            send_text_message(chat_id, f"Backup yuborilmadi: {exc}")
        return


def telegram_polling_loop():
    while True:
        try:
            meta = load_meta()
            payload = {
                "timeout": 30,
            }
            if meta.get("telegram_offset") is not None:
                payload["offset"] = int(meta["telegram_offset"])
            updates = telegram_request("getUpdates", payload)
            next_offset = meta.get("telegram_offset")
            for item in updates:
                process_telegram_update(item)
                next_offset = item["update_id"] + 1
            if next_offset is not None and next_offset != meta.get("telegram_offset"):
                meta["telegram_offset"] = next_offset
                save_meta(meta)
        except Exception:
            time.sleep(5)


class BackupHandler(BaseHTTPRequestHandler):
    def _send(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/status":
            return self._send(200, build_status())
        if self.path == "/latest":
            snapshot = read_snapshot()
            if snapshot is None:
                return self._send(404, {"error": "Serverda backup topilmadi."})
            return self._send(200, snapshot)
        return self._send(404, {"error": "Topilmadi."})

    def do_POST(self):
        if self.path == "/sync":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("Backup payload noto'g'ri.")
                save_snapshot(payload)
                return self._send(200, build_status())
            except Exception as exc:
                return self._send(400, {"error": str(exc)})

        if self.path == "/send-now":
            try:
                result = deliver_snapshot(force=True)
                payload = build_status()
                payload.update(result)
                return self._send(200, payload)
            except FileNotFoundError as exc:
                return self._send(404, {"error": str(exc)})
            except Exception as exc:
                return self._send(500, {"error": str(exc)})

        return self._send(404, {"error": "Topilmadi."})

    def log_message(self, format_, *args):
        return


def daily_sender():
    while True:
        try:
            current_hour = datetime.now().hour
            if current_hour >= DAILY_SEND_HOUR and SNAPSHOT_PATH.exists():
                deliver_snapshot(force=False)
        except Exception:
            pass
        time.sleep(60)


def main():
    ensure_dirs()
    threading.Thread(target=daily_sender, daemon=True).start()
    threading.Thread(target=telegram_polling_loop, daemon=True).start()
    server = ThreadingHTTPServer((BIND_HOST, PORT), BackupHandler)
    print(f"Backup API listening on http://{BIND_HOST}:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
