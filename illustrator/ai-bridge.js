// Adobe Illustrator CEP 桥接模块（完全实现 window.PS_BRIDGE 接口，保持主业务代码零逻辑改动）
(function () {
  "use strict";

  const nodeRequire =
    (typeof window !== "undefined" && window.cep_node && typeof window.cep_node.require === "function"
      ? window.cep_node.require
      : typeof require === "function"
      ? require
      : null);

  if (!nodeRequire) {
    console.error("[ai-bridge] CEP Node.js 环境未启用（请检查 CSXS/manifest.xml 中的 --enable-nodejs）");
  }

  const fs = nodeRequire ? nodeRequire("fs") : null;
  const path = nodeRequire ? nodeRequire("path") : null;
  const os = nodeRequire ? nodeRequire("os") : null;
  const csInterface = typeof window.CSInterface === "function" ? new window.CSInterface() : null;

  const ANNOTATION_LAYER_NAME = "AI_Annotation";
  const MAX_REF_FILE_BYTES = 20 * 1024 * 1024;
  const HISTORY_PATH_KEY = "ai_studio_illustrator_history_folder_path_v1";

  // 缓存的 Illustrator 文档状态（供 index.js 同步调用 getActiveDocInfo / hasActiveSelection / getCanvasDims）
  let cachedHostState = {
    hasDoc: false,
    key: "__global__",
    title: "未打开文档",
    hasSelection: false,
    width: 0,
    height: 0
  };
  let hostPollBusy = false;

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function clampMaxEdge(value, fallback = 1536) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.round(clamp(n, 256, 4096));
  }

  function base64ToArrayBuffer(base64Str) {
    const clean = String(base64Str || "").includes(",") ? String(base64Str).split(",")[1] : String(base64Str || "");
    if (typeof Buffer !== "undefined") {
      const buf = Buffer.from(clean, "base64");
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    }
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function arrayBufferToBase64(buffer) {
    if (typeof Buffer !== "undefined") {
      return Buffer.from(buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : buffer).toString("base64");
    }
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function sniffImageMime(bytes) {
    if (!bytes || bytes.length < 3) return null;
    if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) return "image/webp";
    return null;
  }

  function inferImageMime(filename) {
    const lower = (filename || "").toLowerCase();
    if (lower.endsWith(".png")) return { mime: "image/png", ext: "png" };
    if (lower.endsWith(".webp")) return { mime: "image/webp", ext: "webp" };
    return { mime: "image/jpeg", ext: "jpg" };
  }

  function sanitizeFilePrefix(prefix, fallback = "AI_Generated") {
    const clean = String(prefix || "").replace(/[^\w.-]/g, "_").slice(0, 48);
    return clean || fallback;
  }

  function ensureDirSync(dirPath) {
    if (!fs) throw new Error("Node.js 文件系统不可用");
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
    return dirPath;
  }

  function evalHostScript(script) {
    return new Promise((resolve, reject) => {
      if (!csInterface) {
        reject(new Error("未检测到 Adobe Illustrator CEP 运行环境"));
        return;
      }
      csInterface.evalScript(script, (raw) => {
        if (!raw || raw === "EvalScript error.") {
          reject(new Error("Illustrator 脚本执行失败（请确认文档未处于弹窗阻塞状态）"));
          return;
        }
        try {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.ok) {
            resolve(parsed.data);
          } else {
            reject(new Error((parsed && parsed.error) || String(raw)));
          }
        } catch (_) {
          reject(new Error("Illustrator 返回结果解析失败: " + String(raw).slice(0, 160)));
        }
      });
    });
  }

  // =========================
  // CEP 中文输入法（IME）与键盘焦点恢复机制
  // Illustrator 执行 evalScript / 置入图片后会抢走宿主窗口的 OS 键盘与 IME 上下文，
  // 并且高频 evalScript 轮询会打断中文拼写；以下机制在不改动 index.js 的前提下彻底修复。
  // =========================
  let isComposing = false;
  let lastInputActivityAt = 0;
  let needsImeRecovery = false;
  let recoveringFocus = false;
  let lastRecoveryAt = 0;
  let imeBridgeInput = null;

  function isTextInputElement(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toUpperCase();
    if (tag === "TEXTAREA") return true;
    if (tag === "INPUT") {
      const t = (el.type || "text").toLowerCase();
      return !["checkbox", "radio", "button", "submit", "reset", "file", "range", "color"].includes(t);
    }
    return Boolean(el.isContentEditable);
  }

  function ensureImeBridgeInput() {
    if (imeBridgeInput && document.body && document.body.contains(imeBridgeInput)) {
      return imeBridgeInput;
    }
    if (!document.body) return null;
    const inp = document.createElement("input");
    inp.type = "text";
    inp.tabIndex = -1;
    inp.setAttribute("aria-hidden", "true");
    inp.style.cssText =
      "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;padding:0;";
    document.body.appendChild(inp);
    imeBridgeInput = inp;
    return inp;
  }

  // 强制触发 CEF 的 TextInputStateChanged，重新把 Windows TSF/IMM32 或 macOS 中文输入法挂回目标输入框
  function recoverCepImeFocus(targetEl) {
    if (!targetEl || !isTextInputElement(targetEl) || targetEl.disabled || targetEl.readOnly) return;
    const now = Date.now();
    if (recoveringFocus || now - lastRecoveryAt < 250) return;
    recoveringFocus = true;
    lastRecoveryAt = now;
    needsImeRecovery = false;

    const selStart = typeof targetEl.selectionStart === "number" ? targetEl.selectionStart : null;
    const selEnd = typeof targetEl.selectionEnd === "number" ? targetEl.selectionEnd : null;

    try { window.focus(); } catch (_) {}
    const dummy = ensureImeBridgeInput();
    try {
      if (dummy) dummy.focus({ preventScroll: true });
      else targetEl.blur();
    } catch (_) {}

    setTimeout(() => {
      try { window.focus(); } catch (_) {}
      try {
        targetEl.focus({ preventScroll: true });
        if (selStart !== null && selEnd !== null && typeof targetEl.setSelectionRange === "function") {
          targetEl.setSelectionRange(selStart, selEnd);
        }
      } catch (_) {}
      setTimeout(() => {
        recoveringFocus = false;
      }, 60);
    }, 30);
  }

  function markHostMutated(autoRefocusPrompt = false) {
    needsImeRecovery = true;
    if (!autoRefocusPrompt) return;
    setTimeout(() => {
      try { window.focus(); } catch (_) {}
      const promptEl = document.getElementById("promptInput");
      if (promptEl && !promptEl.disabled && document.activeElement !== promptEl) {
        recoverCepImeFocus(promptEl);
      }
    }, 180);
  }

  if (typeof document !== "undefined") {
    document.addEventListener("compositionstart", () => {
      isComposing = true;
      lastInputActivityAt = Date.now();
    }, true);
    document.addEventListener("compositionupdate", () => {
      lastInputActivityAt = Date.now();
    }, true);
    document.addEventListener("compositionend", () => {
      isComposing = false;
      lastInputActivityAt = Date.now();
    }, true);
    document.addEventListener("keydown", (e) => {
      if (isTextInputElement(e.target)) {
        lastInputActivityAt = Date.now();
      }
    }, true);
    document.addEventListener("input", (e) => {
      if (isTextInputElement(e.target)) {
        lastInputActivityAt = Date.now();
      }
    }, true);
    // 用户切回面板点击任意输入框时，若刚经过 Illustrator 操作或失焦，立即重建 IME 上下文
    document.addEventListener("mousedown", (e) => {
      const target = e.target && e.target.closest ? e.target.closest("textarea, input") : e.target;
      if (isTextInputElement(target) && (needsImeRecovery || !document.hasFocus())) {
        setTimeout(() => recoverCepImeFocus(target), 0);
      }
    }, true);
    document.addEventListener("focusin", (e) => {
      if (isTextInputElement(e.target) && needsImeRecovery && !recoveringFocus) {
        recoverCepImeFocus(e.target);
      }
    }, true);
  }

  if (typeof window !== "undefined") {
    window.addEventListener("blur", () => {
      needsImeRecovery = true;
    });
  }

  // 注册常用编辑组合键（Ctrl/Cmd + A/C/V/X/Z），避免被 Illustrator 拦截；不注册普通字母键以免干扰中文 IME
  try {
    if (window.__adobe_cep__ && typeof window.__adobe_cep__.registerKeyEventsInterest === "function") {
      const isMac = navigator && /Mac/i.test(navigator.platform || "");
      const modKey = isMac ? "metaKey" : "ctrlKey";
      const codes = [65, 67, 86, 88, 90]; // A, C, V, X, Z
      const interest = codes.map((keyCode) => ({ keyCode, [modKey]: true }));
      window.__adobe_cep__.registerKeyEventsInterest(JSON.stringify(interest));
    }
  } catch (_) {}

  function refreshHostState(force = false) {
    if (!csInterface || hostPollBusy) return;
    // 用户正在输入文字或拼写中文时跳过后台 evalScript 轮询，防止 Illustrator 抢走 IME 焦点
    if (!force) {
      if (isComposing) return;
      if (typeof document !== "undefined" && isTextInputElement(document.activeElement)) return;
      if (Date.now() - lastInputActivityAt < 2500) return;
    }
    hostPollBusy = true;
    evalHostScript("qxf_getHostState()")
      .then((data) => {
        if (data && typeof data === "object") {
          cachedHostState = {
            hasDoc: Boolean(data.hasDoc),
            key: data.key || "__global__",
            title: data.title || "未打开文档",
            hasSelection: Boolean(data.hasSelection),
            width: Number(data.width) || 0,
            height: Number(data.height) || 0
          };
        }
      })
      .catch(() => {})
      .finally(() => {
        hostPollBusy = false;
      });
  }

  // 启动后立即同步并监听 Illustrator 文档/选区切换（低频轮询且输入时自动暂停）
  if (csInterface) {
    refreshHostState(true);
    setInterval(() => refreshHostState(false), 3000);
    try {
      csInterface.addEventListener("documentAfterActivate", () => refreshHostState(true));
      csInterface.addEventListener("documentAfterDeactivate", () => refreshHostState(true));
      csInterface.addEventListener("afterSelectionChanged", () => refreshHostState(false));
    } catch (_) {}
  }

  function getActiveDocInfo() {
    return {
      key: cachedHostState.key || "__global__",
      title: cachedHostState.title || "未打开文档"
    };
  }

  function hasActiveSelection() {
    return Boolean(cachedHostState.hasSelection);
  }

  function getCanvasDims() {
    if (!cachedHostState.hasDoc || cachedHostState.width <= 0 || cachedHostState.height <= 0) {
      return null;
    }
    return { width: cachedHostState.width, height: cachedHostState.height };
  }

  // 将导出的 PNG 文件转为紧凑参考图（大图自动转高质量 JPEG 避免接口超时）
  async function readExportedPngAsRef(filePath, fallbackW, fallbackH) {
    if (!fs) throw new Error("Node.js 文件系统不可用");
    const buf = fs.readFileSync(filePath);
    const pngBase64 = buf.toString("base64");
    const pngDataUrl = `data:image/png;base64,${pngBase64}`;

    // 若 PNG 小于 3.5MB，直接返回无损 PNG；否则通过离屏 Canvas 转为高质量 JPEG
    if (buf.length <= 3.5 * 1024 * 1024) {
      return {
        base64: pngBase64,
        dataUrl: pngDataUrl,
        mimeType: "image/png",
        ext: "png",
        width: fallbackW || 0,
        height: fallbackH || 0
      };
    }

    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || fallbackW || 1024;
          canvas.height = img.naturalHeight || fallbackH || 1024;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          const jpgUrl = canvas.toDataURL("image/jpeg", 0.92);
          const jpgB64 = jpgUrl.split(",")[1];
          resolve({
            base64: jpgB64,
            dataUrl: jpgUrl,
            mimeType: "image/jpeg",
            ext: "jpg",
            width: canvas.width,
            height: canvas.height
          });
        } catch (_) {
          resolve({
            base64: pngBase64,
            dataUrl: pngDataUrl,
            mimeType: "image/png",
            ext: "png",
            width: fallbackW || 0,
            height: fallbackH || 0
          });
        }
      };
      img.onerror = () => {
        resolve({
          base64: pngBase64,
          dataUrl: pngDataUrl,
          mimeType: "image/png",
          ext: "png",
          width: fallbackW || 0,
          height: fallbackH || 0
        });
      };
      img.src = pngDataUrl;
    });
  }

  function makeTempFilePath(prefix, ext) {
    const tmpDir = os ? os.tmpdir() : "/tmp";
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    return path.join(tmpDir, `${sanitizeFilePrefix(prefix)}_${stamp}.${ext}`);
  }

  // 上传本地参考图（多选 PNG / JPG / WebP）
  async function pickLocalReferenceImages(maxCount = 6) {
    const limit = Math.max(0, Number(maxCount) || 0);
    if (limit === 0) return { items: [], rejected: ["参考图已达上限，请先移除部分参考图"] };
    if (!window.cep || !window.cep.fs || !fs) {
      throw new Error("CEP 文件选择器不可用");
    }

    const res = window.cep.fs.showOpenDialogEx(
      true,
      false,
      "选择参考图（支持多选）",
      "",
      ["png", "jpg", "jpeg", "webp"],
      "图片文件 (PNG/JPG/WebP)",
      false
    );
    const filePaths = res && Array.isArray(res.data) ? res.data : [];
    if (filePaths.length === 0) return { items: [], rejected: [] };

    const results = [];
    const rejected = [];

    for (const filePath of filePaths) {
      if (results.length >= limit) {
        rejected.push(`超出上限，已跳过 ${filePaths.length - results.length} 个文件`);
        break;
      }
      const name = path.basename(filePath) || "未命名文件";
      const lower = name.toLowerCase();
      if (!/\.(png|jpe?g|webp)$/.test(lower)) {
        rejected.push(`${name}: 不是受支持的图片格式`);
        continue;
      }
      let stat;
      try {
        stat = fs.statSync(filePath);
      } catch (e) {
        rejected.push(`${name}: 无法读取文件`);
        continue;
      }
      if (stat.size > MAX_REF_FILE_BYTES) {
        rejected.push(`${name}: 文件 ${(stat.size / 1024 / 1024).toFixed(1)}MB 超过 20MB 上限`);
        continue;
      }

      const buf = fs.readFileSync(filePath);
      const sniffed = sniffImageMime(buf);
      if (!sniffed) {
        rejected.push(`${name}: 不是有效的 PNG/JPEG/WebP 图片`);
        continue;
      }
      const ext = sniffed === "image/png" ? "png" : sniffed === "image/webp" ? "webp" : "jpg";
      const base64 = buf.toString("base64");
      results.push({
        id: `ref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        source: "upload",
        base64,
        dataUrl: `data:${sniffed};base64,${base64}`,
        mimeType: sniffed,
        ext,
        fileName: name,
        width: 0,
        height: 0,
        selectionBounds: null,
        modeLabel: `本地参考图: ${name}`
      });
    }
    markHostMutated(true);
    return { items: results, rejected };
  }

  // 抓取当前选中的 Illustrator 图层
  async function captureActiveLayer(maxEdge = 1536) {
    const edge = clampMaxEdge(maxEdge, 1536);
    const outPath = makeTempFilePath("ai_layer", "png");
    try {
      const data = await evalHostScript(`qxf_captureActiveLayer(${JSON.stringify(outPath)}, ${edge})`);
      const encoded = await readExportedPngAsRef(data.filePath || outPath, data.width, data.height);
      refreshHostState(true);
      markHostMutated(true);
      return {
        id: `layer_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        source: "layer",
        ...encoded,
        fileName: `layer_${Date.now()}.${encoded.ext}`,
        selectionBounds: null,
        modeLabel: `图层参考: ${data.layerName || "当前图层"}`
      };
    } finally {
      try { if (fs && fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch (_) {}
    }
  }

  // 一键进入红笔标注模式
  async function startRedAnnotationMode() {
    await evalHostScript("qxf_startRedAnnotationMode()");
    refreshHostState();
  }

  async function hideAnnotationLayer() {
    await evalHostScript("qxf_hideAnnotationLayer()");
  }

  // 抓取整画板（含可见标注）或当前选中对象区域
  async function capturePhotoshopCanvas(selectionOnly = false, maxEdge = 1536, hideAnnotationFirst = false) {
    const edge = clampMaxEdge(maxEdge, 1536);
    const outPath = makeTempFilePath(selectionOnly ? "ai_sel" : "ai_artboard", "png");
    try {
      const data = await evalHostScript(
        `qxf_captureCanvas(${JSON.stringify(outPath)}, ${Boolean(selectionOnly)}, ${edge}, ${Boolean(hideAnnotationFirst)})`
      );
      const encoded = await readExportedPngAsRef(data.filePath || outPath, data.width, data.height);
      refreshHostState(true);
      markHostMutated(true);
      return {
        id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        source: selectionOnly ? "selection" : "canvas",
        ...encoded,
        fileName: selectionOnly ? `selection.${encoded.ext}` : `artboard.${encoded.ext}`,
        selectionBounds: data.selectionBounds || null,
        canvasBounds: data.canvasBounds || null,
        modeLabel: selectionOnly ? "选中区域参考（支持原位贴回）" : "画板参考（含标注）"
      };
    } finally {
      try { if (fs && fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch (_) {}
    }
  }

  // 将生成图置入 Illustrator（自动嵌入，支持选区剪切蒙版原位贴回与画板等比适配）
  async function placeDataUrlIntoPhotoshop(dataUrl, options = {}) {
    const {
      prefix = "AI_Generated",
      targetBounds = null,
      fitBounds = null,
      hideAnnotation = false
    } = options;

    const base64Clean = String(dataUrl || "").includes(",") ? String(dataUrl).split(",")[1] : String(dataUrl || "");
    if (!base64Clean) throw new Error("置入失败: 图片数据为空");

    const buf = Buffer.from(base64Clean, "base64");
    const sniffed = sniffImageMime(buf);
    if (!sniffed) {
      throw new Error("置入失败: 无法识别的图片数据（仅支持 PNG / JPEG / WebP）");
    }

    // Illustrator 置入最稳格式为 PNG/JPG；若接口返回 WebP，先通过 Canvas 转 PNG 再置入
    let finalBuf = buf;
    let ext = sniffed === "image/png" ? "png" : "jpg";
    if (sniffed === "image/webp") {
      const pngDataUrl = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          canvas.getContext("2d").drawImage(img, 0, 0);
          resolve(canvas.toDataURL("image/png"));
        };
        img.onerror = () => reject(new Error("WebP 转 PNG 失败"));
        img.src = `data:image/webp;base64,${base64Clean}`;
      });
      finalBuf = Buffer.from(pngDataUrl.split(",")[1], "base64");
      ext = "png";
    }

    const tempPath = makeTempFilePath(prefix, ext);
    fs.writeFileSync(tempPath, finalBuf);

    const isSelection = Boolean(targetBounds && Number(targetBounds.width) > 0 && Number(targetBounds.height) > 0);
    const box = isSelection
      ? targetBounds
      : fitBounds && Number(fitBounds.width) > 0 && Number(fitBounds.height) > 0
      ? fitBounds
      : { left: 0, top: 0, width: 0, height: 0 };

    let keepTemp = false;
    try {
      const res = await evalHostScript(
        `qxf_placeImage(${JSON.stringify(tempPath)}, ${Number(box.left) || 0}, ${Number(box.top) || 0}, ${Number(box.width) || 0}, ${Number(box.height) || 0}, ${isSelection}, ${Boolean(hideAnnotation)})`
      );
      if (res && res.openedAsNewDoc) {
        keepTemp = true;
      }
      refreshHostState(true);
      markHostMutated(true);
      return (res && Array.isArray(res.warnings)) ? res.warnings : [];
    } finally {
      if (!keepTemp) {
        try { if (fs && fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (_) {}
      }
    }
  }

  // =========================
  // 本地持久化历史记录与图片存储（Node.js 跨平台 Win/Mac）
  // =========================
  function getDefaultHistoryDirPath() {
    const home = os ? os.homedir() : "";
    return path.join(home || (os ? os.tmpdir() : "."), ".qxf_ai_studio_illustrator_history");
  }

  async function getHistoryRootFolder() {
    const customPath = localStorage.getItem(HISTORY_PATH_KEY);
    if (customPath) {
      try {
        ensureDirSync(customPath);
        return { folderPath: customPath, isCustom: true, pathLabel: customPath };
      } catch (err) {
        console.warn("自定义历史目录不可用，回退默认目录:", err);
      }
    }
    const defPath = getDefaultHistoryDirPath();
    ensureDirSync(defPath);
    return { folderPath: defPath, isCustom: false, pathLabel: defPath };
  }

  async function pickCustomHistoryFolder() {
    if (!window.cep || !window.cep.fs) throw new Error("CEP 目录选择器不可用");
    const res = window.cep.fs.showOpenDialogEx(false, true, "选择聊天与生图记录保存目录", "", [], "", false);
    const picked = res && Array.isArray(res.data) && res.data[0] ? res.data[0] : null;
    if (!picked) return null;
    ensureDirSync(picked);
    localStorage.setItem(HISTORY_PATH_KEY, picked);
    return { folderPath: picked, isCustom: true, pathLabel: picked };
  }

  async function resetHistoryFolder() {
    localStorage.removeItem(HISTORY_PATH_KEY);
    return await getHistoryRootFolder();
  }

  async function saveImageToHistoryDir(dataUrl, prefix = "gen") {
    const { folderPath } = await getHistoryRootFolder();
    const imgDir = ensureDirSync(path.join(folderPath, "images"));
    const isJpeg = dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg");
    const isWebp = dataUrl.startsWith("data:image/webp");
    const ext = isJpeg ? "jpg" : isWebp ? "webp" : "png";
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const rand = Math.random().toString(36).slice(2, 6);
    const fileName = `${prefix}_${stamp}_${rand}.${ext}`;
    const fullPath = path.join(imgDir, fileName);
    const clean = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
    fs.writeFileSync(fullPath, Buffer.from(clean, "base64"));
    return `images/${fileName}`;
  }

  async function loadImageFromHistoryDir(relPath) {
    if (!relPath) return null;
    try {
      const { folderPath } = await getHistoryRootFolder();
      const fullPath = path.join(folderPath, ...relPath.split("/"));
      if (!fs.existsSync(fullPath)) return null;
      const buf = fs.readFileSync(fullPath);
      const { mime } = inferImageMime(relPath);
      return `data:${mime};base64,${buf.toString("base64")}`;
    } catch (_) {
      return null;
    }
  }

  async function writeHistoryIndex(data) {
    const { folderPath } = await getHistoryRootFolder();
    const indexPath = path.join(folderPath, "history.json");
    const bakPath = path.join(folderPath, "history.json.bak");
    try {
      if (fs.existsSync(indexPath)) {
        const prevRaw = fs.readFileSync(indexPath, "utf8");
        if (prevRaw && prevRaw.length > 0) {
          fs.writeFileSync(bakPath, prevRaw, "utf8");
        }
      }
    } catch (_) {}
    fs.writeFileSync(indexPath, JSON.stringify(data, null, 2), "utf8");
  }

  async function readHistoryIndex() {
    const { folderPath } = await getHistoryRootFolder();
    const indexPath = path.join(folderPath, "history.json");
    if (!fs.existsSync(indexPath)) return null;
    const raw = fs.readFileSync(indexPath, "utf8");
    if (typeof raw !== "string" || raw.trim() === "") return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") throw new Error("结构不正确");
      return parsed;
    } catch (parseErr) {
      let backupName = "";
      try {
        backupName = `history.corrupt-${Date.now()}.json`;
        fs.writeFileSync(path.join(folderPath, backupName), raw, "utf8");
      } catch (_) {
        backupName = "";
      }
      throw new Error(
        "history.json 已损坏" +
          (backupName ? `（已备份为 ${backupName}）` : "") +
          "：" +
          (parseErr && parseErr.message ? parseErr.message : parseErr)
      );
    }
  }

  async function saveDataUrlToLocalDisk(dataUrl, prefix = "AI_Image") {
    const isJpeg = dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg");
    const isWebp = dataUrl.startsWith("data:image/webp");
    const ext = isJpeg ? "jpg" : isWebp ? "webp" : "png";
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const suggested = `${prefix}_${stamp}.${ext}`;

    if (!window.cep || !window.cep.fs) throw new Error("CEP 保存对话框不可用");
    const res = window.cep.fs.showSaveDialogEx(
      "保存生成图片",
      "",
      [ext, "png", "jpg", "webp"],
      suggested,
      "图片文件"
    );
    const targetPath = res && res.data ? String(res.data) : "";
    if (!targetPath) return null;
    const clean = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
    fs.writeFileSync(targetPath, Buffer.from(clean, "base64"));
    markHostMutated(false);
    return targetPath;
  }

  async function openExternalUrl(url) {
    if (!url) return;
    if (csInterface) {
      csInterface.openURLInDefaultBrowser(url);
      return;
    }
    if (window.open) {
      window.open(url, "_blank");
      return;
    }
    throw new Error("无法自动打开浏览器，请手动复制链接: " + url);
  }

  // 暴露为 window.PS_BRIDGE，保证 index.js 现有功能代码零修改即可运行
  window.PS_BRIDGE = {
    ANNOTATION_LAYER_NAME,
    base64ToArrayBuffer,
    arrayBufferToBase64,
    getActiveDocInfo,
    hasActiveSelection,
    getCanvasDims,
    pickLocalReferenceImages,
    captureActiveLayer,
    startRedAnnotationMode,
    hideAnnotationLayer,
    capturePhotoshopCanvas,
    placeDataUrlIntoPhotoshop,
    getHistoryRootFolder,
    pickCustomHistoryFolder,
    resetHistoryFolder,
    saveImageToHistoryDir,
    loadImageFromHistoryDir,
    writeHistoryIndex,
    readHistoryIndex,
    saveDataUrlToLocalDisk,
    openExternalUrl
  };
})();
