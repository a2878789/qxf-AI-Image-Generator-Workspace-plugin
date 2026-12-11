// WPS 加载项入口（Win / macOS 通用）：响应顶部功能区按钮并打开右侧任务窗格
function OnAddinLoad(ribbonUI) {
  if (typeof window.wps !== "undefined") {
    window.wps.ribbonUI = ribbonUI;
  }
  return true;
}

function OnGetEnabled() {
  return true;
}

function OnGetVisible() {
  return true;
}

function resolveTaskPanePath() {
  var isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent || "");
  var href = String(window.location.href || "").replace(/[?#].*$/, "");
  var dirUrl = href.replace(/[^/]*$/, "");

  // 1) macOS：必须传完整的 file:// 地址。
  //    旧版这里去掉了 file:// 只传 /Users/... ，新版 WPS（12.x）会把它当成 http://users/... 交给 Safari 打开，
  //    任务窗格因此一片空白。与 WPS 官方示例一致：用入口页面所在目录拼出 taskpane.html 的 URL。
  if (isMac && /^file:/i.test(href)) {
    return dirUrl + "taskpane.html";
  }

  // 2) 回退：用 WPS Env.GetAppDataPath() 拼出本地路径（Windows 一直走这里，行为保持不变）
  try {
    var appData = "";
    if (typeof wps !== "undefined" && wps.Env && typeof wps.Env.GetAppDataPath === "function") {
      appData = wps.Env.GetAppDataPath();
    } else if (typeof Application !== "undefined" && Application.Env && typeof Application.Env.GetAppDataPath === "function") {
      appData = Application.Env.GetAppDataPath();
    }
    if (appData) {
      appData = appData.replace(/\\/g, "/").replace(/\/+$/, "");
      if (isMac) {
        return "file://" + encodeURI(appData + "/.kingsoft/wps/jsaddons/WPS_AI_Studio_Word_1.0.0/taskpane.html");
      }
      if (appData.indexOf("/") === 0) {
        return appData + "/.kingsoft/wps/jsaddons/WPS_AI_Studio_Word_1.0.0/taskpane.html";
      }
      return appData + "/kingsoft/wps/jsaddons/WPS_AI_Studio_Word_1.0.0/taskpane.html";
    }
  } catch (_) {}

  // 3) 最后兜底：与入口页同目录（入口页若由 http 提供，同样适用）
  return dirUrl + "taskpane.html";
}

function OnOpenAIStudioWord() {
  try {
    var storeKey = "WPS_AI_Studio_Word_taskpane_id";
    var targetUrl = resolveTaskPanePath();
    var tsId = wps.PluginStorage.getItem(storeKey);
    if (tsId) {
      var existing = wps.GetTaskPane(tsId);
      // 旧版用错误地址建过窗格（显示空白）：地址变了就删掉重建，而不是只切换显示
      if (existing && wps.PluginStorage.getItem(storeKey + "_url") === targetUrl) {
        existing.Visible = !existing.Visible;
        return;
      }
      if (existing) {
        try { existing.Delete(); } catch (_) { try { existing.Visible = false; } catch (__) {} }
      }
    }

    var pane = wps.CreateTaskPane(targetUrl, "AI 配图工作台");
    if (!pane) {
      alert("CreateTaskPane 返回空，请检查路径是否存在:\n" + targetUrl);
      return;
    }

    wps.PluginStorage.setItem(storeKey, pane.ID);
    wps.PluginStorage.setItem(storeKey + "_url", targetUrl);
    pane.Width = 400;
    try {
      pane.DockPosition = (wps.Enum && wps.Enum.JSKsoEnum_msoCTPDockPositionRight) || 2;
    } catch (_) {}
    pane.Visible = true;
  } catch (err) {
    alert("打开 AI 配图工作台 失败:\n" + (err && err.message ? err.message : String(err)));
  }
}

window.OnAddinLoad = OnAddinLoad;
window.OnGetEnabled = OnGetEnabled;
window.OnGetVisible = OnGetVisible;
window.OnOpenAIStudioWord = OnOpenAIStudioWord;
