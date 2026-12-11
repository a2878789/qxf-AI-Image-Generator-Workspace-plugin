// WPS 演示（WPP）原生交互桥接模块：抓取当前幻灯片、抓取选中图片/图形、读取当前页文案、一键插入图片到幻灯片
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
  function getWppApp() {
    if (typeof window.wps === "undefined") {
      throw new Error("未检测到 WPS 运行环境，请在 WPS 演示客户端内使用此面板");
    }
    if (typeof window.wps.WppApplication === "function") {
      return window.wps.WppApplication();
    }
    if (window.Application) {
      return window.Application;
    }
    throw new Error("无法获取 WPS 演示（WppApplication）对象");
  }

  function getActiveSlide() {
    const app = getWppApp();
    const pres = app.ActivePresentation;
    if (!pres) {
      throw new Error("当前没有打开的 PPT 文档，请先新建或打开演示文稿");
    }
    let slide = null;
    try {
      slide = app.ActiveWindow && app.ActiveWindow.View && app.ActiveWindow.View.Slide;
    } catch (_) {}
    if (!slide && pres.Slides && pres.Slides.Count > 0) {
      slide = pres.Slides.Item(1);
    }
    if (!slide) {
      throw new Error("当前文档没有可用的幻灯片页面，请先新建一页幻灯片");
    }
    return { app, pres, slide };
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
          const dataUrl = canvas.toDataURL("image/png");
          resolve(dataUrl.split(",")[1]);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error("Image 加载本地临时文件失败"));
      img.src = fileUrl + "?t=" + Date.now();
    });
  }

  // 多通道无损读取本地导出的 PNG 为 Base64，彻底避开 ReadFile UTF-8 解码导致 btoa 报 Latin1 错
  async function readLocalImageAsBase64(filePath) {
    const fs = window.wps && wps.FileSystem;

    // 通道 1: WPS 原生 Base64 读取（若支持）
    if (fs && typeof fs.readAsBase64String === "function") {
      try {
        const b64 = fs.readAsBase64String(filePath);
        if (b64) return b64.includes(",") ? b64.split(",")[1] : b64;
      } catch (_) {}
    }

    // 通道 2: WPS 原生二进制读取（仅当严格为 Latin1 0..255 字节时使用）
    if (fs && typeof fs.readAsBinaryString === "function") {
      try {
        const bin = fs.readAsBinaryString(filePath);
        if (bin && isLatin1String(bin)) return btoa(bin);
      } catch (_) {}
    }

    const fileUrl = toFileUrl(filePath);

    // 通道 3: Chromium file:// fetch ArrayBuffer
    try {
      const res = await fetch(fileUrl);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        if (buf && buf.byteLength > 0) return arrayBufferToBase64(buf);
      }
    } catch (_) {}

    // 通道 4: Image + Canvas 无损读取本地 PNG
    return await loadImageViaCanvas(fileUrl);
  }

  function removeFileQuietly(filePath) {
    try {
      const fs = window.wps && wps.FileSystem;
      if (fs && typeof fs.Remove === "function") {
        fs.Remove(filePath);
      }
    } catch (_) {}
  }

  function base64ToArrayBuffer(base64Str) {
    const clean = base64Str.includes(",") ? base64Str.split(",")[1] : base64Str;
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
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
      const app = getWppApp();
      const pres = app.ActivePresentation;
      if (!pres) return { key: "__global__", title: "未打开 PPT" };
      const name = pres.Name || "演示文稿";
      let slideIdx = "";
      try {
        const s = app.ActiveWindow.View.Slide;
        if (s && s.SlideIndex) slideIdx = ` #P${s.SlideIndex}`;
      } catch (_) {}
      return { key: `wpp_${name}`, title: `${name}${slideIdx}` };
    } catch (_) {
      return { key: "__global__", title: "预览模式" };
    }
  }

  function hasSelectedShape() {
    try {
      const app = getWppApp();
      const sel = app.ActiveWindow && app.ActiveWindow.Selection;
      return Boolean(sel && sel.ShapeRange && sel.ShapeRange.Count > 0);
    } catch (_) {
      return false;
    }
  }

  // 读取当前幻灯片中的所有文字内容，辅助一键生成配图提示词
  function extractCurrentSlideText() {
    const { slide } = getActiveSlide();
    const texts = [];
    const count = slide.Shapes ? slide.Shapes.Count : 0;
    for (let i = 1; i <= count; i++) {
      try {
        const shape = slide.Shapes.Item(i);
        if (shape.HasTextFrame && shape.TextFrame.HasText) {
          const t = (shape.TextFrame.TextRange.Text || "").trim();
          if (t) texts.push(t);
        }
      } catch (_) {}
    }
    return texts.join("\n");
  }

  // 抓取当前整页幻灯片导出为 PNG 参考图
  async function captureCurrentSlide(maxEdge = 1536) {
    const { pres, slide } = getActiveSlide();
    const slideW = Number(pres.PageSetup.SlideWidth) || 960;
    const slideH = Number(pres.PageSetup.SlideHeight) || 540;
    const scale = Math.min(maxEdge / Math.max(slideW, slideH), 2);
    const outW = Math.max(640, Math.round(slideW * scale));
    const outH = Math.max(360, Math.round(slideH * scale));

    const tempPath = `${getTempDir()}wps_ai_slide_${Date.now()}.png`;
    try {
      slide.Export(tempPath, "PNG", outW, outH);
      const base64 = await readLocalImageAsBase64(tempPath);
      if (!base64) throw new Error("导出当前幻灯片失败，未读取到图像数据");
      return {
        id: `slide_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        source: "slide",
        base64,
        dataUrl: `data:image/png;base64,${base64}`,
        mimeType: "image/png",
        ext: "png",
        fileName: `slide_${slide.SlideIndex || 1}.png`,
        width: outW,
        height: outH,
        shapeBounds: { left: 0, top: 0, width: slideW, height: slideH, name: `当前页 P${slide.SlideIndex || 1}` },
        modeLabel: `当前页 P${slide.SlideIndex || 1}`
      };
    } finally {
      removeFileQuietly(tempPath);
    }
  }

  function cropBase64ImageByRatio(base64Png, rx, ry, rw, rh, maxEdge = 1536) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const natW = img.naturalWidth || img.width;
          const natH = img.naturalHeight || img.height;
          const sx = Math.max(0, Math.floor(rx * natW));
          const sy = Math.max(0, Math.floor(ry * natH));
          const sw = Math.max(1, Math.min(natW - sx, Math.ceil(rw * natW)));
          const sh = Math.max(1, Math.min(natH - sy, Math.ceil(rh * natH)));

          let dstW = sw;
          let dstH = sh;
          const longest = Math.max(sw, sh);
          if (longest > maxEdge) {
            const scale = maxEdge / longest;
            dstW = Math.max(1, Math.round(sw * scale));
            dstH = Math.max(1, Math.round(sh * scale));
          }

          const canvas = document.createElement("canvas");
          canvas.width = dstW;
          canvas.height = dstH;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dstW, dstH);
          const dataUrl = canvas.toDataURL("image/png");
          resolve({
            base64: dataUrl.split(",")[1],
            dataUrl,
            width: dstW,
            height: dstH
          });
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error("裁切选中区域失败"));
      img.src = `data:image/png;base64,${base64Png}`;
    });
  }

  // 抓取当前选中的单个图片，或框选/多选的「图片+红框+箭头+标注文字」联合区域（不破坏原 PPT 层级与动画）
  async function captureSelectedShape(maxEdge = 1536) {
    const { app, pres, slide } = getActiveSlide();
    const sel = app.ActiveWindow && app.ActiveWindow.Selection;
    if (!sel || !sel.ShapeRange || sel.ShapeRange.Count === 0) {
      throw new Error("请先在幻灯片中选中一张图片，或框选「图片 + 红框/标注」多个元素");
    }

    const count = Number(sel.ShapeRange.Count);
    const slideW = Number(pres.PageSetup.SlideWidth) || 960;
    const slideH = Number(pres.PageSetup.SlideHeight) || 540;

    // 计算所有选中元素的联合外接矩形（单位：pt）
    let minL = Infinity;
    let minT = Infinity;
    let maxR = -Infinity;
    let maxB = -Infinity;
    let firstName = "选中元素";

    for (let i = 1; i <= count; i++) {
      const s = sel.ShapeRange.Item(i);
      if (i === 1 && s.Name) firstName = s.Name;
      const l = Number(s.Left) || 0;
      const t = Number(s.Top) || 0;
      const w = Number(s.Width) || 0;
      const h = Number(s.Height) || 0;
      if (l < minL) minL = l;
      if (t < minT) minT = t;
      if (l + w > maxR) maxR = l + w;
      if (t + h > maxB) maxB = t + h;
    }

    const clampedL = Math.max(0, Math.min(slideW, minL));
    const clampedT = Math.max(0, Math.min(slideH, minT));
    const clampedR = Math.max(0, Math.min(slideW, maxR));
    const clampedB = Math.max(0, Math.min(slideH, maxB));
    const unionW = clampedR - clampedL;
    const unionH = clampedB - clampedT;

    if (unionW <= 1 || unionH <= 1) {
      throw new Error("选中区域超出幻灯片画布或面积为空，请重新框选");
    }

    const shapeBounds = {
      left: clampedL,
      top: clampedT,
      width: unionW,
      height: unionH,
      name: count > 1 ? `组合区域 (${count}个元素)` : firstName
    };

    // 情况 1：单选单个元素时，优先直接导出该对象（保留透明通道）；失败则自动回退到高分辨率区域裁切
    if (count === 1) {
      const shape = sel.ShapeRange.Item(1);
      const tempSingle = `${getTempDir()}wps_ai_shape_${Date.now()}.png`;
      try {
        if (typeof shape.Export === "function") {
          shape.Export(tempSingle, 2);
          const base64 = await readLocalImageAsBase64(tempSingle);
          if (base64) {
            return {
              id: `shape_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              source: "shape",
              base64,
              dataUrl: `data:image/png;base64,${base64}`,
              mimeType: "image/png",
              ext: "png",
              fileName: `shape_${Date.now()}.png`,
              width: Math.round(unionW),
              height: Math.round(unionH),
              shapeBounds,
              modeLabel: `选中图: ${firstName}`
            };
          }
        }
      } catch (_) {
        // 单对象导出不支持时（如占位符/特殊图形），自动走下方高分辨率区域裁切
      } finally {
        removeFileQuietly(tempSingle);
      }
    }

    // 情况 2：多选（图片 + 红框 + 箭头 + 标注文字等）或单对象导出回退
    // 高分辨率导出整页 PNG，再用 Canvas 按联合外接矩形精确裁切，不改动原 PPT 任何组合与层级
    const exportScale = Math.min(2400 / Math.max(slideW, slideH), 2.5);
    const outW = Math.max(1280, Math.round(slideW * exportScale));
    const outH = Math.max(720, Math.round(slideH * exportScale));
    const tempSlidePath = `${getTempDir()}wps_ai_crop_src_${Date.now()}.png`;

    try {
      slide.Export(tempSlidePath, "PNG", outW, outH);
      const slideB64 = await readLocalImageAsBase64(tempSlidePath);
      if (!slideB64) throw new Error("导出幻灯片用于区域裁切失败");

      const cropped = await cropBase64ImageByRatio(
        slideB64,
        clampedL / slideW,
        clampedT / slideH,
        unionW / slideW,
        unionH / slideH,
        maxEdge
      );

      return {
        id: `region_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        source: "shape",
        base64: cropped.base64,
        dataUrl: cropped.dataUrl,
        mimeType: "image/png",
        ext: "png",
        fileName: `selection_${Date.now()}.png`,
        width: cropped.width,
        height: cropped.height,
        shapeBounds,
        modeLabel: count > 1 ? `选中区域 (${count}项含标注)` : `选中图: ${firstName}`
      };
    } finally {
      removeFileQuietly(tempSlidePath);
    }
  }

  // 按目标宽高比做居中无变形满铺裁切（object-fit: cover），彻底杜绝插入 PPT 时拉伸变形
  function fitDataUrlToAspectRatio(dataUrl, targetWidth, targetHeight) {
    return new Promise((resolve) => {
      if (!targetWidth || !targetHeight || targetWidth <= 0 || targetHeight <= 0) {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        try {
          const natW = img.naturalWidth || img.width;
          const natH = img.naturalHeight || img.height;
          if (!natW || !natH) {
            resolve(dataUrl);
            return;
          }
          const srcRatio = natW / natH;
          const dstRatio = targetWidth / targetHeight;
          // 比例误差在 1.5% 以内则直接保持原图不裁切
          if (Math.abs(srcRatio - dstRatio) / dstRatio <= 0.015) {
            resolve(dataUrl);
            return;
          }

          let sx = 0;
          let sy = 0;
          let sw = natW;
          let sh = natH;
          if (srcRatio > dstRatio) {
            // 原图偏宽：裁切左右
            sw = Math.round(natH * dstRatio);
            sx = Math.floor((natW - sw) / 2);
          } else {
            // 原图偏高（如 3:2 适配 16:9）：裁切上下
            sh = Math.round(natW / dstRatio);
            sy = Math.floor((natH - sh) / 2);
          }

          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, sw);
          canvas.height = Math.max(1, sh);
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          const isJpeg = dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg");
          resolve(canvas.toDataURL(isJpeg ? "image/jpeg" : "image/png", 0.95));
        } catch (_) {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  function getCurrentSlideDimensions() {
    try {
      const { pres } = getActiveSlide();
      return {
        width: Number(pres.PageSetup.SlideWidth) || 960,
        height: Number(pres.PageSetup.SlideHeight) || 540
      };
    } catch (_) {
      return { width: 960, height: 540 };
    }
  }

  // 将生成的图片插入当前幻灯片
  async function insertImageIntoSlide(dataUrl, options = {}) {
    const { targetBounds = null, fullBleedBg = false } = options;
    const { pres, slide } = getActiveSlide();
    const slideW = Number(pres.PageSetup.SlideWidth) || 960;
    const slideH = Number(pres.PageSetup.SlideHeight) || 540;

    // 设为本页背景或原位贴回选中区域时，先做等比居中满铺裁切，确保与原尺寸严丝合缝且零变形
    let finalDataUrl = dataUrl;
    if (fullBleedBg) {
      finalDataUrl = await fitDataUrlToAspectRatio(dataUrl, slideW, slideH);
    } else if (targetBounds && targetBounds.width > 0 && targetBounds.height > 0) {
      finalDataUrl = await fitDataUrlToAspectRatio(dataUrl, targetBounds.width, targetBounds.height);
    }

    const isJpeg = finalDataUrl.startsWith("data:image/jpeg") || finalDataUrl.startsWith("data:image/jpg");
    const ext = isJpeg ? "jpg" : "png";
    const cleanB64 = finalDataUrl.includes(",") ? finalDataUrl.split(",")[1] : finalDataUrl;
    const binaryStr = atob(cleanB64);

    const tempPath = `${getTempDir()}wps_ai_gen_${Date.now()}.${ext}`;
    writeBinaryFile(tempPath, binaryStr);

    try {

      let left = Math.round(slideW * 0.2);
      let top = Math.round(slideH * 0.15);
      let width = -1;
      let height = -1;

      if (fullBleedBg) {
        left = 0;
        top = 0;
        width = slideW;
        height = slideH;
      } else if (targetBounds && targetBounds.width > 0 && targetBounds.height > 0) {
        left = targetBounds.left;
        top = targetBounds.top;
        width = targetBounds.width;
        height = targetBounds.height;
      }

      // AddPicture(FileName, LinkToFile=0(False), SaveWithDocument=-1(True), Left, Top, Width, Height)
      const pic = slide.Shapes.AddPicture(tempPath, 0, -1, left, top, width, height);

      // 若未指定固定尺寸，自动按比例缩放到适合幻灯片并居中
      if (pic && !fullBleedBg && !targetBounds) {
        const maxW = slideW * 0.72;
        const maxH = slideH * 0.78;
        const curW = Number(pic.Width) || maxW;
        const curH = Number(pic.Height) || maxH;
        const ratio = Math.min(maxW / curW, maxH / curH, 1);
        pic.LockAspectRatio = -1;
        pic.Width = Math.round(curW * ratio);
        pic.Left = Math.round((slideW - Number(pic.Width)) / 2);
        pic.Top = Math.round((slideH - Number(pic.Height)) / 2);
      }

      // 若设为背景，自动置底
      if (pic && fullBleedBg && typeof pic.ZOrder === "function") {
        // msoSendToBack = 1
        try {
          pic.ZOrder(1);
        } catch (_) {}
      }
    } finally {
      removeFileQuietly(tempPath);
    }
  }


  // =========================
  // 本地磁盘持久化聊天与生图记录（支持自定义保存文件夹）
  // =========================
  const CUSTOM_DIR_KEY = "wps_ppt_ai_history_dir_v1";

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
      return joinPath(normBase, ".kingsoft", "wps", "ai_studio_history", "ppt");
    }
    return joinPath(normBase, "kingsoft", "wps", "ai_studio_history", "ppt");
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
        return joinPath(norm, ".kingsoft", "wps", "jsaddons", "WPS_AI_Studio_1.0.0");
      }
      return joinPath(norm, "kingsoft", "wps", "jsaddons", "WPS_AI_Studio_1.0.0");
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

  window.WPS_BRIDGE = {
    base64ToArrayBuffer,
    arrayBufferToBase64,
    getActiveDocInfo,
    hasSelectedShape,
    getCurrentSlideDimensions,
    extractCurrentSlideText,
    captureCurrentSlide,
    captureSelectedShape,
    insertImageIntoSlide,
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
