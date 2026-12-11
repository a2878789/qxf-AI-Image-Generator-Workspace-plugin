const PRESETS = window.AI_PRESETS;
const BRIDGE = window.PS_BRIDGE;

const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;
const MODELS_TIMEOUT_MS = 20 * 1000;

const KEYS = {
  SETTINGS: "ai_studio_settings_clean_v1",
  SKILLS: "ai_studio_skills_v9",
  PROMPTS: "ai_studio_prompts_v9",
  MODELS: "ai_studio_models_cache_v1"
};

const state = {
  activeView: "chat",
  settings: {
    apiBaseUrl: "",
    apiKey: "",
    modelName: "",
    apiMode: "openai_images",
    imageSize: "auto",
    imageCount: 1,
    featherPx: 6,
    maxCaptureSize: 1536,
    autoInsertLayer: true,
    autoHideAnnotation: true,
    hdModelName: "",
    hdQuality: "high",
    hdSize: "match_ratio",
    enableHistorySave: true,
  },
  cachedModels: [],
  skills: [],
  prompts: {},
  skillFilterCat: "全部",
  skillSearchQuery: "",
  promptFilterCat: "商业摄影",
  promptSearchQuery: "",
  activeSkillId: null,
  refImages: [],
  sessions: {},
  currentDocKey: "__global__",
  jsonSyncTarget: null,
  abortController: null,
  isBusy: false,
  historyLoaded: false
};

const els = {
  docBadge: document.getElementById("docBadge"),
  sessionSelect: document.getElementById("sessionSelect"),
  btnClearChat: document.getElementById("btnClearChat"),
  navTabs: Array.from(document.querySelectorAll(".nav-tab")),
  navSkillCount: document.getElementById("navSkillCount"),
  navPromptCount: document.getElementById("navPromptCount"),
  views: {
    chat: document.getElementById("view-chat"),
    skills: document.getElementById("view-skills"),
    prompts: document.getElementById("view-prompts"),
    settings: document.getElementById("view-settings")
  },

  // Chat
  chatList: document.getElementById("chatList"),
  activeSkillBar: document.getElementById("activeSkillBar"),
  activeSkillName: document.getElementById("activeSkillName"),
  btnClearSkill: document.getElementById("btnClearSkill"),
  refTray: document.getElementById("refTray"),
  refTrayCount: document.getElementById("refTrayCount"),
  refTrayList: document.getElementById("refTrayList"),
  btnClearRefs: document.getElementById("btnClearRefs"),
  btnUploadRef: document.getElementById("btnUploadRef"),
  btnCaptureLayer: document.getElementById("btnCaptureLayer"),
  btnRedAnnot: document.getElementById("btnRedAnnot"),
  btnCaptureFull: document.getElementById("btnCaptureFull"),
  btnCaptureSelection: document.getElementById("btnCaptureSelection"),
  btnOneClickHd: document.getElementById("btnOneClickHd"),
  promptInput: document.getElementById("promptInput"),
  statusText: document.getElementById("statusText"),
  quickModelSelect: document.getElementById("quickModelSelect"),
  btnQuickRefreshModels: document.getElementById("btnQuickRefreshModels"),
  btnAbort: document.getElementById("btnAbort"),
  btnSend: document.getElementById("btnSend"),

  // Skills
  skillSearch: document.getElementById("skillSearch"),
  skillCatBar: document.getElementById("skillCatBar"),
  skillsCardList: document.getElementById("skillsCardList"),
  btnToggleAddSkill: document.getElementById("btnToggleAddSkill"),
  btnSyncJsonSkills: document.getElementById("btnSyncJsonSkills"),
  btnResetSkills: document.getElementById("btnResetSkills"),
  addSkillForm: document.getElementById("addSkillForm"),
  newSkillName: document.getElementById("newSkillName"),
  newSkillCategory: document.getElementById("newSkillCategory"),
  newSkillCapture: document.getElementById("newSkillCapture"),
  newSkillTemplate: document.getElementById("newSkillTemplate"),
  newSkillSystem: document.getElementById("newSkillSystem"),
  btnCancelAddSkill: document.getElementById("btnCancelAddSkill"),
  btnSaveNewSkill: document.getElementById("btnSaveNewSkill"),

  // Prompts
  promptSearch: document.getElementById("promptSearch"),
  promptCatBar: document.getElementById("promptCatBar"),
  promptCardList: document.getElementById("promptCardList"),
  promptToast: document.getElementById("promptToast"),
  btnToggleAddPrompt: document.getElementById("btnToggleAddPrompt"),
  btnSyncJsonPrompts: document.getElementById("btnSyncJsonPrompts"),
  btnResetPrompts: document.getElementById("btnResetPrompts"),
  addPromptForm: document.getElementById("addPromptForm"),
  newPromptLabel: document.getElementById("newPromptLabel"),
  newPromptCategory: document.getElementById("newPromptCategory"),
  newPromptText: document.getElementById("newPromptText"),
  btnCancelAddPrompt: document.getElementById("btnCancelAddPrompt"),
  btnSaveNewPrompt: document.getElementById("btnSaveNewPrompt"),

  // Settings
  apiBaseUrl: document.getElementById("apiBaseUrl"),
  apiKey: document.getElementById("apiKey"),
  modelName: document.getElementById("modelName"),
  modelSelect: document.getElementById("modelSelect"),
  apiMode: document.getElementById("apiMode"),
  imageCount: document.getElementById("imageCount"),
  featherPx: document.getElementById("featherPx"),
  maxCaptureSize: document.getElementById("maxCaptureSize"),
  autoInsertLayer: document.getElementById("autoInsertLayer"),
  autoHideAnnotation: document.getElementById("autoHideAnnotation"),
  hdModelName: document.getElementById("hdModelName"),
  hdModelSelect: document.getElementById("hdModelSelect"),
  hdQuality: document.getElementById("hdQuality"),
  hdSize: document.getElementById("hdSize"),
  btnFetchModels: document.getElementById("btnFetchModels"),
  btnSaveSettings: document.getElementById("btnSaveSettings"),
  enableHistorySave: document.getElementById("enableHistorySave"),
  historyPathDisplay: document.getElementById("historyPathDisplay"),
  btnPickHistoryDir: document.getElementById("btnPickHistoryDir"),
  btnResetHistoryDir: document.getElementById("btnResetHistoryDir"),
  btnWipeHistory: document.getElementById("btnWipeHistory"),
  settingsHint: document.getElementById("settingsHint"),

  // JSON Modal
  jsonModal: document.getElementById("jsonModal"),
  jsonModalTitle: document.getElementById("jsonModalTitle"),
  jsonSyncTextarea: document.getElementById("jsonSyncTextarea"),
  jsonSyncHint: document.getElementById("jsonSyncHint"),
  btnCloseJsonModal: document.getElementById("btnCloseJsonModal"),
  btnImportJson: document.getElementById("btnImportJson")
};

// =========================
// 1. 视图导航与本地数据初始化
// =========================
function switchView(viewName) {
  state.activeView = viewName;
  els.navTabs.forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.view === viewName);
  });
  Object.entries(els.views).forEach(([name, el]) => {
    el.classList.toggle("hidden", name !== viewName);
  });
  if (viewName === "skills") renderSkillsView();
  if (viewName === "prompts") renderPromptsView();
}

function normalizeBaseUrl(rawUrl) {
  return (rawUrl || "").trim().replace(/\/+$/, "");
}

function safeSetItem(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    if (els.settingsHint) els.settingsHint.textContent = "本机存储写入失败（可能空间已满）：" + msg;
    console.warn("localStorage 写入失败:", key, err);
    return false;
  }
}

function loadAllData() {
  try {
    const raw = localStorage.getItem(KEYS.SETTINGS);
    const parsedSettings = raw ? JSON.parse(raw) : null;
    if (parsedSettings && typeof parsedSettings === "object" && !Array.isArray(parsedSettings)) {
      Object.assign(state.settings, parsedSettings);
    }
  } catch (err) {
    console.warn("读取配置失败:", err);
  }

  state.settings.apiBaseUrl = normalizeBaseUrl(state.settings.apiBaseUrl);
  els.apiBaseUrl.value = state.settings.apiBaseUrl || "";
  els.apiKey.value = state.settings.apiKey || "";
  els.modelName.value = state.settings.modelName || "";
  els.apiMode.value = state.settings.apiMode || "openai_images";
  if (window.QxfApi) {
    window.QxfApi.init({
      settings: state.settings,
      save: () => saveSettings(),
      onProviderChange: () => renderModelSelectors(),
      getCanvasDims: () => { try { const d = require("photoshop").app.activeDocument; return d ? { width: Number(d.width), height: Number(d.height) } : null; } catch (_) { return null; } },
    });
  }
  els.featherPx.value = String(state.settings.featherPx ?? 6);
  els.maxCaptureSize.value = String(state.settings.maxCaptureSize || 1536);
  els.autoInsertLayer.checked = state.settings.autoInsertLayer !== false;
  els.autoHideAnnotation.checked = state.settings.autoHideAnnotation !== false;
  els.hdModelName.value = state.settings.hdModelName || "";
  els.hdQuality.value = state.settings.hdQuality || "high";
  els.hdSize.value = state.settings.hdSize || "match_ratio";
  els.enableHistorySave.checked = state.settings.enableHistorySave !== false;

  try {
    const savedSkills = localStorage.getItem(KEYS.SKILLS);
    state.skills = savedSkills ? JSON.parse(savedSkills) : JSON.parse(JSON.stringify(PRESETS.DEFAULT_SKILLS));
  } catch (_) {
    state.skills = JSON.parse(JSON.stringify(PRESETS.DEFAULT_SKILLS));
  }
  // 存档可能是 null / 数组以外的东西，直接当数组用会在模块作用域抛错导致整个面板脚本停摆
  if (!Array.isArray(state.skills)) state.skills = JSON.parse(JSON.stringify(PRESETS.DEFAULT_SKILLS));
  state.skills = state.skills.filter((s) => s && typeof s === "object" && typeof s.id === "string");

  try {
    const savedPrompts = localStorage.getItem(KEYS.PROMPTS);
    state.prompts = savedPrompts ? JSON.parse(savedPrompts) : JSON.parse(JSON.stringify(PRESETS.DEFAULT_PROMPTS));
  } catch (_) {
    state.prompts = JSON.parse(JSON.stringify(PRESETS.DEFAULT_PROMPTS));
  }
  if (!state.prompts || typeof state.prompts !== "object" || Array.isArray(state.prompts)) {
    state.prompts = JSON.parse(JSON.stringify(PRESETS.DEFAULT_PROMPTS));
  }
  Object.keys(state.prompts).forEach((cat) => {
    if (!Array.isArray(state.prompts[cat])) state.prompts[cat] = [];
  });
  if (!state.prompts["我的收藏"]) state.prompts["我的收藏"] = [];

  try {
    const savedModels = localStorage.getItem(KEYS.MODELS);
    if (savedModels) {
      const parsed = JSON.parse(savedModels);
      // 新格式 { base, ids }：只在 Base URL 一致时沿用；旧格式（纯数组）视为未知来源，保留以兼容
      if (Array.isArray(parsed)) {
        state.cachedModels = parsed.filter((x) => typeof x === "string");
      } else if (parsed && Array.isArray(parsed.ids) && parsed.base === state.settings.apiBaseUrl) {
        state.cachedModels = parsed.ids.filter((x) => typeof x === "string");
      }
    }
  } catch (_) {}

  renderModelSelectors();
  updateNavCounts();

  // 若尚未填写 API Key，首次打开引导到设置页；若已有 Base URL 但没拉过模型，自动静默拉取
  if (!QxfApi.isConfigured()) {
    switchView("settings");
  } else if (QxfApi.provider() === "custom" && state.settings.apiBaseUrl && state.cachedModels.length === 0) {
    fetchAvailableModels(true);
  }
}

function renderModelSelectors() {
  els.imageCount.disabled = QxfApi.singleImage();
  els.imageCount.value = String(els.imageCount.disabled ? 1 : state.settings.imageCount || 1);
  els.imageCount.title = els.imageCount.disabled ? "当前模型每次生成 1 张" : "";
  updateRefTrayUI();
  // 预设平台：模型清单内置（带参数规格），不走拉取
  if (window.QxfApi && QxfApi.provider() === "Preset") {
    QxfApi.renderPresetModelSelects(els.quickModelSelect, els.hdModelSelect);
    els.modelSelect.classList.add("hidden");
    return;
  }
  if (!(state.cachedModels || []).length) {
    els.modelSelect.classList.add("hidden");
    els.hdModelSelect.classList.add("hidden");
  }
  const ids = state.cachedModels || [];
  const current = state.settings.modelName || els.modelName.value.trim();

  // 1) 底部发送按钮旁的快捷模型选择框
  els.quickModelSelect.innerHTML = "";
  if (ids.length === 0) {
    const opt = document.createElement("option");
    opt.value = current || "";
    opt.textContent = current ? current : "点 ↻ 拉取 API 模型";
    els.quickModelSelect.appendChild(opt);
  } else {
    if (current && !ids.includes(current)) {
      const curOpt = document.createElement("option");
      curOpt.value = current;
      curOpt.textContent = current;
      els.quickModelSelect.appendChild(curOpt);
    }
    ids.forEach((id) => {
      const opt = document.createElement("option");
      opt.value = id;
      opt.textContent = id;
      els.quickModelSelect.appendChild(opt);
    });
    if (current) {
      els.quickModelSelect.value = current;
    } else {
      els.quickModelSelect.value = ids[0];
      state.settings.modelName = ids[0];
      els.modelName.value = ids[0];
    }
  }

  // 2) 设置页主模型与高清模型下拉框
  if (ids.length > 0) {
    els.modelSelect.innerHTML = "";
    els.hdModelSelect.innerHTML = '<option value="">（沿用上方当前模型）</option>';
    ids.forEach((id) => {
      const opt = document.createElement("option");
      opt.value = id;
      opt.textContent = id;
      els.modelSelect.appendChild(opt);

      const hdOpt = document.createElement("option");
      hdOpt.value = id;
      hdOpt.textContent = id;
      els.hdModelSelect.appendChild(hdOpt);
    });
    els.modelSelect.classList.remove("hidden");
    els.hdModelSelect.classList.remove("hidden");
    if (current && ids.includes(current)) els.modelSelect.value = current;
    if (els.hdModelName.value && ids.includes(els.hdModelName.value)) {
      els.hdModelSelect.value = els.hdModelName.value;
    }
  }
}

function updateNavCounts() {
  els.navSkillCount.textContent = String(state.skills.length);
  const totalPrompts = Object.values(state.prompts).reduce((acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0), 0);
  els.navPromptCount.textContent = String(totalPrompts);
}

function saveSettings() {
  if (window.QxfApi) QxfApi.collect();
  state.settings.apiBaseUrl = normalizeBaseUrl(els.apiBaseUrl.value);
  els.apiBaseUrl.value = state.settings.apiBaseUrl;
  state.settings.apiKey = els.apiKey.value.trim();
  state.settings.modelName = els.modelName.value.trim();
  state.settings.apiMode = els.apiMode.value;
  if (!els.imageCount.disabled) {
    state.settings.imageCount = Math.max(1, Math.min(4, Number(els.imageCount.value) || 1));
  }
  state.settings.featherPx = Math.max(0, Math.min(60, Number(els.featherPx.value) || 0));
  state.settings.maxCaptureSize = Math.max(256, Math.min(4096, Number(els.maxCaptureSize.value) || 1536));
  els.maxCaptureSize.value = String(state.settings.maxCaptureSize);
  state.settings.autoInsertLayer = els.autoInsertLayer.checked;
  state.settings.autoHideAnnotation = els.autoHideAnnotation.checked;
  state.settings.hdModelName = els.hdModelName.value.trim();
  state.settings.hdQuality = els.hdQuality.value || "high";
  state.settings.hdSize = els.hdSize.value || "match_ratio";
  state.settings.enableHistorySave = els.enableHistorySave.checked;

  if (safeSetItem(KEYS.SETTINGS, JSON.stringify(state.settings))) {
    els.settingsHint.textContent = "配置已保存";
    setTimeout(() => {
      els.settingsHint.textContent = "配置仅保存在本机";
    }, 1500);
  }
}

function saveSkills() {
  safeSetItem(KEYS.SKILLS, JSON.stringify(state.skills));
  updateNavCounts();
}

function savePrompts() {
  safeSetItem(KEYS.PROMPTS, JSON.stringify(state.prompts));
  updateNavCounts();
}

// =========================
// 1.5 本地磁盘聊天与生图记录持久化
// =========================
async function refreshHistoryDirDisplay() {
  try {
    const info = await BRIDGE.getHistoryRootFolder();
    els.historyPathDisplay.textContent = info.pathLabel;
  } catch (err) {
    els.historyPathDisplay.textContent = "无法读取保存目录: " + err.message;
  }
}

function renderSessionSelector() {
  const keys = Object.keys(state.sessions);
  els.sessionSelect.innerHTML = "";
  if (keys.length === 0) {
    const opt = document.createElement("option");
    opt.value = state.currentDocKey;
    opt.textContent = "当前会话";
    els.sessionSelect.appendChild(opt);
    return;
  }
  keys.forEach((k) => {
    const s = state.sessions[k];
    const opt = document.createElement("option");
    opt.value = k;
    const count = (s.history || []).length;
    const label = (s.title || k.replace(/^doc_/, "") || "默认会话");
    opt.textContent = `${label} (${count})`;
    els.sessionSelect.appendChild(opt);
  });
  if (keys.includes(state.currentDocKey)) {
    els.sessionSelect.value = state.currentDocKey;
  }
}

let persistChain = Promise.resolve();

function persistAllSessionsToDisk() {
  // 并发触发会互相覆盖，统一排队执行
  persistChain = persistChain
    .then(() => doPersistAllSessions())
    .catch((err) => {
      console.warn("保存本地历史记录失败:", err);
      setStatus("保存本地历史记录失败：" + (err && err.message ? err.message : err));
    });
  return persistChain;
}

async function doPersistAllSessions() {
  if (!state.settings.enableHistorySave) return;
  // 历史尚未成功载入磁盘内容时绝不写盘，否则会用内存里的空表覆盖掉已有记录
  if (!state.historyLoaded) return;
  const serialized = {};
  for (const [docKey, sess] of Object.entries(state.sessions)) {
    const savedMsgs = [];
    for (const msg of (sess.history || []).slice(-60)) {
      // 将尚无本地路径的图片写入 images/ 子目录，避免重复写入
      if (!Array.isArray(msg.imageFiles)) {
        const urls = Array.isArray(msg.images) && msg.images.length > 0 ? msg.images : msg.imageDataUrl ? [msg.imageDataUrl] : [];
        const saved = [];
        for (const u of urls) {
          if (u && u.startsWith("data:")) {
            const rel = await BRIDGE.saveImageToHistoryDir(u, msg.role === "user" ? "ref" : "gen");
            if (rel) saved.push(rel);
          }
        }
        // 全部成功后才赋值；有失败则保持未赋值，下次再试，避免写进残缺列表后再也不重试
        if (saved.length > 0 || urls.length === 0) msg.imageFiles = saved;
      }
      savedMsgs.push({
        role: msg.role,
        text: msg.text || "",
        isError: Boolean(msg.isError),
        metaText: msg.metaText || "",
        timestamp: msg.timestamp || Date.now(),
        imageFiles: msg.imageFiles || [],
        insertOptions: msg.insertOptions || null,
        rawPrompt: msg.replayPayload ? msg.replayPayload.rawPrompt : ""
      });
    }
    serialized[docKey] = {
      title: sess.title || docKey.replace(/^doc_/, ""),
      lastResponseId: sess.lastResponseId || null,
      updatedAt: sess.updatedAt || Date.now(),
      history: savedMsgs
    };
  }
  await BRIDGE.writeHistoryIndex({
    version: 1,
    updatedAt: Date.now(),
    sessions: serialized
  });
  renderSessionSelector();
}

async function loadAllSessionsFromDisk() {
  await refreshHistoryDirDisplay();
  // 目录可能刚被切换：先视为「未载入」，成功读取后才允许写盘
  state.historyLoaded = false;
  try {
    const data = await BRIDGE.readHistoryIndex();
    if (!data || !data.sessions || typeof data.sessions !== "object") {
      // 磁盘上还没有历史，此后的自动保存是安全的
      state.historyLoaded = true;
      renderSessionSelector();
      return;
    }

    const restored = {};
    for (const [docKey, sess] of Object.entries(data.sessions)) {
      if (!sess || typeof sess !== "object") continue;
      const msgs = [];
      for (const m of Array.isArray(sess.history) ? sess.history : []) {
        if (!m || typeof m !== "object") continue;
        const urls = [];
        for (const rel of Array.isArray(m.imageFiles) ? m.imageFiles : []) {
          let dataUrl = null;
          try {
            dataUrl = await BRIDGE.loadImageFromHistoryDir(rel);
          } catch (_) {}
          if (dataUrl) urls.push(dataUrl);
        }
        msgs.push({
          role: m.role,
          text: m.text || "",
          isError: Boolean(m.isError),
          metaText: m.metaText || "",
          timestamp: m.timestamp || Date.now(),
          images: urls,
          imageDataUrl: urls[0] || null,
          imageFiles: m.imageFiles || [],
          insertOptions: m.insertOptions || null,
          replayPayload: m.role === "user" ? { rawPrompt: m.rawPrompt || m.text || "", attachments: rebuildAttachmentsFromUrls(urls), skillSnapshot: null } : null
        });
      }
      restored[docKey] = {
        title: sess.title || docKey.replace(/^doc_/, ""),
        lastResponseId: sess.lastResponseId || null,
        updatedAt: sess.updatedAt || Date.now(),
        history: msgs
      };
    }

    state.sessions = restored;
    const activeInfo = BRIDGE.getActiveDocInfo();
    let key = activeInfo.key;
    if (!state.sessions[key]) {
      // 如果当前没有对应文档的记录，但磁盘已有历史会话，默认展示最近一次的记录方便回顾
      const sortedKeys = Object.keys(state.sessions).sort(
        (a, b) => (state.sessions[b].updatedAt || 0) - (state.sessions[a].updatedAt || 0)
      );
      if (sortedKeys.length > 0 && activeInfo.key === "__global__") {
        key = sortedKeys[0];
      } else {
        state.sessions[key] = { title: activeInfo.title, history: [], lastResponseId: null, updatedAt: Date.now() };
      }
    }
    state.historyLoaded = true;
    showSession(key);
  } catch (err) {
    // 读取失败（含 history.json 损坏）时保持 historyLoaded=false，
    // 由 doPersistAllSessions 拦住自动保存，避免覆盖磁盘上的原始记录
    console.warn("加载本地历史记录失败:", err);
    setStatus("历史记录读取失败，已暂停自动保存：" + (err && err.message ? err.message : err));
  }
}


function showSession(key) {
  if (key !== state.currentDocKey) disarmClearChat();
  state.currentDocKey = key;
  const title = state.sessions[key].title || key;
  els.docBadge.textContent = title;
  els.docBadge.title = `${title} · 点击同步当前文档`;
  renderSessionSelector();
  renderCurrentSessionChat();
}

let lastActiveDocKey = null;

function syncActiveDocument(force = false) {
  if (state.isBusy) return;
  let info;
  try {
    info = BRIDGE.getActiveDocInfo();
  } catch (_) {
    // 刚启动或切换文档时，Photoshop 的 DOM 可能尚未就绪；下一次轮询会重试。
    return;
  }
  if (!force && info.key === lastActiveDocKey) return;
  lastActiveDocKey = info.key;
  const hasSession = Boolean(state.sessions[info.key]);
  if (!hasSession) {
    state.sessions[info.key] = { title: info.title, history: [], lastResponseId: null, updatedAt: Date.now() };
  }
  if (!hasSession || state.currentDocKey !== info.key || els.docBadge.textContent !== info.title) {
    state.sessions[info.key].title = info.title;
    showSession(info.key);
  }
  return true;
}

function getCurrentSession() {
  const key = state.currentDocKey;
  if (!state.sessions[key]) {
    const title = key === "__global__" ? "未打开文档" : key.replace(/^doc_/, "");
    state.sessions[key] = { title, history: [], lastResponseId: null, updatedAt: Date.now() };
  }
  const session = state.sessions[key];
  session.updatedAt = Date.now();
  return session;
}

function updateBusyUi() {
  const busy = Boolean(state.isBusy);
  els.btnSend.disabled = busy;
  els.btnUploadRef.disabled = busy;
  els.btnCaptureLayer.disabled = busy;
  els.btnCaptureFull.disabled = busy;
  els.btnCaptureSelection.disabled = busy;
  els.btnRedAnnot.disabled = busy;
  els.btnOneClickHd.disabled = busy;
  if (els.sessionSelect) els.sessionSelect.disabled = busy;
  if (els.btnClearChat) els.btnClearChat.disabled = busy;
  els.btnAbort.classList.toggle("hidden", !(busy && state.abortController));
}

function setBusy(busy) {
  state.isBusy = Boolean(busy);
  updateBusyUi();
}

// 状态栏只负责显示文字；忙碌状态由 setBusy 独占管理，
// 否则生成过程中点复制/下载等操作会把发送按钮解锁，导致可以并发发起第二次生成。
function setStatus(text, busy = false) {
  const shown = text === undefined || text === null ? "" : String(text);
  els.statusText.textContent = shown;
  els.statusText.title = shown;
  if (busy === true && !state.isBusy) setBusy(true);
}

// 独占执行：抓图/置入等会操作 Photoshop 文档的动作不能并发。
// 返回 false 表示当前已有任务在运行。
async function runExclusive(fn) {
  if (state.isBusy) return false;
  setBusy(true);
  try {
    await fn();
  } finally {
    setBusy(false);
  }
  return true;
}

// =========================
// 2. 技能库独立标签页（30+ 技能）
// =========================
function getActiveSkill() {
  return state.skills.find((s) => s.id === state.activeSkillId) || null;
}

function updateActiveSkillBar() {
  const skill = getActiveSkill();
  if (!skill) {
    els.activeSkillBar.classList.add("hidden");
    return;
  }
  els.activeSkillName.textContent = `已启用技能：${skill.name}`;
  els.activeSkillBar.classList.remove("hidden");
}

function renderSkillsView() {
  const categories = ["全部", ...new Set([...PRESETS.SKILL_CATEGORIES.slice(1), ...state.skills.map((s) => s.category || "其他")])];
  els.skillCatBar.innerHTML = "";
  categories.forEach((cat) => {
    const count = cat === "全部" ? state.skills.length : state.skills.filter((s) => s.category === cat).length;
    if (cat !== "全部" && count === 0) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `pill-btn ${cat === state.skillFilterCat ? "active" : ""}`;
    btn.textContent = `${cat} (${count})`;
    btn.addEventListener("click", () => {
      state.skillFilterCat = cat;
      renderSkillsView();
    });
    els.skillCatBar.appendChild(btn);
  });

  const q = state.skillSearchQuery.trim().toLowerCase();
  const filtered = state.skills.filter((s) => {
    const matchCat = state.skillFilterCat === "全部" || s.category === state.skillFilterCat;
    const matchQ =
      !q ||
      (s.name || "").toLowerCase().includes(q) ||
      (s.desc || "").toLowerCase().includes(q) ||
      (s.systemPrompt || "").toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  els.skillsCardList.innerHTML = "";
  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "hint-center";
    empty.style.marginTop = "20px";
    empty.textContent = "没有匹配的技能，试试更换关键词或点击「+ 新建」。";
    els.skillsCardList.appendChild(empty);
    return;
  }

  filtered.forEach((skill) => {
    const card = document.createElement("div");
    const isActive = skill.id === state.activeSkillId;
    card.className = `lib-card ${isActive ? "is-active" : ""}`;

    const top = document.createElement("div");
    top.className = "lib-card-top";
    const title = document.createElement("div");
    title.className = "lib-card-title";
    title.textContent = skill.name;
    const tag = document.createElement("span");
    tag.className = "lib-tag";
    const modeLabel = skill.captureMode === "selection" ? "抓选区" : skill.captureMode === "full" ? "抓画布" : "纯生图";
    tag.textContent = `${skill.category || "通用"} · ${modeLabel}`;
    top.appendChild(title);
    top.appendChild(tag);

    const desc = document.createElement("div");
    desc.className = "lib-card-desc";
    desc.textContent = skill.desc || skill.systemPrompt;

    const actions = document.createElement("div");
    actions.className = "lib-card-actions";

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-mini";
    delBtn.textContent = "删除";
    delBtn.addEventListener("click", () => {
      state.skills = state.skills.filter((s) => s.id !== skill.id);
      if (window.__qxfPresetSync) window.__qxfPresetSync.markSkillDismissed(skill.id);
      if (state.activeSkillId === skill.id) {
        state.activeSkillId = null;
        updateActiveSkillBar();
      }
      saveSkills();
      renderSkillsView();
    });

    const useBtn = document.createElement("button");
    useBtn.type = "button";
    useBtn.className = isActive ? "btn-mini" : "btn-mini-primary";
    useBtn.textContent = isActive ? "取消启用" : "使用此技能";
    useBtn.addEventListener("click", () => activateSkill(skill.id));

    actions.appendChild(delBtn);
    actions.appendChild(useBtn);

    card.appendChild(top);
    card.appendChild(desc);
    card.appendChild(actions);
    els.skillsCardList.appendChild(card);
  });
}

async function activateSkill(skillId) {
  if (state.activeSkillId === skillId) {
    state.activeSkillId = null;
    updateActiveSkillBar();
    renderSkillsView();
    return;
  }

  const skill = state.skills.find((s) => s.id === skillId);
  if (!skill) return;

  state.activeSkillId = skillId;
  updateActiveSkillBar();
  switchView("chat");

  if (!els.promptInput.value.trim() && skill.userTemplate) {
    els.promptInput.value = skill.userTemplate;
  }

  if (skill.captureMode === "full" || skill.captureMode === "selection") {
    try {
      setStatus(`正在按技能抓取${skill.captureMode === "selection" ? "选区" : "画布"}...`);
      const cap = await BRIDGE.capturePhotoshopCanvas(
        skill.captureMode === "selection",
        state.settings.maxCaptureSize
      );
      addRefImages([cap]);
      setStatus(`已启用「${skill.name}」`, false);
    } catch (err) {
      setStatus(`已启用「${skill.name}」（请稍后手动抓图）`, false);
    }
  } else {
    setStatus(`已启用「${skill.name}」`, false);
  }
}

// =========================
// 3. 提示词库独立标签页（36+ 词条）
// =========================
function showPromptToast(msg) {
  els.promptToast.textContent = msg;
  els.promptToast.classList.remove("hidden");
  clearTimeout(showPromptToast._timer);
  showPromptToast._timer = setTimeout(() => {
    els.promptToast.classList.add("hidden");
  }, 1800);
}

function renderPromptsView() {
  const categories = Object.keys(state.prompts);
  if (!categories.includes(state.promptFilterCat)) {
    state.promptFilterCat = categories[0] || "我的收藏";
  }

  els.promptCatBar.innerHTML = "";
  categories.forEach((cat) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `pill-btn ${cat === state.promptFilterCat ? "active" : ""}`;
    btn.textContent = `${cat} (${(state.prompts[cat] || []).length})`;
    btn.addEventListener("click", () => {
      state.promptFilterCat = cat;
      renderPromptsView();
    });
    els.promptCatBar.appendChild(btn);
  });

  const q = state.promptSearchQuery.trim().toLowerCase();
  let items = [];
  if (q) {
    Object.entries(state.prompts).forEach(([cat, list]) => {
      (list || []).forEach((item) => {
        if ((item.label || "").toLowerCase().includes(q) || (item.text || "").toLowerCase().includes(q)) {
          items.push({ ...item, _cat: cat });
        }
      });
    });
  } else {
    items = (state.prompts[state.promptFilterCat] || []).map((item) => ({ ...item, _cat: state.promptFilterCat }));
  }

  els.promptCardList.innerHTML = "";
  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "hint-center";
    empty.style.marginTop = "20px";
    empty.textContent = "该分类暂无词条，可点击「+ 新建」或在对话卡片中点击「收藏提示词」。";
    els.promptCardList.appendChild(empty);
    return;
  }

  items.forEach((item) => {
    const card = document.createElement("div");
    card.className = "lib-card";

    const top = document.createElement("div");
    top.className = "lib-card-top";
    const title = document.createElement("div");
    title.className = "lib-card-title";
    title.textContent = item.label;
    const tag = document.createElement("span");
    tag.className = "lib-tag";
    tag.textContent = item._cat;
    top.appendChild(title);
    top.appendChild(tag);

    const desc = document.createElement("div");
    desc.className = "lib-card-desc";
    desc.textContent = item.text;

    const actions = document.createElement("div");
    actions.className = "lib-card-actions";

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-mini";
    delBtn.textContent = "删除";
    delBtn.addEventListener("click", () => {
      state.prompts[item._cat] = (state.prompts[item._cat] || []).filter((p) => p.id !== item.id);
      if (window.__qxfPresetSync) window.__qxfPresetSync.markPromptDismissed(item.id);
      savePrompts();
      renderPromptsView();
    });

    const appendBtn = document.createElement("button");
    appendBtn.type = "button";
    appendBtn.className = "btn-mini";
    appendBtn.textContent = "+ 追加";
    appendBtn.addEventListener("click", () => {
      const cur = els.promptInput.value.trim();
      els.promptInput.value = cur ? `${cur}，${item.text}` : item.text;
      showPromptToast(`已追加「${item.label}」到输入框`);
    });

    const useGoBtn = document.createElement("button");
    useGoBtn.type = "button";
    useGoBtn.className = "btn-mini-primary";
    useGoBtn.textContent = "追加并去对话";
    useGoBtn.addEventListener("click", () => {
      const cur = els.promptInput.value.trim();
      els.promptInput.value = cur ? `${cur}，${item.text}` : item.text;
      switchView("chat");
    });

    actions.appendChild(delBtn);
    actions.appendChild(appendBtn);
    actions.appendChild(useGoBtn);

    card.appendChild(top);
    card.appendChild(desc);
    card.appendChild(actions);
    els.promptCardList.appendChild(card);
  });
}

function savePromptToFavorites(promptText) {
  const clean = (promptText || "").trim();
  if (!clean) return;
  if (!state.prompts["我的收藏"]) state.prompts["我的收藏"] = [];
  const label = clean.length > 12 ? `${clean.slice(0, 12)}...` : clean;
  state.prompts["我的收藏"].unshift({ id: `fav_${Date.now()}`, label, text: clean });
  savePrompts();
  setStatus("已收藏到「提示词 → 我的收藏」", false);
}

// =========================
// 4. 对话渲染与交互
// =========================
const MAX_REF_IMAGES = 6;
// base64 字符数上限，约等于 24MB 原图；过大的图片会拖死面板且多半被网关拒绝
const MAX_REF_DATAURL_CHARS = 24 * 1024 * 1024;

// 按文件头判断真实图片类型：CDN 常返回 application/octet-stream，直接信任 content-type 会得到无法渲染的 data URL
function sniffImageMimeFromBase64(base64) {
  const head = String(base64 || "").slice(0, 16);
  if (head.startsWith("/9j/")) return "image/jpeg";
  if (head.startsWith("iVBORw0KGgo")) return "image/png";
  if (head.startsWith("UklGR")) return "image/webp";
  if (head.startsWith("R0lGOD")) return "image/gif";
  return "";
}

// 直接从 PNG / JPEG 文件头读取真实宽高；历史图与高清入口过去写死 1024×1024，导致「按比例高清」永远算错
function readImageSize(dataUrl) {
  try {
    const b64 = String(dataUrl || "").includes(",") ? String(dataUrl).split(",")[1] : String(dataUrl || "");
    const mime = sniffImageMimeFromBase64(b64);
    if (mime === "image/png") {
      const bin = atob(b64.slice(0, 48));
      if (bin.length >= 24) {
        const u32 = (o) => ((bin.charCodeAt(o) << 24) | (bin.charCodeAt(o + 1) << 16) | (bin.charCodeAt(o + 2) << 8) | bin.charCodeAt(o + 3)) >>> 0;
        return { width: u32(16), height: u32(20) };
      }
    } else if (mime === "image/jpeg") {
      const bin = atob(b64.length > 400000 ? b64.slice(0, 400000 - (400000 % 4)) : b64);
      let i = 2;
      while (i + 9 < bin.length) {
        if (bin.charCodeAt(i) !== 0xff) {
          i += 1;
          continue;
        }
        const marker = bin.charCodeAt(i + 1);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return {
            height: (bin.charCodeAt(i + 5) << 8) | bin.charCodeAt(i + 6),
            width: (bin.charCodeAt(i + 7) << 8) | bin.charCodeAt(i + 8)
          };
        }
        i += 2 + ((bin.charCodeAt(i + 2) << 8) | bin.charCodeAt(i + 3));
      }
    }
  } catch (_) {}
  return { width: 0, height: 0 };
}

function addRefImages(items) {
  if (!Array.isArray(items) || items.length === 0) return;
  const refLimit = QxfApi.referenceLimit(MAX_REF_IMAGES);
  for (const item of items) {
    if (state.refImages.length >= refLimit) {
      setStatus(`最多支持同时添加 ${refLimit} 张参考图`, false);
      break;
    }
    if (!item || typeof item.dataUrl !== "string" || !item.dataUrl.startsWith("data:image/")) {
      setStatus("已跳过 1 个无法识别的参考图", false);
      continue;
    }
    if (item.dataUrl.length > MAX_REF_DATAURL_CHARS) {
      setStatus(`已跳过过大的参考图（上限约 ${Math.round(MAX_REF_DATAURL_CHARS / 1024 / 1024)}MB）`, false);
      continue;
    }
    state.refImages.push(item);
  }
  updateRefTrayUI();
}

function updateRefTrayUI() {
  if (!state.refImages || state.refImages.length === 0) {
    els.refTray.classList.add("hidden");
    els.refTrayList.innerHTML = "";
    return;
  }
  const refLimit = QxfApi.referenceLimit(MAX_REF_IMAGES);
  const count = state.refImages.length;
  els.refTrayCount.textContent = count > refLimit
    ? `已添加 ${count} 张参考图，生成时使用前 ${refLimit} 张`
    : `已添加参考图 (${count}/${refLimit})`;
  els.refTrayList.innerHTML = "";

  state.refImages.forEach((img, idx) => {
    const item = document.createElement("div");
    item.className = "ref-item";

    const thumb = document.createElement("img");
    thumb.className = "ref-thumb";
    thumb.src = img.dataUrl;
    item.appendChild(thumb);

    const meta = document.createElement("div");
    meta.className = "ref-meta";
    const lbl = document.createElement("div");
    lbl.className = "ref-label";
    lbl.textContent = img.modeLabel || `参考图 ${idx + 1}`;
    lbl.title = lbl.textContent;
    const sub = document.createElement("div");
    sub.className = "ref-sub";
    sub.textContent = img.width && img.height ? `${img.width}×${img.height}` : (img.ext || "img").toUpperCase();
    meta.appendChild(lbl);
    meta.appendChild(sub);
    item.appendChild(meta);

    const del = document.createElement("button");
    del.type = "button";
    del.className = "ref-del";
    del.textContent = "×";
    del.title = "移除该参考图";
    del.addEventListener("click", () => {
      state.refImages = state.refImages.filter((_, i) => i !== idx);
      updateRefTrayUI();
    });
    item.appendChild(del);

    els.refTrayList.appendChild(item);
  });

  els.refTray.classList.remove("hidden");
}

function renderCurrentSessionChat() {
  const session = state.sessions[state.currentDocKey] || { history: [] };
  els.chatList.innerHTML = "";
  if (!Array.isArray(session.history)) session.history = [];
  if (session.history.length === 0) {
    els.chatList.innerHTML =
      '<div class="empty-state"><div class="empty-title">开始创作或局部改图</div><div class="empty-desc">直接输入提示词生成，或到顶部「技能库」挑选 30 种预设工作流；局部修改可点下方「红笔标注」圈出区域后回传。</div></div>';
    return;
  }
  session.history.forEach((msg) => appendChatCard(msg, false));
}


async function copyTextToClipboard(text) {
  const clean = String(text || "");
  if (!clean) return false;
  try {
    if (navigator && navigator.clipboard && typeof navigator.clipboard.setContent === "function") {
      await navigator.clipboard.setContent({ "text/plain": clean });
      return true;
    }
  } catch (_) {}
  try {
    if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(clean);
      return true;
    }
  } catch (_) {}
  try {
    const ta = document.createElement("textarea");
    ta.value = clean;
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    ta.style.top = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return Boolean(ok);
  } catch (_) {
    return false;
  }
}

function rebuildAttachmentsFromUrls(urls, prefixLabel = "历史参考图") {
  if (!Array.isArray(urls) || urls.length === 0) return [];
  return urls.filter(Boolean).map((u, i) => {
    const isJpeg = u.startsWith("data:image/jpeg") || u.startsWith("data:image/jpg");
    const isWebp = u.startsWith("data:image/webp");
    const mimeType = isJpeg ? "image/jpeg" : isWebp ? "image/webp" : "image/png";
    const ext = isJpeg ? "jpg" : isWebp ? "webp" : "png";
    return {
      id: `hist_ref_${Date.now()}_${i}`,
      source: "history",
      base64: u.includes(",") ? u.split(",")[1] : u,
      dataUrl: u,
      mimeType,
      ext,
      fileName: `ref_${i + 1}.${ext}`,
      width: readImageSize(u).width,
      height: readImageSize(u).height,
      selectionBounds: null,
      shapeBounds: null,
      modeLabel: `${prefixLabel} ${i + 1}`
    };
  });
}

function loadMessageIntoComposer(replayPayload, fallbackText, fallbackUrls) {
  const promptText = (replayPayload && replayPayload.rawPrompt) || fallbackText || "";
  els.promptInput.value = promptText;

  let refs = replayPayload && Array.isArray(replayPayload.attachments) && replayPayload.attachments.length > 0
    ? replayPayload.attachments.map((r) => ({ ...r }))
    : rebuildAttachmentsFromUrls(fallbackUrls);

  if (refs.length > 0) {
    state.refImages = refs;
    updateRefTrayUI();
  }

  if (replayPayload && replayPayload.skillSnapshot && replayPayload.skillSnapshot.id) {
    const matched = state.skills.find((s) => s.id === replayPayload.skillSnapshot.id);
    if (matched) {
      state.activeSkillId = matched.id;
      updateActiveSkillBar();
    }
  }

  switchView("chat");
  try {
    els.promptInput.focus();
    if (typeof els.promptInput.setSelectionRange === "function") {
      const len = els.promptInput.value.length;
      els.promptInput.setSelectionRange(len, len);
    }
  } catch (_) {}

  const refNote = refs.length > 0 ? `与 ${refs.length} 张参考图` : "";
  setStatus(`已回填提示词${refNote}到输入框，微调后点「发送生成」即可`, false);
}

function appendChatCard(msg, scroll = true) {
  const empty = els.chatList.querySelector(".empty-state");
  if (empty) empty.remove();

  const { role, text, imageDataUrl, images, isError = false, metaText = "", replayPayload = null, insertOptions = null } = msg;

  const card = document.createElement("div");
  card.className = `msg ${isError ? "msg-error" : role === "user" ? "msg-user" : "msg-assistant"}`;

  const header = document.createElement("div");
  header.className = "msg-header";
  const roleEl = document.createElement("span");
  roleEl.className = "msg-role";
  roleEl.textContent = isError ? "错误详情" : role === "user" ? "你" : "AI 返回";
  header.appendChild(roleEl);
  if (metaText) {
    const metaEl = document.createElement("span");
    metaEl.className = "msg-meta";
    metaEl.textContent = metaText;
    header.appendChild(metaEl);
  }
  card.appendChild(header);

  if (text) {
    const textEl = document.createElement("div");
    textEl.className = "msg-text";
    textEl.style.whiteSpace = "pre-wrap";
    textEl.textContent = text;
    card.appendChild(textEl);
  }

  const imgList = Array.isArray(images) && images.length > 0 ? images : imageDataUrl ? [imageDataUrl] : [];
  if (imgList.length === 1) {
    const img = document.createElement("img");
    img.className = "msg-img";
    img.src = imgList[0];
    card.appendChild(img);

    if (role === "assistant") {
      const actions = document.createElement("div");
      actions.className = "msg-actions";
      actions.appendChild(createInsertButton(imgList[0], insertOptions, "插入新图层"));
      if (insertOptions && insertOptions.targetBounds) {
        actions.appendChild(
          createInsertButton(imgList[0], { ...insertOptions, featherPx: state.settings.featherPx }, "原位+羽化贴回")
        );
      }
      actions.appendChild(createHdButton(imgList[0], insertOptions, "一键高清"));
      actions.appendChild(createDownloadButton(imgList[0], "下载到本地"));
      card.appendChild(actions);
    }
  } else if (imgList.length > 1 && role === "user") {
    const strip = document.createElement("div");
    strip.className = "user-ref-strip";
    imgList.forEach((url) => {
      const img = document.createElement("img");
      img.className = "user-ref-thumb";
      img.src = url;
      strip.appendChild(img);
    });
    card.appendChild(strip);
  } else if (imgList.length > 1) {
    const grid = document.createElement("div");
    grid.className = "cand-grid";
    imgList.forEach((url, idx) => {
      const item = document.createElement("div");
      item.className = "cand-card";
      const img = document.createElement("img");
      img.className = "cand-img";
      img.src = url;
      item.appendChild(img);
      const candBtns = document.createElement("div");
      candBtns.className = "msg-actions";
      candBtns.style.marginTop = "2px";
      candBtns.appendChild(createInsertButton(url, insertOptions, `采用 ${idx + 1}`));
      candBtns.appendChild(createHdButton(url, insertOptions, "高清"));
      candBtns.appendChild(createDownloadButton(url, "下载"));
      item.appendChild(candBtns);
      grid.appendChild(item);
    });
    card.appendChild(grid);
  }

  if (role === "user" && !isError) {
    const actions = document.createElement("div");
    actions.className = "msg-actions";
    const copySource = (replayPayload && replayPayload.rawPrompt) || (text || "").replace(/^\[技能:[^\]]+\]\n?/, "").trim();

    if (copySource) {
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "btn-mini";
      copyBtn.textContent = "复制";
      copyBtn.addEventListener("click", async () => {
        const ok = await copyTextToClipboard(copySource);
        copyBtn.textContent = ok ? "已复制" : "复制失败";
        setStatus(ok ? "已复制提示词到剪贴板" : "复制失败，可直接拖选文字 Ctrl+C", false);
        setTimeout(() => { copyBtn.textContent = "复制"; }, 1400);
      });
      actions.appendChild(copyBtn);
    }

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn-mini-primary";
    editBtn.textContent = "编辑微调";
    editBtn.title = "将本条提示词与参考图回填到输入框进行微调";
    editBtn.addEventListener("click", () => {
      loadMessageIntoComposer(replayPayload, copySource, imgList);
    });
    actions.appendChild(editBtn);

    if (copySource) {
      const favBtn = document.createElement("button");
      favBtn.type = "button";
      favBtn.className = "btn-mini";
      favBtn.textContent = "收藏";
      favBtn.addEventListener("click", () => savePromptToFavorites(copySource));
      actions.appendChild(favBtn);
    }

    const regenBtn = document.createElement("button");
    regenBtn.type = "button";
    regenBtn.className = "btn-mini";
    regenBtn.textContent = "重绘";
    regenBtn.addEventListener("click", () => {
      if (!state.isBusy) {
        const atts = (replayPayload && replayPayload.attachments && replayPayload.attachments.length)
          ? replayPayload.attachments
          : rebuildAttachmentsFromUrls(imgList);
        executeGeneration(copySource, atts, replayPayload ? replayPayload.skillSnapshot : null);
      }
    });
    actions.appendChild(regenBtn);
    card.appendChild(actions);
  }

  els.chatList.appendChild(card);
  if (scroll) els.chatList.scrollTop = els.chatList.scrollHeight;
}

function createHdButton(dataUrl, insertOptions, label) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-mini-primary";
  btn.textContent = label;
  btn.addEventListener("click", async () => {
    if (state.isBusy) return;
    const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
    const isJpeg = dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg");
    const isWebp = dataUrl.startsWith("data:image/webp");
    const dim = readImageSize(dataUrl);
    const attachment = {
      base64,
      dataUrl,
      mimeType: isJpeg ? "image/jpeg" : isWebp ? "image/webp" : "image/png",
      ext: isJpeg ? "jpg" : isWebp ? "webp" : "png",
      width: dim.width,
      height: dim.height,
      selectionBounds: insertOptions ? insertOptions.targetBounds : null,
      canvasBounds: insertOptions ? insertOptions.fitBounds || null : null,
      modeLabel: "来自历史成图（一键高清）"
    };
    await triggerHdGeneration(attachment);
  });
  return btn;
}

function resolveHdSize(width, height) {
  const pref = state.settings.hdSize || "match_ratio";
  if (pref !== "match_ratio") return pref;
  if (!width || !height) return "auto";
  const ratio = width / height;
  if (ratio > 1.15) return "1536x1024";
  if (ratio < 0.87) return "1024x1536";
  return "1024x1024";
}

function createDownloadButton(dataUrl, label = "下载到本地") {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-mini";
  btn.textContent = label;
  btn.addEventListener("click", async () => {
    try {
      setStatus("请选择保存位置...", false);
      const savedPath = await BRIDGE.saveDataUrlToLocalDisk(dataUrl, "AI_Generated");
      if (savedPath) {
        setStatus(`已保存到: ${savedPath}`, false);
      } else {
        setStatus("已取消下载", false);
      }
    } catch (err) {
      setStatus("保存失败", false);
      appendChatCard({ role: "assistant", text: `保存图片到本地失败: ${err.message}`, isError: true });
    }
  });
  return btn;
}

function createInsertButton(dataUrl, insertOptions, label) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-mini";
  btn.textContent = label;
  btn.addEventListener("click", async () => {
    const started = await runExclusive(async () => {
      try {
        setStatus("正在置入图层...");
        const warnings = await BRIDGE.placeDataUrlIntoPhotoshop(dataUrl, insertOptions || {});
        setStatus(Array.isArray(warnings) && warnings.length > 0 ? `已置入新图层（${warnings.join("；")}）` : "已置入新图层");
      } catch (err) {
        setStatus("置入失败");
        appendChatCard({ role: "assistant", text: `置入图层失败: ${err.message}`, isError: true });
      }
    });
    if (!started) setStatus("正在处理上一个任务，请稍候");
  });
  return btn;
}

// =========================
// 5. OpenAI / Responses / Images API 引擎
// =========================
function encodeUtf8(str) {
  const text = String(str === undefined || str === null ? "" : str);
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text);
  // 兜底：unescape(encodeURIComponent()) 在遇到孤立代理项时会抛 URIError
  let utf8 = "";
  try {
    utf8 = unescape(encodeURIComponent(text));
  } catch (_) {
    utf8 = unescape(encodeURIComponent(text.replace(/[\uD800-\uDFFF]/g, "?")));
  }
  const out = new Uint8Array(utf8.length);
  for (let i = 0; i < utf8.length; i++) out[i] = utf8.charCodeAt(i);
  return out;
}

function buildMultipartFormData(fields, fileParts) {
  const boundary = "----PSUXPBoundary" + Date.now().toString(16);
  const chunks = [];
  for (const [key, val] of Object.entries(fields)) {
    if (val === undefined || val === null || val === "") continue;
    chunks.push(encodeUtf8(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${String(val)}\r\n`));
  }
  const parts = Array.isArray(fileParts) ? fileParts : fileParts ? [fileParts] : [];
  for (const filePart of parts) {
    if (!filePart || !filePart.bytes) continue;
    chunks.push(
      encodeUtf8(
        `--${boundary}\r\nContent-Disposition: form-data; name="${String(filePart.fieldName).replace(/["\r\n]/g, "_")}"; filename="${String(filePart.fileName || "file").replace(/["\\\r\n]/g, "_")}"\r\nContent-Type: ${filePart.mimeType || "application/octet-stream"}\r\n\r\n`
      )
    );
    chunks.push(filePart.bytes);
    chunks.push(encodeUtf8("\r\n"));
  }
  chunks.push(encodeUtf8(`--${boundary}--\r\n`));

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return { contentType: `multipart/form-data; boundary=${boundary}`, body: merged };
}

function buildEndpointAndBody(finalPrompt, attachedImages, session, overrides = null) {
  const conn = QxfApi.connection();
  const baseUrl = conn.baseUrl;
  const mode = conn.mode;
  const model = (overrides && overrides.model) || conn.model;
  const count = QxfApi.singleImage(model) ? 1 : (overrides && overrides.count) || state.settings.imageCount || 1;
  const refLimit = QxfApi.referenceLimit(MAX_REF_IMAGES, model);
  const imgs = (Array.isArray(attachedImages) ? attachedImages.filter(Boolean) : attachedImages ? [attachedImages] : [])
    .slice(0, refLimit);
  // 生图参数：预设平台按模型规格换算（比例 / 质量 / 分辨率 / 背景），自定义 API 用设置里的参数下拉
  const gp = QxfApi.imageParams({ model, isHd: Boolean(overrides && overrides.isHd), overrides, refs: imgs });

  if (mode === "gemini_native") {
    const geminiBase = (baseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
    const cleanModel = String(model || "gemini-2.5-flash-image").trim().replace(/^models\//, "");
    const parts = [];
    if (finalPrompt) parts.push({ text: finalPrompt });
    imgs.forEach((img) => {
      parts.push({
        inlineData: {
          mimeType: img.mimeType || "image/jpeg",
          data: img.base64
        }
      });
    });
    const generationConfig = { responseModalities: ["TEXT", "IMAGE"] };
    const imageConfig = {};
    if (gp.extra && gp.extra.aspect_ratio && gp.extra.aspect_ratio !== "auto") {
      imageConfig.aspectRatio = gp.extra.aspect_ratio;
    }
    if (gp.extra && gp.extra.resolution) {
      imageConfig.imageSize = gp.extra.resolution;
    }
    if (Object.keys(imageConfig).length > 0) generationConfig.imageConfig = imageConfig;
    const body = { contents: [{ role: "user", parts }], generationConfig };
    return { endpoint: `${geminiBase}/models/${encodeURIComponent(cleanModel)}:generateContent`, body, useGoogApiKey: true };
  }

  if (mode === "openai_responses") {
    const content = [];
    if (finalPrompt) content.push({ type: "input_text", text: finalPrompt });
    imgs.forEach((img) => content.push({ type: "input_image", image_url: img.dataUrl }));
    const imageTool = { type: "image_generation" };
    Object.assign(imageTool, gp.extra);
    const body = { model, input: [{ role: "user", content }], tools: [imageTool] };
    if (session.lastResponseId && !(overrides && overrides.isHd)) body.previous_response_id = session.lastResponseId;
    return { endpoint: `${baseUrl}/responses`, body };
  }

  if (mode === "openai_chat" || gp.editViaChat) {
    const priorHistory = gp.editViaChat ? [] : (session.history || []).filter((m) => !m.isError);
    // 最后一条是本次刚入列的当前用户消息，下面会单独发送，这里先剔除避免重复
    if (priorHistory.length > 0 && priorHistory[priorHistory.length - 1].role === "user") priorHistory.pop();
    const history = priorHistory.slice(-8);
    const messages = history.map((item, idx) => {
      // 历史里的助手图片大多被网关拒绝（assistant 不支持 image_url），
      // 历史图片 base64 还会让每轮请求体积翻倍，因此只在最近一条用户消息里带 1 张
      const isLatestUser = idx === history.length - 1 && item.role === "user";
      const allUrls = Array.isArray(item.images) && item.images.length ? item.images : item.imageDataUrl ? [item.imageDataUrl] : [];
      const urls = isLatestUser ? allUrls.slice(0, 1) : [];
      if (urls.length > 0) {
        return {
          role: item.role,
          content: [{ type: "text", text: item.text || "" }, ...urls.map((u) => ({ type: "image_url", image_url: { url: u } }))]
        };
      }
      return { role: item.role, content: item.text || "" };
    });
    const userContent = [{ type: "text", text: finalPrompt || "请根据参考图生成图片" }];
    imgs.forEach((img) => userContent.push({ type: "image_url", image_url: { url: img.dataUrl } }));
    messages.push({ role: "user", content: userContent });
    return { endpoint: `${baseUrl}/chat/completions`, body: Object.assign({ model, messages }, gp.extra) };
  }

  // OpenAI Images: 有参考图走 /images/edits (单图用 image，多图用 image[])，无图走 /images/generations
  if (imgs.length > 0) {
    const fields = { model, prompt: finalPrompt || "Generate an image based on the reference images" };
    if (count > 1) fields.n = String(count);
    Object.keys(gp.extra).forEach((k) => {
      fields[k] = String(gp.extra[k]);
    });

    const fieldName = imgs.length > 1 ? "image[]" : "image";
    const fileParts = imgs.map((img, i) => ({
      fieldName,
      fileName: img.fileName || `ref_${i + 1}.${img.ext || "jpg"}`,
      mimeType: img.mimeType || "image/jpeg",
      bytes: new Uint8Array(BRIDGE.base64ToArrayBuffer(img.base64))
    }));
    const multipart = buildMultipartFormData(fields, fileParts);
    return { endpoint: `${baseUrl}/images/edits`, rawBody: multipart.body, contentType: multipart.contentType };
  }

  const body = { model, prompt: finalPrompt };
  if (count > 1) body.n = count;
  if (conn.provider !== "Preset" && !/gpt-image/i.test(model || "")) body.response_format = "b64_json";
  Object.assign(body, gp.extra);
  return { endpoint: `${baseUrl}/images/generations`, body };
}

function extractResponsePayload(json, session) {
  const images = [];
  const textChunks = [];
  if (!json || typeof json !== "object") {
    return { images: [], isFallback: true, text: "接口返回了无法识别的内容" };
  }

  if (Array.isArray(json.candidates) && json.candidates.length > 0) {
    for (const cand of json.candidates) {
      const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
      for (const p of parts) {
        if (!p) continue;
        const inline = p.inlineData || p.inline_data;
        if (inline && inline.data) {
          const mime = inline.mimeType || inline.mime_type || "image/png";
          images.push({ base64: `data:${mime};base64,${inline.data}` });
        } else if (typeof p.text === "string" && p.text.trim()) {
          textChunks.push(p.text.trim());
        }
      }
    }
    return { images, text: textChunks.join("\n").trim() || (images.length ? `已生成 ${images.length} 张图片` : "Gemini 未返回图片") };
  }

  if (Array.isArray(json.output)) {
    if (json.id) session.lastResponseId = json.id;
    for (const item of json.output) {
      if (item.type === "image_generation_call" && item.result) images.push({ base64: item.result });
      else if (item.type === "message" && Array.isArray(item.content)) {
        for (const part of item.content) {
          if (part.type === "output_text" && part.text) textChunks.push(part.text);
          else if (part.type === "output_image" && part.image_url) {
            const u = typeof part.image_url === "string" ? part.image_url : part.image_url.url;
            images.push(u.startsWith("data:") ? { base64: u } : { url: u });
          }
        }
      }
    }
    return { images, text: textChunks.join("\n").trim() || (images.length ? `已生成 ${images.length} 张图片` : "模型未返回图片") };
  }

  if (Array.isArray(json.data) && json.data.length > 0) {
    for (const item of json.data) {
      if (!item) continue;
      if (item.b64_json) images.push({ base64: item.b64_json });
      else if (item.url) images.push({ url: item.url });
    }
    if (images.length === 0) {
      return {
        images: [],
        isFallback: true,
        text: `接口返回 data 但其中没有图片内容：\n${JSON.stringify(json).slice(0, 1000)}`
      };
    }
    return { images, text: images.length > 1 ? `已生成 ${images.length} 张候选图，点击采用` : "已生成图片" };
  }

  if (Array.isArray(json.choices) && json.choices[0] && json.choices[0].message) {
    const message = json.choices[0].message;
    const content = message.content;
    const chatImages = QxfApi.chatImages(message);
    if (chatImages.length) {
      return { images: chatImages, text: (typeof content === "string" && content.trim()) || "已生成图片" };
    }
    if (typeof content === "string") {
      const mdMatches = [...content.matchAll(/!\[[^\]]*\]\((https?:\/\/[^\s)]+|data:image\/[^\s)]+)\)/g)];
      for (const m of mdMatches) images.push(m[1].startsWith("data:") ? { base64: m[1] } : { url: m[1] });
      return { images, text: content.replace(/!\[[^\]]*\]\([^)]+\)/g, "").trim() || (images.length ? "已生成图片" : content) };
    }
    if (Array.isArray(content)) {
      for (const p of content) {
        if (p.type === "image_url" && p.image_url && p.image_url.url) {
          const u = p.image_url.url;
          images.push(u.startsWith("data:") ? { base64: u } : { url: u });
        } else if (p.type === "text" && p.text) textChunks.push(p.text);
      }
      return { images, text: textChunks.join("\n").trim() || "已生成图片" };
    }
  }

  const dump = JSON.stringify(json, null, 2) || String(json);
  return {
    images: [],
    isFallback: true,
    text: `接口返回了无法识别的内容（已截断显示）：\n${dump.slice(0, 2000)}`
  };
}

function parseJsonOrThrow(rawText, response) {
  const trimmed = String(rawText || "").trim();
  const status = response && response.status ? response.status : "?";
  if (!trimmed) throw new Error(`接口返回空响应 (HTTP ${status})`);
  let json;
  try {
    json = JSON.parse(trimmed);
  } catch (_) {
    throw new Error(`接口返回非 JSON (HTTP ${status})：${trimmed.slice(0, 200)}`);
  }
  if (json && json.error) {
    const e = json.error;
    const msg = typeof e === "string" ? e : e.message || JSON.stringify(e);
    throw new Error(`接口返回错误：${String(msg).slice(0, 300)}`);
  }
  return json;
}

async function resolveImageToDataUrl(item, signal) {
  if (!item) return null;
  if (item.base64) {
    const raw = String(item.base64);
    if (raw.startsWith("data:")) return raw;
    const mime = item.mime || sniffImageMimeFromBase64(raw) || "image/png";
    return `data:${mime};base64,${raw}`;
  }
  if (item.url) {
    const res = await fetch(item.url, signal ? { signal } : undefined);
    if (!res.ok) throw new Error(`下载生成图失败 (HTTP ${res.status})`);
    const base64 = BRIDGE.arrayBufferToBase64(await res.arrayBuffer());
    const mime = sniffImageMimeFromBase64(base64);
    if (!mime) throw new Error("下载到的内容不是有效图片（可能被网关拦截或返回了错误页）");
    return `data:${mime};base64,${base64}`;
  }
  return null;
}

async function fetchAvailableModels(silent = false) {
  if (window.QxfApi && QxfApi.provider() === "Preset") {
    renderModelSelectors();
    if (!silent) setStatus("预设平台的生图模型已内置，直接在下拉中选择即可", false);
    return;
  }
  const isGeminiMode = els.apiMode && els.apiMode.value === "gemini_native";
  const baseUrl = normalizeBaseUrl(els.apiBaseUrl.value) || state.settings.apiBaseUrl || (isGeminiMode ? "https://generativelanguage.googleapis.com/v1beta" : "");
  if (!baseUrl) {
    els.settingsHint.textContent = "请先填写 Base URL";
    if (!silent) setStatus("请先到「设置」填写 Base URL", false);
    return;
  }
  els.apiBaseUrl.value = baseUrl;
  const apiKey = els.apiKey.value.trim() || state.settings.apiKey;
  const modelsUrl = `${baseUrl}/models`;

  try {
    els.btnFetchModels.disabled = true;
    els.btnQuickRefreshModels.disabled = true;
    els.settingsHint.textContent = "正在拉取模型...";
    if (!silent) setStatus("正在从 API 拉取模型列表...", false);

    const headers = { Accept: "application/json" };
    if (apiKey) {
      if (isGeminiMode) headers["x-goog-api-key"] = apiKey;
      else headers.Authorization = `Bearer ${apiKey}`;
    }

    const modelsCtrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const modelsTimer = setTimeout(() => {
      if (modelsCtrl) modelsCtrl.abort();
    }, MODELS_TIMEOUT_MS);
    let res;
    let raw;
    try {
      res = await fetch(modelsUrl, { method: "GET", headers, signal: modelsCtrl ? modelsCtrl.signal : undefined });
      raw = await res.text();
    } finally {
      clearTimeout(modelsTimer);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${raw.slice(0, 180)}`);

    const json = JSON.parse(raw);
    const rawList = Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : [];
    const normalizedList = isGeminiMode
      ? rawList.map((m) => {
          if (typeof m === "string") return m.replace(/^models\//, "");
          if (m && typeof m === "object") return Object.assign({}, m, { id: String(m.id || m.name || "").replace(/^models\//, ""), name: String(m.name || m.id || "").replace(/^models\//, "") });
          return m;
        })
      : rawList;
    // 只保留生图模型（按网关返回的 mode / output_modalities 判断，没有这些信息时按名称判断）
    const picked = window.QxfApi
      ? QxfApi.filterImageModels(normalizedList)
      : { ids: normalizedList.map((m) => (typeof m === "string" ? m : m && (m.id || m.name))).filter((x) => typeof x === "string" && x).sort(), filtered: false, total: normalizedList.length };
    const ids = picked.ids;

    if (ids.length === 0) {
      els.settingsHint.textContent = "列表为空，请手填模型名";
      if (!silent) setStatus("API 未返回模型列表", false);
      return;
    }

    state.cachedModels = ids;
    safeSetItem(KEYS.MODELS, JSON.stringify({ base: baseUrl, ids }));

    if (!els.modelName.value.trim() || !ids.includes(els.modelName.value.trim())) {
      els.modelName.value = ids[0];
      state.settings.modelName = ids[0];
    }

    renderModelSelectors();
    saveSettings();
    els.settingsHint.textContent = picked.filtered ? `已拉取 ${ids.length} 个生图模型（已隐藏 ${picked.total - ids.length} 个对话 / 向量模型）` : `已拉取 ${ids.length} 个模型`;
    if (!silent) setStatus(`已更新 ${ids.length} 个可用模型`, false);
  } catch (err) {
    const msg = err && err.name === "AbortError" ? "请求超时" : err && err.message ? err.message : String(err);
    const modelsHint = window.QxfNet ? window.QxfNet.hint(err, els.apiBaseUrl.value) : "";
    els.settingsHint.textContent = modelsHint ? `拉取失败：${modelsHint}` : `拉取失败: ${msg}`;
    if (!silent) setStatus(`拉取模型失败: ${msg}`, false);
  } finally {
    els.btnFetchModels.disabled = false;
    els.btnQuickRefreshModels.disabled = false;
  }
}

async function triggerHdGeneration(attachment) {
  saveSettings();
  const hdModel = QxfApi.hdModel();
  const hdSize = resolveHdSize(attachment.width, attachment.height);
  const hdQuality = state.settings.hdQuality || "high";
  const hdPrompt =
    "高保真商业级超清精修输出：严格忠实保留原图的构图、主体外形、人物五官、文字内容与配色完全不变，不凭空新增或删减任何物体；全面提升画面清晰度、边缘锐度、微观材质肌理与自然光影过渡，消除压缩噪点、锯齿和模糊感，达到最高印刷与商业精修质量。";

  await executeGeneration(
    `[一键高清 · ${hdModel} · ${QxfApi.provider() === "Preset" ? "最高质量" : `quality=${hdQuality} · ${hdSize}`}] 忠实还原并输出最高质量高清图`,
    [attachment],
    {
      id: "hd_upscale",
      name: "一键高清输出",
      systemPrompt: hdPrompt,
      hideAnnotationAfter: true,
      featherMask: Boolean(attachment.selectionBounds)
    },
    {
      isHd: true,
      model: hdModel,
      size: hdSize,
      quality: hdQuality,
      count: 1
    }
  );
}

async function executeGeneration(rawPrompt, attachments, skillSnapshot, overrides = null) {
  if (state.isBusy) return;
  saveSettings();
  const session = getCurrentSession();
  const docKeyAtSend = state.currentDocKey;
  const model = (overrides && overrides.model) || QxfApi.currentModel();
  const refList = (Array.isArray(attachments) ? attachments.filter(Boolean) : attachments ? [attachments] : [])
    .slice(0, QxfApi.referenceLimit(MAX_REF_IMAGES, model));

  // 只往「发起请求时所在」的会话里追加卡片，避免生成期间切换会话后卡片串到别的文档
  const emit = (msg) => {
    session.history.push(msg);
    if (state.currentDocKey === docKeyAtSend) appendChatCard(msg);
    else renderSessionSelector();
  };

  if (!QxfApi.isConfigured()) {
    emit({ role: "assistant", text: QxfApi.configHint(), isError: true });
    return;
  }
  if (!QxfApi.currentModel()) {
    emit({ role: "assistant", text: "请先到「设置 → API 网关连接」选择生图模型。", isError: true });
    return;
  }

  const finalPrompt =
    skillSnapshot && skillSnapshot.systemPrompt
      ? `${skillSnapshot.systemPrompt}\n\n用户具体要求：${rawPrompt || "按图示执行"}`
      : rawPrompt;

  const refUrls = refList.map((r) => r.dataUrl);
  const userMsg = {
    role: "user",
    text: skillSnapshot ? `[技能: ${skillSnapshot.name}]\n${rawPrompt || "(基于参考图生成)"}` : rawPrompt || "(基于参考图生成)",
    images: refUrls,
    imageDataUrl: refUrls[0] || null,
    metaText: [
      refList.length > 0 ? `${refList.length} 张参考图` : "",
      model,
      QxfApi.imageParams({ model, isHd: Boolean(overrides && overrides.isHd), overrides, refs: refList }).summary
    ].filter(Boolean).join(" · "),
    replayPayload: { rawPrompt, attachments: refList, skillSnapshot }
  };
  emit(userMsg);

  const startedAt = Date.now();
  state.abortController = typeof AbortController !== "undefined" ? new AbortController() : null;
  const signal = state.abortController ? state.abortController.signal : undefined;
  let timedOut = false;
  const timeoutTimer = setTimeout(() => {
    timedOut = true;
    if (state.abortController) {
      try {
        state.abortController.abort();
      } catch (_) {}
    }
  }, REQUEST_TIMEOUT_MS);

  try {
    setBusy(true);
    setStatus("正在调用 API 生成...");

    let retried = false;
    let json = null;
    for (;;) {
      const req = buildEndpointAndBody(finalPrompt, refList, session, overrides);
      const headers = { "Content-Type": req.contentType || "application/json" };
      const apiKeyNow = QxfApi.connection().apiKey;
      if (apiKeyNow) {
        if (req.useGoogApiKey) headers["x-goog-api-key"] = apiKeyNow;
        else headers.Authorization = `Bearer ${apiKeyNow}`;
      }
      const fetchOpts = { method: "POST", headers, body: req.rawBody ? req.rawBody : JSON.stringify(req.body) };
      if (signal) fetchOpts.signal = signal;

      const response = await fetch(req.endpoint, fetchOpts);
      const rawText = await response.text();

      if (!response.ok) {
        // 网关上的 previous_response_id 过期后，后续请求会一直失败，清掉重试一次
        if (!retried && /previous_response_id/.test(rawText)) {
          retried = true;
          session.lastResponseId = null;
          continue;
        }
        throw new Error(`请求 ${req.endpoint} 失败 (HTTP ${response.status}): ${rawText.slice(0, 260)}`);
      }
      try {
        json = parseJsonOrThrow(rawText, response);
      } catch (parseErr) {
        if (!retried && /previous_response_id/.test(rawText)) {
          retried = true;
          session.lastResponseId = null;
          continue;
        }
        throw parseErr;
      }
      break;
    }

    const prevResponseId = session.lastResponseId;
    const parsed = extractResponsePayload(json, session);
    // 高清重绘不是同一段对话的延续，不应改写会话的续接 id
    if (overrides && overrides.isHd) session.lastResponseId = prevResponseId;

    const resolvedDataUrls = [];
    for (const item of parsed.images) {
      const dataUrl = await resolveImageToDataUrl(item, signal);
      if (dataUrl) resolvedDataUrls.push(dataUrl);
    }

    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
    const selItem = refList.length === 1 && refList[0].selectionBounds ? refList[0] : null;
    const targetBounds = selItem ? selItem.selectionBounds : null;
    // 单张整画布抓图：成图按画布等比适配，避免大画布上被贴得很小
    const canvasItem = refList.length === 1 && !targetBounds && refList[0].canvasBounds ? refList[0] : null;
    const useFeather = (skillSnapshot && skillSnapshot.featherMask) || Boolean(targetBounds) ? state.settings.featherPx : 0;
    const hideAnnot = state.settings.autoHideAnnotation || Boolean(skillSnapshot && skillSnapshot.hideAnnotationAfter);

    const insertOptions = {
      prefix: overrides && overrides.isHd ? "AI_HD" : skillSnapshot ? `AI_${skillSnapshot.id}` : "AI_Generated",
      targetBounds,
      fitBounds: canvasItem ? canvasItem.canvasBounds : null,
      featherPx: useFeather,
      hideAnnotation: hideAnnot
    };

    const assistantMsg = {
      role: "assistant",
      text: parsed.text,
      images: resolvedDataUrls,
      imageDataUrl: resolvedDataUrls[0] || null,
      metaText: `${elapsedSec}s`,
      insertOptions,
      isError: Boolean(parsed.isFallback)
    };
    emit(assistantMsg);
    persistAllSessionsToDisk();

    if (!parsed.isFallback && resolvedDataUrls.length === 1 && state.settings.autoInsertLayer) {
      try {
        setStatus("正在置入 PS 新图层...");
        const warnings = await BRIDGE.placeDataUrlIntoPhotoshop(resolvedDataUrls[0], insertOptions);
        if (Array.isArray(warnings) && warnings.length > 0) {
          emit({ role: "assistant", text: `已置入新图层，但有提示：${warnings.join("；")}`, isError: false });
        }
      } catch (insErr) {
        emit({ role: "assistant", text: `自动置入图层失败（可点击卡片「插入新图层」重试）: ${insErr.message}`, isError: true });
      }
    }

    setStatus(`完成 (${elapsedSec}s)`);
  } catch (err) {
    const isAbort = Boolean(err) && (err.name === "AbortError" || /abort/i.test(err.message || ""));
    let text = timedOut
      ? `请求超时（超过 ${Math.round(REQUEST_TIMEOUT_MS / 60000)} 分钟未返回），已自动取消。请检查网络或换用更快的模型。`
      : isAbort
      ? "已手动中止本次生成请求。"
      : err && err.message
      ? err.message
      : String(err);
    const netHint = !timedOut && !isAbort && window.QxfNet ? window.QxfNet.hint(err, QxfApi.connection().baseUrl) : "";
    if (netHint) text = `${text}\n${netHint}`;
    setStatus(timedOut ? "请求超时" : isAbort ? "已中止" : "请求出错");
    emit({ role: "assistant", text, isError: timedOut || !isAbort });
    persistAllSessionsToDisk();
  } finally {
    clearTimeout(timeoutTimer);
    state.abortController = null;
    setBusy(false);
  }
}

// =========================
// 6. 事件绑定
// =========================
els.navTabs.forEach((tab) => {
  tab.addEventListener("click", () => switchView(tab.dataset.view));
});

els.docBadge.addEventListener("click", () => {
  if (syncActiveDocument(true)) setStatus(`已同步文档: ${els.docBadge.textContent}`, false);
});

els.sessionSelect.addEventListener("change", () => {
  const key = els.sessionSelect.value;
  if (key && state.sessions[key]) {
    syncActiveDocument();
    showSession(key);
    switchView("chat");
  }
});

let clearChatTimer = null;
function disarmClearChat() {
  clearTimeout(clearChatTimer);
  clearChatTimer = null;
  els.btnClearChat.textContent = "新对话";
}

els.btnClearChat.addEventListener("click", () => {
  if (state.isBusy) return;
  if (clearChatTimer === null) {
    els.btnClearChat.textContent = "确认清空?";
    setStatus("再次点击「确认清空?」将删除当前文档的全部对话记录");
    clearChatTimer = setTimeout(disarmClearChat, 4000);
    return;
  }
  disarmClearChat();
  const session = getCurrentSession();
  session.history = [];
  session.lastResponseId = null;
  state.refImages = [];
  updateRefTrayUI();
  renderCurrentSessionChat();
  persistAllSessionsToDisk();
  switchView("chat");
});

els.btnClearSkill.addEventListener("click", () => {
  state.activeSkillId = null;
  updateActiveSkillBar();
});

els.btnClearRefs.addEventListener("click", () => {
  state.refImages = [];
  updateRefTrayUI();
});

els.btnUploadRef.addEventListener("click", async () => {
  await runExclusive(async () => {
    try {
      setStatus("请选择本地参考图...");
      // 桥接层返回 { items, rejected }：只读取剩余可用张数，并把被拒绝的文件原因反馈给用户
      const refLimit = QxfApi.referenceLimit(MAX_REF_IMAGES);
      const remaining = Math.max(0, refLimit - state.refImages.length);
      if (remaining === 0) {
        setStatus(`最多支持同时添加 ${refLimit} 张参考图`);
        return;
      }
      const picked = await BRIDGE.pickLocalReferenceImages(remaining);
      const items = Array.isArray(picked) ? picked : picked && Array.isArray(picked.items) ? picked.items : [];
      const rejected = picked && Array.isArray(picked.rejected) ? picked.rejected : [];
      if (items.length > 0) addRefImages(items);
      const notes = [];
      if (items.length > 0) notes.push(`已添加 ${items.length} 张本地参考图`);
      if (rejected.length > 0) notes.push(rejected.join("；"));
      setStatus(notes.length > 0 ? notes.join("；") : "就绪");
    } catch (err) {
      setStatus("上传参考图失败");
      appendChatCard({ role: "assistant", text: `上传参考图失败: ${err.message}`, isError: true });
    }
  });
});

els.btnCaptureLayer.addEventListener("click", async () => {
  await runExclusive(async () => {
    try {
      setStatus("正在抓取当前图层...");
      const layerImg = await BRIDGE.captureActiveLayer(state.settings.maxCaptureSize);
      addRefImages([layerImg]);
      setStatus(`已添加 ${layerImg.modeLabel}`);
    } catch (err) {
      setStatus("抓取图层失败");
      appendChatCard({ role: "assistant", text: `抓取图层失败: ${err.message}`, isError: true });
    }
  });
});

els.btnRedAnnot.addEventListener("click", async () => {
  await runExclusive(async () => {
    try {
      setStatus("正在开启红笔标注...");
      await BRIDGE.startRedAnnotationMode();
      setStatus("已就绪：直接在画布用红笔圈出修改区");
    } catch (err) {
      setStatus("开启标注失败");
      appendChatCard({ role: "assistant", text: err.message, isError: true });
    }
  });
});

els.btnCaptureFull.addEventListener("click", async () => {
  await runExclusive(async () => {
    try {
      setStatus("正在抓取画布...");
      const cap = await BRIDGE.capturePhotoshopCanvas(false, state.settings.maxCaptureSize);
      addRefImages([cap]);
      setStatus("已添加当前画布为参考图");
    } catch (err) {
      setStatus("抓取失败");
      appendChatCard({ role: "assistant", text: `抓取画布失败: ${err.message}`, isError: true });
    }
  });
});

els.btnCaptureSelection.addEventListener("click", async () => {
  await runExclusive(async () => {
    try {
      setStatus("正在抓取选区...");
      const cap = await BRIDGE.capturePhotoshopCanvas(true, state.settings.maxCaptureSize);
      addRefImages([cap]);
      setStatus("已添加选区为参考图（单选区支持原位贴回）");
    } catch (err) {
      setStatus("抓取失败");
      appendChatCard({ role: "assistant", text: `抓取选区失败: ${err.message}`, isError: true });
    }
  });
});

els.btnOneClickHd.addEventListener("click", async () => {
  if (state.isBusy) return;
  let hdCapture = null;
  // 抓图阶段独占忙碌锁；抓完先释放，再交给 executeGeneration（它自己会重新上锁）
  await runExclusive(async () => {
    try {
      const hasSel = BRIDGE.hasActiveSelection();
      setStatus(hasSel ? "正在高分辨率抓取选区..." : "正在高分辨率抓取整图...");
      // 高清模式提高抓图上限至 2048px，并在抓整图前自动隐藏红笔标注层避免污染高清成图
      hdCapture = await BRIDGE.capturePhotoshopCanvas(hasSel, Math.max(2048, state.settings.maxCaptureSize || 1536), !hasSel);
    } catch (err) {
      setStatus("一键高清失败");
      appendChatCard({ role: "assistant", text: `一键高清失败: ${err.message}`, isError: true });
    }
  });
  if (hdCapture) await triggerHdGeneration(hdCapture);
});

els.hdModelSelect.addEventListener("change", () => {
  if (QxfApi.provider() === "Preset") {
    QxfApi.setHdModel(els.hdModelSelect.value);
    return;
  }
  els.hdModelName.value = els.hdModelSelect.value;
});

els.btnAbort.addEventListener("click", () => {
  if (state.abortController) state.abortController.abort();
});

async function handleSend() {
  if (state.isBusy) return;
  const rawPrompt = els.promptInput.value.trim();
  if (!rawPrompt && state.refImages.length === 0) return;

  const currentRefs = [...state.refImages];
  const activeSkill = getActiveSkill();
  const skillSnapshot = activeSkill ? { ...activeSkill } : null;

  // 先校验配置，未配置时保留用户已输入的提示词与参考图
  if (!QxfApi.isConfigured() || !QxfApi.currentModel()) {
    await executeGeneration(rawPrompt, currentRefs, skillSnapshot);
    return;
  }

  els.promptInput.value = "";
  state.refImages = [];
  updateRefTrayUI();

  await executeGeneration(rawPrompt, currentRefs, skillSnapshot);
}

els.btnSend.addEventListener("click", handleSend);
els.promptInput.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
    e.preventDefault();
    if (!state.isBusy) handleSend();
  }
});

// 技能库事件
els.skillSearch.addEventListener("input", () => {
  state.skillSearchQuery = els.skillSearch.value;
  renderSkillsView();
});
els.btnToggleAddSkill.addEventListener("click", () => {
  if (!els.addSkillForm.classList.toggle("hidden")) els.newSkillName.focus();
});
els.btnCancelAddSkill.addEventListener("click", () => els.addSkillForm.classList.add("hidden"));
els.btnSaveNewSkill.addEventListener("click", () => {
  const name = els.newSkillName.value.trim();
  const systemPrompt = els.newSkillSystem.value.trim();
  if (!name || !systemPrompt) return;
  const captureMode = els.newSkillCapture.value;
  state.skills.unshift({
    id: `sk_${Date.now()}`,
    category: els.newSkillCategory.value,
    name,
    desc: systemPrompt.slice(0, 36),
    captureMode,
    systemPrompt,
    userTemplate: els.newSkillTemplate.value.trim(),
    hideAnnotationAfter: captureMode === "full",
    featherMask: captureMode === "selection"
  });
  els.newSkillName.value = "";
  els.newSkillSystem.value = "";
  els.newSkillTemplate.value = "";
  els.addSkillForm.classList.add("hidden");
  saveSkills();
  renderSkillsView();
});
els.btnResetSkills.addEventListener("click", () => {
  state.skills = JSON.parse(JSON.stringify(PRESETS.DEFAULT_SKILLS));
  state.activeSkillId = null;
  if (window.__qxfPresetSync) window.__qxfPresetSync.clearDismissed("skills");
  updateActiveSkillBar();
  saveSkills();
  renderSkillsView();
});

// 提示词库事件
els.promptSearch.addEventListener("input", () => {
  state.promptSearchQuery = els.promptSearch.value;
  renderPromptsView();
});
els.btnToggleAddPrompt.addEventListener("click", () => {
  if (!els.addPromptForm.classList.toggle("hidden")) els.newPromptLabel.focus();
});
els.btnCancelAddPrompt.addEventListener("click", () => els.addPromptForm.classList.add("hidden"));
els.btnSaveNewPrompt.addEventListener("click", () => {
  const label = els.newPromptLabel.value.trim();
  const text = els.newPromptText.value.trim();
  const cat = els.newPromptCategory.value;
  if (!label || !text) return;
  if (!state.prompts[cat]) state.prompts[cat] = [];
  state.prompts[cat].unshift({ id: `p_${Date.now()}`, label, text });
  els.newPromptLabel.value = "";
  els.newPromptText.value = "";
  els.addPromptForm.classList.add("hidden");
  state.promptFilterCat = cat;
  savePrompts();
  renderPromptsView();
});
els.btnResetPrompts.addEventListener("click", () => {
  state.prompts = JSON.parse(JSON.stringify(PRESETS.DEFAULT_PROMPTS));
  if (window.__qxfPresetSync) window.__qxfPresetSync.clearDismissed("prompts");
  savePrompts();
  renderPromptsView();
});

// 设置事件
els.btnSaveSettings.addEventListener("click", () => {
  saveSettings();
  renderModelSelectors();
});
els.imageCount.addEventListener("change", saveSettings);
els.btnFetchModels.addEventListener("click", () => fetchAvailableModels(false));
els.btnQuickRefreshModels.addEventListener("click", () => fetchAvailableModels(false));

function applySelectedModel(modelId) {
  if (!modelId) return;
  if (QxfApi.provider() === "Preset") {
    QxfApi.setModel(modelId);
    renderModelSelectors();
    saveSettings();
    return;
  }
  els.modelName.value = modelId;
  state.settings.modelName = modelId;
  if (/gpt-image|dall-e|imagen|flux/i.test(modelId)) {
    els.apiMode.value = "openai_images";
  }
  renderModelSelectors();
  saveSettings();
}

els.modelSelect.addEventListener("change", () => applySelectedModel(els.modelSelect.value));
els.quickModelSelect.addEventListener("change", () => {
  applySelectedModel(els.quickModelSelect.value);
  setStatus(`已切换模型: ${els.quickModelSelect.value}`, false);
});

// JSON 导入导出弹窗
els.btnSyncJsonSkills.addEventListener("click", () => {
  state.jsonSyncTarget = "skills";
  els.jsonModalTitle.textContent = "技能库 JSON（复制分享 / 粘贴导入）";
  els.jsonSyncTextarea.value = JSON.stringify(state.skills, null, 2);
  els.jsonSyncHint.textContent = `当前共 ${state.skills.length} 个技能`;
  els.jsonModal.classList.remove("hidden");
});
els.btnSyncJsonPrompts.addEventListener("click", () => {
  state.jsonSyncTarget = "prompts";
  els.jsonModalTitle.textContent = "提示词库 JSON（复制分享 / 粘贴导入）";
  els.jsonSyncTextarea.value = JSON.stringify(state.prompts, null, 2);
  els.jsonSyncHint.textContent = "全选复制即可分享给团队";
  els.jsonModal.classList.remove("hidden");
});
els.btnCloseJsonModal.addEventListener("click", () => els.jsonModal.classList.add("hidden"));
els.btnImportJson.addEventListener("click", () => {
  try {
    const parsed = JSON.parse(els.jsonSyncTextarea.value);
    if (state.jsonSyncTarget === "skills") {
      if (!Array.isArray(parsed)) throw new Error("技能库 JSON 必须是数组格式");
      const cleaned = [];
      let skipped = 0;
      parsed.forEach((item, i) => {
        if (!item || typeof item !== "object" || typeof item.name !== "string" || !item.name.trim() || typeof item.systemPrompt !== "string" || !item.systemPrompt.trim()) {
          skipped += 1;
          return;
        }
        cleaned.push({
          ...item,
          id: typeof item.id === "string" && item.id ? item.id : `sk_imported_${Date.now()}_${i}`,
          name: item.name.trim(),
          systemPrompt: item.systemPrompt,
          category: typeof item.category === "string" && item.category ? item.category : "未分类",
          desc: typeof item.desc === "string" ? item.desc : item.systemPrompt.slice(0, 36),
          captureMode: typeof item.captureMode === "string" ? item.captureMode : "none",
          userTemplate: typeof item.userTemplate === "string" ? item.userTemplate : ""
        });
      });
      if (cleaned.length === 0) throw new Error("没有可导入的技能（每条需包含 name 与 systemPrompt）");
      state.skills = cleaned;
      if (state.activeSkillId && !cleaned.some((s) => s.id === state.activeSkillId)) {
        state.activeSkillId = null;
        updateActiveSkillBar();
      }
      saveSkills();
      renderSkillsView();
      els.jsonSyncHint.textContent = `已导入 ${cleaned.length} 个技能` + (skipped > 0 ? `，跳过 ${skipped} 条无效数据` : "");
    } else if (state.jsonSyncTarget === "prompts") {
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("提示词库 JSON 必须是分类对象格式");
      const cleaned = {};
      let skipped = 0;
      Object.keys(parsed).forEach((cat) => {
        const arr = parsed[cat];
        if (!Array.isArray(arr)) {
          skipped += 1;
          return;
        }
        cleaned[cat] = arr.reduce((acc, item, i) => {
          if (!item || typeof item !== "object" || typeof item.label !== "string" || typeof item.text !== "string") {
            skipped += 1;
            return acc;
          }
          acc.push({
            id: typeof item.id === "string" && item.id ? item.id : `p_imported_${Date.now()}_${i}`,
            label: item.label,
            text: item.text
          });
          return acc;
        }, []);
      });
      if (!cleaned["我的收藏"]) cleaned["我的收藏"] = [];
      state.prompts = cleaned;
      savePrompts();
      renderPromptsView();
      els.jsonSyncHint.textContent = "已成功导入提示词库" + (skipped > 0 ? `，跳过 ${skipped} 条无效数据` : "");
    }
  } catch (err) {
    els.jsonSyncHint.textContent = `JSON 格式有误: ${err.message}`;
  }
});


els.btnPickHistoryDir.addEventListener("click", async () => {
  try {
    const info = await BRIDGE.pickCustomHistoryFolder();
    if (!info) return;
    els.historyPathDisplay.textContent = info.pathLabel;
    // 若当前内存已有记录，立刻同步写入新目录；若新目录里已有旧记录，优先读取
    const existing = await BRIDGE.readHistoryIndex();
    if (existing && existing.sessions && Object.keys(existing.sessions).length > 0) {
      await loadAllSessionsFromDisk();
      els.settingsHint.textContent = "已切换目录并载入该目录中的历史记录";
    } else {
      // 新目录里没有历史：此时写盘是安全的
      state.historyLoaded = true;
      // 重置 imageFiles 以便把当前会话图片一起落盘到新选目录
      for (const s of Object.values(state.sessions)) {
        for (const m of s.history || []) delete m.imageFiles;
      }
      await persistAllSessionsToDisk();
      els.settingsHint.textContent = "已切换自定义保存目录并同步当前记录";
    }
  } catch (err) {
    els.settingsHint.textContent = "选择目录失败: " + err.message;
  }
});

els.btnResetHistoryDir.addEventListener("click", async () => {
  try {
    const info = await BRIDGE.resetHistoryFolder();
    els.historyPathDisplay.textContent = info.pathLabel;
    await loadAllSessionsFromDisk();
    els.settingsHint.textContent = "已恢复默认保存目录";
  } catch (err) {
    els.settingsHint.textContent = "恢复失败: " + err.message;
  }
});

let wipeHistoryArmed = false;
els.btnWipeHistory.addEventListener("click", async () => {
  if (!wipeHistoryArmed) {
    wipeHistoryArmed = true;
    els.btnWipeHistory.textContent = "再点一次确认清空";
    els.settingsHint.textContent = "再次点击将清空全部文档的历史记录索引（图片文件仍保留在磁盘）";
    setTimeout(() => {
      wipeHistoryArmed = false;
      els.btnWipeHistory.textContent = "清空记录";
    }, 5000);
    return;
  }
  wipeHistoryArmed = false;
  els.btnWipeHistory.textContent = "清空记录";
  try {
    state.sessions = {};
    const info = BRIDGE.getActiveDocInfo();
    state.sessions[info.key] = { title: info.title, history: [], lastResponseId: null, updatedAt: Date.now() };
    await BRIDGE.writeHistoryIndex({ version: 1, updatedAt: Date.now(), sessions: {} });
    state.historyLoaded = true;
    showSession(info.key);
    els.settingsHint.textContent = "已清空历史记录索引";
  } catch (err) {
    els.settingsHint.textContent = "清空失败: " + (err && err.message ? err.message : err);
  }
});

// 启动初始化
// UXP 不把 <label> 当 flex 行渲染，开关行改用 <div class="toggle-row">；点文字同样切换勾选
document.querySelectorAll(".toggle-row").forEach((row) => {
  const box = row.querySelector('input[type="checkbox"]');
  const text = row.querySelector("span");
  if (!box || !text) return;
  text.addEventListener("click", () => {
    if (box.disabled) return;
    box.checked = !box.checked;
    box.dispatchEvent(new Event("change", { bubbles: true }));
  });
});

loadAllData();
// 历史记录可能还在读图，文档标签先同步；之后只在激活文档变化时切换会话。
syncActiveDocument();
loadAllSessionsFromDisk();
setInterval(syncActiveDocument, 1500);

// =========================
// 7. 联网检查更新（每天首次启动自动检查；发现新版本只提醒，不强制更新）
// =========================
const LOCAL_APP_VERSION = "3.0.2";
const UPDATE_PLUGIN_KEY = "photoshop";
const CAN_SELF_UPDATE = false;

(function initUpdater() {
  if (typeof window.QxfUpdater === "undefined") {
    console.warn("[updater] updater.js 未加载，已跳过自动更新功能");
    return;
  }
  window.__qxfUpdater = window.QxfUpdater.init({
    pluginKey: UPDATE_PLUGIN_KEY,
    version: LOCAL_APP_VERSION,
    selfUpdate: CAN_SELF_UPDATE,
    bridge: BRIDGE,
    log: function (msg, isError) {
      if (isError) console.warn("[updater]", msg);
    }
  });
})();

// =========================
// 8. 技能库与提示词库云端自动同步（无需更新整包插件）
// =========================
function showSkillToast(msg) {
  const el = document.getElementById("skillToast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showSkillToast._timer);
  showSkillToast._timer = setTimeout(() => el.classList.add("hidden"), 2400);
}

function syncCategorySelectOptions() {
  if (els.newSkillCategory) {
    const existing = new Set(Array.from(els.newSkillCategory.options).map((o) => o.value));
    const cats = new Set([...PRESETS.SKILL_CATEGORIES.slice(1), ...state.skills.map((s) => s.category || "其他")]);
    cats.forEach((cat) => {
      if (!cat || existing.has(cat)) return;
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      els.newSkillCategory.appendChild(opt);
    });
  }
  if (els.newPromptCategory) {
    const existing = new Set(Array.from(els.newPromptCategory.options).map((o) => o.value));
    Object.keys(state.prompts || {}).forEach((cat) => {
      if (!cat || existing.has(cat)) return;
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      els.newPromptCategory.appendChild(opt);
    });
  }
}

(function initPresetSync() {
  if (typeof window.QxfPresetSync === "undefined") {
    console.warn("[preset-sync] preset-sync.js 未加载，已跳过云端同步功能");
    return;
  }
  syncCategorySelectOptions();
  window.__qxfPresetSync = window.QxfPresetSync.init({
    pluginKey: UPDATE_PLUGIN_KEY,
    getSkills: function () { return state.skills; },
    setSkills: function (next) {
      state.skills = next;
      if (state.activeSkillId && !state.skills.some((s) => s.id === state.activeSkillId)) {
        state.activeSkillId = null;
        updateActiveSkillBar();
      }
      saveSkills();
    },
    getPrompts: function () { return state.prompts; },
    setPrompts: function (next) {
      state.prompts = next;
      savePrompts();
    },
    onApplied: function (res) {
      syncCategorySelectOptions();
      renderSkillsView();
      renderPromptsView();
      updateNavCounts();
      if (!res.silent) {
        showSkillToast(res.message);
        showPromptToast(res.message);
        setStatus(res.message, false);
      } else if (res.changed) {
        setStatus(res.message, false);
      }
    },
    onError: function (msg) {
      showSkillToast("同步失败：" + msg);
      showPromptToast("同步失败：" + msg);
      setStatus("云端库同步失败：" + msg, true);
    },
    log: function (msg, isError) {
      if (isError) console.warn("[preset-sync]", msg);
    }
  });
})();
