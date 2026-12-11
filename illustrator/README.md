# AI 生图工作台 — Adobe Illustrator CEP 插件版 (v3.0.2)

本插件由 `AI-Image-Generator-Workspace-plugin` v1.5.4（Photoshop 3.0.2）原汁原味移植为 **Adobe Illustrator CEP 扩展面板**，保留全部对话、Google Gemini / 自定义 API、Nano Banana 3 与平台生图目录、30 技能库、36 提示词、一键高清、本地历史记录与明暗主题切换功能，仅替换底层宿主桥接为 Illustrator ExtendScript。

## 支持环境
- **Adobe Illustrator 2019 (v23.0) 及以上**（覆盖 2019–2026+）
- **Windows 10 / 11** 与 **macOS (Intel / Apple Silicon)** 通用

## 安装方法

### Windows
1. 解压压缩包后，双击运行 **`Install-Illustrator-Windows.bat`**。
2. 脚本会自动开启当前用户的 CEP 本地插件加载权限（`PlayerDebugMode`），并将插件复制到 `%APPDATA%\Adobe\CEP\extensions\com.qxf.ai-studio.illustrator`（无需管理员权限）。
3. **完全退出并重启 Adobe Illustrator**，在顶部菜单打开：**窗口 → 扩展（旧版）→ AI 生图工作台**。

### macOS
1. 解压压缩包后，双击运行 **`Install-Illustrator-macOS.command`**（如遇系统拦截，请右键 → 打开，或在终端执行 `bash Install-Illustrator-macOS.command`）。
2. 脚本会自动开启 CEP `PlayerDebugMode` 并将插件复制到 `~/Library/Application Support/Adobe/CEP/extensions/com.qxf.ai-studio.illustrator`。
3. **完全退出（Cmd+Q）并重启 Adobe Illustrator**，在顶部菜单打开：**窗口 → 扩展（旧版）→ AI 生图工作台**。

## Illustrator 专属适配说明
- **抓画布**：导出当前激活画板（含可见红笔标注）为参考图。
- **抓当前图层**：仅导出当前选中图层内容，导出后自动恢复其他图层可见性。
- **抓选区**：按当前选中对象（支持多选/编组）的联合边界精准导出，不破坏原有图层与编组；生成图贴回时自动按原坐标等比覆盖并创建矢量剪切蒙版。
- **红笔标注**：一键新建顶层 `AI_Annotation` 图层、设为鲜红描边并切换画笔工具；贴回生成图后自动隐藏。
- **置入画布**：自动调用 `embed()` 将生成图嵌入文档，删除临时文件不会出现「缺少链接文件」警告。
