/*
 * AI Studio 技能库 & 提示词库云端同步模块（WPS 演示 / WPS 文字 / Photoshop / Illustrator 四端共用，四份文件必须保持字节完全一致）
 *
 * 能力：
 *  - 启动插件时按节流间隔静默检查并拉取云端 presets-library.json，无需升级整包插件即可获取新增技能与提示词
 *  - 采用无损智能合并：保留用户本地新建的技能/提示词与「我的收藏」；仅按 id 同步云端新增、更新与下线项
 *  - 尊重用户手动删除的官方条目（不反复复活），点「重置」后可再次同步恢复
 *  - 默认走内网分发站 {hubBase}/presets-library.json（免 Token、无证书问题），也支持配置任意 Git Raw / Gitea / GitHub Contents API 地址与可选 Token
 */
(function (root) {
  "use strict";

  var DEFAULT_HUB = "";
  var DEFAULT_FILE = "presets-library.json";
  var FETCH_TIMEOUT_MS = 10000;
  var MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;
  var AUTO_INTERVAL_MS = 30 * 60 * 1000;
  var VALID_CAPTURE_MODES = { none: true, full: true, selection: true };

  function $(id) {
    return typeof document !== "undefined" ? document.getElementById(id) : null;
  }

  function normalizeHub(url) {
    return String(url || "")
      .trim()
      .replace(/[?#].*$/, "")
      .replace(/\/+$/, "")
      .replace(/\/manifest\.json$/i, "");
  }

  function isHttpUrl(url) {
    return /^https?:\/\/[^\s]+$/i.test(String(url || "").trim());
  }

  function formatTime(ts) {
    if (!ts) return "尚未同步";
    var d = new Date(ts);
    if (isNaN(d.getTime())) return "尚未同步";
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return (
      d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " +
      p(d.getHours()) + ":" + p(d.getMinutes())
    );
  }

  function stableHash(str) {
    var h1 = 0xdeadbeef ^ str.length;
    var h2 = 0x41c6ce57 ^ str.length;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return ("00000000" + (h2 >>> 0).toString(16)).slice(-8) + ("00000000" + (h1 >>> 0).toString(16)).slice(-8);
  }

  function utf8Decode(bytes) {
    if (typeof TextDecoder === "function") {
      return new TextDecoder("utf-8").decode(bytes);
    }
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    try {
      return decodeURIComponent(escape(s));
    } catch (_) {
      return s;
    }
  }

  function decodeBase64Utf8(b64) {
    var clean = String(b64 || "").replace(/\s+/g, "");
    if (typeof atob === "function") {
      var bin = atob(clean);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return utf8Decode(bytes);
    }
    if (typeof Buffer !== "undefined") {
      return Buffer.from(clean, "base64").toString("utf8");
    }
    throw new Error("当前运行环境不支持 Base64 解码");
  }

  // 自动识别原始 JSON 或 Gitea/GitHub Contents API 的 Base64 封装响应
  function decodeApiEnvelope(rawText) {
    var parsed = JSON.parse(rawText);
    if (
      parsed &&
      typeof parsed === "object" &&
      !Array.isArray(parsed) &&
      parsed.encoding === "base64" &&
      typeof parsed.content === "string"
    ) {
      var innerText = decodeBase64Utf8(parsed.content);
      return JSON.parse(innerText);
    }
    return parsed;
  }

  function sanitizeSkill(item) {
    if (!item || typeof item !== "object") return null;
    var name = typeof item.name === "string" ? item.name.trim() : "";
    var systemPrompt = typeof item.systemPrompt === "string" ? item.systemPrompt.trim() : "";
    if (!name || !systemPrompt) return null;
    var id = typeof item.id === "string" && item.id.trim()
      ? item.id.trim()
      : "sk_sync_" + stableHash(name + "\n" + systemPrompt);
    var category = typeof item.category === "string" && item.category.trim() ? item.category.trim() : "其他";
    var captureMode = typeof item.captureMode === "string" && VALID_CAPTURE_MODES[item.captureMode.trim()]
      ? item.captureMode.trim()
      : "full";
    var desc = typeof item.desc === "string" && item.desc.trim() ? item.desc.trim() : systemPrompt.slice(0, 36);
    var userTemplate = typeof item.userTemplate === "string" ? item.userTemplate.trim() : "";
    return {
      id: id,
      category: category,
      name: name,
      desc: desc,
      captureMode: captureMode,
      systemPrompt: systemPrompt,
      userTemplate: userTemplate,
      hideAnnotationAfter: Boolean(item.hideAnnotationAfter),
      featherMask: Boolean(item.featherMask)
    };
  }

  function sanitizePrompt(item, cat) {
    if (!item || typeof item !== "object") return null;
    var label = typeof item.label === "string" ? item.label.trim() : "";
    var text = typeof item.text === "string" ? item.text.trim() : "";
    if (!label || !text) return null;
    var id = typeof item.id === "string" && item.id.trim()
      ? item.id.trim()
      : "p_sync_" + stableHash(cat + "\n" + label + "\n" + text);
    return { id: id, label: label, text: text };
  }

  // 解析并校验云端 JSON，支持 { skills, prompts } 或 { DEFAULT_SKILLS, DEFAULT_PROMPTS }
  function normalizeRemotePayload(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error("云端库格式无效：根节点必须是 JSON 对象（包含 skills 或 prompts）");
    }

    var rawSkills = Array.isArray(raw.skills)
      ? raw.skills
      : Array.isArray(raw.DEFAULT_SKILLS)
        ? raw.DEFAULT_SKILLS
        : null;
    var rawPrompts = raw.prompts && typeof raw.prompts === "object" && !Array.isArray(raw.prompts)
      ? raw.prompts
      : raw.DEFAULT_PROMPTS && typeof raw.DEFAULT_PROMPTS === "object" && !Array.isArray(raw.DEFAULT_PROMPTS)
        ? raw.DEFAULT_PROMPTS
        : null;

    if (!rawSkills && !rawPrompts) {
      throw new Error("云端库缺少 skills 数组或 prompts 对象");
    }

    var skills = null;
    var skillCategories = ["全部"];
    var rawCats = Array.isArray(raw.skillCategories)
      ? raw.skillCategories
      : Array.isArray(raw.SKILL_CATEGORIES)
        ? raw.SKILL_CATEGORIES
        : [];
    for (var c = 0; c < rawCats.length; c++) {
      var catName = typeof rawCats[c] === "string" ? rawCats[c].trim() : "";
      if (catName && skillCategories.indexOf(catName) === -1) skillCategories.push(catName);
    }

    if (rawSkills) {
      skills = [];
      var seenSkill = {};
      for (var i = 0; i < rawSkills.length; i++) {
        var sk = sanitizeSkill(rawSkills[i]);
        if (!sk || seenSkill[sk.id]) continue;
        seenSkill[sk.id] = true;
        skills.push(sk);
        if (skillCategories.indexOf(sk.category) === -1) skillCategories.push(sk.category);
      }
      if (skills.length === 0) {
        throw new Error("云端技能库为空或全部条目格式无效");
      }
    }

    var prompts = null;
    if (rawPrompts) {
      prompts = {};
      var seenPrompt = {};
      var cats = Object.keys(rawPrompts);
      for (var k = 0; k < cats.length; k++) {
        var cat = String(cats[k] || "").trim();
        if (!cat || cat === "我的收藏") continue;
        var list = rawPrompts[cats[k]];
        if (!Array.isArray(list)) continue;
        var cleaned = [];
        for (var j = 0; j < list.length; j++) {
          var pr = sanitizePrompt(list[j], cat);
          if (!pr || seenPrompt[pr.id]) continue;
          seenPrompt[pr.id] = true;
          cleaned.push(pr);
        }
        prompts[cat] = cleaned;
      }
    }

    return {
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : "",
      skillCategories: skillCategories,
      skills: skills,
      prompts: prompts
    };
  }

  function skillEqual(a, b) {
    return (
      a.id === b.id &&
      (a.category || "") === (b.category || "") &&
      (a.name || "") === (b.name || "") &&
      (a.desc || "") === (b.desc || "") &&
      (a.captureMode || "full") === (b.captureMode || "full") &&
      (a.systemPrompt || "") === (b.systemPrompt || "") &&
      (a.userTemplate || "") === (b.userTemplate || "") &&
      Boolean(a.hideAnnotationAfter) === Boolean(b.hideAnnotationAfter) &&
      Boolean(a.featherMask) === Boolean(b.featherMask)
    );
  }

  function promptEqual(a, b) {
    return a.id === b.id && (a.label || "") === (b.label || "") && (a.text || "") === (b.text || "");
  }

  function toSet(arr) {
    var map = {};
    if (Array.isArray(arr)) {
      for (var i = 0; i < arr.length; i++) {
        if (typeof arr[i] === "string" && arr[i]) map[arr[i]] = true;
      }
    }
    return map;
  }

  /**
   * 无损智能合并：
   * - 本地自建技能 / 提示词与「我的收藏」原样保留
   * - 云端新增项按 id 追加（跳过用户主动删掉的 dismissed 项）
   * - 云端修改项按 id 原地更新
   * - 仅移除曾由官方/云端同步而来、但新云端已下线的条目
   */
  function mergeLibrary(localSkills, localPrompts, remote, meta, builtins) {
    var prevSyncedSkills = toSet(meta && meta.syncedSkillIds);
    var prevSyncedPrompts = toSet(meta && meta.syncedPromptIds);
    var dismissedSkills = toSet(meta && meta.dismissedSkillIds);
    var dismissedPrompts = toSet(meta && meta.dismissedPromptIds);

    // 首次同步时，将内置预设的 id 视为已同步的官方条目集合
    if ((!meta || !Array.isArray(meta.syncedSkillIds)) && builtins && Array.isArray(builtins.DEFAULT_SKILLS)) {
      for (var bi = 0; bi < builtins.DEFAULT_SKILLS.length; bi++) {
        var bsk = builtins.DEFAULT_SKILLS[bi];
        if (bsk && bsk.id) prevSyncedSkills[bsk.id] = true;
      }
    }
    if ((!meta || !Array.isArray(meta.syncedPromptIds)) && builtins && builtins.DEFAULT_PROMPTS) {
      Object.keys(builtins.DEFAULT_PROMPTS).forEach(function (cat) {
        if (cat === "我的收藏") return;
        var arr = builtins.DEFAULT_PROMPTS[cat];
        if (!Array.isArray(arr)) return;
        for (var j = 0; j < arr.length; j++) {
          if (arr[j] && arr[j].id) prevSyncedPrompts[arr[j].id] = true;
        }
      });
    }

    var stats = {
      addedSkills: 0,
      updatedSkills: 0,
      removedSkills: 0,
      addedPrompts: 0,
      updatedPrompts: 0,
      removedPrompts: 0
    };

    // 1. 合并技能库
    var nextSkills = Array.isArray(localSkills) ? localSkills.slice() : [];
    var nextSyncedSkillIds = Object.keys(prevSyncedSkills);

    if (remote.skills) {
      var remoteSkillMap = {};
      var remoteSkillIds = [];
      for (var r = 0; r < remote.skills.length; r++) {
        remoteSkillMap[remote.skills[r].id] = remote.skills[r];
        remoteSkillIds.push(remote.skills[r].id);
      }

      var keptSkills = [];
      var existingSkillIds = {};
      for (var li = 0; li < nextSkills.length; li++) {
        var cur = nextSkills[li];
        if (!cur || typeof cur !== "object" || typeof cur.id !== "string") continue;
        if (remoteSkillMap[cur.id]) {
          var updated = remoteSkillMap[cur.id];
          if (!skillEqual(cur, updated)) stats.updatedSkills += 1;
          keptSkills.push(Object.assign({}, updated));
          existingSkillIds[cur.id] = true;
        } else if (prevSyncedSkills[cur.id]) {
          // 之前由官方/云端同步进来、但云端已删除 -> 清理
          stats.removedSkills += 1;
        } else {
          // 用户本地新建或手动导入的技能 -> 完整保留
          keptSkills.push(cur);
          existingSkillIds[cur.id] = true;
        }
      }

      for (var ra = 0; ra < remote.skills.length; ra++) {
        var rItem = remote.skills[ra];
        if (existingSkillIds[rItem.id] || dismissedSkills[rItem.id]) continue;
        keptSkills.push(Object.assign({}, rItem));
        stats.addedSkills += 1;
      }

      nextSkills = keptSkills;
      nextSyncedSkillIds = remoteSkillIds;
    }

    // 2. 合并提示词库
    var nextPrompts = {};
    var srcPrompts = localPrompts && typeof localPrompts === "object" && !Array.isArray(localPrompts) ? localPrompts : {};
    Object.keys(srcPrompts).forEach(function (cat) {
      nextPrompts[cat] = Array.isArray(srcPrompts[cat]) ? srcPrompts[cat].slice() : [];
    });
    if (!Array.isArray(nextPrompts["我的收藏"])) nextPrompts["我的收藏"] = [];

    var nextSyncedPromptIds = Object.keys(prevSyncedPrompts);

    if (remote.prompts) {
      var remotePromptInfo = {}; // id -> { cat, item }
      var remotePromptIds = [];
      var remoteCats = Object.keys(remote.prompts);
      for (var rc = 0; rc < remoteCats.length; rc++) {
        var rCat = remoteCats[rc];
        var rList = remote.prompts[rCat] || [];
        for (var rp = 0; rp < rList.length; rp++) {
          remotePromptInfo[rList[rp].id] = { cat: rCat, item: rList[rp] };
          remotePromptIds.push(rList[rp].id);
        }
      }

      // 构建合并后的新结构：保留「我的收藏」原样，其他分类先整理本地已有项
      var mergedPrompts = {};
      var placedPromptIds = {};
      var movedOrUpdated = {};

      // 优先保持云端分类顺序，再保留本地已有自定义分类，最后放「我的收藏」
      var orderedCats = [];
      for (var oc = 0; oc < remoteCats.length; oc++) {
        if (orderedCats.indexOf(remoteCats[oc]) === -1) orderedCats.push(remoteCats[oc]);
      }
      Object.keys(nextPrompts).forEach(function (cat) {
        if (cat !== "我的收藏" && orderedCats.indexOf(cat) === -1) orderedCats.push(cat);
      });
      for (var ci = 0; ci < orderedCats.length; ci++) {
        mergedPrompts[orderedCats[ci]] = [];
      }

      // 第一轮：处理本地已有提示词（排除「我的收藏」）
      Object.keys(nextPrompts).forEach(function (cat) {
        if (cat === "我的收藏") return;
        var list = nextPrompts[cat] || [];
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (!item || typeof item !== "object" || typeof item.id !== "string") continue;
          var info = remotePromptInfo[item.id];
          if (info) {
            if (placedPromptIds[item.id]) continue;
            var targetCat = info.cat;
            if (!mergedPrompts[targetCat]) mergedPrompts[targetCat] = [];
            if (targetCat !== cat || !promptEqual(item, info.item)) {
              stats.updatedPrompts += 1;
              movedOrUpdated[item.id] = true;
            }
            mergedPrompts[targetCat].push(Object.assign({}, info.item));
            placedPromptIds[item.id] = true;
          } else if (prevSyncedPrompts[item.id]) {
            stats.removedPrompts += 1;
          } else {
            if (!mergedPrompts[cat]) mergedPrompts[cat] = [];
            mergedPrompts[cat].push(item);
            placedPromptIds[item.id] = true;
          }
        }
      });

      // 第二轮：补充云端新增提示词（跳过用户主动删除的）
      for (var ac = 0; ac < remoteCats.length; ac++) {
        var catKey = remoteCats[ac];
        var arr = remote.prompts[catKey] || [];
        if (!mergedPrompts[catKey]) mergedPrompts[catKey] = [];
        for (var ai = 0; ai < arr.length; ai++) {
          var rPrompt = arr[ai];
          if (placedPromptIds[rPrompt.id] || dismissedPrompts[rPrompt.id]) continue;
          mergedPrompts[catKey].push(Object.assign({}, rPrompt));
          placedPromptIds[rPrompt.id] = true;
          stats.addedPrompts += 1;
        }
      }

      // 清理因下线而变空的非云端分类（保留云端分类和有本地自定义词条的分类）
      Object.keys(mergedPrompts).forEach(function (cat) {
        if (remoteCats.indexOf(cat) === -1 && mergedPrompts[cat].length === 0) {
          delete mergedPrompts[cat];
        }
      });

      mergedPrompts["我的收藏"] = nextPrompts["我的收藏"];
      nextPrompts = mergedPrompts;
      nextSyncedPromptIds = remotePromptIds;
    }

    var changed =
      stats.addedSkills > 0 ||
      stats.updatedSkills > 0 ||
      stats.removedSkills > 0 ||
      stats.addedPrompts > 0 ||
      stats.updatedPrompts > 0 ||
      stats.removedPrompts > 0;

    return {
      changed: changed,
      skills: nextSkills,
      prompts: nextPrompts,
      skillCategories: remote.skillCategories,
      syncedSkillIds: nextSyncedSkillIds,
      syncedPromptIds: nextSyncedPromptIds,
      stats: stats
    };
  }

  function friendlyError(err) {
    var msg = (err && err.message) || String(err || "未知错误");
    if (err && err.name === "AbortError") return "连接超时，请确认网络或同步地址可访问";
    if (/HTTP 401|HTTP 403/i.test(msg)) return "同步源拒绝访问（私有仓库请在设置页填写访问令牌）";
    if (/HTTP 404/i.test(msg)) return "未找到云端技能与提示词库文件（404）";
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(msg)) {
      return "无法连接云端同步源（请确认已接入公司内网或检查同步地址）";
    }
    return msg;
  }

  async function fetchRemoteText(url, token, ms) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (_) {} }, ms) : null;
    try {
      var opts = { cache: "no-store" };
      if (ctl) opts.signal = ctl.signal;
      var cleanToken = String(token || "").trim();
      if (cleanToken) {
        var authValue = /^(token|bearer)\s+/i.test(cleanToken) ? cleanToken : "token " + cleanToken;
        opts.headers = { Authorization: authValue };
      }
      var res = await fetch(url, opts);
      if (!res.ok) throw new Error("HTTP " + res.status);
      var buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length === 0) throw new Error("云端返回内容为空");
      if (buf.length > MAX_PAYLOAD_BYTES) throw new Error("云端库文件过大（超过 2MB 限制）");
      return utf8Decode(buf);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function buildChangeSummary(stats) {
    var parts = [];
    if (stats.addedSkills) parts.push("新增 " + stats.addedSkills + " 个技能");
    if (stats.updatedSkills) parts.push("更新 " + stats.updatedSkills + " 个技能");
    if (stats.removedSkills) parts.push("移除 " + stats.removedSkills + " 个旧技能");
    if (stats.addedPrompts) parts.push("新增 " + stats.addedPrompts + " 条提示词");
    if (stats.updatedPrompts) parts.push("更新 " + stats.updatedPrompts + " 条提示词");
    if (stats.removedPrompts) parts.push("移除 " + stats.removedPrompts + " 条旧提示词");
    return parts.length ? parts.join("，") : "已是最新";
  }

  function create(opts) {
    var cfg = root.AI_UPDATE_CONFIG || {};
    var pluginKey = opts.pluginKey || "default";
    var STORE_KEY = "qxf_preset_sync_v1_" + pluginKey;
    var log = typeof opts.log === "function" ? opts.log : function () {};

    var ui = {
      urlInput: $("presetSyncUrl"),
      tokenInput: $("presetSyncToken"),
      autoCheck: $("autoSyncPresets"),
      statusHint: $("presetSyncStatusHint"),
      btnSyncNow: $("btnSyncPresetsNow"),
      btnResetUrl: $("btnResetPresetSyncUrl"),
      btnSyncSkills: $("btnSyncRemoteSkills"),
      btnSyncPrompts: $("btnSyncRemotePrompts")
    };

    var syncing = false;

    function loadState() {
      try {
        var raw = localStorage.getItem(STORE_KEY);
        if (raw) {
          var p = JSON.parse(raw);
          if (p && typeof p === "object") return p;
        }
      } catch (_) {}
      return {};
    }

    function saveState(st) {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(st));
      } catch (_) {}
    }

    function getDefaultUrl() {
      if (isHttpUrl(cfg.presetSyncUrl)) return String(cfg.presetSyncUrl).trim();
      var hub = "";
      if (typeof opts.getHubBase === "function") hub = normalizeHub(opts.getHubBase());
      if (!hub) {
        var hubInput = $("updateHubUrl");
        if (hubInput && hubInput.value) hub = normalizeHub(hubInput.value);
      }
      if (!hub) hub = normalizeHub(cfg.hubBase || DEFAULT_HUB);
      var file = String(cfg.presetSyncFile || DEFAULT_FILE).replace(/^\/+/, "");
      return hub + "/" + file;
    }

    function getEffectiveUrl(st) {
      var custom = st && typeof st.customUrl === "string" ? st.customUrl.trim() : "";
      return custom || getDefaultUrl();
    }

    function isAutoEnabled(st) {
      if (st && typeof st.autoSync === "boolean") return st.autoSync;
      return cfg.autoSyncPresets !== false;
    }

    function updateStatusUI(overrideText) {
      if (!ui.statusHint) return;
      if (overrideText) {
        ui.statusHint.textContent = overrideText;
        return;
      }
      var st = loadState();
      if (st.lastSyncAt) {
        var extra = st.lastSummary ? " · " + st.lastSummary : "";
        ui.statusHint.textContent = "上次同步：" + formatTime(st.lastSyncAt) + extra;
      } else {
        ui.statusHint.textContent = "尚未从云端同步（默认使用内置库）";
      }
    }

    function setButtonsBusy(busy) {
      var btns = [ui.btnSyncNow, ui.btnSyncSkills, ui.btnSyncPrompts];
      for (var i = 0; i < btns.length; i++) {
        if (!btns[i]) continue;
        btns[i].disabled = busy;
        if (busy) {
          if (!btns[i].dataset.origText) btns[i].dataset.origText = btns[i].textContent;
          btns[i].textContent = btns[i] === ui.btnSyncNow ? "同步中..." : "同步中...";
        } else if (btns[i].dataset.origText) {
          btns[i].textContent = btns[i].dataset.origText;
        }
      }
    }

    function syncInputsFromState() {
      var st = loadState();
      if (ui.urlInput) {
        ui.urlInput.placeholder = getDefaultUrl();
        ui.urlInput.value = st.customUrl || "";
      }
      if (ui.tokenInput) ui.tokenInput.value = st.token || "";
      if (ui.autoCheck) ui.autoCheck.checked = isAutoEnabled(st);
      updateStatusUI();
    }

    function persistInputsToState() {
      var st = loadState();
      if (ui.urlInput) st.customUrl = ui.urlInput.value.trim();
      if (ui.tokenInput) st.token = ui.tokenInput.value.trim();
      if (ui.autoCheck) st.autoSync = Boolean(ui.autoCheck.checked);
      saveState(st);
      return st;
    }

    function markSkillDismissed(id) {
      if (!id) return;
      var st = loadState();
      var list = Array.isArray(st.dismissedSkillIds) ? st.dismissedSkillIds : [];
      if (list.indexOf(id) === -1) {
        list.push(id);
        st.dismissedSkillIds = list;
        saveState(st);
      }
    }

    function markPromptDismissed(id) {
      if (!id) return;
      var st = loadState();
      var list = Array.isArray(st.dismissedPromptIds) ? st.dismissedPromptIds : [];
      if (list.indexOf(id) === -1) {
        list.push(id);
        st.dismissedPromptIds = list;
        saveState(st);
      }
    }

    function clearDismissed(target) {
      var st = loadState();
      if (target === "skills" || target === "all") st.dismissedSkillIds = [];
      if (target === "prompts" || target === "all") st.dismissedPromptIds = [];
      saveState(st);
    }

    async function syncNow(options) {
      var o = options || {};
      var silent = Boolean(o.silent);
      var force = Boolean(o.force);

      if (syncing) {
        return { ok: false, skipped: true, message: "正在同步中，请稍候" };
      }

      var st = silent ? loadState() : persistInputsToState();
      if (!force && st.lastCheckAt && Date.now() - st.lastCheckAt < AUTO_INTERVAL_MS) {
        return { ok: true, skipped: true, changed: false, message: "刚刚已检查过" };
      }

      var targetUrl = getEffectiveUrl(st);
      if (!isHttpUrl(targetUrl)) {
        var badMsg = "同步地址格式无效（仅支持 http:// 或 https://）";
        if (!silent) updateStatusUI(badMsg);
        return { ok: false, error: badMsg, message: badMsg };
      }

      syncing = true;
      if (!silent) {
        setButtonsBusy(true);
        updateStatusUI("正在拉取云端技能库与提示词...");
      }

      try {
        var rawText = await fetchRemoteText(targetUrl, st.token || "", FETCH_TIMEOUT_MS);
        var remoteObj = decodeApiEnvelope(rawText);
        var normalized = normalizeRemotePayload(remoteObj);
        var payloadHash = stableHash(JSON.stringify(normalized));

        st.lastCheckAt = Date.now();
        var localSkills = typeof opts.getSkills === "function" ? opts.getSkills() : [];
        var localPrompts = typeof opts.getPrompts === "function" ? opts.getPrompts() : {};

        // 自动静默同步且内容指纹未变时跳过合并，减少写入
        if (!force && st.lastHash && st.lastHash === payloadHash) {
          st.lastSyncAt = Date.now();
          saveState(st);
          updateStatusUI();
          return { ok: true, changed: false, message: "云端技能与提示词库已是最新" };
        }

        var merged = mergeLibrary(localSkills, localPrompts, normalized, st, root.AI_PRESETS || {});

        if (merged.skillCategories && root.AI_PRESETS && Array.isArray(root.AI_PRESETS.SKILL_CATEGORIES)) {
          for (var ci = 0; ci < merged.skillCategories.length; ci++) {
            var cat = merged.skillCategories[ci];
            if (root.AI_PRESETS.SKILL_CATEGORIES.indexOf(cat) === -1) {
              root.AI_PRESETS.SKILL_CATEGORIES.push(cat);
            }
          }
        }

        if (merged.changed) {
          if (typeof opts.setSkills === "function") opts.setSkills(merged.skills);
          if (typeof opts.setPrompts === "function") opts.setPrompts(merged.prompts);
        }

        var summaryText = buildChangeSummary(merged.stats);
        st.lastSyncAt = Date.now();
        st.lastHash = payloadHash;
        st.syncedSkillIds = merged.syncedSkillIds;
        st.syncedPromptIds = merged.syncedPromptIds;
        st.lastSummary = summaryText;
        st.lastError = "";
        saveState(st);

        var result = {
          ok: true,
          changed: merged.changed,
          stats: merged.stats,
          skillCount: merged.skills.length,
          promptCount: Object.keys(merged.prompts).reduce(function (acc, k) {
            return acc + (Array.isArray(merged.prompts[k]) ? merged.prompts[k].length : 0);
          }, 0),
          summary: summaryText,
          message: merged.changed
            ? "云端库已同步：" + summaryText
            : "云端库已是最新（共 " + merged.skills.length + " 个技能）",
          silent: silent
        };

        updateStatusUI();
        if (typeof opts.onApplied === "function") {
          try { opts.onApplied(result); } catch (cbErr) { log(cbErr && cbErr.message, true); }
        }
        return result;
      } catch (err) {
        var errMsg = friendlyError(err);
        st.lastCheckAt = Date.now();
        st.lastError = errMsg;
        saveState(st);
        log("preset sync failed: " + errMsg, true);
        if (!silent) {
          updateStatusUI("同步失败：" + errMsg);
          if (typeof opts.onError === "function") {
            try { opts.onError(errMsg); } catch (_) {}
          }
        }
        return { ok: false, error: errMsg, message: "同步失败：" + errMsg };
      } finally {
        syncing = false;
        if (!silent) setButtonsBusy(false);
      }
    }

    // 绑定 UI 事件
    syncInputsFromState();

    if (ui.urlInput) {
      ui.urlInput.addEventListener("change", persistInputsToState);
      ui.urlInput.addEventListener("blur", persistInputsToState);
    }
    if (ui.tokenInput) {
      ui.tokenInput.addEventListener("change", persistInputsToState);
      ui.tokenInput.addEventListener("blur", persistInputsToState);
    }
    if (ui.autoCheck) {
      ui.autoCheck.addEventListener("change", persistInputsToState);
    }
    if (ui.btnResetUrl) {
      ui.btnResetUrl.addEventListener("click", function () {
        if (ui.urlInput) ui.urlInput.value = "";
        if (ui.tokenInput) ui.tokenInput.value = "";
        persistInputsToState();
        syncInputsFromState();
        updateStatusUI("已恢复默认云端同步地址");
      });
    }
    if (ui.btnSyncNow) {
      ui.btnSyncNow.addEventListener("click", function () {
        syncNow({ silent: false, force: true });
      });
    }
    if (ui.btnSyncSkills) {
      ui.btnSyncSkills.addEventListener("click", function () {
        syncNow({ silent: false, force: true });
      });
    }
    if (ui.btnSyncPrompts) {
      ui.btnSyncPrompts.addEventListener("click", function () {
        syncNow({ silent: false, force: true });
      });
    }

    // 更新服务器地址改动时同步刷新默认同步地址提示
    var hubInputEl = $("updateHubUrl");
    if (hubInputEl && ui.urlInput) {
      hubInputEl.addEventListener("change", function () {
        ui.urlInput.placeholder = getDefaultUrl();
      });
    }

    // 启动后延迟静默同步，避免抢占首屏渲染
    if (isAutoEnabled(loadState())) {
      setTimeout(function () {
        syncNow({ silent: true, force: false });
      }, 1200);
    }

    return {
      syncNow: syncNow,
      markSkillDismissed: markSkillDismissed,
      markPromptDismissed: markPromptDismissed,
      clearDismissed: clearDismissed,
      getDefaultUrl: getDefaultUrl,
      refreshUI: syncInputsFromState
    };
  }

  var api = {
    init: create,
    _internal: {
      decodeApiEnvelope: decodeApiEnvelope,
      normalizeRemotePayload: normalizeRemotePayload,
      mergeLibrary: mergeLibrary,
      stableHash: stableHash,
      buildChangeSummary: buildChangeSummary,
      isHttpUrl: isHttpUrl
    }
  };

  root.QxfPresetSync = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
