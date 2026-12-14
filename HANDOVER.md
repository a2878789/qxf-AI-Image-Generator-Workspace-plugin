# 项目交接单（AI 生图工作台 · 个人独立版）

> 本文档用于在新对话中快速恢复上下文。我（项目主人）没有后端和 Git 命令行经验，请全程用**大白话**指导并直接帮我完成代码修改、语法校验与 Git 同步。

---

## 1. 项目定位与仓库信息

- **项目名称**：AI 生图工作台（四端合一插件套件）
- **GitHub 仓库**：`https://github.com/a2878789/qxf-AI-Image-Generator-Workspace-plugin`
- **当前基线版本**：整包 `1.6.0`（见根目录 `VERSION`）
- **核心特性**：
  - 支持 **Google Gemini 原生生图接口（AI Studio）**（`gemini_native`，`x-goog-api-key` 认证、文生图、参考图改图、拉取生图模型）与 **OpenAI 兼容 API**（`openai_images` / `openai_responses` / `openai_chat`）。
  - **四端合一本地安装器**：支持 Windows / macOS 一键全装或按需选装四端。
  - **词库同步机制**：`preset-sync.js` 与根目录 `presets-library.json` 支持合并官方词条并保留用户本地自建与收藏。

---

## 2. 目录结构与各端版本

| 路径 | 说明 | 版本 | 关键入口与宿主差异 |
|---|---|---|---|
| `photoshop/` | Adobe Photoshop UXP 面板 | `3.0.2` | `manifest.json`、`index.html`、`index.js`、`ps-bridge.js` |
| `illustrator/` | Adobe Illustrator CEP 面板（Win/Mac 通用） | `3.0.2` | `CSXS/manifest.xml`、`index.html`、`index.js`、`ai-bridge.js`（实现 `window.PS_BRIDGE` 并内置防抢中文输入法 IME 焦点恢复）、`jsx/hostscript.jsx`、`lib/CSInterface.js` |
| `wps-ppt/` | WPS 演示（PPT）JS 加载项 | `1.3.2` | `ribbon.xml`、`main.js`、`taskpane.html`、`taskpane.js`、`wps-bridge.js` |
| `wps-word/` | WPS 文字（Word）JS 加载项 | `1.3.2` | `ribbon.xml`、`main.js`、`taskpane.html`、`taskpane.js`、`wps-word-bridge.js` |
| `Install-All-Windows.bat` / `install-all.ps1` | Windows 四端合一安装器 | — | 双击启动，支持全装 / Adobe 系 / WPS 系 / 按编号选装 |
| `Install-All-macOS.command` | macOS 四端合一安装器 | — | 终端脚本，支持全装或按需选装（注意保持 `+x` 可执行权限） |
| `presets-library.json` | 统一技能库与提示词库数据源 | — | JSON 格式，修改后需保证格式合法且条目 `id` 唯一 |
| `scripts/sync-presets.py` | 词库同步辅助脚本 | — | 用于同步生成/校验词库数据 |

---

## 3. 开发与维护铁律（务必严格遵守）

1. **每次改代码前先拉取同步**：开始任何修改前，先执行 `git pull` 确保本地与 GitHub 最新状态一致。
2. **严禁提交任何敏感信息与内网数据**：
   - 本仓库为个人独立版（可能公开访问），**绝对禁止**写入任何真实 API Key、账号密码、个人凭据，或任何公司内网 IP / 内部域名 / 内部工具信息。
   - 保持 `update-config.js` 的纯个人默认配置（`hubBase: ""`，`autoCheckOnStart: false`，`autoSyncPresets: false`），不强绑定任何特定模型名或私有网关。
3. **保持共用模块四端一致**：
   - 以下 8 个文件属于四端共用模块，改动其中任意一个文件时，**必须同步复制到其余三端并确认哈希一致**：
     - `api-profile.js`
     - `net-diag.js`
     - `theme.js`
     - `updater.js`
     - `presets.js`
     - `preset-sync.js`
     - `update-config.js`
     - `styles.css`
   - `illustrator/index.js` 与 `photoshop/index.js` 保持对齐，仅保留 `getCanvasDims` 与 `UPDATE_PLUGIN_KEY = "illustrator"` 两处宿主差异。
   - 修改 API 请求构建、模型拉取或响应解析时，需确保四端主脚本（`photoshop/index.js`、`illustrator/index.js`、`wps-ppt/taskpane.js`、`wps-word/taskpane.js`）全部同步，且同时兼容 `gemini_native`、`openai_images`、`openai_responses`、`openai_chat`。
4. **语法与规范校验**：
   - 修改任何 `.js` 文件后，必须运行 `node --check <文件路径>` 校验语法通过。
   - 修改 `illustrator/jsx/hostscript.jsx` 必须严格遵守 **ES3 语法**（禁止 `const`、`let`、箭头函数 `=>`、模板字符串 `` ` ``）。
   - 修改 `presets-library.json` 后需校验 JSON 合法性及 `id` 唯一性。
5. **只操作当前个人仓库目录**：不要触碰本机其他文件夹（尤其是同级目录下的公司仓库）。

---

## 4. 每次新对话怎么配合

1. **开新窗口启动语**：
   > 「先读取 HANDOVER.md 并执行 git pull，今天我们要处理：……」
2. **一件事一个窗口**：每次聚焦一个具体小任务（如「修 Illustrator 某个 Bug」「新增 5 个技能」「调整设置页 UI」），改完校验通过后立刻帮我 `git commit` 和 `git push`。
3. **同步更新本交接单**：如果增加了新文件、改了版本号或新增了结构约定，顺手更新 `HANDOVER.md`（以及必要时更新 `README.md`）一起提交。
4. **若在网页端对话**：从 GitHub 下载最新源码 ZIP（或只上传需要修改的几个文件）连同本 `HANDOVER.md` 内容一起贴进新对话，即可基于最新代码继续开发。
