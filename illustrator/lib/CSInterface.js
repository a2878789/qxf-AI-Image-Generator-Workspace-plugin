/* Lightweight Adobe CEP CSInterface + Illustrator UI Theme Shim for theme.js */
(function (root) {
  "use strict";

  function CSInterface() {
    this.hostEnvironment = null;
    try {
      if (root.__adobe_cep__ && typeof root.__adobe_cep__.getHostEnvironment === "function") {
        this.hostEnvironment = JSON.parse(root.__adobe_cep__.getHostEnvironment());
      }
    } catch (_) {
      this.hostEnvironment = null;
    }
  }

  CSInterface.THEME_COLOR_CHANGED_EVENT = "com.adobe.csxs.events.ThemeColorChanged";

  CSInterface.prototype.getHostEnvironment = function () {
    try {
      if (root.__adobe_cep__ && typeof root.__adobe_cep__.getHostEnvironment === "function") {
        this.hostEnvironment = JSON.parse(root.__adobe_cep__.getHostEnvironment());
      }
    } catch (_) {}
    return this.hostEnvironment;
  };

  CSInterface.prototype.evalScript = function (script, callback) {
    var cb = typeof callback === "function" ? callback : function () {};
    if (root.__adobe_cep__ && typeof root.__adobe_cep__.evalScript === "function") {
      root.__adobe_cep__.evalScript(script, cb);
    } else {
      setTimeout(function () {
        cb("EvalScript error: CEP runtime not available");
      }, 0);
    }
  };

  CSInterface.prototype.addEventListener = function (type, listener, obj) {
    if (root.__adobe_cep__ && typeof root.__adobe_cep__.addEventListener === "function") {
      root.__adobe_cep__.addEventListener(type, listener, obj);
    }
  };

  CSInterface.prototype.removeEventListener = function (type, listener, obj) {
    if (root.__adobe_cep__ && typeof root.__adobe_cep__.removeEventListener === "function") {
      root.__adobe_cep__.removeEventListener(type, listener, obj);
    }
  };

  CSInterface.prototype.getSystemPath = function (pathType) {
    if (!root.__adobe_cep__ || typeof root.__adobe_cep__.getSystemPath !== "function") return "";
    var raw = root.__adobe_cep__.getSystemPath(pathType);
    if (!raw) return "";
    var path = decodeURI(raw);
    if (path.indexOf("file://") === 0) {
      path = path.replace(/^file:\/\//, "");
      // Windows: /C:/... -> C:/...
      if (/^\/[A-Za-z]:\//.test(path)) {
        path = path.slice(1);
      }
    }
    return path;
  };

  CSInterface.prototype.openURLInDefaultBrowser = function (url) {
    if (root.cep && root.cep.util && typeof root.cep.util.openURLInDefaultBrowser === "function") {
      return root.cep.util.openURLInDefaultBrowser(url);
    }
    if (root.__adobe_cep__ && typeof root.__adobe_cep__.openURLInDefaultBrowser === "function") {
      return root.__adobe_cep__.openURLInDefaultBrowser(url);
    }
    return -1;
  };

  CSInterface.SystemPath = {
    USER_DATA: "userData",
    COMMON_FILES: "commonFiles",
    MY_DOCUMENTS: "myDocuments",
    APPLICATION: "application",
    EXTENSION: "extension",
    HOST_APPLICATION: "hostApplication"
  };

  root.CSInterface = CSInterface;

  // 为 theme.js 提供无侵入的 document.theme 垫片，使「跟随界面颜色」原生支持 Illustrator 明暗切换
  try {
    var cs = new CSInterface();
    var themeListeners = [];

    function detectIllustratorThemeName() {
      try {
        var env = cs.getHostEnvironment();
        var bg = env && env.appSkinInfo && env.appSkinInfo.panelBackgroundColor && env.appSkinInfo.panelBackgroundColor.color;
        if (bg && typeof bg.red === "number") {
          var lum = 0.299 * bg.red + 0.587 * bg.green + 0.114 * bg.blue;
          if (lum < 70) return "darkest";
          if (lum < 128) return "dark";
          if (lum < 200) return "light";
          return "lightest";
        }
      } catch (_) {}
      return "dark";
    }

    if (root.document && !root.document.theme) {
      root.document.theme = {
        getCurrent: detectIllustratorThemeName,
        onUpdated: {
          addListener: function (fn) {
            if (typeof fn === "function") themeListeners.push(fn);
          }
        }
      };
      cs.addEventListener(CSInterface.THEME_COLOR_CHANGED_EVENT, function () {
        var name = detectIllustratorThemeName();
        for (var i = 0; i < themeListeners.length; i++) {
          try { themeListeners[i](name); } catch (_) {}
        }
      });
    }
  } catch (_) {}
})(typeof window !== "undefined" ? window : this);
