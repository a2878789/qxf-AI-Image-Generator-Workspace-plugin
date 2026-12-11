// WPS 文字（Word）原生交互桥接模块：读取选中文案/当前段、一键插图到光标位置
(function () {
  const IS_MAC = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent || "");
  const SEP = IS_MAC ? "/" : "\\";

  function joinPath() {
    const parts = Array.from(arguments).filter(Boolean).map((p) => String(p));
    if (parts.length === 0) return "";
    let out = parts[0].replace(/[\\/]+$/, "");
    for (let i = 1; i < parts.length; i++) {
      const seg = parts[i].replace(/^[\\/]+/, "").replace(/[\\/]+$/, "");
      if (seg) out += SEP + seg;
    }
    return out;
  }
  function getWpsApp() {
    if (typeof window.wps === "undefined") {
      throw new Error("未检测到 WPS 运行环境，请在 WPS 文字客户端内使用此面板");
    }
    if (typeof window.wps.WpsApplication === "function") {
      return window.wps.WpsApplication();
    }
    if (window.Application) {
      return window.Application;
    }
    throw new Error("无法获取 WPS 文字（WpsApplication）对象");
  }

  function getActiveDoc() {
    const app = getWpsApp();
    const doc = app.ActiveDocument;
    if (!doc) {
      throw new Error("当前没有打开的 Word 文档，请先新建或打开文档");
    }
    return { app, doc };
  }

  function getTempDir() {
    let dir = "";
    try {
      if (window.wps && wps.Env && typeof wps.Env.GetTempPath === "function") {
        dir = wps.Env.GetTempPath();
      }
    } catch (_) {}
    if (!dir) {
      // 系统临时目录取不到时，退回用户数据目录下的自有临时目录（普通用户必然可写）
      try {
        if (window.wps && wps.Env && typeof wps.Env.GetAppDataPath === "function") {
          const appData = wps.Env.GetAppDataPath();
          if (appData) {
            const normBase = normalizeWinDir(appData);
            dir = IS_MAC
              ? joinPath(normBase, ".kingsoft", "wps", "ai_studio_tmp")
              : joinPath(normBase, "kingsoft", "wps", "ai_studio_tmp");
          }
        }
      } catch (_) {}
    }
    if (!dir) dir = IS_MAC ? "/tmp" : "C:\\Windows\\Temp";
    if (!dir.endsWith("\\") && !dir.endsWith("/")) dir += SEP;
    return dir;
  }

  function writeBinaryFile(filePath, binaryStr) {
    const fs = window.wps && wps.FileSystem;
    if (!fs) throw new Error("当前 WPS 版本不支持 FileSystem 接口");
    if (typeof fs.writeAsBinaryString === "function") {
      fs.writeAsBinaryString(filePath, binaryStr);
      return;
    }
    if (typeof fs.WriteFile === "function") {
      // 文本接口按 UTF-8 编码写入，二进制里 >=0x80 的字节会被改写从而损坏图片，
      // 只有确认为 Latin-1（每字节一字符）时才允许降级使用。
      if (!isLatin1String(binaryStr)) {
        throw new Error("当前 WPS 版本缺少二进制写入接口，无法保存图片文件");
      }
      fs.WriteFile(filePath, binaryStr);
      return;
    }
    throw new Error("当前 WPS 缺少二进制写入方法");
  }

  function removeFileQuietly(filePath) {
    try {
      const fs = window.wps && wps.FileSystem;
      if (fs && typeof fs.Remove === "function") fs.Remove(filePath);
    } catch (_) {}
  }

  function base64ToArrayBuffer(base64Str) {
    const clean = base64Str.includes(",") ? base64Str.split(",")[1] : base64Str;
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function getActiveDocInfo() {
    try {
      const app = getWpsApp();
      const doc = app.ActiveDocument;
      if (!doc) return { key: "__global__", title: "未打开文档" };
      const name = doc.Name || "文字文档";
      return { key: `wps_doc_${name}`, title: name };
    } catch (_) {
      return { key: "__global__", title: "预览模式" };
    }
  }

  // 读取选中文字；若未选中则读取光标所在段落；若段落为空则读取文档开头
  function extractSelectedOrDocText() {
    const { app, doc } = getActiveDoc();
    let txt = "";
    try {
      if (app.Selection && app.Selection.Text) {
        txt = String(app.Selection.Text).replace(/[\r\x07]+/g, "\n").trim();
      }
    } catch (_) {}

    if (!txt) {
      try {
        if (app.Selection && app.Selection.Paragraphs && app.Selection.Paragraphs.Count > 0) {
          txt = String(app.Selection.Paragraphs.Item(1).Range.Text || "").replace(/[\r\x07]+/g, "\n").trim();
        }
      } catch (_) {}
    }

    if (!txt) {
      try {
        if (doc.Content && doc.Content.Text) {
          txt = String(doc.Content.Text).replace(/[\r\x07]+/g, "\n").trim().slice(0, 400);
        }
      } catch (_) {}
    }

    return txt;
  }

  // 将生成的图片插入到 Word 光标位置（自动适配 A4 版心宽度）
  async function insertImageAtCursor(dataUrl, options = {}) {
    const { maxWidthPt = 415 } = options;
    const { app, doc } = getActiveDoc();

    const isJpeg = dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg");
    const ext = isJpeg ? "jpg" : "png";
    const cleanB64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
    const binaryStr = atob(cleanB64);

    const tempPath = `${getTempDir()}wps_word_ai_${Date.now()}.${ext}`;
    writeBinaryFile(tempPath, binaryStr);

    try {
      let inlineShape = null;
      // 方式 1: 直接在当前光标处插入嵌入式图片（排版最稳）
      if (app.Selection && app.Selection.InlineShapes && typeof app.Selection.InlineShapes.AddPicture === "function") {
        inlineShape = app.Selection.InlineShapes.AddPicture(tempPath, false, true);
      } else if (doc.InlineShapes && typeof doc.InlineShapes.AddPicture === "function") {
        const range = app.Selection ? app.Selection.Range : doc.Content;
        inlineShape = doc.InlineShapes.AddPicture(tempPath, false, true, range);
      } else if (doc.Shapes && typeof doc.Shapes.AddPicture === "function") {
        inlineShape = doc.Shapes.AddPicture(tempPath, false, true);
      } else {
        throw new Error("当前 WPS 文字版本不支持 AddPicture 接口，请点「下载」手动插入");
      }

      // 自动约束最大宽度避免超出页面左右边距
      if (inlineShape && Number(inlineShape.Width) > maxWidthPt) {
        try {
          inlineShape.LockAspectRatio = -1;
          inlineShape.Width = maxWidthPt;
        } catch (_) {}
      }
    } finally {
      removeFileQuietly(tempPath);
    }
  }


  function toFileUrl(filePath) {
    const norm = String(filePath || "").replace(/\\/g, "/");
    if (norm.startsWith("/")) return "file://" + encodeURI(norm);
    return "file:///" + encodeURI(norm.replace(/^\/+/, ""));
  }

  function isLatin1String(str) {
    for (let i = 0; i < str.length; i++) {
      if (str.charCodeAt(i) > 255) return false;
    }
    return true;
  }

  function loadImageViaCanvas(fileUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || img.width;
          canvas.height = img.naturalHeight || img.height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL("image/png").split(",")[1]);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error("加载本地图片失败"));
      img.src = fileUrl + "?t=" + Date.now();
    });
  }

  async function readLocalImageAsBase64(filePath) {
    const fs = window.wps && wps.FileSystem;
    if (fs && typeof fs.readAsBase64String === "function") {
      try {
        const b64 = fs.readAsBase64String(filePath);
        if (b64) return b64.includes(",") ? b64.split(",")[1] : b64;
      } catch (_) {}
    }
    if (fs && typeof fs.readAsBinaryString === "function") {
      try {
        const bin = fs.readAsBinaryString(filePath);
        if (bin && isLatin1String(bin)) return btoa(bin);
      } catch (_) {}
    }
    const fileUrl = toFileUrl(filePath);
    try {
      const res = await fetch(fileUrl);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        if (buf && buf.byteLength > 0) return arrayBufferToBase64(buf);
      }
    } catch (_) {}
    return await loadImageViaCanvas(fileUrl);
  }

  // =========================
  // 本地磁盘持久化聊天与生图记录（支持自定义保存文件夹）
  // =========================
  const CUSTOM_DIR_KEY = "wps_word_ai_history_dir_v1";

  function normalizeWinDir(p) {
    const trimmed = String(p || "").trim();
    if (!trimmed) return "";
    if (IS_MAC || trimmed.startsWith("/")) {
      return "/" + trimmed.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
    }
    return trimmed.replace(/\//g, "\\").replace(/\\+$/, "");
  }

  function ensureDirRecursive(dirPath) {
    const fs = window.wps && wps.FileSystem;
    if (!fs) return;
    const norm = normalizeWinDir(dirPath);
    if (!norm) return;
    const isPosix = norm.startsWith("/");
    const isUnc = !isPosix && norm.startsWith("\\\\");
    const parts = norm.split(isPosix ? "/" : "\\").filter(Boolean);
    if (parts.length === 0) return;
    // UNC 路径必须以两个反斜杠开头，否则会被当成相对路径写到当前目录
    let cur = isPosix ? "" : isUnc ? "\\\\" + parts[0] : parts[0];
    const startIdx = isPosix ? 0 : 1;
    for (let i = startIdx; i < parts.length; i++) {
      cur = isPosix ? (cur + "/" + parts[i]) : (cur + "\\" + parts[i]);
      let exists = false;
      try {
        if (typeof fs.existsSync === "function") exists = fs.existsSync(cur);
        else if (typeof fs.Exists === "function") exists = fs.Exists(cur);
      } catch (_) {}
      if (!exists) {
        try {
          if (typeof fs.mkdirSync === "function") fs.mkdirSync(cur);
          else if (typeof fs.Mkdir === "function") fs.Mkdir(cur);
        } catch (_) {}
      }
    }
  }

  function getDefaultHistoryDir() {
    let base = "";
    try {
      if (window.wps && wps.Env && typeof wps.Env.GetAppDataPath === "function") {
        base = wps.Env.GetAppDataPath();
      }
    } catch (_) {}
    if (!base) base = getTempDir();
    const normBase = normalizeWinDir(base);
    if (IS_MAC || normBase.startsWith("/")) {
      return joinPath(normBase, ".kingsoft", "wps", "ai_studio_history", "word");
    }
    return joinPath(normBase, "kingsoft", "wps", "ai_studio_history", "word");
  }

  function getHistoryRootDir() {
    const custom = normalizeWinDir(localStorage.getItem(CUSTOM_DIR_KEY) || "");
    const dir = custom || getDefaultHistoryDir();
    ensureDirRecursive(dir);
    return { dir, isCustom: Boolean(custom), pathLabel: dir };
  }

  function setCustomHistoryDir(dirPath) {
    const norm = normalizeWinDir(dirPath);
    if (!norm) throw new Error("路径不能为空");
    ensureDirRecursive(norm);
    localStorage.setItem(CUSTOM_DIR_KEY, norm);
    return { dir: norm, isCustom: true, pathLabel: norm };
  }

  function pickCustomHistoryFolder() {
    try {
      const app = typeof getWppApp === "function" ? getWppApp() : getWpsApp();
      if (app && typeof app.FileDialog === "function") {
        // msoFileDialogFolderPicker = 4
        const dlg = app.FileDialog(4);
        dlg.Title = "选择 AI 聊天与生图记录保存文件夹";
        if (dlg.Show() === -1 && dlg.SelectedItems && dlg.SelectedItems.Count > 0) {
          const selected = dlg.SelectedItems.Item(1);
          return setCustomHistoryDir(selected);
        }
        return null;
      }
    } catch (err) {
      const detail = err && err.message ? err.message : String(err);
      throw new Error(`${detail}（也可直接在上方输入框粘贴文件夹路径后点「应用路径」）`);
    }
    throw new Error("当前 WPS 不支持弹窗选文件夹，请直接在上方输入框粘贴文件夹路径后点「应用路径」");
  }

  function resetHistoryFolder() {
    localStorage.removeItem(CUSTOM_DIR_KEY);
    return getHistoryRootDir();
  }

  function writeTextFile(filePath, text) {
    const fs = window.wps && wps.FileSystem;
    if (!fs) throw new Error("当前 WPS 版本不支持 FileSystem 接口");
    if (typeof fs.writeFileString === "function") {
      fs.writeFileString(filePath, text);
      return;
    }
    if (typeof fs.WriteFile === "function") {
      fs.WriteFile(filePath, text);
      return;
    }
    throw new Error("当前 WPS 缺少文本写入方法");
  }

  function readTextFile(filePath) {
    const fs = window.wps && wps.FileSystem;
    if (!fs) return null;
    try {
      if (typeof fs.readFileString === "function") return fs.readFileString(filePath);
      if (typeof fs.ReadFile === "function") return fs.ReadFile(filePath);
    } catch (_) {}
    return null;
  }

  async function saveImageToHistoryDir(dataUrl, prefix = "gen") {
    const { dir } = getHistoryRootDir();
    const imgDir = joinPath(dir, "images");
    ensureDirRecursive(imgDir);
    const isJpeg = dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg");
    const isWebp = dataUrl.startsWith("data:image/webp");
    const ext = isJpeg ? "jpg" : isWebp ? "webp" : "png";
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const rand = Math.random().toString(36).slice(2, 6);
    const fileName = `${prefix}_${stamp}_${rand}.${ext}`;
    const fullPath = joinPath(imgDir, fileName);
    const cleanB64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
    writeBinaryFile(fullPath, atob(cleanB64));
    return `images/${fileName}`;
  }

  async function loadImageFromHistoryDir(relPath) {
    if (!relPath) return null;
    try {
      const { dir } = getHistoryRootDir();
      const fullPath = joinPath(dir, relPath.replace(/\//g, SEP));
      const b64 = await readLocalImageAsBase64(fullPath);
      if (!b64) return null;
      const lower = relPath.toLowerCase();
      const mime = lower.endsWith(".jpg") || lower.endsWith(".jpeg") ? "image/jpeg" : lower.endsWith(".webp") ? "image/webp" : "image/png";
      return `data:${mime};base64,${b64}`;
    } catch (_) {
      return null;
    }
  }

  async function writeHistoryIndex(data) {
    const { dir } = getHistoryRootDir();
    ensureDirRecursive(dir);
    const filePath = joinPath(dir, "history.json");
    const text = JSON.stringify(data, null, 2);
    // 覆盖前留一份上一次的副本，写坏或误清空还能找回
    const previous = readTextFile(filePath);
    if (previous) {
      try {
        writeTextFile(joinPath(dir, "history.json.bak"), previous);
      } catch (_) {}
    }
    writeTextFile(joinPath(dir, "history.json.tmp"), text);
    writeTextFile(filePath, text);
    removeFileQuietly(joinPath(dir, "history.json.tmp"));
  }

  async function readHistoryIndex() {
    const { dir } = getHistoryRootDir();
    const filePath = joinPath(dir, "history.json");
    const raw = readTextFile(filePath);
    // 文件不存在（或为空）视为「还没有历史」，这不算错误
    if (raw === null || raw === undefined || raw === "") return null;
    try {
      return JSON.parse(raw);
    } catch (err) {
      // 内容损坏必须抛出，让上层停止自动保存，避免用内存里的内容覆盖掉磁盘文件
      const backup = joinPath(dir, "history.corrupt-" + Date.now() + ".json");
      try {
        writeTextFile(backup, raw);
      } catch (_) {}
      throw new Error("history.json 内容损坏，已备份为 " + backup + "（" + (err && err.message ? err.message : err) + "）");
    }
  }


  async function saveDataUrlToLocalDisk(dataUrl, prefix = "AI_Image") {
    const isJpeg = dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg");
    const isWebp = dataUrl.startsWith("data:image/webp");
    const ext = isJpeg ? "jpg" : isWebp ? "webp" : "png";
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const fileName = `${prefix}_${stamp}.${ext}`;
    const cleanB64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;

    // 1) 优先弹出系统“另存为”对话框（msoFileDialogSaveAs = 2）
    try {
      const app = typeof getWppApp === "function" ? getWppApp() : getWpsApp();
      if (app && typeof app.FileDialog === "function") {
        const dlg = app.FileDialog(2);
        dlg.Title = "保存生成的图片到本地";
        try { dlg.InitialFileName = fileName; } catch (_) {}
        if (dlg.Show() === -1 && dlg.SelectedItems && dlg.SelectedItems.Count > 0) {
          let targetPath = dlg.SelectedItems.Item(1);
          if (!/\.(png|jpe?g|webp)$/i.test(targetPath)) targetPath += `.${ext}`;
          writeBinaryFile(targetPath, atob(cleanB64));
          return targetPath;
        }
        return null;
      }
    } catch (_) {}

    // 2) 回退：直接保存到已配置的历史目录下的 downloads/ 文件夹并返回完整路径
    const { dir } = getHistoryRootDir();
    const dlDir = joinPath(dir, "downloads");
    ensureDirRecursive(dlDir);
    const fallbackPath = joinPath(dlDir, fileName);
    writeBinaryFile(fallbackPath, atob(cleanB64));
    return fallbackPath;
  }


  // 获取当前 WPS 插件自身安装目录并覆写文件实现一键联网自更新
  function getAddonInstallDir() {
    let appData = "";
    try {
      if (window.wps && wps.Env && typeof wps.Env.GetAppDataPath === "function") {
        appData = wps.Env.GetAppDataPath();
      }
    } catch (_) {}
    if (appData) {
      const norm = normalizeWinDir(appData);
      if (IS_MAC || norm.startsWith("/")) {
        return joinPath(norm, ".kingsoft", "wps", "jsaddons", "WPS_AI_Studio_Word_1.0.0");
      }
      return joinPath(norm, "kingsoft", "wps", "jsaddons", "WPS_AI_Studio_Word_1.0.0");
    }
    throw new Error("无法定位 WPS 插件安装目录");
  }

  function assertSafeAddonRelPath(relPath) {
    if (typeof relPath !== "string" || !relPath || relPath.length > 120) throw new Error("非法的插件文件路径");
    const segs = relPath.split("/");
    for (const seg of segs) {
      if (!/^[A-Za-z0-9_][A-Za-z0-9_.\-]*$/.test(seg) || seg.indexOf("..") >= 0) {
        throw new Error("非法的插件文件路径: " + relPath);
      }
    }
  }

  function ensureAddonSubDir(installDir, relPath) {
    const idx = relPath.lastIndexOf("/");
    if (idx > 0) ensureDirRecursive(joinPath(installDir, relPath.slice(0, idx)));
  }

  // 读取插件自身已安装的文本文件；不存在或读取失败返回 null（供更新回滚使用）
  function readAddonTextFile(relPath) {
    assertSafeAddonRelPath(relPath);
    const text = readTextFile(joinPath(getAddonInstallDir(), relPath));
    return typeof text === "string" ? text : null;
  }

  function overwriteAddonTextFile(relPath, content) {
    assertSafeAddonRelPath(relPath);
    if (typeof content !== "string") throw new Error("更新内容无效");
    const installDir = getAddonInstallDir();
    ensureDirRecursive(installDir);
    ensureAddonSubDir(installDir, relPath);
    writeTextFile(joinPath(installDir, relPath), content);
    // 同步镜像 main.js 到 js/main.js
    if (relPath === "main.js") {
      const jsDir = joinPath(installDir, "js");
      ensureDirRecursive(jsDir);
      writeTextFile(joinPath(jsDir, "main.js"), content);
    }
  }

  window.WPS_WORD_BRIDGE = {
    base64ToArrayBuffer,
    arrayBufferToBase64,
    getActiveDocInfo,
    extractSelectedOrDocText,
    insertImageAtCursor,
    getHistoryRootDir,
    setCustomHistoryDir,
    pickCustomHistoryFolder,
    resetHistoryFolder,
    saveImageToHistoryDir,
    loadImageFromHistoryDir,
    writeHistoryIndex,
    readHistoryIndex,
    saveDataUrlToLocalDisk,
    overwriteAddonTextFile,
    readAddonTextFile
  };
})();
