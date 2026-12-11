#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PLUGIN_ID="aiimgbrg"
EXT_DIR="$HOME/Library/Application Support/Adobe/UXP/Plugins/External"
TARGET_DIR="$EXT_DIR/$PLUGIN_ID"
INFO_DIR="$HOME/Library/Application Support/Adobe/UXP/PluginsInfo/v1"
PS_JSON="$INFO_DIR/PS.json"

echo "=========================================="
echo "  AI Studio Photoshop 插件 - macOS 安装器"
echo "=========================================="
echo ""

mkdir -p "$EXT_DIR"

PLUGIN_FILES="manifest.json index.html styles.css presets.js preset-sync.js ps-bridge.js index.js update-config.js updater.js theme.js net-diag.js api-profile.js"
for f in $PLUGIN_FILES; do
  if [ ! -f "$SCRIPT_DIR/$f" ]; then
    echo "安装出错：缺少文件 $SCRIPT_DIR/$f（请先完整解压 ZIP 再运行本脚本）"
    read -p "按回车键关闭窗口..."
    exit 1
  fi
done
if [ ! -d "$SCRIPT_DIR/icons" ]; then
  echo "安装出错：缺少 icons 目录"
  read -p "按回车键关闭窗口..."
  exit 1
fi

# 先拷到临时目录，成功后再替换旧目录，避免中途失败把已装好的插件删掉
STAGE_DIR="${TARGET_DIR}.new"
OLD_DIR="${TARGET_DIR}.old"
rm -rf "$STAGE_DIR" "$OLD_DIR"
mkdir -p "$STAGE_DIR"
cp -R "$SCRIPT_DIR/icons" "$STAGE_DIR/"
for f in $PLUGIN_FILES; do
  cp "$SCRIPT_DIR/$f" "$STAGE_DIR/"
done
[ -d "$TARGET_DIR" ] && mv "$TARGET_DIR" "$OLD_DIR"
if ! mv "$STAGE_DIR" "$TARGET_DIR"; then
  [ -d "$OLD_DIR" ] && mv "$OLD_DIR" "$TARGET_DIR"
  echo "安装出错：无法写入 $TARGET_DIR"
  read -p "按回车键关闭窗口..."
  exit 1
fi
rm -rf "$OLD_DIR"

echo "[1/2] 已复制插件文件到:"
echo "      $TARGET_DIR"

# 注册到 PluginsInfo/v1/PS.json（使 PS 启动时自动加载）
mkdir -p "$INFO_DIR"
if command -v python3 >/dev/null 2>&1; then
  python3 - <<PYEOF
import json, os

ps_json = os.path.expanduser("$PS_JSON")
target_dir = os.path.expanduser("$TARGET_DIR")
plugin_id = "$PLUGIN_ID"
try:
    with open(os.path.join(target_dir, "manifest.json"), "r", encoding="utf-8") as mf:
        manifest = json.load(mf)
except Exception:
    manifest = {}
plugin_version = str(manifest.get("version") or "1.0.0").split("-")[0].split("+")[0]
host = manifest.get("host") or {}
if isinstance(host, list):
    host = host[0] if host else {}
host_min = str(host.get("minVersion") or "24.4.0")

data = {"plugins": []}
if os.path.exists(ps_json):
    try:
        with open(ps_json, "r", encoding="utf-8") as f:
            loaded = json.load(f)
            if isinstance(loaded, dict) and isinstance(loaded.get("plugins"), list):
                data = loaded
    except Exception:
        import shutil, time
        shutil.copy2(ps_json, ps_json + ".broken-" + time.strftime("%Y%m%d%H%M%S"))

plugins = [p for p in data["plugins"] if p.get("pluginId") != plugin_id]
# Photoshop 只识别这种格式（type 必须是小写 uxp；versionString/hostMinVersion 缺一不可；path 用 \$localPlugins 占位）
plugins.append({
    "hostMinVersion": host_min,
    "name": manifest.get("name") or "Custom AI Image Bridge",
    "path": "\$localPlugins/External/" + plugin_id,
    "pluginId": plugin_id,
    "status": "enabled",
    "type": "uxp",
    "versionString": plugin_version
})
data["plugins"] = plugins

tmp = ps_json + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.replace(tmp, ps_json)
print("[2/2] 已注册插件到 PS.json")
PYEOF
else
  echo "[2/2] 未检测到 python3，请使用 Adobe UXP Developer Tool 加载: $TARGET_DIR/manifest.json"
fi

echo ""
echo "安装完成！请完全退出并重启 Photoshop："
echo "在顶部菜单「增效工具 → Custom AI Image Bridge → AI 生图工作台」即可打开。"
echo ""
echo "提示：若在 Mac 上连接局域网明文 http:// 接口，"
echo "若面板连不上 AI 网关：在面板「设置 → 连接诊断」里点「检测网关连接」，按提示处理即可"
read -p "按回车键关闭窗口..."
