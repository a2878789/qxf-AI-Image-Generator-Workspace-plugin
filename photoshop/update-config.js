// 个人版默认配置：已断开公司内网更新分发站。如需自建更新源，可在设置页填写自定义地址。
window.AI_UPDATE_CONFIG = {
  // 更新分发站根地址（留空表示不主动连接内网分发站）
  hubBase: "",
  // 个人版默认关闭启动自动检查更新
  autoCheckOnStart: false,
  // 云端技能库与提示词库 JSON 文件名（配置 hubBase 后生效，也可改为完整 http(s):// 地址）
  presetSyncFile: "presets-library.json",
  // 个人版默认关闭启动静默同步云端词库
  autoSyncPresets: false
};
