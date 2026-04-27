(function () {
  const STORAGE_KEY = "fly-evrika-crm-v1";
  const BACKUP_API_BASE = "/api/backup";
  const BACKUP_FILE_VERSION = 1;
  const PUBLIC_TRAVEL_QUESTION = "Qaysi sayohat bo'yicha?";
  const app = document.getElementById("app");
  let backupSyncTimer = null;
  let lastSyncedSnapshot = "";
  let backupUi = {
    status: null,
    loading: false,
    sending: false,
    syncing: false,
    message: "",
    error: "",
    hasLoaded: false,
  };

  const STATUS_LABELS = {
    instagram: "Instagramdan kelganlar",
    new: "Yangi mijozlar",
    accepted: "Qabul qilganlar",
    thinking: "O'ylash uchun vaqt olganlar",
    no_answer: "Qo'ng'iroqqa javob bermagan",
    callback: "Qayta qo'ng'iroq",
    rejected: "Rad etilgan",
  };

  const SOURCE_LABELS = {
    instagram: "Instagram so'rov",
    phone: "Telefon",
    website: "Website",
    telegram: "Telegram",
    referral: "Tavsiya",
    manual: "Qo'lda qo'shilgan",
  };

  function nowIso() {
    return new Date().toISOString();
  }

  function isManagerRole(role) {
    return role === "manager" || role === "superadmin";
  }

  function isSuperadmin(user) {
    return Boolean(user && user.role === "superadmin");
  }

  function roleLabel(role) {
    if (role === "superadmin") return "Super Admin";
    if (role === "manager") return "Manager";
    return "Operator";
  }

  function formatDate(value) {
    if (!value) return "Belgilanmagan";
    return new Intl.DateTimeFormat("uz-UZ", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(value));
  }

  function formatShortDate(value) {
    if (!value) return "Belgilanmagan";
    return new Intl.DateTimeFormat("uz-UZ", {
      dateStyle: "medium",
    }).format(new Date(value));
  }

  function normalizePhone(value) {
    const raw = (value || "").trim();
    if (!raw) return "";
    const digits = raw.replace(/\D/g, "");
    if (!digits) return "";
    if (digits.length === 12 && digits.startsWith("998")) {
      return `+${digits}`;
    }
    if (digits.length === 9) {
      return `+998${digits}`;
    }
    if (raw.startsWith("+") && digits.length >= 9 && digits.length <= 15) {
      return `+${digits}`;
    }
    if (digits.length >= 9 && digits.length <= 15) {
      return `+${digits}`;
    }
    return "";
  }

  function isValidPhone(value) {
    return Boolean(normalizePhone(value));
  }

  function questionBuilderItem(index) {
    return `
      <div class="form-question" data-question-item>
        <div class="question-head">
          <strong>Savol ${index + 1}</strong>
          <button type="button" class="btn-ghost question-remove" data-remove-question>O'chirish</button>
        </div>
        <div class="form-grid">
          <div class="field">
            <label>Savol matni</label>
            <input data-question-label placeholder="Masalan, qaysi xizmat qiziqtiradi?">
          </div>
          <div class="field">
            <label>Turi</label>
            <select data-question-type>
              <option value="text">Text</option>
              <option value="select">Tanlov</option>
            </select>
          </div>
          <div class="field span-2">
            <label>Variantlar</label>
            <input data-question-options placeholder="select uchun: Viza, O'qish, Sayohat">
          </div>
          <div class="field">
            <label><input data-question-required type="checkbox"> Majburiy</label>
          </div>
        </div>
      </div>
    `;
  }

  function refreshQuestionLabels() {
    document.querySelectorAll("[data-question-item]").forEach((item, index) => {
      const title = item.querySelector(".question-head strong");
      if (title) title.textContent = `Savol ${index + 1}`;
    });
  }

  function addQuestionBuilderItem() {
    const builder = document.getElementById("question-builder");
    if (!builder) return;
    builder.insertAdjacentHTML("beforeend", questionBuilderItem(builder.querySelectorAll("[data-question-item]").length));
    refreshQuestionLabels();
  }

  function removeQuestionBuilderItem(button) {
    const builder = document.getElementById("question-builder");
    const item = button.closest("[data-question-item]");
    if (!builder || !item) return;
    item.remove();
    refreshQuestionLabels();
  }

  function uid(prefix) {
    return prefix + "-" + Math.random().toString(36).slice(2, 10);
  }

  function getInitialState() {
    const createdAt = nowIso();
    const managerId = uid("user");
    const operatorId = uid("user");
    const formId = uid("form");
    const leadId = uid("lead");
    const callId = uid("call");

    return {
      currentUserId: null,
      users: [
        {
          id: managerId,
          fullName: "Azizbek Olimov",
          username: "azizbekolimov",
          password: "Admin@5070",
          role: "superadmin",
          phone: "+998 90 000 00 01",
          createdAt,
          active: true,
        },
        {
          id: operatorId,
          fullName: "Nodira Operator",
          username: "nodira",
          password: "fly123",
          role: "operator",
          phone: "+998 90 000 00 02",
          createdAt,
          active: true,
        },
      ],
      forms: [
        {
          id: formId,
          name: "Instagram asosiy forma",
          slug: "instagram-asosiy-forma",
          description: "Instagram va story orqali tushadigan mijozlar uchun standart forma.",
          active: true,
          createdBy: managerId,
          createdAt,
          questions: [
            { id: uid("q"), label: PUBLIC_TRAVEL_QUESTION, type: "text", required: true, options: [] },
          ],
        },
      ],
      leads: [
        {
          id: leadId,
          firstName: "Aziza",
          lastName: "Tursunova",
          phone: "+998901112233",
          source: "instagram",
          status: "instagram",
          assignedTo: operatorId,
          createdAt,
          updatedAt: createdAt,
          notes: "Story orqali forma to'ldirgan. Turkiya sayohati bo'yicha qiziqmoqda.",
          serviceAgentName: "Nodira Operator",
          answers: [
            { question: PUBLIC_TRAVEL_QUESTION, answer: "Turkiya" },
          ],
          interactions: [
            {
              id: callId,
              createdAt,
              createdBy: operatorId,
              actorName: "Nodira Operator",
              status: "instagram",
              summary: "Instagram forma orqali tushgan yangi mijoz.",
            },
          ],
        },
      ],
      ui: {
        route: "login",
        lastCategoryRoute: "category-status-new",
        showCreateLeadForm: false,
        showInteractionForm: false,
        filters: {
          status: "all",
          source: "all",
          search: "",
        },
        reportFilter: {
          mode: "daily",
          month: new Date().toISOString().slice(0, 7),
          from: new Date().toISOString().slice(0, 10),
          to: new Date().toISOString().slice(0, 10),
        },
        activeLeadId: leadId,
        publicSubmissionSuccess: "",
      },
    };
  }

  function loadState() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = getInitialState();
      saveState(initial);
      return initial;
    }

    try {
      return JSON.parse(raw);
    } catch (error) {
      const initial = getInitialState();
      saveState(initial);
      return initial;
    }
  }

  function saveState(nextState) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
    queueBackupSync(nextState);
  }

  function normalizeState(rawState) {
    const defaults = getInitialState().ui.reportFilter;
    const users = Array.isArray(rawState.users) ? rawState.users.map((user) => ({ ...user })) : [];
    if (users.length && !users.some((user) => user.role === "superadmin")) {
      const firstManager = users.find((user) => user.role === "manager") || users[0];
      if (firstManager) {
        firstManager.role = "superadmin";
      }
    }
    const leads = (rawState.leads || []).map((lead) => {
      if (lead.source === "instagram" && lead.status === "new") {
        return {
          ...lead,
          status: "instagram",
          interactions: (lead.interactions || []).map((item) => (
            item.status === "new"
              ? { ...item, status: "instagram" }
              : item
          )),
        };
      }
      return lead;
    });

    return {
      ...rawState,
      users,
      leads,
      ui: {
        ...rawState.ui,
        showCreateLeadForm: rawState.ui && typeof rawState.ui.showCreateLeadForm === "boolean"
          ? rawState.ui.showCreateLeadForm
          : false,
        showInteractionForm: rawState.ui && typeof rawState.ui.showInteractionForm === "boolean"
          ? rawState.ui.showInteractionForm
          : false,
        publicSubmissionSuccess: rawState.ui && typeof rawState.ui.publicSubmissionSuccess === "string"
          ? rawState.ui.publicSubmissionSuccess
          : "",
        reportFilter: {
          ...defaults,
          ...(rawState.ui && rawState.ui.reportFilter ? rawState.ui.reportFilter : {}),
        },
      },
    };
  }

  let state = normalizeState(loadState());

  function setState(updater) {
    state = typeof updater === "function" ? updater(state) : updater;
    saveState(state);
    render();
  }

  function getCurrentUser() {
    return state.users.find((user) => user.id === state.currentUserId) || null;
  }

  function byId(collection, id) {
    return collection.find((item) => item.id === id) || null;
  }

  function statusBadge(status) {
    return `<span class="badge ${status}">${STATUS_LABELS[status] || status}</span>`;
  }

  function roleBadge(role) {
    return `<span class="badge ${role}">${roleLabel(role)}</span>`;
  }

  function createBackupPayload(sourceState) {
    return {
      app: "fly-evrika-crm",
      version: BACKUP_FILE_VERSION,
      exportedAt: nowIso(),
      state: normalizeState(sourceState),
    };
  }

  function parseBackupPayload(raw) {
    if (raw && raw.state) {
      return normalizeState(raw.state);
    }
    return normalizeState(raw);
  }

  function setBackupUi(patch) {
    backupUi = {
      ...backupUi,
      ...patch,
    };
    if (state.ui.route === "backup") {
      render();
    }
  }

  async function fetchJson(url, options) {
    const response = await fetch(url, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "Server bilan aloqa qilib bo'lmadi.");
    }
    return data;
  }

  async function loadBackupStatus(force) {
    if (backupUi.loading && !force) return;
    setBackupUi({ loading: true, error: "", message: force ? backupUi.message : "" });
    try {
      const data = await fetchJson(`${BACKUP_API_BASE}/status`);
      setBackupUi({
        status: data,
        hasLoaded: true,
        loading: false,
        error: "",
      });
    } catch (error) {
      setBackupUi({
        loading: false,
        error: error.message || "Backup holatini olib bo'lmadi.",
      });
    }
  }

  async function syncBackupSnapshot(snapshot, options) {
    const serialized = JSON.stringify(snapshot);
    if (!options?.force && serialized === lastSyncedSnapshot) return;
    setBackupUi({ syncing: true, error: "" });
    try {
      const data = await fetchJson(`${BACKUP_API_BASE}/sync`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: serialized,
      });
      lastSyncedSnapshot = serialized;
      setBackupUi({
        syncing: false,
        status: data,
        hasLoaded: true,
        message: "Backup serverga yangilandi.",
      });
    } catch (error) {
      setBackupUi({
        syncing: false,
        error: error.message || "Backup serverga yuborilmadi.",
      });
    }
  }

  function queueBackupSync(nextState) {
    clearTimeout(backupSyncTimer);
    backupSyncTimer = window.setTimeout(() => {
      syncBackupSnapshot(createBackupPayload(nextState));
    }, 1200);
  }

  async function sendBackupNow() {
    setBackupUi({ sending: true, error: "", message: "" });
    try {
      const data = await fetchJson(`${BACKUP_API_BASE}/send-now`, {
        method: "POST",
      });
      setBackupUi({
        sending: false,
        status: data,
        hasLoaded: true,
        message: "Backup Telegram foydalanuvchilariga yuborildi.",
      });
    } catch (error) {
      setBackupUi({
        sending: false,
        error: error.message || "Telegramga yuborib bo'lmadi.",
      });
    }
  }

  async function restoreLatestBackup() {
    setBackupUi({ loading: true, error: "", message: "" });
    try {
      const data = await fetchJson(`${BACKUP_API_BASE}/latest`);
      const nextState = parseBackupPayload(data);
      state = nextState;
      saveState(state);
      setBackupUi({
        loading: false,
        message: "Serverdagi oxirgi backup tiklandi.",
      });
      render();
    } catch (error) {
      setBackupUi({
        loading: false,
        error: error.message || "Serverdagi backupni tiklab bo'lmadi.",
      });
    }
  }

  function downloadBackup() {
    const payload = createBackupPayload(state);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    link.href = url;
    link.download = `fly-evrika-backup-${stamp}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function importBackupFile(file) {
    if (!file) return;
    setBackupUi({ loading: true, error: "", message: "" });
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const nextState = parseBackupPayload(parsed);
      state = nextState;
      saveState(state);
      setBackupUi({
        loading: false,
        message: "Backup fayli yuklandi va tizim tiklandi.",
      });
      render();
    } catch (error) {
      setBackupUi({
        loading: false,
        error: "Backup fayli noto'g'ri yoki buzilgan.",
      });
    }
  }

  function getPublicFormLink(formId) {
    const url = new URL(window.location.href);
    if (url.protocol === "file:") {
      return `${url.href.split("#")[0]}#public/${formId}`;
    }
    return `${url.origin}/public/${encodeURIComponent(formId)}`;
  }

  function getStatusRoute(status) {
    return `category-status-${status}`;
  }

  function navigate(route) {
    setState((prev) => ({
      ...prev,
      ui: {
        ...prev.ui,
        route,
      },
    }));
  }

  function toggleLeadCreate(open) {
    setState((prev) => ({
      ...prev,
      ui: {
        ...prev.ui,
        showCreateLeadForm: open,
      },
    }));
  }

  function toggleInteractionForm(open) {
    setState((prev) => ({
      ...prev,
      ui: {
        ...prev.ui,
        showInteractionForm: open,
      },
    }));
  }

  function setFilter(name, value) {
    setState((prev) => ({
      ...prev,
      ui: {
        ...prev.ui,
        filters: {
          ...prev.ui.filters,
          [name]: value,
        },
      },
    }));
  }

  function setReportFilter(patch) {
    setState((prev) => ({
      ...prev,
      ui: {
        ...prev.ui,
        reportFilter: {
          ...prev.ui.reportFilter,
          ...patch,
        },
      },
    }));
  }

  function setActiveLead(id) {
    setState((prev) => ({
      ...prev,
      ui: {
        ...prev.ui,
        activeLeadId: id,
      },
    }));
  }

  function openStatusCategory(status, route) {
    setState((prev) => ({
      ...prev,
      ui: {
        ...prev.ui,
        route: route || getStatusRoute(status),
        lastCategoryRoute: route || getStatusRoute(status),
        showCreateLeadForm: false,
        showInteractionForm: false,
        filters: {
          ...prev.ui.filters,
          status,
          source: "all",
        },
      },
    }));
  }

  function getVisibleLeads(user) {
    const filters = state.ui.filters;
    return state.leads
      .filter((lead) => {
        if (!isManagerRole(user.role) && lead.assignedTo !== user.id) return false;
        if (filters.status !== "all" && lead.status !== filters.status) return false;
        if (filters.source !== "all" && lead.source !== filters.source) return false;
        if (filters.search) {
          const haystack = `${lead.firstName} ${lead.lastName} ${lead.phone} ${lead.secondaryPhone || ""}`.toLowerCase();
          if (!haystack.includes(filters.search.toLowerCase())) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  }

  function getLeadStats(user) {
    const leads = isManagerRole(user.role)
      ? state.leads
      : state.leads.filter((lead) => lead.assignedTo === user.id);
    const today = new Date().toDateString();
    const interactions = leads.flatMap((lead) => lead.interactions.filter((item) => {
      if (isManagerRole(user.role)) return true;
      return item.createdBy === user.id;
    }));

    return {
      leads: leads.length,
      callbacks: leads.filter((lead) => lead.status === "callback" || lead.status === "thinking").length,
      accepted: leads.filter((lead) => lead.status === "accepted").length,
      touchedToday: interactions.filter((item) => new Date(item.createdAt).toDateString() === today).length,
    };
  }

  function getTeamStats() {
    return state.users
      .filter((user) => user.role === "operator" && user.active)
      .map((user) => {
        const interactions = state.leads.flatMap((lead) =>
          lead.interactions.filter((item) => item.createdBy === user.id).map((item) => ({ lead, item }))
        );

        const today = new Date().toDateString();
        return {
          user,
          todayCalls: interactions.filter((entry) => new Date(entry.item.createdAt).toDateString() === today).length,
          accepted: interactions.filter((entry) => entry.item.status === "accepted").length,
          callbacks: interactions.filter((entry) => entry.item.status === "callback" || entry.item.status === "thinking").length,
          rejected: interactions.filter((entry) => entry.item.status === "rejected").length,
        };
      });
  }

  function getReportRange(filter) {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

    if (filter.mode === "daily") {
      return { start: todayStart, end: todayEnd, label: "Bugungi hisobot" };
    }

    if (filter.mode === "weekly") {
      const day = todayStart.getDay();
      const diff = day === 0 ? 6 : day - 1;
      const start = new Date(todayStart);
      start.setDate(todayStart.getDate() - diff);
      const end = new Date(start);
      end.setDate(start.getDate() + 7);
      return { start, end, label: "Haftalik hisobot" };
    }

    if (filter.mode === "monthly") {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      return { start, end, label: "Oylik hisobot" };
    }

    if (filter.mode === "month" && filter.month) {
      const [year, month] = filter.month.split("-").map(Number);
      const start = new Date(year, month - 1, 1);
      const end = new Date(year, month, 1);
      return { start, end, label: `${filter.month} hisobot` };
    }

    if (filter.mode === "custom" && filter.from && filter.to) {
      const start = new Date(`${filter.from}T00:00:00`);
      const end = new Date(`${filter.to}T23:59:59`);
      return { start, end, label: `${filter.from} dan ${filter.to} gacha` };
    }

    return { start: todayStart, end: todayEnd, label: "Bugungi hisobot" };
  }

  function getReportData(user) {
    const filter = state.ui.reportFilter || getInitialState().ui.reportFilter;
    const range = getReportRange(filter);
    const baseLeads = isManagerRole(user.role)
      ? state.leads
      : state.leads.filter((lead) => lead.assignedTo === user.id);

    const entries = baseLeads.flatMap((lead) =>
      lead.interactions
        .filter((item) => {
          const createdAt = new Date(item.createdAt);
          if (createdAt < range.start || createdAt > range.end) return false;
          if (!isManagerRole(user.role) && item.createdBy !== user.id) return false;
          return true;
        })
        .map((item) => ({ lead, item }))
    );

    const statusCounts = Object.keys(STATUS_LABELS).reduce((acc, key) => {
      acc[key] = entries.filter((entry) => entry.item.status === key).length;
      return acc;
    }, {});

    const teamRows = state.users
      .filter((member) => member.role === "operator" && member.active)
      .map((member) => {
        const memberEntries = entries.filter((entry) => entry.item.createdBy === member.id);
        return {
          user: member,
          total: memberEntries.length,
          accepted: memberEntries.filter((entry) => entry.item.status === "accepted").length,
          thinking: memberEntries.filter((entry) => entry.item.status === "thinking").length,
          callback: memberEntries.filter((entry) => entry.item.status === "callback").length,
          noAnswer: memberEntries.filter((entry) => entry.item.status === "no_answer").length,
          rejected: memberEntries.filter((entry) => entry.item.status === "rejected").length,
          fresh: memberEntries.filter((entry) => entry.item.status === "new").length,
        };
      });

    return {
      filter,
      range,
      entries,
      statusCounts,
      touchedLeads: new Set(entries.map((entry) => entry.lead.id)).size,
      teamRows,
    };
  }

  function getPublicRouteFromLocation() {
    const pathname = decodeURIComponent(window.location.pathname || "");
    const normalizedPath = pathname.replace(/\/+$/, "");
    const publicPathMatch = normalizedPath.match(/\/public\/([^/]+)$/);
    if (publicPathMatch) {
      return `public:${publicPathMatch[1]}`;
    }

    const hash = window.location.hash.replace(/^#/, "");
    if (hash.startsWith("public/")) {
      const formId = decodeURIComponent(hash.split("/")[1] || "");
      return formId ? `public:${formId}` : false;
    }

    return false;
  }

  function handleLogin(formData) {
    const username = formData.get("username").trim();
    const password = formData.get("password").trim();

    const user = state.users.find((item) => item.username === username && item.password === password && item.active);
    if (!user) {
      alert("Login yoki parol noto'g'ri.");
      return;
    }

    setState((prev) => ({
      ...prev,
      currentUserId: user.id,
      ui: {
        ...prev.ui,
        route: isManagerRole(user.role) ? "dashboard" : "categories",
        lastCategoryRoute: "category-status-new",
        showCreateLeadForm: false,
        showInteractionForm: false,
      },
    }));
  }

  function handleLogout() {
    window.location.hash = "";
    setState((prev) => ({
      ...prev,
      currentUserId: null,
      ui: {
        ...prev.ui,
        route: "login",
      },
    }));
  }

  function addOperator(formData) {
    const fullName = formData.get("fullName").trim();
    const username = formData.get("username").trim();
    const password = formData.get("password").trim();
    const phone = normalizePhone(formData.get("phone"));

    if (!fullName || !username || !password) {
      alert("F.I.Sh, login va parol majburiy.");
      return;
    }

    if (state.users.some((user) => user.username === username)) {
      alert("Bu login allaqachon mavjud.");
      return;
    }

    const newUser = {
      id: uid("user"),
      fullName,
      username,
      password,
      phone,
      role: "operator",
      createdAt: nowIso(),
      active: true,
    };

    setState((prev) => ({
      ...prev,
      users: [...prev.users, newUser],
      ui: {
        ...prev.ui,
        route: "team",
      },
    }));
  }

  function addManualLead(formData, user) {
    const firstName = formData.get("firstName").trim();
    const lastName = formData.get("lastName").trim();
    const phone = formData.get("phone").trim();
    const source = formData.get("source") || "manual";
    const summary = formData.get("summary").trim();
    const status = formData.get("status") || "new";
    const assignedTo = isManagerRole(user.role)
      ? formData.get("assignedTo") || user.id
      : user.id;

    const secondaryPhone = normalizePhone(formData.get("secondaryPhone"));

    if (!firstName || !phone) {
      alert("Kamida ism va telefon kerak.");
      return;
    }

    if (!isValidPhone(formData.get("phone"))) {
      alert("Asosiy telefon raqamini to'g'ri kiriting.");
      return;
    }

    const createdAt = nowIso();
    const leadId = uid("lead");
    const interaction = {
      id: uid("call"),
      createdAt,
      createdBy: user.id,
      actorName: user.fullName,
      status,
      summary: summary || "Birinchi suhbat yozuvi yaratildi.",
    };

    const lead = {
      id: leadId,
      firstName,
      lastName,
      phone,
      secondaryPhone,
      source,
      status,
      assignedTo,
      createdAt,
      updatedAt: createdAt,
      notes: summary,
      serviceAgentName: user.fullName,
      answers: [],
      interactions: [interaction],
    };

    setState((prev) => ({
      ...prev,
      leads: [lead, ...prev.leads],
      ui: {
        ...prev.ui,
        route: getStatusRoute(status),
        lastCategoryRoute: getStatusRoute(status),
        activeLeadId: leadId,
        showCreateLeadForm: false,
        showInteractionForm: false,
      },
    }));
  }

  function updateLeadStatus(formData, user) {
    const leadId = formData.get("leadId");
    const lead = byId(state.leads, leadId);
    if (!lead) return;

    const status = formData.get("status");
    const summary = formData.get("summary").trim();
    const assignedTo = formData.get("assignedTo");
    if (!summary) {
      alert("Qisqa suhbat xulosasini kiriting.");
      return;
    }

    const interaction = {
      id: uid("call"),
      createdAt: nowIso(),
      createdBy: user.id,
      actorName: user.fullName,
      status,
      summary,
    };

    setState((prev) => ({
      ...prev,
      leads: prev.leads.map((item) => {
        if (item.id !== leadId) return item;
        return {
          ...item,
          status,
          updatedAt: interaction.createdAt,
          assignedTo: assignedTo || item.assignedTo || user.id,
          notes: summary,
          interactions: [...item.interactions, interaction],
        };
      }),
      ui: {
        ...prev.ui,
        route: getStatusRoute(status),
        lastCategoryRoute: getStatusRoute(status),
        showInteractionForm: false,
      },
    }));
  }

  function createForm(formData, user) {
    const name = formData.get("name").trim();
    const description = formData.get("description").trim();
    if (!name) {
      alert("Forma nomi kerak.");
      return;
    }

    const form = {
      id: uid("form"),
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      description,
      active: true,
      createdBy: user.id,
      createdAt: nowIso(),
      questions: [
        { id: uid("q"), label: PUBLIC_TRAVEL_QUESTION, type: "text", required: true, options: [] },
      ],
    };

    setState((prev) => ({
      ...prev,
      forms: [form, ...prev.forms],
      ui: {
        ...prev.ui,
        route: "forms",
      },
    }));
  }

  function submitPublicForm(formId, formData) {
    const form = byId(state.forms, formId);
    if (!form) return;
    const firstName = formData.get("firstName").trim();
    const lastName = formData.get("lastName").trim();
    const phone = normalizePhone(formData.get("phone"));
    const travelTopic = formData.get("travelTopic").trim();

    if (!firstName || !lastName || !phone || !travelTopic) {
      alert("Ism, familiya, telefon va sayohat yo'nalishi majburiy.");
      return;
    }

    if (!isValidPhone(formData.get("phone"))) {
      alert("Telefon raqamini to'g'ri kiriting.");
      return;
    }

    const answers = [
      { question: PUBLIC_TRAVEL_QUESTION, answer: travelTopic },
    ];

    const createdAt = nowIso();
    const manager = state.users.find((user) => user.role === "superadmin") || state.users.find((user) => user.role === "manager") || state.users[0];
    const operators = state.users.filter((user) => user.role === "operator" && user.active);
    const assignedTo = operators.length ? operators[state.leads.length % operators.length].id : manager.id;

    const lead = {
      id: uid("lead"),
      firstName,
      lastName,
      phone,
      source: "instagram",
      status: "instagram",
      assignedTo,
      createdAt,
      updatedAt: createdAt,
      notes: `${PUBLIC_TRAVEL_QUESTION} ${travelTopic}`,
      serviceAgentName: manager.fullName,
      answers,
      interactions: [
        {
          id: uid("call"),
          createdAt,
          createdBy: manager.id,
          actorName: manager.fullName,
          status: "instagram",
          summary: "Forma orqali yangi so'rov qabul qilindi.",
        },
      ],
    };

    setState((prev) => ({
      ...prev,
      leads: [lead, ...prev.leads],
      ui: {
        ...prev.ui,
        route: `public:${formId}`,
        publicSubmissionSuccess: "Yuborildi, tabriklaymiz. Tez orada siz bilan bog'lanamiz.",
      },
    }));
  }

  function getAssignedName(lead) {
    const user = byId(state.users, lead.assignedTo);
    return user ? user.fullName : "Biriktirilmagan";
  }

  function renderLogin() {
    return `
      <section class="login-wrap">
        <div class="login-grid">
          <div class="hero-card glass">
            <div class="hero-inner">
              <div class="brand">
                <img src="./logo.jpeg" alt="Fly Evrika logo">
                <div class="brand-copy">
                  <h1>Fly Evrika</h1>
                  <p>Call Centre CRM</p>
                </div>
              </div>
              <h1>Jamoa bilan ishlash bitta joyda</h1>
              <p>Instagramdan kelgan so'rovlar, qo'ng'iroqlar va operator jarayoni bir ekran ichida boshqariladi.</p>
            </div>
          </div>
          <div class="auth-card glass">
            <h2>Tizimga kirish</h2>
            <p class="muted">Shaxsiy login va parolingiz orqali tizimga kiring.</p>
            <form id="login-form" class="grid" style="margin-top:22px;">
              <div class="field">
                <label>Login</label>
                <input name="username" placeholder="azizbekolimov" autocomplete="username" autocapitalize="off" required>
              </div>
              <div class="field">
                <label>Parol</label>
                <input type="password" name="password" placeholder="Parol" autocomplete="current-password" required>
              </div>
              <button class="btn full" type="submit">Kirish</button>
            </form>
          </div>
        </div>
      </section>
    `;
  }

  function renderSidebar(user) {
    const navItems = isManagerRole(user.role)
      ? [
          ["dashboard", "Dashboard"],
          ["categories", "Kategoriyalar"],
          ["forms", "Instagram formalar"],
          ["team", "Jamoa"],
          ["stats", "Statistika"],
          ...(isSuperadmin(user) ? [["backup", "Backup"]] : []),
        ]
      : [
          ["categories", "Kategoriyalar"],
          ["stats", "Statistika"],
        ];

    return `
      <aside class="sidebar glass">
        <div class="brand" style="margin-bottom:18px;">
          <img src="./logo.jpeg" alt="Fly Evrika logo">
          <div class="brand-copy">
            <h2>Fly Evrika</h2>
            <p>${isManagerRole(user.role) ? `${roleLabel(user.role)} paneli` : "Operator paneli"}</p>
          </div>
        </div>
        <div class="nav">
          ${navItems.map(([route, label]) => `
            <button type="button" class="${state.ui.route === route ? "active" : ""}" data-nav="${route}">
              ${label}
            </button>
          `).join("")}
        </div>
      </aside>
    `;
  }

  function renderLeadList(leads) {
    if (!leads.length) {
      return `<div class="empty-state">Hozircha bu filtr bo'yicha mijoz topilmadi.</div>`;
    }

    return `
      <div class="list">
        ${leads.map((lead) => `
          <button type="button" class="lead-item" data-open-lead="${lead.id}">
            <div class="lead-item-top">
              <div>
                <h3>${lead.firstName} ${lead.lastName || ""}</h3>
                <p class="muted">${lead.phone}</p>
              </div>
              ${statusBadge(lead.status)}
            </div>
            <div class="lead-item-bottom" style="margin-top:14px;">
              <div class="tag-row">
                <span class="chip">${SOURCE_LABELS[lead.source] || lead.source}</span>
                <span class="chip">${getAssignedName(lead)}</span>
              </div>
              <span class="tiny muted">${formatDate(lead.updatedAt)}</span>
            </div>
          </button>
        `).join("")}
      </div>
    `;
  }

  function renderLeadDetail(user) {
    const lead = byId(state.leads, state.ui.activeLeadId) || getVisibleLeads(user)[0];
    if (!lead) {
      return `
        <div class="card glass">
          <div class="empty-state">Tafsilotni ko'rish uchun mijoz tanlang.</div>
        </div>
      `;
    }

    const assignedUserOptions = state.users
      .filter((item) => item.role === "operator" && item.active)
      .map((item) => `<option value="${item.id}" ${lead.assignedTo === item.id ? "selected" : ""}>${item.fullName}</option>`)
      .join("");

    const interactionCount = lead.interactions.length;

    return `
      <div class="grid">
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>${lead.firstName} ${lead.lastName || ""}</h2>
              <p>${lead.phone} · ${SOURCE_LABELS[lead.source] || lead.source}</p>
            </div>
            <div class="actions">
              <button type="button" class="btn-secondary" data-nav="${state.ui.lastCategoryRoute || "category-status-new"}">Ro'yxatga qaytish</button>
              ${statusBadge(lead.status)}
            </div>
          </div>
          <div class="detail-list">
            <div class="detail-row">
              <span class="muted">Xizmat ko'rsatuvchi</span>
              <span class="strong">${lead.serviceAgentName || getAssignedName(lead)}</span>
            </div>
            <div class="detail-row">
              <span class="muted">Biriktirilgan operator</span>
              <span class="strong">${getAssignedName(lead)}</span>
            </div>
            <div class="detail-row">
              <span class="muted">Asosiy raqam</span>
              <span class="strong">${lead.phone}</span>
            </div>
            ${lead.secondaryPhone ? `
              <div class="detail-row">
                <span class="muted">Qo'shimcha raqam</span>
                <span class="strong">${lead.secondaryPhone}</span>
              </div>
            ` : ""}
            <div class="detail-row">
              <span class="muted">Yaratilgan vaqt</span>
              <span class="strong">${formatDate(lead.createdAt)}</span>
            </div>
            <div class="detail-row">
              <span class="muted">Oxirgi yangilanish</span>
              <span class="strong">${formatDate(lead.updatedAt)}</span>
            </div>
          </div>
          ${lead.answers.length ? `
            <div style="margin-top:18px;">
              <h3 class="section-title">Forma javoblari</h3>
              <div class="kpi-list" style="margin-top:10px;">
                ${lead.answers.map((answer) => `
                  <div class="kpi-item">
                    <span class="muted">${answer.question}</span>
                    <span class="strong">${answer.answer || "-"}</span>
                  </div>
                `).join("")}
              </div>
            </div>
          ` : ""}
        </section>
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>Suhbatni davom ettirish</h2>
              <p>Eski tarix shu yerda saqlanadi. Yangi suhbat qo'shib keyingi kategoriyani tanlaysiz.</p>
            </div>
            <div class="actions">
              <button type="button" class="btn ${state.ui.showInteractionForm ? "hidden" : ""}" data-toggle-interaction="open">Yangi suhbat qo'shish</button>
              <button type="button" class="btn-ghost ${state.ui.showInteractionForm ? "" : "hidden"}" data-toggle-interaction="close">Bekor qilish</button>
            </div>
          </div>
          <div class="detail-list">
            <div class="detail-row">
              <span class="muted">Jami suhbatlar</span>
              <span class="strong">${interactionCount} ta</span>
            </div>
            <div class="detail-row">
              <span class="muted">Oxirgi suhbat xulosasi</span>
              <span class="strong">${lead.notes || "Hozircha yozuv yo'q"}</span>
            </div>
          </div>
          ${state.ui.showInteractionForm ? `
            <form id="interaction-form" class="form-grid" style="margin-top:18px;">
              <input type="hidden" name="leadId" value="${lead.id}">
              <div class="field">
                <label>Xizmat ko'rsatuvchi</label>
                <input value="${user.fullName}" readonly>
              </div>
              <div class="field ${isManagerRole(user.role) ? "" : "hidden"}">
                <label>Mas'ul operator</label>
                <select name="assignedTo">
                  ${assignedUserOptions}
                </select>
              </div>
              <div class="field span-2">
                <label>Yangi suhbat tafsiloti</label>
                <textarea name="summary" placeholder="Mijoz nima dedi, keyingi qadam qanday bo'ladi?"></textarea>
              </div>
              <div class="field span-2">
                <label>Keyingi bosqich</label>
                <select name="status" id="interaction-status">
                  ${Object.entries(STATUS_LABELS).map(([value, label]) => `
                    <option value="${value}" ${lead.status === value ? "selected" : ""}>${label}</option>
                  `).join("")}
                </select>
              </div>
              <button class="btn span-2" type="submit">Saqlash va keyingi kategoriyaga o'tkazish</button>
            </form>
          ` : ""}
        </section>
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>Aloqalar tarixi</h2>
              <p>Bitta mijoz ostida barcha suhbatlar ketma-ket saqlanadi.</p>
            </div>
          </div>
          <div class="timeline">
            ${lead.interactions.slice().reverse().map((entry, index) => `
              <div class="timeline-item">
                <div class="row">
                  <h4>${lead.interactions.length - index}-suhbat</h4>
                  ${statusBadge(entry.status)}
                </div>
                <p style="margin-top:10px;">${entry.summary}</p>
                <div class="row" style="margin-top:14px;">
                  <span class="tiny muted">${entry.actorName}</span>
                  <span class="tiny muted">${formatDate(entry.createdAt)}</span>
                </div>
              </div>
            `).join("")}
          </div>
        </section>
      </div>
    `;
  }

  function renderDashboard(user) {
    const stats = getLeadStats(user);
    const visibleLeads = getVisibleLeads(user);
    const callbackLeads = visibleLeads.filter((lead) => lead.status === "thinking" || lead.status === "callback");
    const statusCards = [
      { key: "instagram", label: STATUS_LABELS.instagram, count: visibleLeads.filter((lead) => lead.status === "instagram").length, route: getStatusRoute("instagram") },
      { key: "new", label: STATUS_LABELS.new, count: visibleLeads.filter((lead) => lead.status === "new").length, route: getStatusRoute("new") },
      { key: "accepted", label: STATUS_LABELS.accepted, count: visibleLeads.filter((lead) => lead.status === "accepted").length, route: getStatusRoute("accepted") },
      { key: "thinking", label: STATUS_LABELS.thinking, count: visibleLeads.filter((lead) => lead.status === "thinking").length, route: getStatusRoute("thinking") },
      { key: "callback", label: STATUS_LABELS.callback, count: visibleLeads.filter((lead) => lead.status === "callback").length, route: getStatusRoute("callback") },
      { key: "no_answer", label: STATUS_LABELS.no_answer, count: visibleLeads.filter((lead) => lead.status === "no_answer").length, route: getStatusRoute("no_answer") },
      { key: "rejected", label: STATUS_LABELS.rejected, count: visibleLeads.filter((lead) => lead.status === "rejected").length, route: getStatusRoute("rejected") },
    ];

    return `
      <section class="grid">
        <div class="stats-grid grid">
          ${statusCards.map((card) => `
            <button type="button" class="card glass stat-card stat-link" data-status-card="${card.key}" data-status-route="${card.route}">
              <h3>${card.label}</h3>
              <p>${card.count}</p>
            </button>
          `).join("")}
        </div>
        <div class="split">
          <section class="card glass">
            <div class="panel-header">
              <div>
                <h2>Tezkor mijozlar oqimi</h2>
                <p>Jami ${stats.leads} mijoz, bugun ${stats.touchedToday} ta aloqa qayd qilingan.</p>
              </div>
            </div>
            ${renderLeadList(visibleLeads.slice(0, 6))}
          </section>
          <section class="card glass">
            <div class="panel-header">
              <div>
                <h2>Qayta qo'ng'iroq radar</h2>
                <p>Yaqin oradagi follow-up vazifalar.</p>
              </div>
            </div>
            ${callbackLeads.length ? `
              <div class="kpi-list">
                ${callbackLeads.slice(0, 6).map((lead) => `
                  <button type="button" class="kpi-item" data-open-lead="${lead.id}">
                    <span>
                      <strong>${lead.firstName} ${lead.lastName || ""}</strong><br>
                      <span class="tiny muted">${getAssignedName(lead)}</span>
                    </span>
                    <span class="strong">${formatShortDate(lead.updatedAt)}</span>
                  </button>
                `).join("")}
              </div>
            ` : `<div class="empty-state">Bugun callback ro'yxati toza.</div>`}
          </section>
        </div>
      </section>
    `;
  }

  function renderCategoriesPage(user) {
    const categoryCards = [
      { type: "status", value: "instagram", label: STATUS_LABELS.instagram, count: (isManagerRole(user.role) ? state.leads : state.leads.filter((lead) => lead.assignedTo === user.id)).filter((lead) => lead.status === "instagram").length },
      { type: "status", value: "new", label: STATUS_LABELS.new, count: (isManagerRole(user.role) ? state.leads : state.leads.filter((lead) => lead.assignedTo === user.id)).filter((lead) => lead.status === "new").length },
      { type: "status", value: "accepted", label: STATUS_LABELS.accepted, count: (isManagerRole(user.role) ? state.leads : state.leads.filter((lead) => lead.assignedTo === user.id)).filter((lead) => lead.status === "accepted").length },
      { type: "status", value: "thinking", label: STATUS_LABELS.thinking, count: (isManagerRole(user.role) ? state.leads : state.leads.filter((lead) => lead.assignedTo === user.id)).filter((lead) => lead.status === "thinking").length },
      { type: "status", value: "callback", label: STATUS_LABELS.callback, count: (isManagerRole(user.role) ? state.leads : state.leads.filter((lead) => lead.assignedTo === user.id)).filter((lead) => lead.status === "callback").length },
      { type: "status", value: "no_answer", label: STATUS_LABELS.no_answer, count: (isManagerRole(user.role) ? state.leads : state.leads.filter((lead) => lead.assignedTo === user.id)).filter((lead) => lead.status === "no_answer").length },
      { type: "status", value: "rejected", label: STATUS_LABELS.rejected, count: (isManagerRole(user.role) ? state.leads : state.leads.filter((lead) => lead.assignedTo === user.id)).filter((lead) => lead.status === "rejected").length },
    ];

    return `
      <section class="grid">
        <div class="card glass">
          <div class="panel-header">
            <div>
              <h2>Kategoriyalar</h2>
              <p>Barcha mijozlar bitta bo'limda. Har birini ochib boshqa kategoriyaga o'tkazish mumkin.</p>
            </div>
          </div>
          <div class="category-grid">
            ${categoryCards.map((card) => `
              <button
                type="button"
                class="category-tile ${state.ui.filters.status === card.value ? "active" : ""}"
                data-status-card="${card.value}" data-status-route="${getStatusRoute(card.value)}"
              >
                <span>${card.label}</span>
                <strong>${card.count}</strong>
              </button>
            `).join("")}
          </div>
        </div>
      </section>
    `;
  }

  function renderCategoryPage(user) {
    const visibleLeads = getVisibleLeads(user);
    const isNewCategory = state.ui.filters.status === "new";
    const title = STATUS_LABELS[state.ui.filters.status] || "Ro'yxat";
    const subtitle = isNewCategory
      ? "Bu yerda yangi mijoz yaratasiz va uni kerakli keyingi bosqichga yuborasiz."
      : "Bu bo'limga kelgan mijozlar ro'yxati. Mijozni bossangiz, tarix va yangi suhbat sahifasi ochiladi.";

    return `
      <section class="grid">
        <div class="card glass">
          <div class="panel-header">
            <div>
              <h2>${title}</h2>
              <p>${subtitle}</p>
            </div>
            <div class="actions">
              <button type="button" class="btn-ghost" data-nav="categories">Barcha kategoriyalar</button>
              ${isNewCategory ? `
                <button type="button" class="btn ${state.ui.showCreateLeadForm ? "hidden" : ""}" data-toggle-create="open">Yangi mijoz qo'shish</button>
                <button type="button" class="btn-ghost ${state.ui.showCreateLeadForm ? "" : "hidden"}" data-toggle-create="close">Bekor qilish</button>
              ` : ""}
            </div>
          </div>
          ${isNewCategory && state.ui.showCreateLeadForm ? renderLeadCreateInline(user) : ""}
          <div class="form-grid">
            <div class="field span-2">
              <label>Qidiruv</label>
              <input data-filter-search placeholder="Ism, familiya yoki telefon..." value="${state.ui.filters.search}">
            </div>
          </div>
        </div>
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>Ro'yxat</h2>
              <p>${visibleLeads.length} ta mijoz topildi.</p>
            </div>
          </div>
          ${renderLeadList(visibleLeads)}
        </section>
      </section>
    `;
  }

  function renderCallbacksPage(user) {
    const leads = getVisibleLeads(user).filter((lead) => lead.status === "thinking" || lead.status === "callback");
    return `
      <section class="grid">
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>Qayta qo'ng'iroq ro'yxati</h2>
              <p>Kimlarga qachon qayta bog'lanish kerakligi shu yerda turadi.</p>
            </div>
          </div>
          ${leads.length ? `
            <div class="list">
              ${leads.sort((a, b) => new Date(a.updatedAt) - new Date(b.updatedAt)).map((lead) => `
                <button type="button" class="lead-item" data-open-lead="${lead.id}">
                  <div class="lead-item-top">
                    <div>
                      <h3>${lead.firstName} ${lead.lastName || ""}</h3>
                      <p class="muted">${lead.phone}</p>
                    </div>
                    ${statusBadge(lead.status)}
                  </div>
                  <div class="lead-item-bottom" style="margin-top:14px;">
                    <span class="chip">${formatDate(lead.updatedAt)}</span>
                    <span class="tiny muted">${getAssignedName(lead)}</span>
                  </div>
                </button>
              `).join("")}
            </div>
          ` : `<div class="empty-state">Callback navbati bo'sh.</div>`}
        </section>
        <section>
          ${renderLeadDetail(user)}
        </section>
      </section>
    `;
  }

  function renderTeamPage() {
    return `
      <section class="split">
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>Operator yaratish</h2>
              <p>Manager shu yerda ishchilarga login va parol beradi.</p>
            </div>
          </div>
          <form id="operator-form" class="form-grid">
            <div class="field">
              <label>F.I.Sh</label>
              <input name="fullName" placeholder="Ali Valiyev" required>
            </div>
            <div class="field">
              <label>Telefon</label>
              <input name="phone" placeholder="+998 90 123 45 67">
            </div>
            <div class="field">
              <label>Login</label>
              <input name="username" placeholder="ali.operator" required>
            </div>
            <div class="field">
              <label>Parol</label>
              <input name="password" placeholder="strong-parol" required>
            </div>
            <button class="btn span-2" type="submit">Operator qo'shish</button>
          </form>
        </section>
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>Jamoa akkuntlari</h2>
              <p>Bu bo'lim faqat operatorlar akkunti va loginlarini boshqarish uchun. Hisobotlar alohida statistika sahifasida turadi.</p>
            </div>
          </div>
          <div class="list">
            ${state.users.filter((user) => user.role === "operator" && user.active).map((operator) => `
              <div class="user-item">
                <div class="lead-item-top">
                  <div>
                    <h3>${operator.fullName}</h3>
                    <p class="muted">@${operator.username}</p>
                  </div>
                  ${roleBadge(operator.role)}
                </div>
                <div class="chips" style="margin-top:14px;">
                  <span class="chip">${operator.phone || "Telefon yo'q"}</span>
                  <span class="chip">${formatShortDate(operator.createdAt)} qo'shilgan</span>
                </div>
              </div>
            `).join("")}
          </div>
        </section>
      </section>
    `;
  }

  function renderBackupPage() {
    const latest = backupUi.status && backupUi.status.latest ? backupUi.status.latest : null;
    const recipients = backupUi.status && Array.isArray(backupUi.status.recipients)
      ? backupUi.status.recipients.join(", ")
      : "-";

    return `
      <section class="split backup-layout">
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>Telegram backup</h2>
              <p>Har safar ma'lumot o'zgarsa snapshot serverga yoziladi. Server esa kuniga bir marta Telegram foydalanuvchilariga oxirgi backupni yuboradi.</p>
            </div>
            <div class="actions">
              <button type="button" class="btn-secondary" id="backup-refresh-btn">${backupUi.loading ? "Yangilanmoqda..." : "Holatni yangilash"}</button>
              <button type="button" class="btn" id="backup-send-btn">${backupUi.sending ? "Yuborilmoqda..." : "Hozir yuborish"}</button>
            </div>
          </div>
          <div class="kpi-list">
            <div class="kpi-item">
              <span class="muted">Oxirgi server backup</span>
              <span class="strong">${latest ? formatDate(latest.updated_at) : "Hali yo'q"}</span>
            </div>
            <div class="kpi-item">
              <span class="muted">Oxirgi kunlik yuborish</span>
              <span class="strong">${backupUi.status && backupUi.status.last_delivery_date ? backupUi.status.last_delivery_date : "Hali yuborilmagan"}</span>
            </div>
            <div class="kpi-item">
              <span class="muted">Telegram foydalanuvchilari</span>
              <span class="strong">${recipients}</span>
            </div>
            <div class="kpi-item">
              <span class="muted">Snapshot hajmi</span>
              <span class="strong">${latest ? `${latest.size} bayt` : "-"}</span>
            </div>
          </div>
          ${backupUi.message ? `<div class="feedback success">${backupUi.message}</div>` : ""}
          ${backupUi.error ? `<div class="feedback error">${backupUi.error}</div>` : ""}
        </section>
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>Tiklash va yuklash</h2>
              <p>Super admin JSON faylni yuklab oladi, yuklaydi yoki serverdagi oxirgi snapshotni bir bosishda qayta tiklaydi.</p>
            </div>
          </div>
          <div class="actions backup-actions">
            <button type="button" class="btn" id="backup-download-btn">JSON yuklab olish</button>
            <button type="button" class="btn-secondary" id="backup-restore-btn">Server backupni tiklash</button>
            <button type="button" class="btn-ghost" id="backup-import-btn">Fayl yuklash</button>
            <input type="file" id="backup-file-input" class="hidden" accept="application/json">
          </div>
          <div class="footer-note" style="margin-top:16px;">
            Eslatma: bu loyiha localStorage asosida ishlaydi. Shuning uchun import qilinganda joriy brauzerdagi ma'lumotlar tiklanadi va keyin serverga ham qayta sinxronlanadi.
          </div>
        </section>
      </section>
    `;
  }

  function renderFormsPage() {
    return `
      <section class="split">
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>Instagram forma yaratish</h2>
              <p>Manager forma nomi va izohini yaratadi. Public formda doim 4 ta maydon bo'ladi: ism, familiya, telefon va sayohat yo'nalishi.</p>
            </div>
          </div>
          <form id="lead-form-builder" class="grid">
            <div class="form-grid">
              <div class="field">
                <label>Forma nomi</label>
                <input name="name" placeholder="Instagram premium forma" required>
              </div>
              <div class="field">
                <label>Qisqa izoh</label>
                <input name="description" placeholder="Story va reels uchun mo'ljallangan">
              </div>
            </div>
            <div class="footer-note">Public formga avtomatik ravishda "${PUBLIC_TRAVEL_QUESTION}" maydoni qo'shiladi.</div>
            <button class="btn" type="submit">Forma saqlash</button>
          </form>
        </section>
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>Yaratilgan formalar</h2>
              <p>Linkni Instagram bio, story yoki reklama matniga qo'yish mumkin.</p>
            </div>
          </div>
          <div class="list">
            ${state.forms.map((form) => `
              <div class="user-item">
                <div class="lead-item-top">
                  <div>
                    <h3>${form.name}</h3>
                    <p class="muted">${form.description || "Izoh kiritilmagan"}</p>
                  </div>
                  <span class="badge callback">${form.questions.length} savol</span>
                </div>
                <div class="field" style="margin-top:14px;">
                  <label>Ulashish linki</label>
                  <input class="public-form-link" value="${getPublicFormLink(form.id)}" readonly>
                </div>
                <div class="footer-note">Forma orqali tushganlar avtomatik Instagram manbasi bilan lead bazaga tushadi.</div>
              </div>
            `).join("")}
          </div>
        </section>
      </section>
    `;
  }

  function renderStatsPage(user) {
    const report = getReportData(user);
    return `
      <section class="grid">
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>Hisobotlar</h2>
              <p>${report.range.label}. Kunlik, haftalik, oylik, tanlangan oy yoki maxsus muddat bo'yicha ko'rish mumkin.</p>
            </div>
          </div>
          <div class="report-modes">
            <button type="button" class="mode-chip ${report.filter.mode === "daily" ? "active" : ""}" data-report-mode="daily">Kunlik</button>
            <button type="button" class="mode-chip ${report.filter.mode === "weekly" ? "active" : ""}" data-report-mode="weekly">Haftalik</button>
            <button type="button" class="mode-chip ${report.filter.mode === "monthly" ? "active" : ""}" data-report-mode="monthly">Oylik</button>
            <button type="button" class="mode-chip ${report.filter.mode === "month" ? "active" : ""}" data-report-mode="month">Oy tanlash</button>
            <button type="button" class="mode-chip ${report.filter.mode === "custom" ? "active" : ""}" data-report-mode="custom">Muddat oralig'i</button>
          </div>
          <div class="form-grid" style="margin-top:16px;">
            <div class="field ${report.filter.mode === "month" ? "" : "hidden"}">
              <label>Qaysi oy</label>
              <input type="month" id="report-month" value="${report.filter.month}">
            </div>
            <div class="field ${report.filter.mode === "custom" ? "" : "hidden"}">
              <label>Dan</label>
              <input type="date" id="report-from" value="${report.filter.from}">
            </div>
            <div class="field ${report.filter.mode === "custom" ? "" : "hidden"}">
              <label>Gacha</label>
              <input type="date" id="report-to" value="${report.filter.to}">
            </div>
          </div>
        </section>
        <div class="stats-grid grid">
          <div class="card glass stat-card">
            <h3>Jami qaydlar</h3>
            <p>${report.entries.length}</p>
          </div>
          <div class="card glass stat-card">
            <h3>Ishlangan mijozlar</h3>
            <p>${report.touchedLeads}</p>
          </div>
          ${Object.entries(STATUS_LABELS).map(([status, label]) => `
            <div class="card glass stat-card">
              <h3>${label}</h3>
              <p>${report.statusCounts[status] || 0}</p>
            </div>
          `).join("")}
        </div>
        <section class="card glass">
          <div class="panel-header">
            <div>
              <h2>${isManagerRole(user.role) ? "Operator kesimidagi hisobot" : "Mening kesimim"}</h2>
              <p>Tanlangan davr ichida kim nechta qayd kiritgani va qaysi natijaga olib kelgani shu yerda ko'rinadi.</p>
            </div>
          </div>
          <div class="list">
            ${(isManagerRole(user.role) ? report.teamRows : report.teamRows.filter((row) => row.user.id === user.id)).map((entry) => `
              <div class="user-item">
                <div class="lead-item-top">
                  <div>
                    <h3>${entry.user.fullName}</h3>
                    <p class="muted">@${entry.user.username}</p>
                  </div>
                  <span class="chip">${entry.total} ta qayd</span>
                </div>
                <div class="chips" style="margin-top:12px;">
                  <span class="chip">Yangi: ${entry.fresh}</span>
                  <span class="chip">Qabul qilgan: ${entry.accepted}</span>
                  <span class="chip">Vaqt olgan: ${entry.thinking}</span>
                  <span class="chip">Qayta aloqa: ${entry.callback}</span>
                  <span class="chip">Tusholmagan: ${entry.noAnswer}</span>
                  <span class="chip">Rad etilgan: ${entry.rejected}</span>
                </div>
              </div>
            `).join("")}
          </div>
        </section>
      </section>
    `;
  }

  function renderLeadCreateInline(user) {
    const operatorOptions = state.users
      .filter((item) => item.role === "operator" && item.active)
      .map((item) => `<option value="${item.id}" ${item.id === user.id ? "selected" : ""}>${item.fullName}</option>`)
      .join("");

    return `
      <section class="inline-create">
        <div class="panel-header">
          <div>
            <h2>Yangi mijoz qo'shish</h2>
            <p>Yangi mijoz shu bo'lim ichidan qo'shiladi va tanlangan kategoriyaga tushadi.</p>
          </div>
        </div>
        <form id="manual-lead-form" class="form-grid">
          <div class="field">
            <label>Xizmat ko'rsatuvchi</label>
            <input value="${user.fullName}" readonly>
          </div>
          ${isManagerRole(user.role) ? `
            <div class="field">
              <label>Operatorga biriktirish</label>
              <select name="assignedTo">${operatorOptions}</select>
            </div>
          ` : `
            <div class="field">
              <label>Mijoz kartasi</label>
              <input value="Yangi lead yaratiladi" readonly>
            </div>
          `}
          <div class="field">
            <label>Ism</label>
            <input name="firstName" required>
          </div>
          <div class="field">
            <label>Familiya</label>
            <input name="lastName">
          </div>
          <div class="field">
            <label>Telefon</label>
            <input name="phone" placeholder="+998901234567" inputmode="tel" required>
          </div>
          <div class="field">
            <label>Qo'shimcha raqam</label>
            <input name="secondaryPhone" placeholder="+998901112233" inputmode="tel">
          </div>
          <div class="field">
            <label>Manba</label>
            <select name="source">
              ${Object.entries(SOURCE_LABELS).map(([value, label]) => `
                <option value="${value}" ${value === "manual" ? "selected" : ""}>${label}</option>
              `).join("")}
            </select>
          </div>
          <div class="field">
            <label>Keyingi bosqich</label>
            <select name="status" id="manual-status">
              ${Object.entries(STATUS_LABELS).map(([value, label]) => `
                  <option value="${value}">${label}</option>
              `).join("")}
            </select>
          </div>
          <div class="field span-2">
            <label>Qisqacha suhbat tafsiloti</label>
            <textarea name="summary" placeholder="Mijozning ehtiyoji va birinchi suhbat natijasini yozing"></textarea>
          </div>
          <button class="btn span-2" type="submit">Saqlash va keyingi kategoriyaga o'tkazish</button>
        </form>
      </section>
    `;
  }

  function renderPublicForm(formId) {
    const form = byId(state.forms, formId);
    if (!form) {
      return `
        <section class="public-wrap">
          <div class="public-card glass">
            <h2>Forma topilmadi</h2>
            <p class="muted">Manager tomonidan yaratilingan aktiv forma linki kerak.</p>
          </div>
        </section>
      `;
    }

    return `
      <section class="public-wrap">
        <div class="public-grid">
          <div class="public-hero glass">
            <div class="brand">
              <img src="./logo.jpeg" alt="Fly Evrika logo">
              <div class="brand-copy">
                <h2>Fly Evrika</h2>
                <p>Tezkor bog'lanish formasi</p>
              </div>
            </div>
            <h1>${form.name}</h1>
            <p>${form.description || "Ma'lumotlaringizni qoldiring, jamoamiz siz bilan bog'lanadi."}</p>
          </div>
          <div class="public-card glass">
            <h2>Ma'lumot qoldirish</h2>
            ${state.ui.publicSubmissionSuccess ? `<div class="feedback success">${state.ui.publicSubmissionSuccess}</div>` : ""}
            <form id="public-lead-form" class="grid" data-form-id="${form.id}" style="margin-top:18px;">
              <div class="form-grid">
                <div class="field">
                  <label>Ism</label>
                  <input name="firstName" autocomplete="given-name" required>
                </div>
                <div class="field">
                  <label>Familiya</label>
                  <input name="lastName" autocomplete="family-name" required>
                </div>
                <div class="field span-2">
                  <label>Telefon</label>
                  <input name="phone" type="tel" placeholder="+998901234567" inputmode="tel" autocomplete="tel" required>
                </div>
                <div class="field span-2">
                  <label>${PUBLIC_TRAVEL_QUESTION}</label>
                  <input name="travelTopic" placeholder="Masalan, Turkiya sayohati" autocomplete="off" required>
                </div>
              </div>
              <button class="btn full" type="submit">Yuborish</button>
            </form>
          </div>
        </div>
      </section>
    `;
  }

  function renderAppShell(user, content) {
    return `
      <section class="screen">
        <header class="topbar glass">
          <div class="toolbar-left">
            <div class="brand">
              <img src="./logo.jpeg" alt="Fly Evrika logo">
              <div class="brand-copy">
                <h1>Fly Evrika</h1>
                <p>${user.fullName} · ${roleLabel(user.role)}</p>
              </div>
            </div>
            <span class="pill">${formatShortDate(nowIso())}</span>
          </div>
          <div class="toolbar-right">
            <button type="button" class="btn-ghost" id="logout-btn">Chiqish</button>
          </div>
        </header>
        <div class="layout">
          ${renderSidebar(user)}
          <section class="content">${content}</section>
        </div>
      </section>
    `;
  }

  function render() {
    const publicRoute = getPublicRouteFromLocation();
    if (publicRoute && state.ui.route !== publicRoute) {
      state = {
        ...state,
        currentUserId: null,
        ui: {
          ...state.ui,
          route: publicRoute,
        },
      };
      saveState(state);
    }
    if (!publicRoute && !state.currentUserId && state.ui.route.startsWith("public:")) {
      state = {
        ...state,
        ui: {
          ...state.ui,
          route: "login",
        },
      };
      saveState(state);
    }

    const user = getCurrentUser();
    const route = state.ui.route;

    if (route.startsWith("category-status-")) {
      const status = route.replace("category-status-", "");
      if (state.ui.filters.status !== status || state.ui.filters.source !== "all") {
        state = {
          ...state,
          ui: {
            ...state.ui,
            lastCategoryRoute: route,
            filters: {
              ...state.ui.filters,
              status,
              source: "all",
            },
          },
        };
        saveState(state);
      }
    }

    if (route.startsWith("category-source-")) {
      state = {
        ...state,
        ui: {
          ...state.ui,
          route: "categories",
          lastCategoryRoute: "category-status-new",
          filters: {
            ...state.ui.filters,
            source: "all",
            status: "all",
          },
        },
      };
      saveState(state);
    }

    if (route.startsWith("public:")) {
      const formId = route.split(":")[1];
      app.innerHTML = renderPublicForm(formId);
      bindEvents();
      return;
    }

    if (!user) {
      app.innerHTML = renderLogin();
      bindEvents();
      return;
    }

    let content = "";
    if (route === "dashboard") content = renderDashboard(user);
    if (route === "categories" || route === "leads" || route === "my-leads") content = renderCategoriesPage(user);
    if (route.startsWith("category-status-")) content = renderCategoryPage(user);
    if (route === "callbacks") content = renderCallbacksPage(user);
    if (route === "lead-detail") content = renderLeadDetail(user);
    if (route === "team" && isManagerRole(user.role)) content = renderTeamPage();
    if (route === "forms" && isManagerRole(user.role)) content = renderFormsPage();
    if (route === "backup" && isSuperadmin(user)) content = renderBackupPage();
    if (route === "stats") content = renderStatsPage(user);
    if (!content) {
      content = isManagerRole(user.role) ? renderDashboard(user) : renderCategoriesPage(user);
    }

    app.innerHTML = renderAppShell(user, content);
    if (route === "backup" && isSuperadmin(user) && !backupUi.hasLoaded && !backupUi.loading) {
      window.setTimeout(() => loadBackupStatus(), 0);
    }
    bindEvents();
  }

  function bindEvents() {
    const loginForm = document.getElementById("login-form");
    if (loginForm) {
      loginForm.addEventListener("submit", (event) => {
        event.preventDefault();
        handleLogin(new FormData(loginForm));
      });
    }

    const logoutBtn = document.getElementById("logout-btn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", handleLogout);
    }

    document.querySelectorAll("[data-nav]").forEach((button) => {
      button.addEventListener("click", () => navigate(button.dataset.nav));
    });

    document.querySelectorAll("[data-filter]").forEach((select) => {
      select.addEventListener("change", () => setFilter(select.dataset.filter, select.value));
    });

    const searchInput = document.querySelector("[data-filter-search]");
    if (searchInput) {
      searchInput.addEventListener("input", () => setFilter("search", searchInput.value));
    }

    document.querySelectorAll("[data-open-lead]").forEach((button) => {
      button.addEventListener("click", () => {
        setState((prev) => ({
          ...prev,
          ui: {
            ...prev.ui,
            activeLeadId: button.dataset.openLead,
            lastCategoryRoute: prev.ui.route.startsWith("category-") ? prev.ui.route : prev.ui.lastCategoryRoute,
            showInteractionForm: false,
            route: "lead-detail",
          },
        }));
      });
    });

    document.querySelectorAll("[data-status-card]").forEach((button) => {
      button.addEventListener("click", () => {
        openStatusCategory(button.dataset.statusCard, button.dataset.statusRoute);
      });
    });

    document.querySelectorAll("[data-report-mode]").forEach((button) => {
      button.addEventListener("click", () => {
        setReportFilter({ mode: button.dataset.reportMode });
      });
    });

    const reportMonth = document.getElementById("report-month");
    if (reportMonth) {
      reportMonth.addEventListener("change", () => {
        setReportFilter({ mode: "month", month: reportMonth.value });
      });
    }

    const reportFrom = document.getElementById("report-from");
    if (reportFrom) {
      reportFrom.addEventListener("change", () => {
        setReportFilter({ mode: "custom", from: reportFrom.value });
      });
    }

    const reportTo = document.getElementById("report-to");
    if (reportTo) {
      reportTo.addEventListener("change", () => {
        setReportFilter({ mode: "custom", to: reportTo.value });
      });
    }

    const operatorForm = document.getElementById("operator-form");
    if (operatorForm) {
      operatorForm.addEventListener("submit", (event) => {
        event.preventDefault();
        addOperator(new FormData(operatorForm));
      });
    }

    const manualLeadForm = document.getElementById("manual-lead-form");
    if (manualLeadForm) {
      const currentUser = getCurrentUser();
      manualLeadForm.addEventListener("submit", (event) => {
        event.preventDefault();
        addManualLead(new FormData(manualLeadForm), currentUser);
      });
    }

    document.querySelectorAll("[data-toggle-create]").forEach((button) => {
      button.addEventListener("click", () => {
        toggleLeadCreate(button.dataset.toggleCreate === "open");
      });
    });

    const interactionForm = document.getElementById("interaction-form");
    if (interactionForm) {
      const currentUser = getCurrentUser();
      interactionForm.addEventListener("submit", (event) => {
        event.preventDefault();
        updateLeadStatus(new FormData(interactionForm), currentUser);
      });
    }

    document.querySelectorAll("[data-toggle-interaction]").forEach((button) => {
      button.addEventListener("click", () => {
        toggleInteractionForm(button.dataset.toggleInteraction === "open");
      });
    });

    const formBuilder = document.getElementById("lead-form-builder");
    if (formBuilder) {
      const currentUser = getCurrentUser();
      formBuilder.addEventListener("submit", (event) => {
        event.preventDefault();
        createForm(new FormData(formBuilder), currentUser);
      });
    }

    const addQuestionBtn = document.getElementById("add-question-btn");
    if (addQuestionBtn) {
      addQuestionBtn.addEventListener("click", () => {
        addQuestionBuilderItem();
      });
    }

    document.querySelectorAll("[data-remove-question]").forEach((button) => {
      button.addEventListener("click", () => {
        removeQuestionBuilderItem(button);
      });
    });

    const publicLeadForm = document.getElementById("public-lead-form");
    if (publicLeadForm) {
      publicLeadForm.addEventListener("submit", (event) => {
        event.preventDefault();
        submitPublicForm(publicLeadForm.dataset.formId, new FormData(publicLeadForm));
      });
    }

    const backupRefreshBtn = document.getElementById("backup-refresh-btn");
    if (backupRefreshBtn) {
      backupRefreshBtn.addEventListener("click", () => {
        loadBackupStatus(true);
      });
    }

    const backupSendBtn = document.getElementById("backup-send-btn");
    if (backupSendBtn) {
      backupSendBtn.addEventListener("click", () => {
        sendBackupNow();
      });
    }

    const backupDownloadBtn = document.getElementById("backup-download-btn");
    if (backupDownloadBtn) {
      backupDownloadBtn.addEventListener("click", downloadBackup);
    }

    const backupImportBtn = document.getElementById("backup-import-btn");
    const backupFileInput = document.getElementById("backup-file-input");
    if (backupImportBtn && backupFileInput) {
      backupImportBtn.addEventListener("click", () => {
        backupFileInput.click();
      });
      backupFileInput.addEventListener("change", () => {
        importBackupFile(backupFileInput.files[0]);
        backupFileInput.value = "";
      });
    }

    const backupRestoreBtn = document.getElementById("backup-restore-btn");
    if (backupRestoreBtn) {
      backupRestoreBtn.addEventListener("click", () => {
        restoreLatestBackup();
      });
    }
  }

  window.addEventListener("hashchange", () => {
    const publicRoute = getPublicRouteFromLocation();
    if (publicRoute) {
      const formId = publicRoute.split(":")[1];
      setState((prev) => ({
        ...prev,
        currentUserId: null,
        ui: {
          ...prev.ui,
          route: `public:${formId}`,
        },
      }));
    } else if (!state.currentUserId) {
      navigate("login");
    }
  });

  render();
})();
