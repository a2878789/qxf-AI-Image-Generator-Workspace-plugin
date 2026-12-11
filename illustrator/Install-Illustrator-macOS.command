#!/bin/bash
set -e

echo "=========================================="
echo "  AI 生图工作台 - Adobe Illustrator CEP 安装器 (macOS)"
echo "=========================================="
echo ""

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
EXT_ID="com.qxf.ai-studio.illustrator"
TARGET_ROOT="$HOME/Library/Application Support/Adobe/CEP/extensions"
TARGET_DIR="$TARGET_ROOT/$EXT_ID"

IS_FLAT=0
if [ -f "$SCRIPT_DIR/$EXT_ID/CSXS/manifest.xml" ]; then
  SRC_DIR="$SCRIPT_DIR/$EXT_ID"
elif [ -f "$SCRIPT_DIR/CSXS/manifest.xml" ]; then
  SRC_DIR="$SCRIPT_DIR"
  IS_FLAT=1
else
  echo "[错误] 未找到插件目录（缺少 CSXS/manifest.xml）: $SCRIPT_DIR"
  exit 1
fi

echo "[1/2] 正在为 Adobe CEP 开启本地插件加载权限 (PlayerDebugMode)..."
for ver in 9 10 11 12 13; do
  defaults write "com.adobe.CSXS.$ver" PlayerDebugMode 1
done
killall cfprefsd 2>/dev/null || true

echo "[2/2] 正在安装插件到: $TARGET_DIR"
mkdir -p "$TARGET_ROOT"
rm -rf "$TARGET_DIR"
if [ "$IS_FLAT" -eq 1 ]; then
  mkdir -p "$TARGET_DIR"
  for item in CSXS icons jsx lib .debug ai-bridge.js api-profile.js index.html index.js net-diag.js preset-sync.js presets.js styles.css theme.js update-config.js updater.js; do
    if [ -e "$SRC_DIR/$item" ]; then
      cp -R "$SRC_DIR/$item" "$TARGET_DIR/"
    fi
  done
else
  cp -R "$SRC_DIR" "$TARGET_DIR"
fi

echo ""
echo "[完成] 安装成功！"
echo "请完全退出 (Cmd+Q) 并重启 Adobe Illustrator，然后在顶部菜单栏点击："
echo "  窗口 -> 扩展（旧版）-> AI 生图工作台"
echo ""
read -p "按回车键关闭窗口..."
