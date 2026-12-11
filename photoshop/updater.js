/*
 * AI Studio 插件更新模块（WPS 演示 / WPS 文字 / Photoshop 三端共用，三份文件必须保持完全一致）
 *
 * 能力：
 *  - 每天首次启动自动检查一次更新；发现新版本只在面板顶部提醒，绝不强制更新
 *  - 设置页可手动检查、切换更新通道（稳定版 / 测试版）、修改更新服务器
 *  - WPS：用户点击后下载新版文件 → 校验 SHA-256 → 备份旧文件 → 覆盖写入，失败自动回滚；完成后提示「重新加载」
 *  - Photoshop（UXP 插件目录不可写）：打开新版安装包下载页，由用户手动安装
 *
 * 更新源：局域网分发站 manifest.json（无需任何 Token），见 AI_UPDATE_CONFIG.hubBase。
 * 用法：
 *   window.QxfUpdater.init({ pluginKey: "wps_ppt", version: "1.2.0-beta.1", selfUpdate: true, bridge: BRIDGE, log: fn });
 */
(function () {
  "use strict";

  var CFG = window.AI_UPDATE_CONFIG || {};
  var DEFAULT_HUB = "";
  var MANIFEST_NAME = "manifest.json";
  var FETCH_TIMEOUT_MS = 10000;
  var FILE_TIMEOUT_MS = 30000;
  var ALLOWED_EXT = /\.(html|js|css|xml|json|txt|md)$/i;

  // ---------- 版本号比较（semver，含预发布标签） ----------
  var SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

  function parseVersion(v) {
    var m = SEMVER_RE.exec(String(v || "").trim());
    if (!m) return null;
    return {
      nums: [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)],
      pre: m[4] ? m[4].split(".") : []
    };
  }

  // 返回 1 / 0 / -1；任一方无法解析时按 0 处理（不提示更新）
  function compareVersions(a, b) {
    var pa = parseVersion(a);
    var pb = parseVersion(b);
    if (!pa || !pb) return 0;
    for (var i = 0; i < 3; i++) {
      if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] > pb.nums[i] ? 1 : -1;
    }
    if (!pa.pre.length && !pb.pre.length) return 0;
    if (!pa.pre.length) return 1; // 正式版 > 预发布版
    if (!pb.pre.length) return -1;
    var len = Math.max(pa.pre.length, pb.pre.length);
    for (var j = 0; j < len; j++) {
      var x = pa.pre[j];
      var y = pb.pre[j];
      if (x === undefined) return -1;
      if (y === undefined) return 1;
      var xn = /^\d+$/.test(x);
      var yn = /^\d+$/.test(y);
      if (xn && yn) {
        var xi = parseInt(x, 10);
        var yi = parseInt(y, 10);
        if (xi !== yi) return xi > yi ? 1 : -1;
      } else if (xn !== yn) {
        return xn ? -1 : 1;
      } else if (x !== y) {
        return x > y ? 1 : -1;
      }
    }
    return 0;
  }

  // ---------- SHA-256（纯 JS，不依赖 crypto.subtle，file:// / UXP 下均可用） ----------
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function sha256Hex(bytes) {
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var len = bytes.length;
    var padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
    padded.set(bytes);
    padded[len] = 0x80;
    var bitHi = Math.floor(len / 0x20000000);
    var bitLo = (len << 3) >>> 0;
    var dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 8, bitHi, false);
    dv.setUint32(padded.length - 4, bitLo, false);
    var w = new Uint32Array(64);
    for (var off = 0; off < padded.length; off += 64) {
      var t;
      for (t = 0; t < 16; t++) w[t] = dv.getUint32(off + t * 4, false);
      for (t = 16; t < 64; t++) {
        var s0 = ((w[t - 15] >>> 7) | (w[t - 15] << 25)) ^ ((w[t - 15] >>> 18) | (w[t - 15] << 14)) ^ (w[t - 15] >>> 3);
        var s1 = ((w[t - 2] >>> 17) | (w[t - 2] << 15)) ^ ((w[t - 2] >>> 19) | (w[t - 2] << 13)) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for (t = 0; t < 64; t++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & g);
        var t1 = (hh + S1 + ch + K[t] + w[t]) >>> 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) >>> 0;
        hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
      h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
    }
    var out = "";
    for (var i = 0; i < 8; i++) out += ("00000000" + h[i].toString(16)).slice(-8);
    return out;
  }

  // ---------- 工具 ----------
  function todayStr() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function $(id) { return document.getElementById(id); }

  function setText(el, text) { if (el) el.textContent = text; }

  function show(el, visible) {
    if (!el) return;
    if (visible) el.classList.remove("hidden");
    else el.classList.add("hidden");
  }

  function normalizeHub(url) {
    return String(url || "").trim().replace(/[?#].*$/, "").replace(/\/+$/, "").replace(/\/manifest\.json$/i, "");
  }

  function originOf(url) {
    var m = /^(https?:\/\/[^/]+)/i.exec(String(url || ""));
    return m ? m[1].toLowerCase() : "";
  }

  function isSafeRelPath(p) {
    if (typeof p !== "string" || !p || p.length > 120 || !ALLOWED_EXT.test(p)) return false;
    var segs = p.split("/");
    for (var i = 0; i < segs.length; i++) {
      if (!/^[A-Za-z0-9_][A-Za-z0-9_.\-]*$/.test(segs[i]) || segs[i].indexOf("..") >= 0) return false;
    }
    return true;
  }

  function withTimeout(ms) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (_) {} }, ms) : null;
    return {
      signal: ctl ? ctl.signal : undefined,
      done: function () { if (timer) clearTimeout(timer); }
    };
  }

  function friendlyError(err) {
    var msg = (err && err.message) || String(err || "未知错误");
    if (err && err.name === "AbortError") return "连接超时，请确认已接入公司内网";
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(msg)) {
      return "无法连接更新服务器（请确认已接入公司内网；macOS 如被系统拦截明文 HTTP，请点「下载页」手动下载）";
    }
    return msg;
  }

  async function fetchBytes(url, ms) {
    var t = withTimeout(ms);
    try {
      var res = await fetch(url, { cache: "no-store", signal: t.signal });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return new Uint8Array(await res.arrayBuffer());
    } finally {
      t.done();
    }
  }

  function utf8Decode(bytes) {
    if (typeof TextDecoder === "function") return new TextDecoder("utf-8").decode(bytes);
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    try { return decodeURIComponent(escape(s)); } catch (_) { return s; }
  }

  // ---------- 主体 ----------
  function create(opts) {
    var pluginKey = opts.pluginKey;
    var localVersion = opts.version;
    var selfUpdate = Boolean(opts.selfUpdate);
    var bridge = opts.bridge || {};
    var log = typeof opts.log === "function" ? opts.log : function () {};
    var STORE_KEY = "qxf_update_v1_" + pluginKey;

    var ui = {
      banner: $("updateBanner"),
      title: $("updateBannerTitle"),
      notes: $("updateBannerNotes"),
      btnDo: $("btnDoUpdate"),
      btnLater: $("btnDismissUpdate"),
      hubInput: $("updateHubUrl"),
      channelSel: $("updateChannel"),
      autoChk: $("autoCheckUpdate"),
      btnCheck: $("btnCheckUpdate"),
      btnPage: $("btnOpenDownloadPage"),
      hint: $("updateStatusHint"),
      curVer: $("updateCurrentVer")
    };

    var store = loadStore();
    var phase = "idle"; // idle | checking | available | downloading | applied
    var pending = null; // { release, channel, hubBase }
    var dismissedThisSession = false;
    var checking = false;

    function loadStore() {
      try {
        var raw = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
        return raw && typeof raw === "object" ? raw : {};
      } catch (_) {
        return {};
      }
    }
    function saveStore() {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (_) {}
    }

    function hubBase() {
      return normalizeHub(store.hubBase || CFG.hubBase || DEFAULT_HUB);
    }
    function autoEnabled() {
      if (typeof store.auto === "boolean") return store.auto;
      return CFG.autoCheckOnStart !== false;
    }
    // 通道：用户显式选择优先；否则当前安装的是预发布版则自动走测试通道
    function channel() {
      if (store.channel === "stable" || store.channel === "beta") return store.channel;
      var pv = parseVersion(localVersion);
      return pv && pv.pre.length ? "beta" : "stable";
    }

    function setHint(text, isError) {
      setText(ui.hint, text);
      if (ui.hint) ui.hint.classList.toggle("hint-error", Boolean(isError));
    }

    function renderBanner() {
      if (!ui.banner) return;
      if (phase === "idle" || phase === "checking") {
        show(ui.banner, false);
        return;
      }
      if (phase === "available" && dismissedThisSession) {
        show(ui.banner, false);
        return;
      }
      var rel = pending && pending.release;
      show(ui.banner, true);
      if (phase === "available" && rel) {
        setText(ui.title, "发现新版本 v" + rel.version + "（当前 v" + localVersion + "）");
        setText(ui.notes, rel.notes || "可随时更新，不会影响当前使用。");
        setText(ui.btnDo, selfUpdate ? "立即更新" : "下载新版");
        if (ui.btnDo) ui.btnDo.disabled = false;
        setText(ui.btnLater, "稍后");
        show(ui.btnLater, true);
      }
    }

    // ---------- 检查更新 ----------
    async function check(manual) {
      if (checking || phase === "downloading" || phase === "applied") return;
      checking = true;
      if (ui.btnCheck) ui.btnCheck.disabled = true;
      if (manual) setHint("正在检查更新…", false);
      try {
        var base = hubBase();
        if (!/^https?:\/\//i.test(base)) throw new Error("更新服务器地址无效，应以 http:// 或 https:// 开头");
        var t = withTimeout(FETCH_TIMEOUT_MS);
        var manifest;
        try {
          var res = await fetch(base + "/" + MANIFEST_NAME + "?t=" + Date.now(), { cache: "no-store", signal: t.signal });
          if (!res.ok) throw new Error("HTTP " + res.status);
          manifest = await res.json();
        } finally {
          t.done();
        }
        store.lastCheckDay = todayStr();
        saveStore();

        var best = pickRelease(manifest, base);
        if (!best) {
          setHint("已是最新版 v" + localVersion + "（通道：" + channelLabel() + "）", false);
          if (phase === "available") { phase = "idle"; pending = null; }
          store.found = null;
          saveStore();
          renderBanner();
          return;
        }
        pending = { release: best, hubBase: base };
        phase = "available";
        store.found = { release: best, hubBase: base };
        if (manual) {
          dismissedThisSession = false;
          store.dismissed = null;
        } else if (isDismissedToday(best.version)) {
          dismissedThisSession = true;
        }
        saveStore();
        setHint("发现新版本 v" + best.version, false);
        renderBanner();
      } catch (err) {
        var msg = friendlyError(err);
        log("检查更新失败: " + msg, true);
        if (manual) setHint("检查失败：" + msg, true);
        else setHint("自动检查更新失败（下次启动重试）", true);
      } finally {
        checking = false;
        if (ui.btnCheck) ui.btnCheck.disabled = false;
      }
    }

    // 当天已点「稍后」的版本不再重复提醒（次日或有更新的版本会再次提醒）
    function isDismissedToday(version) {
      var d = store.dismissed;
      return Boolean(d && d.day === todayStr() && d.version === version);
    }

    // 同一天内再次启动：不重复请求网络，直接用当天缓存的结果恢复提醒
    function restoreFromCache() {
      var found = store.found;
      if (!found || !found.release || !found.hubBase) return false;
      var r = found.release;
      if (!parseVersion(r.version) || compareVersions(r.version, localVersion) <= 0) {
        store.found = null;
        saveStore();
        return false;
      }
      if (!validateRelease(r, found.hubBase)) return false;
      pending = { release: r, hubBase: found.hubBase };
      phase = "available";
      dismissedThisSession = isDismissedToday(r.version);
      setHint("发现新版本 v" + r.version, false);
      renderBanner();
      return true;
    }

    function channelLabel() {
      return channel() === "beta" ? "测试版" : "稳定版";
    }

    // 从 manifest 中挑选比当前更新的发布；不合法的条目一律忽略
    function pickRelease(manifest, base) {
      if (!manifest || typeof manifest !== "object" || !manifest.plugins) throw new Error("manifest 格式不正确");
      var entry = manifest.plugins[pluginKey];
      if (!entry || !entry.channels) throw new Error("manifest 中没有本插件（" + pluginKey + "）");
      var cands = [];
      if (entry.channels.stable) cands.push(entry.channels.stable);
      if (channel() === "beta" && entry.channels.beta) cands.push(entry.channels.beta);
      var best = null;
      for (var i = 0; i < cands.length; i++) {
        var r = cands[i];
        if (!r || !parseVersion(r.version)) continue;
        if (!validateRelease(r, base)) continue;
        if (!best || compareVersions(r.version, best.version) > 0) best = r;
      }
      if (best && compareVersions(best.version, localVersion) > 0) return best;
      return null;
    }

    function validateRelease(r, base) {
      var origin = originOf(base);
      if (selfUpdate) {
        if (!Array.isArray(r.files) || r.files.length === 0) return false;
        if (originOf(r.baseUrl) !== origin) return false;
        for (var i = 0; i < r.files.length; i++) {
          var f = r.files[i];
          if (!f || !isSafeRelPath(f.path) || !/^[0-9a-f]{64}$/i.test(String(f.sha256 || ""))) return false;
        }
        return true;
      }
      var dl = r.downloadUrl || (r.zip && r.zip.url);
      return Boolean(dl && originOf(dl) === origin);
    }

    // ---------- 执行更新 ----------
    async function apply() {
      if (phase === "applied") {
        window.location.reload();
        return;
      }
      if (!pending || phase === "downloading") return;
      var rel = pending.release;

      if (!selfUpdate) {
        try {
          var url = rel.downloadUrl || rel.zip.url;
          if (typeof bridge.openExternalUrl === "function") await bridge.openExternalUrl(url);
          else window.open(url, "_blank");
          setText(ui.notes, "已在浏览器中打开下载页：请下载安装程序并运行，选择「修复」覆盖更新，然后重启 Photoshop。");
        } catch (err) {
          setText(ui.notes, "无法打开下载链接：" + friendlyError(err) + "；请点设置页「下载页」手动下载。");
        }
        return;
      }

      phase = "downloading";
      if (ui.btnDo) ui.btnDo.disabled = true;
      show(ui.btnLater, false);
      setText(ui.btnDo, "更新中…");
      var written = [];
      var backups = {};
      try {
        var files = rel.files;
        var staged = [];
        for (var i = 0; i < files.length; i++) {
          setText(ui.notes, "正在下载 (" + (i + 1) + "/" + files.length + ")：" + files[i].path);
          var bytes = await fetchBytes(rel.baseUrl.replace(/\/+$/, "") + "/" + files[i].path + "?t=" + Date.now(), FILE_TIMEOUT_MS);
          if (typeof files[i].bytes === "number" && files[i].bytes !== bytes.length) {
            throw new Error(files[i].path + " 大小不一致（预期 " + files[i].bytes + "，实际 " + bytes.length + "）");
          }
          if (sha256Hex(bytes).toLowerCase() !== String(files[i].sha256).toLowerCase()) {
            throw new Error(files[i].path + " 校验失败（SHA-256 不一致），已中止更新");
          }
          staged.push({ path: files[i].path, text: utf8Decode(bytes) });
        }

        setText(ui.notes, "校验通过，正在写入…");
        if (typeof bridge.readAddonTextFile === "function") {
          for (var b = 0; b < staged.length; b++) {
            try { backups[staged[b].path] = bridge.readAddonTextFile(staged[b].path); } catch (_) { backups[staged[b].path] = null; }
          }
        }
        for (var w = 0; w < staged.length; w++) {
          bridge.overwriteAddonTextFile(staged[w].path, staged[w].text);
          written.push(staged[w].path);
        }

        phase = "applied";
        store.found = null;
        saveStore();
        var needRestart = staged.some(function (s) { return s.path === "main.js" || s.path === "ribbon.xml"; });
        setText(ui.title, "已更新至 v" + rel.version);
        setText(ui.notes, needRestart ? "更新完成。功能区文件有变化，请完全退出并重启 WPS 后生效。" : "更新完成，点击「重新加载」立即生效。");
        setText(ui.btnDo, "重新加载");
        if (ui.btnDo) ui.btnDo.disabled = false;
        show(ui.btnLater, false);
        setHint("已更新至 v" + rel.version + "，重新加载后生效", false);
        log("自动更新成功 → v" + rel.version, false);
      } catch (err) {
        // 回滚：把已写入的文件恢复为旧内容（旧文件不存在则保留，不影响运行）
        var rollbackFail = 0;
        for (var r = 0; r < written.length; r++) {
          var old = backups[written[r]];
          if (typeof old === "string" && old.length > 0) {
            try { bridge.overwriteAddonTextFile(written[r], old); } catch (_) { rollbackFail++; }
          }
        }
        phase = "available";
        var m = friendlyError(err);
        setText(ui.title, "更新失败，当前版本未受影响");
        setText(ui.notes, m + (rollbackFail ? "（有 " + rollbackFail + " 个文件回滚失败，请重新安装）" : (written.length ? "（已自动回滚）" : "")));
        setText(ui.btnDo, "重试");
        if (ui.btnDo) ui.btnDo.disabled = false;
        show(ui.btnLater, true);
        show(ui.banner, true);
        log("自动更新失败: " + m, true);
      }
    }

    // ---------- UI 绑定 ----------
    function bind() {
      if (ui.curVer) setText(ui.curVer, "当前 v" + localVersion);
      if (ui.hubInput) ui.hubInput.value = store.hubBase || CFG.hubBase || DEFAULT_HUB;
      if (ui.channelSel) ui.channelSel.value = store.channel === "stable" || store.channel === "beta" ? store.channel : "auto";
      if (ui.autoChk) ui.autoChk.checked = autoEnabled();
      setHint("通道：" + channelLabel(), false);

      if (ui.hubInput) {
        ui.hubInput.addEventListener("change", function () {
          var v = normalizeHub(ui.hubInput.value);
          store.hubBase = v && v !== normalizeHub(CFG.hubBase || DEFAULT_HUB) ? v : "";
          saveStore();
          ui.hubInput.value = v || normalizeHub(CFG.hubBase || DEFAULT_HUB);
        });
      }
      if (ui.channelSel) {
        ui.channelSel.addEventListener("change", function () {
          store.channel = ui.channelSel.value === "auto" ? "" : ui.channelSel.value;
          saveStore();
          setHint("更新通道已切换为：" + channelLabel(), false);
        });
      }
      if (ui.autoChk) {
        ui.autoChk.addEventListener("change", function () {
          store.auto = ui.autoChk.checked;
          saveStore();
        });
      }
      if (ui.btnCheck) ui.btnCheck.addEventListener("click", function () { check(true); });
      if (ui.btnDo) ui.btnDo.addEventListener("click", function () { apply(); });
      if (ui.btnLater) {
        ui.btnLater.addEventListener("click", function () {
          dismissedThisSession = true;
          if (pending && pending.release) {
            store.dismissed = { day: todayStr(), version: pending.release.version };
            saveStore();
          }
          renderBanner();
        });
      }
      if (ui.btnPage) {
        ui.btnPage.addEventListener("click", function () {
          // 下载页是分发站首页（站点根目录），不是插件子目录
          var url = (originOf(hubBase()) || hubBase()) + "/";
          try {
            if (typeof bridge.openExternalUrl === "function") bridge.openExternalUrl(url);
            else window.open(url, "_blank");
          } catch (err) {
            setHint("无法打开浏览器：" + friendlyError(err), true);
          }
        });
      }
    }

    // 每天首次启动自动检查一次；失败不记当天，下次启动再试
    function autoCheckOnStart() {
      if (!autoEnabled()) return;
      if (store.lastCheckDay === todayStr()) {
        restoreFromCache();
        return;
      }
      setTimeout(function () { check(false); }, 1500);
    }

    bind();
    return {
      check: check,
      apply: apply,
      autoCheckOnStart: autoCheckOnStart,
      _test: { compareVersions: compareVersions, sha256Hex: sha256Hex, isSafeRelPath: isSafeRelPath, pickRelease: pickRelease, state: function () { return { phase: phase, store: store }; } }
    };
  }

  window.QxfUpdater = {
    init: function (opts) {
      try {
        var u = create(opts);
        u.autoCheckOnStart();
        return u;
      } catch (err) {
        if (typeof console !== "undefined") console.error("QxfUpdater init failed", err);
        return null;
      }
    },
    compareVersions: compareVersions,
    sha256Hex: sha256Hex,
    isSafeRelPath: isSafeRelPath,
    _create: create
  };
})();
