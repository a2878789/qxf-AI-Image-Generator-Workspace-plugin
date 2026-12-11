/* 界面主题：跟随系统（Photoshop 里跟随 PS 界面颜色）/ 明亮 / 暗黑。
 * 三端共用、字节一致（与 updater.js 一样，改一份要同步另外两份）。
 * 原理：styles.css 里所有颜色都是 CSS 变量，默认暗色；<html>/<body> 带上 .theme-light 即切到明亮配色。
 * 选择立即生效并保存在本机 localStorage（不随「保存配置」按钮）。 */
(function (root) {
  "use strict";
  var KEY = "qxf_theme_v1";
  var MODES = { auto: 1, light: 1, dark: 1 };
  var mql = null;
  var listeners = [];

  function readMode() {
    try {
      var v = root.localStorage && root.localStorage.getItem(KEY);
      return MODES[v] ? v : "auto";
    } catch (_) {
      return "auto";
    }
  }
  function writeMode(mode) {
    try { root.localStorage && root.localStorage.setItem(KEY, mode); } catch (_) {}
  }

  // UXP（Photoshop）：document.theme 给出 PS 界面的四档颜色；浏览器内核：prefers-color-scheme
  function systemIsDark() {
    try {
      var t = root.document && root.document.theme;
      if (t && typeof t.getCurrent === "function") {
        var cur = String(t.getCurrent() || "");
        if (cur) return cur.indexOf("dark") >= 0; // darkest / dark → 暗；light / lightest → 亮
      }
    } catch (_) {}
    try {
      if (root.matchMedia) {
        if (!mql) mql = root.matchMedia("(prefers-color-scheme: dark)");
        if (mql && typeof mql.matches === "boolean") {
          // 某些内核不支持该媒体查询时 matches 恒为 false，再问一次 light 以区分“不支持”
          if (mql.matches) return true;
          var light = root.matchMedia("(prefers-color-scheme: light)");
          if (light && light.matches) return false;
        }
      }
    } catch (_) {}
    return true; // 无法判断时保持原来的暗色
  }

  function resolved(mode) {
    if (mode === "light") return "light";
    if (mode === "dark") return "dark";
    return systemIsDark() ? "dark" : "light";
  }

  function setClass(el, isLight) {
    if (!el) return;
    try {
      if (el.classList) {
        if (isLight) el.classList.add("theme-light");
        else el.classList.remove("theme-light");
        return;
      }
    } catch (_) {}
    var c = " " + (el.className || "") + " ";
    c = c.replace(/\s+theme-light\s+/g, " ");
    el.className = (isLight ? c + " theme-light" : c).replace(/^\s+|\s+$/g, "");
  }

  function apply() {
    var mode = readMode();
    var r = resolved(mode);
    var d = root.document;
    if (d) {
      setClass(d.documentElement, r === "light");
      setClass(d.body, r === "light");
    }
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](r, mode); } catch (_) {}
    }
    return r;
  }

  function watchSystem() {
    try {
      var t = root.document && root.document.theme;
      if (t && t.onUpdated && typeof t.onUpdated.addListener === "function") {
        t.onUpdated.addListener(function () { if (readMode() === "auto") apply(); });
      }
    } catch (_) {}
    try {
      if (root.matchMedia) {
        var m = mql || root.matchMedia("(prefers-color-scheme: dark)");
        mql = m;
        var fn = function () { if (readMode() === "auto") apply(); };
        if (m && typeof m.addEventListener === "function") m.addEventListener("change", fn);
        else if (m && typeof m.addListener === "function") m.addListener(fn);
      }
    } catch (_) {}
  }

  // 绑定设置页里的 <select>：改动立即生效
  function bindSelect(id) {
    var d = root.document;
    var sel = d && d.getElementById(id);
    if (!sel || sel.__qxfThemeBound) return;
    sel.__qxfThemeBound = true;
    sel.value = readMode();
    sel.addEventListener("change", function () {
      var v = MODES[sel.value] ? sel.value : "auto";
      writeMode(v);
      apply();
    });
  }

  var api = {
    get: readMode,
    set: function (mode) { writeMode(MODES[mode] ? mode : "auto"); return apply(); },
    resolved: function () { return resolved(readMode()); },
    apply: apply,
    bindSelect: bindSelect,
    onChange: function (fn) { if (typeof fn === "function") listeners.push(fn); }
  };
  root.QxfTheme = api;

  apply(); // 在 <head> 里尽早给 <html> 设置，避免先闪一下暗色
  watchSystem();
  var late = function () { apply(); bindSelect("themeMode"); };
  try {
    if (root.document && root.document.readyState === "loading") root.document.addEventListener("DOMContentLoaded", late);
  } catch (_) {}
  setTimeout(late, 0); // UXP 等不派发 DOMContentLoaded 的环境兜底（bindSelect 可重复调用）
})(typeof window !== "undefined" ? window : this);
