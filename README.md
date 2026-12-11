# AI 生图工作台（四端合一插件套件）

一套面向设计师与办公人群的 **AI 生图工作台** 插件套件，覆盖 **Adobe Photoshop**、**Adobe Illustrator**、**WPS 演示（PPT）** 与 **WPS 文字（Word）** 四个桌面端，支持 **Windows** 与 **macOS**。

四端共用同一套核心交互与生图引擎，支持直接接入 **Google Gemini 原生生图接口（AI Studio）** 以及任意 **OpenAI 兼容 API**（NewAPI / OneAPI / LiteLLM / OpenAI 官方等）。

---

## 支持的四端插件

| 目录 | 适用软件 | 形态 / 入口 | 最低版本要求 |
|---|---|---|---|
| `photoshop/` | **Adobe Photoshop** | UXP 面板：**增效工具（Plugins）→ Custom AI Image Bridge → AI 生图工作台** | PS 24.4+ |
| `illustrator/` | **Adobe Illustrator** | CEP 面板：**窗口 → 扩展（旧版）→ AI 生图工作台** | AI 2019 (v23.0)+ |
| `wps-ppt/` | **WPS 演示（PPT）** | WPS JS 加载项：顶部 **「AI 生图工作台」** 选项卡 | WPS Office |
| `wps-word/` | **WPS 文字（Word）** | WPS JS 加载项：顶部 **「AI 生图工作台」** 选项卡（可与 PPT 版共存） | WPS Office |

---

## 核心特性

- **多协议 API 支持（自定义 API）**：
  - **Google Gemini 原生接口（AI Studio）**：直连 `https://generativelanguage.googleapis.com/v1beta`，支持文生图、参考图改图、比例与分辨率配置及模型列表拉取。
  - **OpenAI Images**：支持 `/images/generations` 文生图与 `/images/edits` 多图参考改图。
  - **OpenAI Chat / Responses**：支持对话式生图接口与多轮上下文。
- **深度宿主画布联动**：
  - **Photoshop / Illustrator**：支持抓画布、抓当前图层、抓选区（原位贴回并自动羽化 / 矢量剪切蒙版）、一键红笔标注、一键高清重绘、按文档独立保存本地历史记录。
  - **WPS 演示 / WPS 文字**：支持抓取当前页面/选区图片、生成结果一键插入幻灯片或文档。
- **内置技能库与提示词库**：内置多套高频设计技能与提示词模板，支持自定义增删改查、收藏与 JSON 导入导出。
- **明暗主题切换**：支持跟随系统 / 宿主界面颜色、明亮模式与暗黑模式即时切换。

---

## 快速安装（四端合一）

从 GitHub [Releases](https://github.com/a2878789/qxf-AI-Image-Generator-Workspace-plugin/releases) 下载最新压缩包并解压（或直接克隆本仓库）：

### Windows
双击根目录的 **`Install-All-Windows.bat`**，按提示选择：
- `[1]` 一键安装全部四端（Photoshop + Illustrator + WPS 演示 + WPS 文字）
- `[2]` 仅安装 Adobe 系列（Photoshop + Illustrator）
- `[3]` 仅安装 WPS 系列（WPS 演示 + WPS 文字）
- `[4]` 按需自定义选装

### macOS
双击根目录的 **`Install-All-macOS.command`**（如遇系统安全拦截，请右键 → 打开，或在终端执行 `bash Install-All-macOS.command`），按菜单选择需要安装的端。

> 安装完成后，请**完全退出**（macOS 使用 `Cmd+Q`）并重新打开对应软件即可看到插件入口。

---

## 配置 API（以 Google Gemini 为例）

1. 打开插件面板，进入 **「设置 → API 网关连接 → 自定义 API」**。
2. **使用 Google Gemini 原生生图（AI Studio）**：
   - **接口协议**：选择 `Google Gemini 原生接口 (AI Studio)`
   - **Base URL**：填写 `https://generativelanguage.googleapis.com/v1beta`（留空点击「拉取模型」会自动填充）
   - **API Key**：填写你在 [Google AI Studio](https://aistudio.google.com/apikey) 申请的 API Key
   - **模型**：点击「拉取模型」选择生图模型（或手动填写如 `gemini-2.5-flash-image`）
3. **使用其他 OpenAI 兼容 API**：
   - **接口协议**：选择 `OpenAI Images`、`OpenAI Chat` 或 `OpenAI Responses`
   - 填写对应的 `Base URL`（通常以 `/v1` 结尾）与 `API Key`，拉取或填写模型名即可使用。

---

## 目录结构

```text
.
├── Install-All-Windows.bat      Windows 四端合一安装入口
├── install-all.ps1              Windows 四端合一安装脚本
├── Install-All-macOS.command    macOS 四端合一安装入口
├── VERSION                      当前版本号
├── photoshop/                   Adobe Photoshop UXP 面板插件
├── illustrator/                 Adobe Illustrator CEP 面板插件（含 ExtendScript ES3 宿主脚本）
├── wps-ppt/                     WPS 演示（PPT）JS 加载项
└── wps-word/                    WPS 文字（Word）JS 加载项
```

---

## 隐私与安全

- 所有 API Key 与历史记录均仅保存在本机，不会上传到任何第三方服务器。
- 仓库默认已关闭自动联网检查更新与远程词库拉取，纯本地离线运行；仅在你主动触发生成或拉取模型时向你配置的 API 地址发起请求。
