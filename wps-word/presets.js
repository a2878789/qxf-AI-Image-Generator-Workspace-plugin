// 内置 30 个专业设计 Skills 工作流 + 36 个分类提示词库
window.AI_PRESETS = {
  SKILL_CATEGORIES: ["全部", "局部精修", "电商产品", "人像时尚", "平面海报", "质感风格", "画面重构"],

  DEFAULT_SKILLS: [
    // === 1. 局部精修 (5) ===
    {
      id: "sk_red_annot",
      category: "局部精修",
      name: "红框局部改图",
      desc: "按红笔圈选与文字批注精准改图，输出自动清除红线并隐藏标注层",
      captureMode: "full",
      systemPrompt: "请严格按照画面中的红色画笔标注和文字说明进行局部修改：仅修改被红线框选或指向的区域，画面其余部分（构图、人物、背景、光影、色彩）必须保持完全一致，且最终输出图像中必须彻底清除所有红色标注线与文字。",
      userTemplate: "把红框区域修改为：",
      hideAnnotationAfter: true,
      featherMask: false
    },
    {
      id: "sk_sel_inpaint",
      category: "局部精修",
      name: "选区无痕重绘",
      desc: "仅抓取当前选区重绘，生成后自动按原坐标对齐并加羽化蒙版",
      captureMode: "selection",
      systemPrompt: "仅针对提供的局部区域画面进行自然重绘，严格保持边缘纹理、光源方向、色温与景深虚化和原图一致，不改变主体透视。",
      userTemplate: "将该选区重绘为：",
      hideAnnotationAfter: false,
      featherMask: true
    },
    {
      id: "sk_remove_obj",
      category: "局部精修",
      name: "去杂物 / 去水印",
      desc: "干净移除标注或选区内的路人、电线、文字水印并无缝补全背景",
      captureMode: "full",
      systemPrompt: "彻底移除红色标注所指的多余杂物、路人、电线或水印，使用周围自然的背景纹理与光影无缝补全，同时清除所有红色标注线，不改动其他区域。",
      userTemplate: "清除红框标注区域内的杂物并自然补全背景",
      hideAnnotationAfter: true,
      featherMask: false
    },
    {
      id: "sk_detail_upscale",
      category: "局部精修",
      name: "局部细节高清化",
      desc: "增强模糊区域的纹理锐度、材质颗粒与边缘清晰度，不改原造型",
      captureMode: "selection",
      systemPrompt: "对当前画面进行高保真细节增强与清晰度修复：提升表面微观纹理、边缘锐度与光影过渡，严格忠实于原图结构、颜色与文字，不凭空捏造无关元素。",
      userTemplate: "提升该区域清晰度与真实材质细节",
      hideAnnotationAfter: false,
      featherMask: true
    },
    {
      id: "sk_text_replace",
      category: "局部精修",
      name: "画面文字/招牌替换",
      desc: "按原透视、字体质感与光影替换海报、包装或招牌上的文字",
      captureMode: "full",
      systemPrompt: "仅替换红色标注区域内的文字内容，严格保持原有的透视角度、表面弯曲形变、材质反光、阴影和排版位置，并清除所有红色标注线。",
      userTemplate: "将红框内的文字替换为「」，保持原有字体质感与透视",
      hideAnnotationAfter: true,
      featherMask: false
    },

    // === 2. 电商产品 (5) ===
    {
      id: "sk_ecom_bg",
      category: "电商产品",
      name: "电商场景换背景",
      desc: "锁定产品外形与包装文字，替换为商业棚拍或高级生活场景",
      captureMode: "full",
      systemPrompt: "严格保持画面中核心产品的外形、比例、材质与包装文字完全不变，仅替换背景环境，并为产品补充符合新场景光源方向的真实接触阴影与环境反光。",
      userTemplate: "将背景替换为：极简暖米色天然石材展台，柔和自然窗光，高端商业产品摄影",
      hideAnnotationAfter: true,
      featherMask: false
    },
    {
      id: "sk_white_studio",
      category: "电商产品",
      name: "商业白底精修棚拍",
      desc: "转为干净电商主图白底，修复产品高光过渡并生成柔和底部倒影",
      captureMode: "full",
      systemPrompt: "将产品置于纯净无杂色的商业摄影纯白背景上，保留产品原有结构与文字完全不变，优化产品表面棚拍高光过渡，在底部添加自然柔和的接触阴影。",
      userTemplate: "生成纯净商业白底棚拍主图，优化金属与玻璃高光质感",
      hideAnnotationAfter: true,
      featherMask: false
    },
    {
      id: "sk_contact_shadow",
      category: "电商产品",
      name: "产品光影与阴影融合",
      desc: "合成后补全真实接触阴影、环境反射与统一色温，消除抠图悬浮感",
      captureMode: "full",
      systemPrompt: "保持当前画面构图与产品位置完全不变，仅重新计算并融合产品与台面之间的真实接触阴影、环境漫反射与边缘溢色，使合成画面达到真实拍摄级别。",
      userTemplate: "统一主体与背景光影方向，补充自然接触阴影消除悬浮感",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_mat_color",
      category: "电商产品",
      name: "材质 / 配色替换",
      desc: "保持产品造型与高光结构不变，快速输出多 SKU 配色或材质方案",
      captureMode: "full",
      systemPrompt: "保持物体的几何结构、透视关系、Logo 文字与高光阴影分布不变，仅替换指定部位的表面材质或颜色，呈现真实物理反射与微观纹理。",
      userTemplate: "把产品外壳材质/配色替换为：",
      hideAnnotationAfter: true,
      featherMask: false
    },
    {
      id: "sk_ecom_props",
      category: "电商产品",
      name: "补充氛围道具与陈列",
      desc: "在不遮挡主体的前提下，为产品周围自然添加水花、绿植或道具",
      captureMode: "full",
      systemPrompt: "保持核心产品主体位置、外形和包装文字完全不变，在产品周围自然融入符合调性的点缀道具与景深前景，保持画面干净克制、主次分明。",
      userTemplate: "在产品周围点缀：",
      hideAnnotationAfter: true,
      featherMask: false
    },

    // === 3. 人像时尚 (5) ===
    {
      id: "sk_cloth_swap",
      category: "人像时尚",
      name: "服装款式 / 面料替换",
      desc: "保持模特脸部、姿势与光影不变，替换标注区域的服装款式或面料",
      captureMode: "full",
      systemPrompt: "严格保持模特的面部特征、身材比例、姿势与背景环境完全不变，仅替换服装款式或面料纹理，呈现真实自然的人体垂坠褶皱与光影明暗，并清除红线标注。",
      userTemplate: "将服装替换为：",
      hideAnnotationAfter: true,
      featherMask: false
    },
    {
      id: "sk_hair_adjust",
      category: "人像时尚",
      name: "发型与发色微调",
      desc: "保持五官与脸型完全一致，自然调整发型轮廓、发丝质感或发色",
      captureMode: "selection",
      systemPrompt: "严格保持人物五官、脸型与表情完全不变，仅自然调整发型或发色，发丝边缘过渡细腻逼真，高光与环境光一致。",
      userTemplate: "将发型/发色调整为：",
      hideAnnotationAfter: false,
      featherMask: true
    },
    {
      id: "sk_portrait_light",
      category: "人像时尚",
      name: "人像影棚布光重塑",
      desc: "保持人物身份与画面构图不变，升级为伦勃朗光、蝴蝶光等高级布光",
      captureMode: "full",
      systemPrompt: "严格保持人物五官、服饰与构图不变，重新塑造面部与身体的光影层次，呈现专业时尚杂志级布光与自然肤色立体感。",
      userTemplate: "将人像布光优化为：柔和电影感侧逆光，面部立体通透",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_skin_retouch",
      category: "人像时尚",
      name: "商业人像自然精修",
      desc: "保留真实皮肤纹理与毛孔质感，去除杂发、油光与局部瑕疵",
      captureMode: "selection",
      systemPrompt: "进行高端商业杂志级人像自然精修：去除多余碎发、油光反光与局部皮肤瑕疵，必须保留真实皮肤纹理与自然光影，严禁过度磨皮塑料感。",
      userTemplate: "自然精修肤质与杂发，保留真实皮肤肌理",
      hideAnnotationAfter: false,
      featherMask: true
    },
    {
      id: "sk_model_scene",
      category: "人像时尚",
      name: "模特外景换场",
      desc: "保持模特穿搭与神态不变，无缝切换街头、咖啡馆或自然外景",
      captureMode: "full",
      systemPrompt: "严格保持人物面部、姿态与服装细节不变，仅更换人物所处场景环境，并同步调整人物边缘光、环境色温与地面投影以实现真实外景感。",
      userTemplate: "将模特背景切换为：巴黎午后阳光街头，浅景深虚化",
      hideAnnotationAfter: true,
      featherMask: false
    },

    // === 4. 平面海报 (5) ===
    {
      id: "sk_kv_bg",
      category: "平面海报",
      name: "主视觉 KV 背景生成",
      desc: "直接生成适合排版的干净商业 KV 背景，自动预留文案留白区",
      captureMode: "none",
      systemPrompt: "生成专业商业平面设计主视觉背景，层次丰富但视觉克制，在画面上方或一侧预留干净的负空间以便后期排版，禁止自动生成任何乱码文字。",
      userTemplate: "生成一张商业海报背景，主题与配色为：",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_3d_element",
      category: "平面海报",
      name: "立体 3D 质感元素",
      desc: "生成带干净纯色底的 3D 图标、金属字效或玻璃质感装饰元素",
      captureMode: "none",
      systemPrompt: "生成单个居中构图的 3D 立体视觉元素，C4D Octane 渲染质感，边缘锐利干净，置于纯净深灰或纯白背景上方便设计师抠图合成，不添加多余文字。",
      userTemplate: "生成一个 3D 质感元素：",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_festival_vibe",
      category: "平面海报",
      name: "大促 / 节日氛围渲染",
      desc: "在保留当前主视觉结构基础上，叠加节日光效、丝带、粒子氛围",
      captureMode: "full",
      systemPrompt: "保持原画面的核心产品与主体结构不变，在周围自然融入高级克制的节日光效、氛围粒子与配色渲染，避免杂乱遮挡主体。",
      userTemplate: "为画面叠加氛围：",
      hideAnnotationAfter: true,
      featherMask: false
    },
    {
      id: "sk_clean_copy_space",
      category: "平面海报",
      name: "排版留白区净化",
      desc: "把标注区域简化为干净柔和的渐变/虚化背景，方便压放标题文案",
      captureMode: "full",
      systemPrompt: "将红色标注区域内的杂乱纹理柔化、简化为干净通透的纯色或柔和虚化背景，使其极适合叠放清晰文字，保持其余主体区域不变并清除红线。",
      userTemplate: "将红框区域净化为干净的文字排版留白区",
      hideAnnotationAfter: true,
      featherMask: false
    },
    {
      id: "sk_brand_color",
      category: "平面海报",
      name: "品牌色统一调色",
      desc: "保持构图和主体细节不变，将整体画面色彩统一到指定品牌色系",
      captureMode: "full",
      systemPrompt: "严格保持画面所有物体结构、人物与排版位置不变，仅对整体色调、环境光色温与配色关系进行专业电影级调色，使其统一到指定品牌色系。",
      userTemplate: "将整体画面色调统一为：",
      hideAnnotationAfter: false,
      featherMask: false
    },

    // === 5. 质感风格 (5) ===
    {
      id: "sk_sketch_real",
      category: "质感风格",
      name: "线稿转写实成品",
      desc: "严格遵循当前画布线稿轮廓，直接渲染为高细节商业写实成品",
      captureMode: "full",
      systemPrompt: "严格遵循输入线稿的轮廓、比例、透视与构图结构，赋予真实细腻的物理材质、层次分明的光影体积感与专业商业级配色。",
      userTemplate: "按线稿渲染为写实成品，材质与风格要求：",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_2d_to_3d",
      category: "质感风格",
      name: "2D 扁平转 3D 立体",
      desc: "把平面图标、Logo 或插画转化为微膨胀、磨砂玻璃或金属 3D 质感",
      captureMode: "full",
      systemPrompt: "保持原始 2D 图形的轮廓识别度与核心配色，将其立体化为精致的 3D 渲染质感（柔和倒角、全局光照、细腻材质反射与立体阴影）。",
      userTemplate: "转为 3D 立体渲染，材质风格为：柔和磨砂塑料与半透玻璃",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_cinema_grade",
      category: "质感风格",
      name: "电影胶片感调色",
      desc: "赋予画面柯达/富士胶片色调、柔和暗部过渡与细腻胶片颗粒",
      captureMode: "full",
      systemPrompt: "保持画面主体与构图完全不变，赋予其真实 35mm 电影胶片色彩科学、柔和的高光滚降、富有层次的暗部青暖对比与克制的胶片颗粒感。",
      userTemplate: "转换为高级电影胶片质感，强化光影情绪氛围",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_illus_style",
      category: "质感风格",
      name: "插画 / 国风转绘",
      desc: "将照片或草图转绘为水彩、扁平矢量、新国风或厚涂商业插画",
      captureMode: "full",
      systemPrompt: "保持原画面的主体构图与动态关系，将其转绘为笔触精致、色彩和谐的高级商业插画风格，画面干净有艺术表现力。",
      userTemplate: "转绘为插画风格：",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_cyber_night",
      category: "质感风格",
      name: "赛博霓虹 / 科技光效",
      desc: "将常规场景转换为冷暖霓虹对比、湿润反光的未来科技视觉",
      captureMode: "full",
      systemPrompt: "保持主体与建筑结构不变，将环境光效转换为充满未来感的霓虹科技氛围，加入克制的青蓝/品红边缘光、体积雾与地面湿润反光。",
      userTemplate: "转换为未来科技霓虹夜景氛围",
      hideAnnotationAfter: false,
      featherMask: false
    },

    // === 6. 画面重构 (5) ===
    {
      id: "sk_outpaint",
      category: "画面重构",
      name: "画布智能扩图补全",
      desc: "先在 PS 中扩大画布留白，抓取全图后无缝延展补全四周环境",
      captureMode: "full",
      systemPrompt: "严格保持画面中心原有图像的全部细节与色彩不变，仅对四周空白或边缘区域进行自然无缝的场景延展补全，保持透视与光影连贯。",
      userTemplate: "自然无缝延展补全画面四周空白区域",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_day_night",
      category: "画面重构",
      name: "白天转黄昏 / 夜景",
      desc: "保持建筑与主体不变，自然切换时段天色、室内外灯光与氛围",
      captureMode: "full",
      systemPrompt: "严格保持画面主体与建筑几何结构不变，仅改变时间段与环境照明：重塑天空色调、阴影角度及建筑/物体表面的自然环境反光。",
      userTemplate: "将当前画面时间转换为：蓝调时刻黄昏，点亮暖色室内与街道灯光",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_weather",
      category: "画面重构",
      name: "季节与天气变换",
      desc: "保持场景结构不变，一键切换雨后湿润、初雪、秋叶或晴空",
      captureMode: "full",
      systemPrompt: "保持场景核心构图与主体不变，仅自然变换季节植被色彩与天气物理效果（如雨滴、地面倒影、薄雪或阳光空气感），保持高度写实。",
      userTemplate: "将画面天气/季节变换为：",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_bokeh_dof",
      category: "画面重构",
      name: "镜头景深虚化增强",
      desc: "保持前景主体锐利清晰，为背景补充自然光学焦外散景虚化",
      captureMode: "full",
      systemPrompt: "保持前景核心主体完全锐利清晰且细节不变，模拟大光圈定焦镜头的真实光学景深过渡，对中远景进行自然柔和的焦外虚化与光斑散景处理。",
      userTemplate: "增强大光圈浅景深虚化效果，突出前景主体",
      hideAnnotationAfter: false,
      featherMask: false
    },
    {
      id: "sk_recompose",
      category: "画面重构",
      name: "构图比例与视角微调",
      desc: "保持主体特征不变，微调拍摄机位（俯拍/平视/微距）或画面重心",
      captureMode: "full",
      systemPrompt: "严格保持画面核心主体的外观、材质与细节特征一致，仅按照要求微调拍摄机位视角与画面构图重心，呈现更具张力的商业构图。",
      userTemplate: "将画面视角与构图微调为：",
      hideAnnotationAfter: true,
      featherMask: false
    }
  ],

  // 36 个分类专业提示词 + 我的收藏
  DEFAULT_PROMPTS: {
    "商业摄影": [
      { id: "p_ph_1", label: "高端棚拍主图", text: "高端商业产品摄影，85mm 定焦镜头，画面锐利通透，专业影棚质感" },
      { id: "p_ph_2", label: "极简静物陈列", text: "极简主义静物摄影，克制留白构图，低饱和高级灰莫兰迪配色" },
      { id: "p_ph_3", label: "微距细节特写", text: "100mm 微距镜头特写，极致表面肌理与真实物理微观细节" },
      { id: "p_ph_4", label: "时尚杂志大片", text: "Vogue 级时尚编辑摄影风格，高级人物神态，锐利焦点与细腻肤色" },
      { id: "p_ph_5", label: "日系生活空气感", text: "日系自然生活感摄影，柔和窗光，清新通透空气感与轻微胶片颗粒" },
      { id: "p_ph_6", label: "纯净无瑕白底", text: "纯白无缝摄影棚背景，干净柔和底部接触阴影，无杂色溢光" }
    ],
    "光影氛围": [
      { id: "p_lt_1", label: "柔和侧逆轮廓光", text: "柔和自然侧逆光，清晰物体轮廓高光，细腻渐变接触阴影" },
      { id: "p_lt_2", label: "百叶窗午后光影", text: "午后斜射暖阳透过百叶窗投射出的自然光斑与柔和条纹阴影" },
      { id: "p_lt_3", label: "商业三点布光", text: "专业影棚三点布光，主光柔和均匀，轮廓光分离主体与背景" },
      { id: "p_lt_4", label: "黄金时刻暖光", text: "日落前黄金时刻暖金色低角度阳光，温暖柔和的长投影" },
      { id: "p_lt_5", label: "蓝调时刻冷暖对比", text: "城市蓝调时刻深邃冷蓝天光与温暖室内灯光的电影级冷暖对比" },
      { id: "p_lt_6", label: "丁达尔体积光", text: "柔和清透的丁达尔体积光束穿透空气，层次丰富的明暗空间感" }
    ],
    "材质纹理": [
      { id: "p_mt_1", label: "半透磨砂玻璃", text: "细腻半透明磨砂玻璃材质，边缘柔和折射高光与雾面漫反射" },
      { id: "p_mt_2", label: "拉丝阳极铝合金", text: "精细拉丝阳极氧化铝合金表面，真实各向异性金属光泽" },
      { id: "p_mt_3", label: "天然微水泥洞石", text: "哑光天然米白色微水泥与洞石台面，细腻多孔自然岩石肌理" },
      { id: "p_mt_4", label: "哑光陶瓷釉面", text: "温润细腻的哑光手工陶瓷质感，柔和圆润的高光过渡" },
      { id: "p_mt_5", label: "液态水滴与涟漪", text: "晶莹剔透的微细水珠与动态水面涟漪，真实焦散折射光影" },
      { id: "p_mt_6", label: "高端织物与皮革", text: "精细编织纹理与柔软头层小牛皮质感，清晰针脚与自然褶皱" }
    ],
    "艺术风格": [
      { id: "p_ar_1", label: "C4D Octane 3D", text: "C4D Octane 渲染风格，细腻全局光照，干净现代 3D 工业设计质感" },
      { id: "p_ar_2", label: "瑞士极简平面", text: "瑞士国际主义平面设计美学，严谨网格秩序，大胆干净的几何留白" },
      { id: "p_ar_3", label: "新中式国风雅韵", text: "现代新中式东方美学，留白意境，宣纸肌理与克制青绿黛墨配色" },
      { id: "p_ar_4", label: "35mm 电影胶片", text: "35mm 柯达电影胶片质感，自然高光滚降，复古故事感色彩层次" },
      { id: "p_ar_5", label: "柔和水彩手绘", text: "细腻透明水彩手绘插画，自然水痕晕染与纸面纹理，清新治愈" },
      { id: "p_ar_6", label: "未来磨砂科技感", text: "Apple/Linear 级现代工业科技美学，精密克制的金属、深灰与微光" }
    ],
    "构图镜头": [
      { id: "p_cm_1", label: "黄金三分法构图", text: "经典三分法黄金构图，视觉重心稳定，主体突出且富有呼吸感" },
      { id: "p_cm_2", label: "俯视 Flat Lay", text: "90 度垂直俯拍 Flat Lay 平面陈列构图，排列整齐有序" },
      { id: "p_cm_3", label: "低角度仰拍张力", text: "低角度微仰拍视角，强化产品或建筑的体量感与视觉张力" },
      { id: "p_cm_4", label: "大光圈浅景深", text: "f/1.4 大光圈浅景深虚化，前景主体锐利，背景奶油般焦外散景" },
      { id: "p_cm_5", label: "居中对称平衡", text: "严格居中对称构图，仪式感与高级平衡秩序感" },
      { id: "p_cm_6", label: "上方文案留白区", text: "画面上方保留 35% 干净柔和的纯色/虚化留白区，便于后期排版标题" }
    ],
    "改图约束": [
      { id: "p_ct_1", label: "锁定主体与文字", text: "严格保持画面主体外形、品牌 Logo 与包装文字完全不变，禁止畸变或改写文字" },
      { id: "p_ct_2", label: "彻底清除红线标注", text: "仅修改红色标注指出的局部区域，最终成图必须彻底清除所有红线、箭头与标注文字" },
      { id: "p_ct_3", label: "光影色温无痕融合", text: "保持与原图一致的色温、噪点颗粒度、景深虚化与光源方向，边缘自然过渡" },
      { id: "p_ct_4", label: "禁止新增乱码文字", text: "画面中严禁凭空生成任何乱码文字、水印或多余标志" },
      { id: "p_ct_5", label: "保持人物五官一致", text: "严格保持人物面部五官、表情与身份特征完全一致，不发生脸型漂移" },
      { id: "p_ct_6", label: "真实物理无塑料感", text: "保持真实物理材质与自然光影过渡，杜绝过度锐化、过饱和或 AI 塑料感" }
    ],
    "我的收藏": []
  }
};
