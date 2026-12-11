// Adobe Illustrator ExtendScript (ES3) Host Bridge for AI 生图工作台
// 严格遵循 ES3 语法，不依赖 JSON 内置对象

var QXF_ANNOTATION_LAYER_NAME = "AI_Annotation";

function qxf_escapeStr(s) {
  var str = String(s === undefined || s === null ? "" : s);
  var out = "";
  for (var i = 0; i < str.length; i++) {
    var ch = str.charAt(i);
    var code = str.charCodeAt(i);
    if (ch === "\\") out += "\\\\";
    else if (ch === "\"") out += "\\\"";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 32) out += " ";
    else out += ch;
  }
  return "\"" + out + "\"";
}

function qxf_toJson(val) {
  if (val === null || val === undefined) return "null";
  var t = typeof val;
  if (t === "number") return isFinite(val) ? String(val) : "0";
  if (t === "boolean") return val ? "true" : "false";
  if (t === "string") return qxf_escapeStr(val);
  if (val instanceof Array) {
    var arr = [];
    for (var i = 0; i < val.length; i++) arr.push(qxf_toJson(val[i]));
    return "[" + arr.join(",") + "]";
  }
  var parts = [];
  for (var k in val) {
    if (val.hasOwnProperty(k)) {
      parts.push(qxf_escapeStr(k) + ":" + qxf_toJson(val[k]));
    }
  }
  return "{" + parts.join(",") + "}";
}

function qxf_ok(data) {
  return qxf_toJson({ ok: true, data: data });
}

function qxf_err(msg) {
  return qxf_toJson({ ok: false, error: String(msg || "未知 Illustrator 脚本错误") });
}

function qxf_normRect(rect) {
  // Illustrator 坐标系：Y 轴向上，top > bottom
  var left = Math.min(rect[0], rect[2]);
  var right = Math.max(rect[0], rect[2]);
  var top = Math.max(rect[1], rect[3]);
  var bottom = Math.min(rect[1], rect[3]);
  return {
    left: left,
    top: top,
    right: right,
    bottom: bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, top - bottom)
  };
}

function qxf_getActiveArtboardRect(doc) {
  var idx = doc.artboards.getActiveArtboardIndex();
  if (idx < 0 || idx >= doc.artboards.length) idx = 0;
  return qxf_normRect(doc.artboards[idx].artboardRect);
}

function qxf_findLayerByName(doc, name) {
  for (var i = 0; i < doc.layers.length; i++) {
    if (doc.layers[i].name === name) return doc.layers[i];
  }
  return null;
}

function qxf_getSelectionBounds(doc) {
  var sel = doc.selection;
  if (!sel || sel.length === 0) return null;
  var minL = null, maxT = null, maxR = null, minB = null;
  for (var i = 0; i < sel.length; i++) {
    var item = sel[i];
    var b = null;
    try { b = item.visibleBounds; } catch (_) {}
    if (!b) {
      try { b = item.geometricBounds; } catch (_) {}
    }
    if (!b || b.length < 4) continue;
    var n = qxf_normRect(b);
    if (n.width <= 0 && n.height <= 0) continue;
    if (minL === null || n.left < minL) minL = n.left;
    if (maxT === null || n.top > maxT) maxT = n.top;
    if (maxR === null || n.right > maxR) maxR = n.right;
    if (minB === null || n.bottom < minB) minB = n.bottom;
  }
  if (minL === null || maxR <= minL || maxT <= minB) return null;
  return {
    left: minL,
    top: maxT,
    right: maxR,
    bottom: minB,
    width: maxR - minL,
    height: maxT - minB
  };
}

// 1. 轮询当前文档、选区和画板尺寸（同步缓存给前端）
function qxf_getHostState() {
  try {
    if (!app.documents || app.documents.length === 0) {
      return qxf_ok({
        hasDoc: false,
        key: "__global__",
        title: "未打开文档",
        hasSelection: false,
        width: 0,
        height: 0
      });
    }
    var doc = app.activeDocument;
    var ab = qxf_getActiveArtboardRect(doc);
    var hasSel = false;
    try {
      hasSel = Boolean(doc.selection && doc.selection.length > 0);
    } catch (_) {
      hasSel = false;
    }
    var title = doc.name || "未命名文档";
    return qxf_ok({
      hasDoc: true,
      key: "doc_" + title,
      title: title,
      hasSelection: hasSel,
      width: Math.round(ab.width),
      height: Math.round(ab.height)
    });
  } catch (e) {
    return qxf_err(e.message || e);
  }
}

// 内部：按当前激活画板导出 PNG24
function qxf_exportActiveArtboardPng(doc, outPath, maxEdge, abRect) {
  var longest = Math.max(abRect.width, abRect.height);
  if (longest <= 0) throw new Error("画板尺寸无效");
  // Illustrator 导出 PNG24 基准为 72ppi（100% = 1pt -> 1px）
  var targetEdge = Math.max(256, Math.min(4096, Number(maxEdge) || 1536));
  var scalePct = (targetEdge / longest) * 100;
  // 小画板最高放大 200% 保证清晰度，大画板自动缩小到 targetEdge
  if (scalePct > 200) scalePct = 200;
  if (scalePct < 10) scalePct = 10;

  var opts = new ExportOptionsPNG24();
  opts.antiAliasing = true;
  opts.transparency = false;
  opts.artBoardClipping = true;
  opts.horizontalScale = scalePct;
  opts.verticalScale = scalePct;
  var matte = new RGBColor();
  matte.red = 255;
  matte.green = 255;
  matte.blue = 255;
  opts.matte = true;
  opts.matteColor = matte;

  var f = new File(outPath);
  doc.exportFile(f, ExportType.PNG24, opts);
  if (!f.exists) {
    throw new Error("Illustrator 导出参考图失败，目标文件未生成");
  }
  return {
    outPath: f.fsName,
    width: Math.max(1, Math.round(abRect.width * scalePct / 100)),
    height: Math.max(1, Math.round(abRect.height * scalePct / 100))
  };
}

// 2. 抓取当前选中的图层
function qxf_captureActiveLayer(outPath, maxEdge) {
  try {
    if (!app.documents || app.documents.length === 0) {
      return qxf_err("当前没有打开的 Illustrator 文档");
    }
    var doc = app.activeDocument;
    var activeLayer = doc.activeLayer;
    if (!activeLayer) {
      return qxf_err("请先在图层面板中选中一个图层");
    }
    // 找到所属顶层图层，确保导出时可见
    var topTarget = activeLayer;
    while (topTarget.parent && topTarget.parent.typename === "Layer") {
      topTarget = topTarget.parent;
    }
    if (topTarget.pageItems.length === 0 && topTarget.layers.length === 0) {
      return qxf_err("图层「" + activeLayer.name + "」为空，请选中包含图形的图层");
    }

    var savedVis = [];
    for (var i = 0; i < doc.layers.length; i++) {
      savedVis.push(doc.layers[i].visible);
    }

    var exported = null;
    var ab = qxf_getActiveArtboardRect(doc);
    try {
      for (var j = 0; j < doc.layers.length; j++) {
        doc.layers[j].visible = (doc.layers[j] === topTarget);
      }
      exported = qxf_exportActiveArtboardPng(doc, outPath, maxEdge, ab);
    } finally {
      for (var k = 0; k < doc.layers.length; k++) {
        try { doc.layers[k].visible = savedVis[k]; } catch (_) {}
      }
    }

    return qxf_ok({
      filePath: exported.outPath,
      width: exported.width,
      height: exported.height,
      layerName: activeLayer.name || "当前图层"
    });
  } catch (e) {
    return qxf_err(e.message || e);
  }
}

// 3. 抓取整画板 或 当前选中对象区域（不破坏用户图层/编组）
function qxf_captureCanvas(outPath, selectionOnly, maxEdge, hideAnnotationFirst) {
  try {
    if (!app.documents || app.documents.length === 0) {
      return qxf_err("当前没有打开的 Illustrator 文档，请先打开或新建画板");
    }
    var doc = app.activeDocument;

    if (hideAnnotationFirst) {
      var annot = qxf_findLayerByName(doc, QXF_ANNOTATION_LAYER_NAME);
      if (annot) {
        try { annot.visible = false; } catch (_) {}
      }
    }

    var ab = qxf_getActiveArtboardRect(doc);
    var origAbIdx = doc.artboards.getActiveArtboardIndex();

    if (!selectionOnly) {
      var fullExp = qxf_exportActiveArtboardPng(doc, outPath, maxEdge, ab);
      return qxf_ok({
        filePath: fullExp.outPath,
        width: fullExp.width,
        height: fullExp.height,
        selectionBounds: null,
        canvasBounds: ab
      });
    }

    // 选区抓取：用临时画板精准框住所有选中对象的联合边界，导出后立即删除临时画板
    var selBounds = qxf_getSelectionBounds(doc);
    if (!selBounds) {
      return qxf_err("当前没有选中任何对象，请先用选择工具框选图形或编组");
    }

    var tempAb = null;
    var selExp = null;
    try {
      tempAb = doc.artboards.add([selBounds.left, selBounds.top, selBounds.right, selBounds.bottom]);
      var tempIdx = doc.artboards.length - 1;
      doc.artboards.setActiveArtboardIndex(tempIdx);
      selExp = qxf_exportActiveArtboardPng(doc, outPath, maxEdge, selBounds);
    } finally {
      try {
        if (tempAb) {
          // 删除刚添加的最后一个临时画板
          doc.artboards.remove(doc.artboards.length - 1);
        }
      } catch (_) {}
      try {
        if (origAbIdx >= 0 && origAbIdx < doc.artboards.length) {
          doc.artboards.setActiveArtboardIndex(origAbIdx);
        }
      } catch (_) {}
    }

    return qxf_ok({
      filePath: selExp.outPath,
      width: selExp.width,
      height: selExp.height,
      selectionBounds: selBounds,
      canvasBounds: ab
    });
  } catch (e) {
    return qxf_err(e.message || e);
  }
}

// 4. 一键进入红笔标注模式
function qxf_startRedAnnotationMode() {
  try {
    if (!app.documents || app.documents.length === 0) {
      return qxf_err("请先在 Illustrator 中打开或新建一个文档");
    }
    var doc = app.activeDocument;
    var annotLayer = qxf_findLayerByName(doc, QXF_ANNOTATION_LAYER_NAME);
    if (!annotLayer) {
      annotLayer = doc.layers.add();
      annotLayer.name = QXF_ANNOTATION_LAYER_NAME;
    }
    annotLayer.locked = false;
    annotLayer.visible = true;
    try {
      if (doc.layers.length > 1 && doc.layers[0] !== annotLayer) {
        annotLayer.move(doc.layers[0], ElementPlacement.PLACEBEFORE);
      }
    } catch (_) {}
    doc.activeLayer = annotLayer;

    // 设为无填充 + 鲜红描边
    try {
      doc.defaultFilled = false;
      doc.defaultStroked = true;
      if (doc.documentColorSpace === DocumentColorSpace.CMYK) {
        var cmyk = new CMYKColor();
        cmyk.cyan = 0; cmyk.magenta = 95; cmyk.yellow = 95; cmyk.black = 0;
        doc.defaultStrokeColor = cmyk;
      } else {
        var rgb = new RGBColor();
        rgb.red = 255; rgb.green = 30; rgb.blue = 30;
        doc.defaultStrokeColor = rgb;
      }
      var ab = qxf_getActiveArtboardRect(doc);
      var shortSide = Math.min(ab.width, ab.height);
      doc.defaultStrokeWidth = Math.max(3, Math.round(shortSide / 180));
    } catch (_) {}

    // 切换画笔工具（部分旧版 AI 无 selectTool 时静默跳过）
    try {
      if (typeof app.selectTool === "function") {
        app.selectTool("Adobe Paintbrush Tool");
      }
    } catch (_) {}

    return qxf_ok({ layerName: annotLayer.name });
  } catch (e) {
    return qxf_err(e.message || e);
  }
}

// 5. 隐藏 AI 标注层
function qxf_hideAnnotationLayer() {
  try {
    if (!app.documents || app.documents.length === 0) return qxf_ok({});
    var doc = app.activeDocument;
    var annot = qxf_findLayerByName(doc, QXF_ANNOTATION_LAYER_NAME);
    if (annot) {
      annot.locked = false;
      annot.visible = false;
    }
    return qxf_ok({});
  } catch (e) {
    return qxf_err(e.message || e);
  }
}

// 6. 将生成图置入 Illustrator（自动嵌入防止链接丢失，支持选区原位蒙版裁切与画板等比适配）
function qxf_placeImage(filePath, targetLeft, targetTop, targetW, targetH, isSelection, hideAnnotation) {
  try {
    var imgFile = new File(filePath);
    if (!imgFile.exists) {
      return qxf_err("置入失败：临时图片文件不存在");
    }

    if (!app.documents || app.documents.length === 0) {
      app.open(imgFile);
      return qxf_ok({ openedAsNewDoc: true, warnings: [] });
    }

    var doc = app.activeDocument;
    var warnings = [];

    // 找一个未锁定且可见的图层，若当前层被锁定或就是标注层，则放到顶层 AI_Generated 图层
    var targetLayer = doc.activeLayer;
    if (!targetLayer || targetLayer.locked || !targetLayer.visible || targetLayer.name === QXF_ANNOTATION_LAYER_NAME) {
      targetLayer = qxf_findLayerByName(doc, "AI_Generated");
      if (!targetLayer) {
        targetLayer = doc.layers.add();
        targetLayer.name = "AI_Generated";
      }
      targetLayer.locked = false;
      targetLayer.visible = true;
    }

    var placed = targetLayer.placedItems.add();
    placed.file = imgFile;

    var curW = Math.max(1, placed.width);
    var curH = Math.max(1, placed.height);

    // 确定目标框（若未传或无效，默认按当前激活画板居中 contain）
    var hasTarget = (Number(targetW) > 0 && Number(targetH) > 0);
    var box;
    if (hasTarget) {
      box = {
        left: Number(targetLeft),
        top: Number(targetTop),
        width: Number(targetW),
        height: Number(targetH)
      };
    } else {
      box = qxf_getActiveArtboardRect(doc);
    }

    var ratioW = box.width / curW;
    var ratioH = box.height / curH;
    // 选区原位贴回采用 cover + 剪切蒙版；整画板贴回采用 contain 绝不变形
    var factor = isSelection ? Math.max(ratioW, ratioH) : Math.min(ratioW, ratioH);
    if (isFinite(factor) && factor > 0) {
      placed.width = curW * factor;
      placed.height = curH * factor;
    }

    // Illustrator Y 轴向上：top 是上边缘
    placed.left = box.left + (box.width - placed.width) / 2;
    placed.top = box.top - (box.height - placed.height) / 2;

    // 嵌入图像到文档内，避免临时文件清理后报“缺少链接文件”
    var embeddedItem = placed;
    try {
      placed.embed();
      // embed() 后原 placed 引用变为 RasterItem，位于 targetLayer 最上方
      if (targetLayer.rasterItems.length > 0) {
        embeddedItem = targetLayer.rasterItems[0];
      }
    } catch (embedErr) {
      warnings.push("图片已链接置入（自动嵌入失败，请勿删除历史目录文件）");
    }

    // 选区原位贴回：创建矢量矩形剪切蒙版裁切溢出部分
    if (isSelection && hasTarget) {
      try {
        var clipGroup = targetLayer.groupItems.add();
        clipGroup.name = "AI_Selection_Result";
        embeddedItem.move(clipGroup, ElementPlacement.INSIDE);
        var maskRect = clipGroup.pathItems.rectangle(box.top, box.left, box.width, box.height);
        maskRect.stroked = false;
        maskRect.filled = false;
        maskRect.clipping = true;
        clipGroup.clipped = true;
      } catch (maskErr) {
        warnings.push("选区剪切蒙版创建失败，图片已完整保留在选区原位");
      }
    }

    if (hideAnnotation) {
      var annot = qxf_findLayerByName(doc, QXF_ANNOTATION_LAYER_NAME);
      if (annot) {
        try { annot.visible = false; } catch (_) {}
      }
    }

    return qxf_ok({ openedAsNewDoc: false, warnings: warnings });
  } catch (e) {
    return qxf_err(e.message || e);
  }
}
