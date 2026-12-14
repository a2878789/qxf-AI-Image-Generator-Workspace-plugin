# WPS 演示（PPT）AI 生图工作台

本安装包是将 Photoshop AI Studio 完整移植到 **WPS 演示（WPP）** 的独立 JS 加载项，默认连接 Google Gemini 原生接口（只需填 Key），也可切到「自定义 API」接入其他 OpenAI 兼容网关。

## 核心功能

1. **多参考图生图**：支持「上传参考图」（本地一次多选 1~6 张 PNG/JPG/WebP）、「抓当前页」（导出当前整页幻灯片）、「抓选中图」（导出当前选中的图片或图形）组合生图。
2. **读本页文案一键配图**：点击「读本页文案」自动提取当前幻灯片文字并生成商业配图提示词。
3. **一键插入幻灯片 / 设为背景**：单图默认自动插入并居中适配当前幻灯片；每张生成图还支持「插入幻灯片」「设为本页背景（自动置底）」「一键高清」与「下载」。
4. **完整工作台能力**：保留四标签极简 UI、底部发送栏旁快捷模型选择与 `↻` 刷新、60 个设计技能库、100 个分类提示词库（支持 JSON 团队共享导入导出）、多图抽卡（n=1/2/4）与中止/重绘。

## 安装步骤（Windows 版 WPS Office）

1. 先完全关闭所有 WPS 窗口（包含右下角托盘里的 WPS 进程）。
2. 解压本压缩包到任意不含中文特殊符号的目录，双击运行 **`Install-WPS-Windows.bat`**。
3. 重新打开 WPS 演示（新建或打开任意 PPT），在顶部菜单栏即可看到 **「AI 生图工作台」** 选项卡，点击 **「打开 AI 工作台」** 即可在右侧呼出面板。
4. 首次打开会停留在「设置」页，选择网络线路并填入 Google Gemini 原生接口的 Key（没有 Key 点「打开网页版」申请），选好模型与参数即可开始生图；使用其他网关时切到「自定义 API」。

> **若高版本 WPS 限制离线加载项**：可使用 WPS 官方开发工具 `npm i -g wpsjs`，在解压目录内执行 `wpsjs debug` 或 `wpsjs publish` 部署加载（详见 [WPS 开放平台加载项文档](https://open.wps.cn/documents/app-integration-dev/wps365/client/wpsoffice/wps-integration-mode/wps-addin-development/addin-overview)）。
