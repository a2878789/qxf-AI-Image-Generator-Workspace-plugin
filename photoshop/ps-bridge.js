// Photoshop UXP 原生交互桥接模块：标注层、选区/图层/画布抓取、本地参考图上传、原位精准贴回与羽化蒙版
(function () {
  const photoshop = require("photoshop");
  const { app, core, action, imaging, constants } = photoshop;
  const uxp = require("uxp");
  const fs = uxp.storage.localFileSystem;
  const formats = uxp.storage.formats;

  const ANNOTATION_LAYER_NAME = "AI_Annotation";

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  // 回传最大边长硬性限制在 256-4096，避免手输的极端值直接进入 getPixels
  function clampMaxEdge(value, fallback = 1536) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.round(clamp(n, 256, 4096));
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

  // 通过魔数识别真实图片类型（PNG / JPEG / WebP），不信任 content-type 或扩展名；无法识别返回 null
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

  function sanitizeFilePrefix(prefix, fallback = "AI_Generated") {
    const clean = String(prefix || "").replace(/[^\w.-]/g, "_").slice(0, 48);
    return clean || fallback;
  }

  // batchPlay 失败时通常是 resolve 一个 [{_obj:"error", message}] 而不是 throw，必须主动检查
  function assertBatchPlayOk(result, what) {
    const arr = Array.isArray(result) ? result : [result];
    for (const r of arr) {
      if (r && r._obj === "error") {
        throw new Error(`${what}失败: ${r.message || r.result || "未知错误"}`);
      }
    }
    return result;
  }

  function inferImageMime(filename) {
    const lower = (filename || "").toLowerCase();
    if (lower.endsWith(".png")) return { mime: "image/png", ext: "png" };
    if (lower.endsWith(".webp")) return { mime: "image/webp", ext: "webp" };
    return { mime: "image/jpeg", ext: "jpg" };
  }

  function getActiveDocInfo() {
    if (!app.activeDocument) {
      return { key: "__global__", title: "未打开文档" };
    }
    const doc = app.activeDocument;
    return {
      key: `doc_${doc.title || doc.id}`,
      title: doc.title || `文档 #${doc.id}`
    };
  }

  function hasActiveSelection() {
    try {
      const doc = app.activeDocument;
      if (!doc || !doc.selection || !doc.selection.bounds) return false;
      const b = doc.selection.bounds;
      return Number(b.right) > Number(b.left) && Number(b.bottom) > Number(b.top);
    } catch (_) {
      return false;
    }
  }

  // 内部辅助：将 PhotoshopImageData 转为无 Alpha 的 3 通道 RGB JPEG Base64
  async function encodeImageDataToJpeg(imageData) {
    let rgbImageData = null;
    try {
      let encodeTarget = imageData;
      if (imageData.hasAlpha || imageData.components === 4) {
        const raw = await imageData.getData({ chunky: true });
        const w = imageData.width;
        const h = imageData.height;
        const pixelCount = w * h;
        const rgb = new Uint8Array(pixelCount * 3);
        for (let i = 0, j = 0; i < pixelCount * 4; i += 4, j += 3) {
          const a = raw[i + 3] / 255;
          rgb[j] = Math.round(raw[i] * a + 255 * (1 - a));
          rgb[j + 1] = Math.round(raw[i + 1] * a + 255 * (1 - a));
          rgb[j + 2] = Math.round(raw[i + 2] * a + 255 * (1 - a));
        }
        rgbImageData = await imaging.createImageDataFromBuffer(rgb, {
          width: w,
          height: h,
          components: 3,
          chunky: true,
          colorSpace: "RGB",
          componentSize: 8
        });
        encodeTarget = rgbImageData;
      }

      const base64 = await imaging.encodeImageData({
        imageData: encodeTarget,
        base64: true
      });
      return {
        base64,
        dataUrl: `data:image/jpeg;base64,${base64}`,
        mimeType: "image/jpeg",
        ext: "jpg",
        width: encodeTarget.width,
        height: encodeTarget.height
      };
    } finally {
      if (rgbImageData) rgbImageData.dispose();
    }
  }

  const MAX_REF_FILE_BYTES = 20 * 1024 * 1024;

  // 上传本地参考图（支持一次多选 PNG / JPG / WebP）
  // maxCount: 只读取剩余可用张数（超出的直接忽略，不读入内存）；rejected: 被拒绝的文件说明
  async function pickLocalReferenceImages(maxCount = 6) {
    const limit = Math.max(0, Number(maxCount) || 0);
    if (limit === 0) return { items: [], rejected: ["参考图已达上限，请先移除部分参考图"] };

    const picked = await fs.getFileForOpening({
      allowMultiple: true,
      types: ["png", "jpg", "jpeg", "webp"]
    });
    if (!picked) return { items: [], rejected: [] };
    const files = Array.isArray(picked) ? picked : [picked];
    const results = [];
    const rejected = [];

    for (const file of files) {
      if (results.length >= limit) {
        rejected.push(`超出上限，已跳过 ${files.length - results.length} 个文件`);
        break;
      }
      const name = file.name || "未命名文件";
      const lower = name.toLowerCase();
      if (!/\.(png|jpe?g|webp)$/.test(lower)) {
        rejected.push(`${name}: 不是受支持的图片格式`);
        continue;
      }
      let size = 0;
      try {
        size = Number(file.size) || 0;
      } catch (_) {
        size = 0;
      }
      if (size > MAX_REF_FILE_BYTES) {
        rejected.push(`${name}: 文件 ${(size / 1024 / 1024).toFixed(1)}MB 超过 20MB 上限`);
        continue;
      }

      const buffer = await file.read({ format: formats.binary });
      if (buffer.byteLength > MAX_REF_FILE_BYTES) {
        rejected.push(`${name}: 文件 ${(buffer.byteLength / 1024 / 1024).toFixed(1)}MB 超过 20MB 上限`);
        continue;
      }

      const sniffed = sniffImageMime(new Uint8Array(buffer, 0, Math.min(16, buffer.byteLength)));
      if (!sniffed) {
        rejected.push(`${name}: 不是有效的 PNG/JPEG/WebP 图片`);
        continue;
      }
      const ext = sniffed === "image/png" ? "png" : sniffed === "image/webp" ? "webp" : "jpg";
      const base64 = arrayBufferToBase64(buffer);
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
    return { items: results, rejected };
  }

  // 抓取当前选中的单个图层作为参考图
  async function captureActiveLayer(maxEdge = 1536) {
    if (!app.activeDocument) {
      throw new Error("当前没有打开的 Photoshop 文档");
    }
    maxEdge = clampMaxEdge(maxEdge, 1536);

    return await core.executeAsModal(async () => {
      const doc = app.activeDocument;
      const activeLayers = doc.activeLayers;
      if (!activeLayers || activeLayers.length === 0) {
        throw new Error("请先在图层面板中选中一个图层");
      }

      const layer = activeLayers[0];
      const b = layer.bounds;
      const layerW = Math.max(0, Math.round(Number(b.right) - Number(b.left)));
      const layerH = Math.max(0, Math.round(Number(b.bottom) - Number(b.top)));

      if (layerW <= 0 || layerH <= 0) {
        throw new Error(`图层「${layer.name}」没有可视像素，请选中包含图像的图层`);
      }

      const getPixelsOptions = {
        documentID: doc.id,
        layerID: layer.id,
        applyAlpha: false,
        colorSpace: "RGB",
        componentSize: 8
      };

      const longest = Math.max(layerW, layerH);
      if (longest > maxEdge) {
        const scale = maxEdge / longest;
        getPixelsOptions.targetSize = {
          width: Math.max(1, Math.round(layerW * scale)),
          height: Math.max(1, Math.round(layerH * scale))
        };
      }

      let result;
      try {
        result = await imaging.getPixels(getPixelsOptions);
      } catch (err) {
        throw new Error(`无法读取图层「${layer.name}」像素（若是图层组或调整层，请选中具体图像图层或改用「抓画布」）`);
      }

      const imageData = result && result.imageData;
      if (!imageData) {
        throw new Error(`图层「${layer.name}」像素为空`);
      }

      try {
        const encoded = await encodeImageDataToJpeg(imageData);
        return {
          id: `layer_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          source: "layer",
          ...encoded,
          fileName: `layer_${layer.id}.jpg`,
          selectionBounds: null,
          modeLabel: `图层参考: ${layer.name}`
        };
      } finally {
        imageData.dispose();
      }
    }, { commandName: "抓取当前图层作为参考图" });
  }

  // 一键进入红笔标注模式
  async function startRedAnnotationMode() {
    if (!app.activeDocument) {
      throw new Error("请先在 Photoshop 中打开一张图片或新建文档");
    }

    await core.executeAsModal(async () => {
      const doc = app.activeDocument;
      let annotLayer = doc.layers.find((l) => l.name === ANNOTATION_LAYER_NAME);
      if (!annotLayer) {
        annotLayer = await doc.createLayer({ name: ANNOTATION_LAYER_NAME });
      } else {
        annotLayer.visible = true;
      }
      if (!annotLayer || !annotLayer.id) {
        throw new Error("创建 AI_Annotation 标注层失败");
      }

      if (doc.layers.length > 1 && doc.layers[0].id !== annotLayer.id) {
        annotLayer.move(doc.layers[0], constants.ElementPlacement.PLACEBEFORE);
      }

      // 先单独选中标注层并确认真的选中了，避免后续画笔落在用户自己的图层上
      assertBatchPlayOk(
        await action.batchPlay(
          [
            {
              _obj: "select",
              _target: [{ _ref: "layer", _id: annotLayer.id }],
              makeVisible: true
            }
          ],
          {}
        ),
        "选中 AI_Annotation 标注层"
      );

      const active = doc.activeLayers && doc.activeLayers[0];
      if (!active || active.id !== annotLayer.id) {
        throw new Error("未能将 AI_Annotation 切换为当前图层，请手动在图层面板选中它后再点红笔标注");
      }

      assertBatchPlayOk(
        await action.batchPlay(
          [
            {
              _obj: "set",
              _target: [{ _ref: "color", _property: "foregroundColor" }],
              to: { _obj: "RGBColor", red: 255, green: 30, blue: 30 }
            },
            {
              _obj: "select",
              _target: [{ _ref: "paintbrushTool" }]
            }
          ],
          {}
        ),
        "切换鲜红前景色与画笔工具"
      );
    }, { commandName: "进入 AI 红笔标注模式" });
  }

  async function hideAnnotationLayer() {
    if (!app.activeDocument) return;
    await core.executeAsModal(async () => {
      const doc = app.activeDocument;
      for (const layer of doc.layers) {
        if (layer.name === ANNOTATION_LAYER_NAME) layer.visible = false;
      }
    }, { commandName: "隐藏 AI 标注层" });
  }

  // 抓取整图（含可见标注）或当前选区
  async function capturePhotoshopCanvas(selectionOnly = false, maxEdge = 1536, hideAnnotationFirst = false) {
    if (!app.activeDocument) {
      throw new Error("当前没有打开的 Photoshop 文档，请先打开或新建画布");
    }
    maxEdge = clampMaxEdge(maxEdge, 1536);

    return await core.executeAsModal(async () => {
      const doc = app.activeDocument;
      if (hideAnnotationFirst) {
        for (const layer of doc.layers) {
          if (layer.name === ANNOTATION_LAYER_NAME && layer.visible) {
            layer.visible = false;
          }
        }
      }

      const docW = Math.round(Number(doc.width));
      const docH = Math.round(Number(doc.height));

      const getPixelsOptions = {
        documentID: doc.id,
        applyAlpha: false,
        colorSpace: "RGB",
        componentSize: 8
      };

      let captureW = docW;
      let captureH = docH;
      let selectionBounds = null;

      if (selectionOnly) {
        let bounds = null;
        try {
          bounds = doc.selection && doc.selection.bounds;
        } catch (_) {
          bounds = null;
        }
        if (!bounds) {
          throw new Error("当前没有激活选区，请先用选框或套索工具画出选区");
        }

        const left = clamp(Math.floor(Number(bounds.left)), 0, docW);
        const top = clamp(Math.floor(Number(bounds.top)), 0, docH);
        const right = clamp(Math.ceil(Number(bounds.right)), 0, docW);
        const bottom = clamp(Math.ceil(Number(bounds.bottom)), 0, docH);

        if (right <= left || bottom <= top) {
          throw new Error("当前选区超出画布范围或面积为空，请重新框选画布内区域");
        }

        captureW = right - left;
        captureH = bottom - top;
        selectionBounds = { left, top, right, bottom, width: captureW, height: captureH };
        getPixelsOptions.sourceBounds = { left, top, right, bottom };
      }

      const longest = Math.max(captureW, captureH);
      if (longest > maxEdge) {
        const scale = maxEdge / longest;
        getPixelsOptions.targetSize = {
          width: Math.max(1, Math.round(captureW * scale)),
          height: Math.max(1, Math.round(captureH * scale))
        };
      }

      const result = await imaging.getPixels(getPixelsOptions);
      const imageData = result && result.imageData;
      if (!imageData) {
        throw new Error("选区或画布内没有可读像素（请确认画布非纯空白）");
      }

      try {
        const encoded = await encodeImageDataToJpeg(imageData);
        return {
          id: `ps_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          source: selectionOnly ? "selection" : "canvas",
          ...encoded,
          fileName: selectionOnly ? "selection.jpg" : "canvas.jpg",
          selectionBounds,
          // 整画布抓取时 selectionBounds 为 null，这里显式带上画布边界，贴回时可按画布等比适配
          canvasBounds: { left: 0, top: 0, right: docW, bottom: docH, width: docW, height: docH },
          modeLabel: selectionOnly ? "选区参考（支持原位贴回）" : "画布参考（含标注）"
        };
      } finally {
        imageData.dispose();
      }
    }, { commandName: "抓取画布发送给 AI" });
  }

  // 等比缩放到目标框并居中（contain: 完整放入；cover: 覆盖目标框，溢出部分交给蒙版裁切）
  // 绝不使用任意 scaleX/scaleY，避免竖图等非等比拉伸导致变形
  async function fitLayerToBounds(layer, bounds, mode = "cover") {
    const cur = layer.bounds;
    const curW = Math.max(1, Number(cur.right) - Number(cur.left));
    const curH = Math.max(1, Number(cur.bottom) - Number(cur.top));
    const ratioW = Number(bounds.width) / curW;
    const ratioH = Number(bounds.height) / curH;
    const factor = mode === "contain" ? Math.min(ratioW, ratioH) : Math.max(ratioW, ratioH);

    if (Number.isFinite(factor) && factor > 0 && Math.abs(factor - 1) > 0.005) {
      await layer.scale(factor * 100);
    }

    const after = layer.bounds;
    const afterW = Number(after.right) - Number(after.left);
    const afterH = Number(after.bottom) - Number(after.top);
    const dx = Number(bounds.left) + Number(bounds.width) / 2 - (Number(after.left) + afterW / 2);
    const dy = Number(bounds.top) + Number(bounds.height) / 2 - (Number(after.top) + afterH / 2);
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      await layer.translate(dx, dy);
    }
  }

  // 将生成图置入 PS 新图层
  // options.targetBounds: 选区（按选区等比覆盖 + 蒙版裁切）
  // options.fitBounds:    整画布（按画布等比 contain 适配，不变形）
  async function placeDataUrlIntoPhotoshop(dataUrl, options = {}) {
    const {
      prefix = "AI_Generated",
      targetBounds = null,
      fitBounds = null,
      featherPx = 0,
      hideAnnotation = false
    } = options;

    const warnings = [];
    const base64Clean = String(dataUrl || "").includes(",") ? String(dataUrl).split(",")[1] : String(dataUrl || "");
    if (!base64Clean) throw new Error("置入失败: 图片数据为空");

    const bytes = new Uint8Array(base64ToArrayBuffer(base64Clean));
    const sniffed = sniffImageMime(bytes);
    if (!sniffed) {
      throw new Error("置入失败: 无法识别的图片数据（仅支持 PNG / JPEG / WebP）");
    }
    const ext = sniffed === "image/png" ? "png" : sniffed === "image/webp" ? "webp" : "jpg";

    const tempFolder = await fs.getTemporaryFolder();
    const fileName = `${sanitizeFilePrefix(prefix)}_${Date.now()}.${ext}`;
    const tempFile = await tempFolder.createFile(fileName, { overwrite: true });
    let keepTempFile = false;

    try {
      await tempFile.write(base64ToArrayBuffer(base64Clean), { format: formats.binary });

      await core.executeAsModal(async () => {
        if (!app.activeDocument) {
          // 作为独立文档打开，临时文件必须保留，否则文档会变成已删除状态
          await app.open(tempFile);
          keepTempFile = true;
          return;
        }

        const doc = app.activeDocument;
        const token = fs.createSessionToken(tempFile);
        const beforeIds = new Set((doc.layers || []).map((l) => l.id));

        assertBatchPlayOk(
          await action.batchPlay(
            [
              {
                _obj: "placeEvent",
                null: { _path: token, _kind: "local" },
                freeTransformCenterState: { _enum: "quadCenterState", _value: "QCSAverage" },
                offset: {
                  _obj: "offset",
                  horizontal: { _unit: "pixelsUnit", _value: 0 },
                  vertical: { _unit: "pixelsUnit", _value: 0 }
                }
              }
            ],
            {}
          ),
          "置入图片图层"
        );

        // batchPlay 失败时通常只 resolve 一个 error 对象；此处再确认真的出现了新图层，
        // 否则 doc.activeLayers[0] 仍是用户原来的图层，后续缩放会直接改坏它
        const placedLayer = doc.activeLayers && doc.activeLayers[0];
        if (!placedLayer || beforeIds.has(placedLayer.id)) {
          throw new Error("置入图片未产生新图层，已跳过缩放以免修改原有图层");
        }

        const clipBounds =
          targetBounds && Number(targetBounds.width) > 0 && Number(targetBounds.height) > 0 ? targetBounds : null;
        const fit = fitBounds && Number(fitBounds.width) > 0 && Number(fitBounds.height) > 0 ? fitBounds : clipBounds;

        if (clipBounds) {
          // 选区贴回：等比覆盖选区，再用蒙版裁掉溢出部分（不放宽/压扁图像）
          await fitLayerToBounds(placedLayer, clipBounds, "cover");

          const inset =
            featherPx > 0
              ? Math.min(Math.floor(featherPx / 2), Math.floor(Math.min(clipBounds.width, clipBounds.height) / 6))
              : 0;
          try {
            await doc.selection.selectRectangle(
              {
                top: clipBounds.top + inset,
                left: clipBounds.left + inset,
                bottom: clipBounds.bottom - inset,
                right: clipBounds.right - inset
              },
              constants.SelectionType.REPLACE,
              featherPx > 0 ? featherPx : 0,
              true
            );
            assertBatchPlayOk(
              await action.batchPlay(
                [
                  {
                    _obj: "make",
                    new: { _class: "channel" },
                    at: { _ref: "channel", _enum: "channel", _value: "mask" },
                    using: { _enum: "userMaskEnabled", _value: "revealSelection" }
                  }
                ],
                {}
              ),
              "创建羽化蒙版"
            );
          } catch (maskErr) {
            warnings.push("蒙版创建失败，已把图层等比缩小到选区内以避免溢出画面: " + (maskErr.message || maskErr));
            await fitLayerToBounds(placedLayer, clipBounds, "contain");
          } finally {
            try {
              await doc.selection.deselect();
            } catch (_) {}
          }
        } else if (fit) {
          // 整画布贴回：等比 contain（必要时留白），绝不非等比拉伸
          await fitLayerToBounds(placedLayer, fit, "contain");
        }

        if (hideAnnotation) {
          for (const layer of doc.layers) {
            if (layer.name === ANNOTATION_LAYER_NAME) layer.visible = false;
          }
        }
      }, { commandName: "置入 AI 生成图层" });

      return warnings;
    } finally {
      if (!keepTempFile) {
        try {
          await tempFile.delete();
        } catch (err) {
          console.warn("删除临时置入文件失败:", err);
        }
      }
    }
  }


  // =========================
  // 本地持久化历史记录与图片存储（支持自定义目录）
  // =========================
  const HISTORY_TOKEN_KEY = "ai_studio_history_folder_token_v1";
  const HISTORY_PATH_KEY = "ai_studio_history_folder_path_v1";

  async function ensureSubfolder(parent, name) {
    try {
      return await parent.getEntry(name);
    } catch (_) {
      return await parent.createFolder(name);
    }
  }

  async function getHistoryRootFolder() {
    const token = localStorage.getItem(HISTORY_TOKEN_KEY);
    if (token) {
      try {
        const entry = await fs.getEntryForPersistentToken(token);
        if (entry) return { folder: entry, isCustom: true, pathLabel: entry.nativePath || localStorage.getItem(HISTORY_PATH_KEY) || "自定义目录" };
      } catch (err) {
        console.warn("恢复自定义历史目录失败，回退默认目录:", err);
      }
    }
    const defFolder = await fs.getDataFolder();
    const sub = await ensureSubfolder(defFolder, "ai_studio_history");
    return { folder: sub, isCustom: false, pathLabel: sub.nativePath || "默认插件数据目录" };
  }

  async function pickCustomHistoryFolder() {
    const picked = await fs.getFolder();
    if (!picked) return null;
    const token = await fs.createPersistentToken(picked);
    localStorage.setItem(HISTORY_TOKEN_KEY, token);
    localStorage.setItem(HISTORY_PATH_KEY, picked.nativePath || "自定义目录");
    return { folder: picked, isCustom: true, pathLabel: picked.nativePath || "自定义目录" };
  }

  async function resetHistoryFolder() {
    localStorage.removeItem(HISTORY_TOKEN_KEY);
    localStorage.removeItem(HISTORY_PATH_KEY);
    return await getHistoryRootFolder();
  }

  async function saveImageToHistoryDir(dataUrl, prefix = "gen") {
    const { folder } = await getHistoryRootFolder();
    const imgDir = await ensureSubfolder(folder, "images");
    const isJpeg = dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg");
    const isWebp = dataUrl.startsWith("data:image/webp");
    const ext = isJpeg ? "jpg" : isWebp ? "webp" : "png";
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const rand = Math.random().toString(36).slice(2, 6);
    const fileName = `${prefix}_${stamp}_${rand}.${ext}`;
    const file = await imgDir.createFile(fileName, { overwrite: true });
    await file.write(base64ToArrayBuffer(dataUrl), { format: formats.binary });
    return `images/${fileName}`;
  }

  async function loadImageFromHistoryDir(relPath) {
    if (!relPath) return null;
    try {
      const { folder } = await getHistoryRootFolder();
      const parts = relPath.split("/");
      let entry = folder;
      for (const p of parts) {
        if (!p) continue;
        entry = await entry.getEntry(p);
      }
      const buf = await entry.read({ format: formats.binary });
      const { mime } = inferImageMime(relPath);
      return `data:${mime};base64,${arrayBufferToBase64(buf)}`;
    } catch (_) {
      return null;
    }
  }

  async function writeHistoryIndex(data) {
    const { folder } = await getHistoryRootFolder();
    // 覆盖前留一份 .bak：写入中途失败（断电/磁盘满）时还能找回上一版
    try {
      const prev = await folder.getEntry("history.json");
      const prevRaw = await prev.read({ format: formats.utf8 });
      if (typeof prevRaw === "string" && prevRaw.length > 0) {
        const bak = await folder.createFile("history.json.bak", { overwrite: true });
        await bak.write(prevRaw, { format: formats.utf8 });
      }
    } catch (_) {
      // history.json 不存在或备份失败都不应阻止正常保存
    }
    const file = await folder.createFile("history.json", { overwrite: true });
    await file.write(JSON.stringify(data, null, 2), { format: formats.utf8 });
  }

  // 区分「文件不存在」（返回 null）与「内容损坏」（备份后抛错）：
  // 过去一律返回 null，上层当成「没有历史」，随后会把磁盘上的文件覆盖掉，造成永久丢失
  async function readHistoryIndex() {
    const { folder } = await getHistoryRootFolder();
    let file;
    try {
      file = await folder.getEntry("history.json");
    } catch (_) {
      return null;
    }
    const raw = await file.read({ format: formats.utf8 });
    if (typeof raw !== "string" || raw.trim() === "") return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") throw new Error("结构不正确");
      return parsed;
    } catch (parseErr) {
      let backupName = "";
      try {
        backupName = `history.corrupt-${Date.now()}.json`;
        const bak = await folder.createFile(backupName, { overwrite: true });
        await bak.write(raw, { format: formats.utf8 });
      } catch (_) {
        backupName = "";
      }
      throw new Error(
        "history.json 已损坏" + (backupName ? `（已备份为 ${backupName}）` : "") + "：" + (parseErr && parseErr.message ? parseErr.message : parseErr)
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
    const file = await fs.getFileForSaving(suggested, { types: [ext, "png", "jpg", "webp"] });
    if (!file) return null;
    await file.write(base64ToArrayBuffer(dataUrl), { format: formats.binary });
    return file.nativePath || suggested;
  }

  async function openExternalUrl(url) {
    if (!url) return;
    if (uxp && uxp.shell && typeof uxp.shell.openExternal === "function") {
      await uxp.shell.openExternal(url);
      return;
    }
    throw new Error("当前 Photoshop 版本不支持自动打开浏览器，请手动复制链接下载: " + url);
  }

  window.PS_BRIDGE = {
    ANNOTATION_LAYER_NAME,
    base64ToArrayBuffer,
    arrayBufferToBase64,
    getActiveDocInfo,
    hasActiveSelection,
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
