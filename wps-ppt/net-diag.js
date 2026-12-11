/* 连接诊断：一键判断「为什么连不上 AI 网关」，并给出能直接照做的修复办法。
 * 三端共用、字节一致（改一份要同步另外两份）。预设平台模式下按所选线路检测，自定义模式读取设置页的 #apiBaseUrl / #apiKey，
 * 自动绑定 #btnNetDiag（诊断）、#netDiagResult（结果）、#btnOpenLocalNet（打开 macOS「本地网络」设置）。
 *
 * 可能的原因与判断方式：
 *  - 网关正常：GET <Base URL>/models 有任何 HTTP 响应（401 = Key 不对，404 = 路径不对，但网络是通的）
 *  - 跨域（CORS）：WPS 面板是本地页面，网关必须返回 Access-Control-Allow-Origin。
 *      判断：普通请求失败、但 no-cors 探测成功 → 网络通、被跨域拦截 → 需在网关开启 CORS（一次配置，所有人生效）
 *  - macOS「本地网络」权限：与 Mac 同一网段的设备，需在 系统设置 → 隐私与安全性 → 本地网络 里允许 WPS / Photoshop
 *  - Photoshop + http + 域名：macOS 的 ATS 只放行「IP 地址」形式的 http；域名必须用 https，或改填 IP
 *  - 其他：地址/端口不对、没连公司网络、网关没启动 */
(function (root) {
  "use strict";
  var LOCAL_NET_URL = "x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork";

  function isUxp() {
    try { return typeof require === "function" && Boolean(require("uxp")); } catch (_) { return false; }
  }
  function appName() { return isUxp() ? "Photoshop" : "WPS Office"; }
  function isMac() {
    var n = (root.navigator && (root.navigator.platform || root.navigator.userAgent)) || "";
    if (/Mac/i.test(n)) return true;
    try { return require("os").platform() === "darwin"; } catch (_) { return false; }
  }
  function parse(url) {
    var m = /^(https?):\/\/(\[[^\]]+\]|[^\/:?#]+)(?::(\d+))?/i.exec(String(url || "").trim());
    return m ? { scheme: m[1].toLowerCase(), host: m[2].toLowerCase(), port: m[3] || "" } : null;
  }
  function isIp(host) { return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /^\[.*\]$/.test(host); }
  function isPrivate(host) {
    var m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
    if (m) {
      var a = +m[1], b = +m[2];
      return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
    }
    return /\.local$/.test(host) || host.indexOf(".") < 0;
  }
  function isLoopback(host) { return host === "localhost" || /^127\./.test(host) || host === "[::1]"; }
  function isNetworkError(err) {
    if (!err) return false;
    if (err.name === "AbortError") return false;
    var msg = String(err.message || err);
    return err.name === "TypeError" || /failed to fetch|network|load failed|could not connect|ERR_|ECONN|ETIMEDOUT|EHOSTUNREACH/i.test(msg);
  }
  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { var e = new Error("timeout"); e.name = "TimeoutError"; reject(e); }, ms);
      promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }
  function normBase(u) { return String(u || "").trim().replace(/\/+$/, ""); }

  // 失败时给出“该怎么办”的说明（不含网关正常的情况）
  function unreachableAdvice(info, timedOut) {
    var app = appName();
    var lines = [];
    if (isMac() && info && isPrivate(info.host) && !isLoopback(info.host)) {
      lines.push("① 若网关与本机在同一网段：macOS 需要允许 " + app + " 访问「本地网络」。打开「系统设置 → 隐私与安全性 → 本地网络」，打开「" + app + "」的开关，然后按 Cmd+Q 完全退出并重新打开 " + app + "。");
    }
    if (isUxp() && isMac() && info && info.scheme === "http" && !isIp(info.host) && !isLoopback(info.host)) {
      lines.push((lines.length ? "② " : "① ") + "Photoshop 在 macOS 上不允许用「域名 + http」访问：请把 Base URL 里的 " + info.host + " 换成网关的 IP 地址，或改用 https。");
    }
    lines.push((lines.length ? "· " : "") + "请确认电脑已连接公司网络（或 VPN），Base URL 的地址和端口正确，网关服务正在运行" + (timedOut ? "（本次请求超时未响应）" : "") + "。");
    return lines.join("\n");
  }

  // 生成失败时附加的一句话提示（供面板主脚本调用）
  function hint(err, url) {
    if (!isNetworkError(err)) return "";
    var info = parse(url);
    var where = info ? info.host + (info.port ? ":" + info.port : "") : "网关";
    return "无法连接到 " + where + "。请到「设置 → 连接诊断」一键排查原因（跨域 / 本地网络权限 / 地址错误）。";
  }

  function diagnose(baseUrl, apiKey) {
    var base = normBase(baseUrl);
    var info = parse(base);
    if (!info) return Promise.resolve({ level: "warn", text: "Base URL 格式不正确，应形如 https://api.openai.com/v1 或 https://api.example.com/v1。" });
    var headers = {};
    if (apiKey) headers.Authorization = "Bearer " + apiKey;
    var url = base + "/models";
    return withTimeout(root.fetch(url, { method: "GET", headers: headers }), 10000).then(function (res) {
      var s = res.status;
      if (s >= 200 && s < 300) return { level: "ok", text: "连接正常：网关已响应（HTTP " + s + "），可以正常使用。" };
      if (s === 401 || s === 403) return { level: "warn", text: "网络已连通，但网关拒绝了 API Key（HTTP " + s + "）。请检查 API Key 是否正确、是否过期。" };
      if (s === 404) return { level: "warn", text: "网络已连通，但 " + url + " 不存在（HTTP 404）。请检查 Base URL 是否需要以 /v1 结尾。" };
      return { level: "warn", text: "网络已连通，网关返回 HTTP " + s + "。网关本身可能有问题，请联系管理员。" };
    }, function (err) {
      var timedOut = err && err.name === "TimeoutError";
      if (!timedOut && !isNetworkError(err)) return { level: "warn", text: "请求失败：" + (err && err.message ? err.message : String(err)) };
      // UXP 不做跨域限制，no-cors 探测只在浏览器内核（WPS）里有意义
      if (isUxp() || timedOut) return { level: "warn", text: "无法连接到网关 " + info.host + (info.port ? ":" + info.port : "") + "。\n" + unreachableAdvice(info, timedOut) };
      return withTimeout(root.fetch(base + "/models", { method: "GET", mode: "no-cors" }), 6000).then(function () {
        return { level: "warn", text: "网络是通的，但网关没有允许跨域访问（CORS），WPS 面板的请求被拦截。\n这需要网关管理员配置一次（所有人随即生效）：让网关对所有请求返回\n  Access-Control-Allow-Origin: *\n  Access-Control-Allow-Headers: Authorization, Content-Type\n  Access-Control-Allow-Methods: GET, POST, OPTIONS\n并对 OPTIONS 预检请求直接返回 204。" };
      }, function (err2) {
        return { level: "warn", text: "无法连接到网关 " + info.host + (info.port ? ":" + info.port : "") + "。\n" + unreachableAdvice(info, err2 && err2.name === "TimeoutError") };
      });
    });
  }

  function openLocalNetworkSettings() {
    try {
      if (isUxp()) {
        var shell = require("uxp").shell;
        if (shell && typeof shell.openExternal === "function") {
          return Promise.resolve(shell.openExternal(LOCAL_NET_URL, "打开 macOS「本地网络」权限设置")).then(function () { return true; }, function () { return false; });
        }
      }
    } catch (_) {}
    try {
      if (root.wps && root.wps.OAAssist && typeof root.wps.OAAssist.ShellExecute === "function") {
        root.wps.OAAssist.ShellExecute(LOCAL_NET_URL);
        return Promise.resolve(true);
      }
    } catch (_) {}
    return Promise.resolve(false);
  }

  function byId(id) { return root.document ? root.document.getElementById(id) : null; }
  function show(el, level, text) {
    if (!el) return;
    el.textContent = text;
    el.className = "diag-box " + (level === "ok" ? "diag-ok" : level === "busy" ? "diag-busy" : "diag-warn");
  }

  function bind() {
    var btn = byId("btnNetDiag");
    var out = byId("netDiagResult");
    var lnBtn = byId("btnOpenLocalNet");
    if (!btn || btn.__qxfBound) return;
    btn.__qxfBound = true;
    if (lnBtn) {
      if (!isMac()) lnBtn.className += " hidden";
      lnBtn.addEventListener("click", function () {
        openLocalNetworkSettings().then(function (ok) {
          if (!ok) show(out, "warn", "请手动打开：系统设置 → 隐私与安全性 → 本地网络，打开「" + appName() + "」的开关，然后完全退出（Cmd+Q）并重新打开 " + appName() + "。");
        });
      });
    }
    btn.addEventListener("click", function () {
      var baseEl = byId("apiBaseUrl"), keyEl = byId("apiKey");
      var base = baseEl ? baseEl.value : "";
      var key = keyEl ? String(keyEl.value || "").trim() : "";
      var api = root.QxfApi;
      // 预设平台模式：地址按所选线路内置
      if (api && api.provider && api.provider() === "spinq") {
        if (api.collect) api.collect();
        var c = api.connection();
        base = c.baseUrl;
        key = c.apiKey;
        if (!key) { show(out, "warn", "请先填写 预设平台的 API Key。"); return; }
      }
      if (!String(base).trim()) { show(out, "warn", "请先填写 Base URL。"); return; }
      btn.disabled = true;
      show(out, "busy", "正在检测网关连接…（" + base + "）");
      diagnose(base, key).then(function (r) {
        show(out, r.level, r.text);
      }, function (e) {
        show(out, "warn", "诊断失败：" + (e && e.message ? e.message : String(e)));
      }).then(function () { btn.disabled = false; });
    });
  }

  root.QxfNet = { diagnose: diagnose, hint: hint, isNetworkError: isNetworkError, openLocalNetworkSettings: openLocalNetworkSettings, bind: bind };
  try {
    if (root.document && root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", bind);
  } catch (_) {}
  setTimeout(bind, 0);
})(typeof window !== "undefined" ? window : this);
