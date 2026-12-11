/* API 连接配置：「预设平台」与「自定义 API」两种模式，以及生图参数。
 * 三端共用、字节一致（改一份要同步另外两份，并加入服务器 build_manifest.py 的共用文件清单）。
 *
 *  预设平台：三条线路（公司内网 / 国内公网 / 国际公网）共用一把 Key；地址、请求入口
 *    与每个模型支持的参数（比例 / 质量 / 分辨率 / 背景）都内置，用户只需填 Key、选模型和参数。
 *    参数和请求入口以 Preset 网关为准：
 *      GPT Image —— size 传像素（传比例字符串时网关会丢掉 quality / background），quality、background 直传
 *      Nano Banana 3 —— 文生图用 size；带参考图走 Chat，在 image_config 里直接传比例和分辨率
 *      MAI —— size 直接传比例（如 "16:9"），background 直传
 *  自定义 API：Base URL、Key、协议自填；模型列表只保留生图模型；生图参数可自由增删选项，添加时校验合法性。
 *
 * 面板主脚本调用：QxfApi.init({ settings, save, onProviderChange, onParamsChange, getCanvasDims, defaultModelPlaceholder })
 * 之后用 connection() / imageParams() / currentModel() 等组装请求。 */
(function (root) {
  "use strict";

  // ───────────────────────── 预设平台定义 ─────────────────────────
  var LINES = {
    intranet: { label: "公司内网", api: "", web: "", tip: "在公司网络（或 VPN）内使用，速度最快" },
    cn: { label: "国内公网", api: "", web: "", tip: "在家或外出、国内网络使用" },
    intl: { label: "国际公网", api: "", web: "", tip: "海外网络使用（Cloudflare，日本出口）" }
  };
  var LINE_ORDER = ["intranet", "cn", "intl"];

  var GPT_RATIOS = ["auto", "1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16", "21:9"];
  var NB_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9", "1:4", "4:1", "1:8", "8:1"];
  var MAI_RATIOS = ["auto", "1:1", "3:2", "2:3", "4:3", "3:4", "16:9", "9:16"];
  var GPT_PX = { "1:1": "1024x1024", "3:2": "1536x1024", "2:3": "1024x1536", "4:3": "1344x1008", "3:4": "1008x1344", "16:9": "1536x864", "9:16": "864x1536", "21:9": "1792x768" };
  var NB_LONG_EDGE = { "1K": 1024, "2K": 2048, "4K": 3840 };

  var Preset_MODELS = [
    { id: "gpt-image-2.6-flare", label: "GPT Image 2.6 Flare", desc: "GPT Image 2.6 速度版：出图快，支持质量档与透明背景，最多 16 张参考图。", family: "gpt", maxRefs: 16,
      params: { aspect_ratio: GPT_RATIOS, quality: ["auto", "low", "medium", "high", "xhigh", "max"], background: ["auto", "opaque", "transparent"] } },
    { id: "gpt-image-2.6-sunburst", label: "GPT Image 2.6 Sunburst", desc: "GPT Image 2.6 精度版：细节与文字更准，稍慢，支持质量档与透明背景，最多 16 张参考图。", family: "gpt", maxRefs: 16,
      params: { aspect_ratio: GPT_RATIOS, quality: ["auto", "low", "medium", "high", "xhigh", "max"], background: ["auto", "opaque", "transparent"] } },
    { id: "gpt-image-2", label: "GPT Image 2", desc: "GPT Image 2：质量档到 high，背景可选不透明，最多 16 张参考图。", family: "gpt", maxRefs: 16,
      params: { aspect_ratio: GPT_RATIOS, quality: ["auto", "low", "medium", "high"], background: ["auto", "opaque"] } },
    { id: "gemini-nano-banana-3", label: "Nano Banana 3", desc: "Gemini Nano Banana 3：14 种比例、1K / 2K / 4K 分辨率，最多 14 张参考图，每次生成 1 张。", family: "banana", maxRefs: 14, useFullRefLimit: true, singleImage: true,
      params: { aspect_ratio: [""].concat(NB_RATIOS), resolution: ["1K", "2K", "4K"] } },
    { id: "mai-image-2.7", label: "MAI Image 2.7", desc: "MAI Image 2.7：支持透明背景，最多 5 张参考图。", family: "mai", maxRefs: 5,
      params: { aspect_ratio: MAI_RATIOS, background: ["opaque", "transparent"] } },
    { id: "mai-image-2.7-flash", label: "MAI Image 2.7 Flash", desc: "MAI Image 2.7 速度版：支持透明背景，最多 5 张参考图。", family: "mai", maxRefs: 5,
      params: { aspect_ratio: MAI_RATIOS, background: ["opaque", "transparent"] } }
  ];
  var DEFAULT_Preset_MODEL = "gpt-image-2.6-flare";
  var Preset_MODEL_REPLACEMENTS = {
    "gemini-nano-banana-2.1": "gemini-nano-banana-3",
    "nano-banana-pro": "gemini-nano-banana-3"
  };
  var PARAM_ORDER = ["aspect_ratio", "resolution", "quality", "background"];
  var Preset_DEFAULTS = { aspect_ratio: "match", resolution: "1K", quality: "auto", background: "auto" };

  // ───────────────────────── 参数名 / 取值的中文标签 ─────────────────────────
  var PARAM_LABEL = {
    aspect_ratio: "比例", resolution: "分辨率", quality: "质量", background: "背景", size: "尺寸",
    output_format: "格式", output_compression: "压缩率", style: "风格", moderation: "审核", seed: "随机种子",
    steps: "步数", num_inference_steps: "步数", guidance_scale: "引导强度", cfg_scale: "引导强度", negative_prompt: "反向提示词"
  };
  var VALUE_LABEL = {
    aspect_ratio: { match: "跟随画布", auto: "模型自动" },
    size: { match: "跟随画布", auto: "不指定" },
    quality: { auto: "自动", low: "低 · 快", medium: "中", high: "高", xhigh: "很高", max: "最高", standard: "标准", hd: "高清" },
    background: { auto: "自动", opaque: "不透明", transparent: "透明" },
    style: { vivid: "鲜艳", natural: "自然" },
    moderation: { auto: "标准", low: "宽松" }
  };
  function paramLabel(key) { return PARAM_LABEL[key] || key; }
  function valueLabel(key, v) {
    var m = VALUE_LABEL[key];
    return m && m[v] ? m[v] : String(v);
  }

  // ───────────────────────── 自定义参数：合法性校验 ─────────────────────────
  // 这些字段由插件按上下文自动填写，用户自定义会破坏请求
  var RESERVED = ["model", "prompt", "image", "image[]", "images", "mask", "messages", "input", "tools", "tool_choice", "stream",
    "n", "response_format", "user", "previous_response_id", "instructions", "max_tokens", "temperature", "top_p"];
  var KNOWN_ENUMS = {
    quality: ["auto", "low", "medium", "high", "xhigh", "max", "standard", "hd"],
    background: ["auto", "opaque", "transparent"],
    resolution: ["1K", "2K", "4K"],
    output_format: ["png", "jpeg", "webp"],
    style: ["vivid", "natural"],
    moderation: ["auto", "low"]
  };
  var INT_RANGES = { output_compression: [0, 100], seed: [0, 4294967295], steps: [1, 150], num_inference_steps: [1, 150] };
  var NUM_RANGES = { guidance_scale: [0, 30], cfg_scale: [0, 30] };
  var COMMON_KEYS = ["size", "quality", "background", "aspect_ratio", "resolution", "output_format", "output_compression", "style", "seed", "negative_prompt"];

  function validateKey(key, existing) {
    key = String(key || "").trim();
    if (!key) return "请填写参数名";
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) return "参数名只能用小写英文字母、数字和下划线，并以字母开头（如 quality、output_format）";
    if (RESERVED.indexOf(key) >= 0) return "「" + key + "」由插件自动填写，不能自定义";
    if (existing && existing.indexOf(key) >= 0) return "已经有「" + key + "」这个参数了，直接在它下面添加选项即可";
    return "";
  }
  // 返回 { ok, value（规范化后）, error }
  function validateValue(key, raw) {
    var v = String(raw == null ? "" : raw).trim();
    if (!v) return { ok: false, error: "选项不能为空" };
    if (v.length > (key === "negative_prompt" ? 300 : 64)) return { ok: false, error: "选项太长" };
    if (/[\u0000-\u001f\u007f]/.test(v)) return { ok: false, error: "选项里有不可见的控制字符" };
    if (key === "size") {
      if (v === "auto" || v === "match") return { ok: true, value: v };
      var px = /^(\d{2,5})\s*[x×*]\s*(\d{2,5})$/i.exec(v);
      if (px) {
        var w = +px[1], h = +px[2];
        if (w < 64 || h < 64 || w > 8192 || h > 8192) return { ok: false, error: "像素尺寸的宽高需在 64 ~ 8192 之间" };
        return { ok: true, value: w + "x" + h };
      }
      var r = /^(\d{1,2}):(\d{1,2})$/.exec(v);
      if (r && +r[1] > 0 && +r[2] > 0) return { ok: true, value: +r[1] + ":" + +r[2] };
      if (/^[124]k$/i.test(v)) return { ok: true, value: v.toUpperCase() };
      return { ok: false, error: "尺寸应写成 1024x1024 这样的像素、16:9 这样的比例、1K / 2K / 4K，或 auto" };
    }
    if (key === "aspect_ratio") {
      if (v === "auto" || v === "match") return { ok: true, value: v };
      var ar = /^(\d{1,2}):(\d{1,2})$/.exec(v);
      if (ar && +ar[1] > 0 && +ar[2] > 0) return { ok: true, value: +ar[1] + ":" + +ar[2] };
      return { ok: false, error: "比例应写成 16:9 这样的格式，或 auto" };
    }
    if (KNOWN_ENUMS[key]) {
      var list = KNOWN_ENUMS[key];
      for (var i = 0; i < list.length; i++) if (list[i].toLowerCase() === v.toLowerCase()) return { ok: true, value: list[i] };
      return { ok: false, error: "「" + paramLabel(key) + "」只接受：" + list.join(" / ") };
    }
    if (INT_RANGES[key]) {
      var ir = INT_RANGES[key];
      if (!/^-?\d+$/.test(v) || +v < ir[0] || +v > ir[1]) return { ok: false, error: "「" + paramLabel(key) + "」需要 " + ir[0] + " ~ " + ir[1] + " 之间的整数" };
      return { ok: true, value: String(+v) };
    }
    if (NUM_RANGES[key]) {
      var nr = NUM_RANGES[key];
      if (!/^-?\d+(\.\d+)?$/.test(v) || +v < nr[0] || +v > nr[1]) return { ok: false, error: "「" + paramLabel(key) + "」需要 " + nr[0] + " ~ " + nr[1] + " 之间的数字" };
      return { ok: true, value: String(+v) };
    }
    if (key !== "negative_prompt" && /[{}\[\]"\\<>]/.test(v)) return { ok: false, error: "选项里不能包含 { } [ ] \" \\ < > 等符号" };
    return { ok: true, value: v };
  }
  // 发请求时把字符串还原成合适的类型
  function coerce(key, v) {
    if (INT_RANGES[key] || NUM_RANGES[key]) return Number(v);
    if (key !== "size" && key !== "aspect_ratio" && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    if (v === "true") return true;
    if (v === "false") return false;
    return v;
  }

  // ───────────────────────── 生图模型识别（自定义 API 拉取列表时用） ─────────────────────────
  var IMAGE_NAME_RE = /(image|img|dall-?e|flux|imagen|banana|midjourney|stable-?diffusion|sdxl|sd3|seedream|seededit|kolors|cogview|wanx|wan2|hunyuan-?image|recraft|ideogram|playground|kandinsky|hidream|jimeng|即梦|万相|painting|draw)/i;
  function isImageModel(m) {
    if (typeof m === "string") return IMAGE_NAME_RE.test(m);
    if (!m || typeof m !== "object") return false;
    var id = String(m.id || m.name || "");
    var mode = String(m.mode || m.type || m.task || "").toLowerCase();
    if (/image_generation|image-generation|text-to-image|text2image|^images?$/.test(mode)) return true;
    if (/embedding|rerank|audio|transcription|speech|moderation/.test(mode)) return false;
    var arch = m.architecture || {};
    var outs = m.output_modalities || arch.output_modalities || null;
    if (typeof outs === "string") outs = [outs];
    if (Array.isArray(outs) && outs.length) {
      for (var i = 0; i < outs.length; i++) if (/image/i.test(String(outs[i]))) return true;
      return false;
    }
    if (typeof arch.modality === "string" && arch.modality.indexOf("->") > 0) return /->.*image/i.test(arch.modality);
    if (/chat|completion/.test(mode) && !IMAGE_NAME_RE.test(id)) return false;
    return IMAGE_NAME_RE.test(id);
  }
  // 返回 { ids, filtered }；一个都识别不出时退回全部（有的网关列表不带任何能力信息）
  function filterImageModels(rawList) {
    var all = [], img = [];
    (rawList || []).forEach(function (m) {
      var id = typeof m === "string" ? m : m && (m.id || m.name);
      if (!id) return;
      all.push(id);
      if (isImageModel(m)) img.push(id);
    });
    all.sort(); img.sort();
    return img.length ? { ids: img, filtered: img.length < all.length, total: all.length } : { ids: all, filtered: false, total: all.length };
  }

  // ───────────────────────── 状态 ─────────────────────────
  var S = null;
  var opts = {};

  function findModel(id) {
    for (var i = 0; i < Preset_MODELS.length; i++) if (Preset_MODELS[i].id === id) return Preset_MODELS[i];
    return null;
  }
  function modelReplacement(id) {
    return Object.prototype.hasOwnProperty.call(Preset_MODEL_REPLACEMENTS, id) ? Preset_MODEL_REPLACEMENTS[id] : "";
  }
  function lineFromUrl(url) {
    var u = String(url || "").toLowerCase();
    if (/__disabled_intranet__/.test(u)) return "intranet";
    if (/__disabled_cn__/.test(u)) return "cn";
    if (/__disabled_intl__/.test(u)) return "intl";
    return "";
  }
  function defaultCustomParams(legacySize) {
    var size = legacySize || "match";
    if (size === "auto" && opts.getCanvasDims) size = "match";
    var sizeOpts = ["match", "auto", "1024x1024", "1536x1024", "1024x1536"];
    if (sizeOpts.indexOf(size) < 0 && validateValue("size", size).ok) sizeOpts.push(size);
    if (sizeOpts.indexOf(size) < 0) size = "match";
    return [
      { key: "size", options: sizeOpts, value: size },
      { key: "quality", options: ["auto", "low", "medium", "high"], value: "auto" }
    ];
  }
  function sanitizeCustomParams(list) {
    var out = [], seen = [];
    (Array.isArray(list) ? list : []).forEach(function (d) {
      if (!d || typeof d !== "object") return;
      var key = String(d.key || "").trim();
      if (validateKey(key, seen)) return;
      var options = [];
      (Array.isArray(d.options) ? d.options : []).forEach(function (o) {
        var r = validateValue(key, o);
        if (r.ok && options.indexOf(r.value) < 0) options.push(r.value);
      });
      if (!options.length) return;
      var value = options.indexOf(d.value) >= 0 || d.value === "" ? d.value : options[0];
      seen.push(key);
      out.push({ key: key, options: options, value: value });
    });
    return out;
  }
  function migrate() {
    if (S.provider !== "Preset" && S.provider !== "custom") {
      var line = lineFromUrl(S.apiBaseUrl);
      if (line) {
        S.provider = "Preset";
        S.PresetLine = line;
        if (!S.PresetKey) S.PresetKey = S.apiKey || "";
        if (findModel(S.modelName) || modelReplacement(S.modelName)) S.PresetModel = S.modelName;
        if (!S.PresetHdModel && modelReplacement(S.hdModelName)) S.PresetHdModel = S.hdModelName;
      } else {
        S.provider = "custom";
      }
    }
    if (!LINES[S.PresetLine]) S.PresetLine = "intranet";
    if (typeof S.PresetKey !== "string") S.PresetKey = "";
    if (!S.PresetParams || typeof S.PresetParams !== "object" || Array.isArray(S.PresetParams)) S.PresetParams = {};
    [S.PresetModel, S.PresetHdModel].forEach(function (id) {
      var replacement = modelReplacement(id);
      if (!replacement || !S.PresetParams[id]) return;
      S.PresetParams[replacement] = Object.assign({}, S.PresetParams[id], S.PresetParams[replacement]);
    });
    S.PresetModel = modelReplacement(S.PresetModel) || S.PresetModel;
    S.PresetHdModel = modelReplacement(S.PresetHdModel) || S.PresetHdModel;
    if (!findModel(S.PresetModel)) S.PresetModel = DEFAULT_Preset_MODEL;
    if (S.PresetHdModel && !findModel(S.PresetHdModel)) S.PresetHdModel = "";
    if (!Array.isArray(S.customParams)) S.customParams = defaultCustomParams(S.imageSize);
    S.customParams = sanitizeCustomParams(S.customParams);
  }
  function save() { if (opts.save) try { opts.save(); } catch (e) { console.warn("保存设置失败", e); } }

  // Preset：某模型当前选中的参数（缺省值 + 用户选择，非法值自动回落）
  function PresetValues(modelId) {
    var m = findModel(modelId) || findModel(DEFAULT_Preset_MODEL);
    var saved = S.PresetParams[m.id] || {};
    var out = {};
    PARAM_ORDER.forEach(function (k) {
      var list = m.params[k];
      if (!list) return;
      var choices = k === "aspect_ratio" ? ["match"].concat(list) : list;
      var v = saved[k];
      var def = k === "aspect_ratio" && opts.defaultAspect ? opts.defaultAspect : Preset_DEFAULTS[k];
      if (choices.indexOf(v) < 0) v = choices.indexOf(def) >= 0 ? def : choices.indexOf(Preset_DEFAULTS[k]) >= 0 ? Preset_DEFAULTS[k] : choices[0];
      out[k] = v;
    });
    return out;
  }

  function ratioOf(s) { var m = /^(\d+):(\d+)$/.exec(s); return m ? +m[1] / +m[2] : 0; }
  function nearestRatio(dims, list) {
    if (!dims || !dims.width || !dims.height) return "";
    var target = Math.log(dims.width / dims.height), best = "", bestD = Infinity;
    list.forEach(function (r) {
      var x = ratioOf(r);
      if (!x) return;
      var d = Math.abs(Math.log(x) - target);
      if (d < bestD) { bestD = d; best = r; }
    });
    return best;
  }
  function canvasDims(refs) {
    var list = (refs || []).filter(Boolean);
    if (list.length === 1 && list[0].width && list[0].height) return { width: list[0].width, height: list[0].height };
    if (opts.getCanvasDims) { try { var d = opts.getCanvasDims(); if (d && d.width && d.height) return d; } catch (_) {} }
    return null;
  }
  function bananaPixels(ratio, res) {
    var L = NB_LONG_EDGE[res];
    var r = ratioOf(ratio);
    var w = r >= 1 ? L : Math.round(L * r / 8) * 8;
    var h = r >= 1 ? Math.round(L / r / 8) * 8 : L;
    return Math.max(64, w) + "x" + Math.max(64, h);
  }

  // ───────────────────────── 对外：连接与请求参数 ─────────────────────────
  function provider() { return S && S.provider === "Preset" ? "Preset" : "custom"; }
  function normBase(u) { return String(u || "").trim().replace(/\/+$/, ""); }
  function connection() {
    if (provider() === "Preset") {
      return { provider: "Preset", baseUrl: LINES[S.PresetLine].api, apiKey: String(S.PresetKey || "").trim(), mode: "openai_images", model: S.PresetModel, lineLabel: LINES[S.PresetLine].label };
    }
    return { provider: "custom", baseUrl: normBase(S.apiBaseUrl), apiKey: String(S.apiKey || "").trim(), mode: S.apiMode || "openai_images", model: S.modelName || "" };
  }
  function isConfigured() {
    var c = connection();
    return c.provider === "Preset" ? Boolean(c.apiKey) : Boolean(c.baseUrl);
  }
  function configHint() {
    return provider() === "Preset"
      ? "请先到「设置 → API 网关连接 → 预设平台」填写 API Key（没有 Key 可点「打开网页版」申请）。"
      : "请先到「设置 → API 网关连接 → 自定义 API」填写 Base URL 与 API Key。";
  }
  function currentModel() { return provider() === "Preset" ? S.PresetModel : S.modelName || ""; }
  function setModel(id) {
    if (provider() === "Preset") { if (findModel(id)) S.PresetModel = id; }
    else S.modelName = id;
    renderAll();
  }
  function hdModel() {
    if (provider() === "Preset") return S.PresetHdModel && findModel(S.PresetHdModel) ? S.PresetHdModel : S.PresetModel;
    return S.hdModelName || S.modelName || "";
  }
  function setHdModel(id) { S.PresetHdModel = findModel(id) ? id : ""; save(); }
  function referenceLimit(panelLimit, modelId) {
    var m = provider() === "Preset" && findModel(modelId || S.PresetModel);
    if (!m) return panelLimit;
    return m.useFullRefLimit ? m.maxRefs : Math.min(panelLimit, m.maxRefs);
  }
  function singleImage(modelId) {
    var m = provider() === "Preset" && findModel(modelId || S.PresetModel);
    return Boolean(m && m.singleImage);
  }

  /* 生成本次请求要附加的生图参数。
   * ctx: { model, isHd, refs, overrides:{size, quality} }
   * 返回请求参数 extra、是否用 Chat 改图 editViaChat 和对话卡片摘要 summary。 */
  function imageParams(ctx) {
    ctx = ctx || {};
    var extra = {}, summary = [];
    if (provider() === "Preset") {
      var m = findModel(ctx.model) || findModel(S.PresetModel) || findModel(DEFAULT_Preset_MODEL);
      var v = PresetValues(m.id);
      // 网关的 multipart 转换会丢失 Nano Banana 3 的分辨率和部分比例，Chat 入口可以直传。
      var editViaChat = m.family === "banana" && Boolean(ctx.refs && ctx.refs.length);
      if (ctx.isHd) {
        v.aspect_ratio = "match";
        if (m.params.quality) v.quality = m.params.quality.indexOf("high") >= 0 ? "high" : v.quality;
        if (m.params.resolution) v.resolution = m.params.resolution[m.params.resolution.length - 1];
      }
      var ratio = v.aspect_ratio;
      if (ratio === "match") {
        ratio = nearestRatio(canvasDims(ctx.refs), m.params.aspect_ratio);
        if (!ratio && m.params.aspect_ratio.indexOf("") < 0) {
          ratio = m.params.aspect_ratio.indexOf("auto") >= 0 ? "auto" : "1:1";
        }
      }
      if (m.family === "gpt") {
        extra.size = ratio === "auto" ? "auto" : GPT_PX[ratio] || "1024x1024";
        if (v.quality && v.quality !== "auto") extra.quality = v.quality;
        if (v.background && v.background !== "auto") extra.background = v.background;
      } else if (m.family === "banana") {
        if (editViaChat) {
          var imageConfig = { resolution: v.resolution };
          if (ratio) imageConfig.aspect_ratio = ratio;
          extra.extra_body = { image_config: imageConfig };
        } else {
          extra.size = ratio ? bananaPixels(ratio, v.resolution) : v.resolution;
        }
      } else {
        extra.size = ratio;
        if (v.background && v.background !== "auto") extra.background = v.background;
      }
      summary.push(!ratio || ratio === "auto" ? "比例自动" : ratio);
      if (v.resolution) summary.push(v.resolution);
      if (v.quality && v.quality !== "auto") summary.push("质量" + valueLabel("quality", v.quality));
      if (v.background === "transparent") summary.push("透明背景");
      return { extra: extra, editViaChat: editViaChat, summary: summary.join(" · ") };
    }

    // 自定义 API
    var ov = ctx.overrides || {};
    S.customParams.forEach(function (d) {
      var val = d.value;
      if (val === "" || val == null) return;
      if (!validateValue(d.key, val).ok) return;
      if (d.key === "size") {
        if (val === "auto") return;
        if (val === "match") {
          var dims = canvasDims(ctx.refs);
          if (!dims) return;
          var r = dims.width / Math.max(1, dims.height);
          val = r > 1.15 ? "1536x1024" : r < 0.87 ? "1024x1536" : "1024x1024";
        }
      } else if (val === "auto" && (d.key === "quality" || d.key === "background" || d.key === "aspect_ratio")) {
        return;
      }
      extra[d.key] = coerce(d.key, val);
    });
    if (ctx.isHd) {
      if (ov.size && ov.size !== "auto") extra.size = ov.size;
      if (ov.quality && ov.quality !== "auto") extra.quality = ov.quality;
    }
    Object.keys(extra).forEach(function (k) { summary.push(k + "=" + extra[k]); });
    return { extra: extra, summary: summary.join(" · ") };
  }

  function chatImages(message) {
    var items = Array.isArray(message.images) ? message.images : [];
    return items.reduce(function (images, item) {
      var imageUrl = item && item.image_url;
      var url = typeof imageUrl === "string" ? imageUrl : imageUrl && imageUrl.url;
      if (typeof url === "string" && url) {
        images.push(url.indexOf("data:") === 0 ? { base64: url } : { url: url });
      }
      return images;
    }, []);
  }

  // ───────────────────────── 界面 ─────────────────────────
  function $(id) { return root.document ? root.document.getElementById(id) : null; }
  function el(tag, cls, text) {
    var e = root.document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function setHidden(node, hidden) {
    if (!node) return;
    if (hidden) node.classList.add("hidden");
    else node.classList.remove("hidden");
  }
  function fillSelect(sel, items, value) {
    if (!sel) return;
    while (sel.firstChild) sel.removeChild(sel.firstChild);
    items.forEach(function (it) {
      var o = root.document.createElement("option");
      o.value = it.value;
      o.textContent = it.label;
      sel.appendChild(o);
    });
    sel.value = value;
  }

  function openExternal(url) {
    try {
      var uxp = typeof require === "function" ? require("uxp") : null;
      if (uxp && uxp.shell && typeof uxp.shell.openExternal === "function") { uxp.shell.openExternal(url, "打开 预设平台网页版"); return true; }
    } catch (_) {}
    try {
      if (root.wps && root.wps.OAAssist && typeof root.wps.OAAssist.ShellExecute === "function") { root.wps.OAAssist.ShellExecute(url); return true; }
    } catch (_) {}
    try { if (root.open) { root.open(url, "_blank"); return true; } } catch (_) {}
    return false;
  }

  function modelOptionsPreset() {
    return Preset_MODELS.map(function (m) { return { value: m.id, label: m.label }; });
  }

  // 参数下拉（对话页参数条与设置页共用一套渲染）
  function renderParamControls(container, compact) {
    if (!container) return;
    while (container.firstChild) container.removeChild(container.firstChild);
    var items = [];
    if (provider() === "Preset") {
      var m = findModel(S.PresetModel);
      var vals = PresetValues(m.id);
      PARAM_ORDER.forEach(function (k) {
        if (!m.params[k]) return;
        var choices = k === "aspect_ratio" ? ["match"].concat(m.params[k]) : m.params[k];
        items.push({ key: k, choices: choices, value: vals[k], onChange: function (nv) {
          if (!S.PresetParams[m.id]) S.PresetParams[m.id] = {};
          S.PresetParams[m.id][k] = nv;
          save(); renderAll();
        } });
      });
    } else {
      S.customParams.forEach(function (d) {
        items.push({ key: d.key, choices: [""].concat(d.options), value: d.value, onChange: function (nv) {
          d.value = nv;
          save(); renderAll();
        } });
      });
    }
    items.forEach(function (it) {
      var wrap = el("label", "param-item");
      wrap.appendChild(el("span", "param-name", paramLabel(it.key)));
      var sel = el("select", "param-select");
      sel.title = paramLabel(it.key) + (paramLabel(it.key) !== it.key ? "（" + it.key + "）" : "");
      fillSelect(sel, it.choices.map(function (c) { return { value: c, label: c === "" ? "不传" : valueLabel(it.key, c) }; }), it.value);
      sel.addEventListener("change", function () { it.onChange(sel.value); if (opts.onParamsChange) opts.onParamsChange(); });
      wrap.appendChild(sel);
      container.appendChild(wrap);
    });
    if (compact) setHidden(container, items.length === 0);
    return items.length;
  }

  // 自定义 API：参数编辑器（增删参数与选项，带合法性校验）
  function renderCustomEditor() {
    var box = $("customParamEditor");
    if (!box) return;
    while (box.firstChild) box.removeChild(box.firstChild);
    S.customParams.forEach(function (d, idx) {
      var card = el("div", "pdef");
      var head = el("div", "pdef-head");
      head.appendChild(el("span", "pdef-key", d.key));
      if (paramLabel(d.key) !== d.key) head.appendChild(el("span", "pdef-label", paramLabel(d.key)));
      var del = el("button", "btn-link pdef-del", "删除参数");
      del.type = "button";
      del.addEventListener("click", function () { S.customParams.splice(idx, 1); save(); renderAll(); });
      head.appendChild(del);
      card.appendChild(head);

      var chips = el("div", "pdef-chips");
      d.options.forEach(function (o, oi) {
        var chip = el("span", "chip" + (o === d.value ? " chip-on" : ""));
        chip.appendChild(el("span", "", valueLabel(d.key, o) + (valueLabel(d.key, o) !== o ? " · " + o : "")));
        var x = el("button", "chip-x", "×");
        x.type = "button";
        x.title = "删除这个选项";
        x.addEventListener("click", function () {
          if (d.options.length <= 1) { showErr(err, "至少保留一个选项；不需要这个参数可点「删除参数」"); return; }
          d.options.splice(oi, 1);
          if (d.value === o) d.value = d.options[0];
          save(); renderAll();
        });
        chip.appendChild(x);
        chips.appendChild(chip);
      });
      card.appendChild(chips);

      var row = el("div", "field-row");
      var inp = el("input", "");
      inp.type = "text";
      inp.placeholder = placeholderFor(d.key);
      var add = el("button", "btn-secondary", "添加选项");
      add.type = "button";
      var err = el("div", "pdef-err hidden");
      var doAdd = function () {
        var r = validateValue(d.key, inp.value);
        if (!r.ok) { showErr(err, r.error); return; }
        if (d.options.indexOf(r.value) >= 0) { showErr(err, "已经有这个选项了"); return; }
        d.options.push(r.value);
        save(); renderAll();
      };
      add.addEventListener("click", doAdd);
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); doAdd(); } });
      row.appendChild(inp);
      row.appendChild(add);
      card.appendChild(row);
      card.appendChild(err);
      box.appendChild(card);
    });

    // 新增参数
    var addCard = el("div", "pdef pdef-new");
    addCard.appendChild(el("div", "pdef-head", "添加生图参数"));
    var r1 = el("div", "field-row");
    var keySel = el("select", "");
    var existing = S.customParams.map(function (d) { return d.key; });
    var keyItems = COMMON_KEYS.filter(function (k) { return existing.indexOf(k) < 0; }).map(function (k) { return { value: k, label: k + "（" + paramLabel(k) + "）" }; });
    keyItems.push({ value: "__custom__", label: "其他参数名…" });
    fillSelect(keySel, keyItems, keyItems[0].value);
    var keyInp = el("input", "hidden");
    keyInp.type = "text";
    keyInp.placeholder = "参数名，如 seed";
    r1.appendChild(keySel);
    r1.appendChild(keyInp);
    addCard.appendChild(r1);
    var r2 = el("div", "field-row");
    var optInp = el("input", "");
    optInp.type = "text";
    var addBtn = el("button", "btn-secondary", "添加参数");
    addBtn.type = "button";
    r2.appendChild(optInp);
    r2.appendChild(addBtn);
    addCard.appendChild(r2);
    var err2 = el("div", "pdef-err hidden");
    addCard.appendChild(err2);
    var syncPh = function () {
      var custom = keySel.value === "__custom__";
      setHidden(keyInp, !custom);
      optInp.placeholder = "选项，多个用逗号分隔，如 " + (custom ? "1, 2, 3" : placeholderFor(keySel.value).replace(/^例如\s*/, ""));
    };
    keySel.addEventListener("change", syncPh);
    syncPh();
    addBtn.addEventListener("click", function () {
      var key = keySel.value === "__custom__" ? String(keyInp.value || "").trim() : keySel.value;
      var ke = validateKey(key, existing);
      if (ke) { showErr(err2, ke); return; }
      var parts = String(optInp.value || "").split(/[,，;；\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (!parts.length) { showErr(err2, "请至少填写一个选项"); return; }
      var opts2 = [];
      for (var i = 0; i < parts.length; i++) {
        var r = validateValue(key, parts[i]);
        if (!r.ok) { showErr(err2, "选项「" + parts[i] + "」不合法：" + r.error); return; }
        if (opts2.indexOf(r.value) < 0) opts2.push(r.value);
      }
      S.customParams.push({ key: key, options: opts2, value: opts2[0] });
      save(); renderAll();
    });
    box.appendChild(addCard);
  }
  function placeholderFor(key) {
    var ex = { size: "例如 1792x1024 或 16:9", quality: "例如 high", background: "例如 transparent", aspect_ratio: "例如 21:9", resolution: "例如 4K",
      output_format: "例如 webp", output_compression: "例如 80", style: "例如 natural", seed: "例如 42", negative_prompt: "例如 模糊, 低清" };
    return ex[key] || "新选项";
  }
  function showErr(node, text) { node.textContent = text; setHidden(node, false); }

  function renderPresetPane() {
    var seg = $("PresetLineSeg");
    if (seg) {
      while (seg.firstChild) seg.removeChild(seg.firstChild);
      LINE_ORDER.forEach(function (k) {
        var b = el("button", "seg-btn" + (S.PresetLine === k ? " active" : ""), LINES[k].label);
        b.type = "button";
        b.title = LINES[k].tip;
        b.addEventListener("click", function () { S.PresetLine = k; save(); renderAll(); if (opts.onProviderChange) opts.onProviderChange(); });
        seg.appendChild(b);
      });
    }
    var hint = $("PresetLineHint");
    if (hint) hint.textContent = LINES[S.PresetLine].tip + " · 接口 " + LINES[S.PresetLine].api;
    var keyEl = $("PresetKey");
    if (keyEl && root.document.activeElement !== keyEl) keyEl.value = S.PresetKey || "";
    var webBtn = $("btnOpenPresetWeb");
    if (webBtn) webBtn.title = "打开 " + LINES[S.PresetLine].web;
    var modelSel = $("PresetModel");
    fillSelect(modelSel, modelOptionsPreset(), S.PresetModel);
    var desc = $("PresetModelDesc");
    var m = findModel(S.PresetModel);
    if (desc) desc.textContent = m ? m.desc : "";
    renderParamControls($("PresetParamBox"), false);
  }

  function applyProviderUI() {
    var p = provider();
    var t1 = $("provTabPreset"), t2 = $("provTabCustom");
    if (t1) t1.classList.toggle("active", p === "Preset");
    if (t2) t2.classList.toggle("active", p === "custom");
    setHidden($("panePreset"), p !== "Preset");
    setHidden($("paneCustom"), p !== "custom");
    var nodes = root.document.querySelectorAll(".custom-only");
    for (var i = 0; i < nodes.length; i++) setHidden(nodes[i], p !== "custom");
    var nodes2 = root.document.querySelectorAll(".Preset-only");
    for (var j = 0; j < nodes2.length; j++) setHidden(nodes2[j], p !== "Preset");
  }

  function renderAll() {
    if (!S || !root.document) return;
    applyProviderUI();
    if (provider() === "Preset") renderPresetPane();
    else renderCustomEditor();
    renderParamControls($("genParamBar"), true);
  }

  // 面板的模型下拉（对话页快捷下拉、高清模型下拉）在 Preset 模式下由这里填充
  function renderPresetModelSelects(quickSel, hdSel) {
    fillSelect(quickSel, modelOptionsPreset(), S.PresetModel);
    if (hdSel) {
      fillSelect(hdSel, [{ value: "", label: "（沿用当前模型）" }].concat(modelOptionsPreset()), S.PresetHdModel && findModel(S.PresetHdModel) ? S.PresetHdModel : "");
      setHidden(hdSel, false);
    }
  }

  function bind() {
    var t1 = $("provTabPreset"), t2 = $("provTabCustom");
    var switchTo = function (p) {
      if (provider() === p) return;
      S.provider = p;
      save(); renderAll();
      if (opts.onProviderChange) opts.onProviderChange();
    };
    if (t1) t1.addEventListener("click", function () { switchTo("Preset"); });
    if (t2) t2.addEventListener("click", function () { switchTo("custom"); });
    var keyEl = $("PresetKey");
    if (keyEl) {
      var onKey = function () { S.PresetKey = String(keyEl.value || "").trim(); save(); };
      keyEl.addEventListener("change", onKey);
      keyEl.addEventListener("blur", onKey);
    }
    var webBtn = $("btnOpenPresetWeb");
    if (webBtn) webBtn.addEventListener("click", function () {
      var url = LINES[S.PresetLine].web;
      if (!openExternal(url)) { var h = $("PresetLineHint"); if (h) h.textContent = "请在浏览器中打开：" + url; }
    });
    var modelSel = $("PresetModel");
    if (modelSel) modelSel.addEventListener("change", function () {
      S.PresetModel = modelSel.value;
      save(); renderAll();
      if (opts.onProviderChange) opts.onProviderChange();
    });
  }

  function init(o) {
    opts = o || {};
    S = opts.settings;
    migrate();
    if (!root.document) return;
    bind();
    renderAll();
  }
  // 面板在 saveSettings 时调用，把输入框里尚未失焦的 Key 收进来
  function collect() {
    var keyEl = $("PresetKey");
    if (keyEl && S) S.PresetKey = String(keyEl.value || "").trim();
  }

  root.QxfApi = {
    LINES: LINES,
    Preset_MODELS: Preset_MODELS,
    init: init,
    collect: collect,
    render: renderAll,
    provider: provider,
    connection: connection,
    isConfigured: isConfigured,
    configHint: configHint,
    currentModel: currentModel,
    setModel: setModel,
    hdModel: hdModel,
    setHdModel: setHdModel,
    referenceLimit: referenceLimit,
    singleImage: singleImage,
    imageParams: imageParams,
    chatImages: chatImages,
    filterImageModels: filterImageModels,
    isImageModel: isImageModel,
    renderPresetModelSelects: renderPresetModelSelects,
    validateKey: validateKey,
    validateValue: validateValue,
    openExternal: openExternal,
    findModel: findModel
  };
})(typeof window !== "undefined" ? window : this);
