#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ADDON_NAME="WPS_AI_Studio_Word"
ADDON_VER="1.0.0"
ADDON_TYPE="wps"
JSADDONS_DIR="$HOME/Library/Containers/com.kingsoft.wpsoffice.mac/Data/.kingsoft/wps/jsaddons"
TARGET_DIR="$JSADDONS_DIR/${ADDON_NAME}_${ADDON_VER}"
PUB_XML="$JSADDONS_DIR/publish.xml"

echo "================================================"
echo "  AI 配图工作台 - macOS 一键安装程序"
echo "================================================"
echo ""

mkdir -p "$JSADDONS_DIR"

FILES="index.html ribbon.xml main.js taskpane.html styles.css presets.js preset-sync.js wps-word-bridge.js taskpane.js update-config.js updater.js theme.js net-diag.js api-profile.js"

# 先校验源文件齐全，再动安装目录
for f in $FILES; do
  if [ ! -f "$SCRIPT_DIR/$f" ]; then
    echo "安装出错：缺少文件 $SCRIPT_DIR/$f（请先完整解压 ZIP 再运行本脚本）"
    read -p "按回车键关闭窗口..."
    exit 1
  fi
done

# 先拷到临时目录，成功后再替换旧目录，避免中途失败把已装好的插件删掉
STAGE_DIR="${TARGET_DIR}.new"
OLD_DIR="${TARGET_DIR}.old"
rm -rf "$STAGE_DIR" "$OLD_DIR"
mkdir -p "$STAGE_DIR/js"
for f in $FILES; do
  cp "$SCRIPT_DIR/$f" "$STAGE_DIR/"
done
cp "$SCRIPT_DIR/main.js" "$STAGE_DIR/js/main.js"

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

set +e
python3 - <<PYEOF
import os, sys, shutil, time
import xml.etree.ElementTree as ET

pub_path = os.path.expanduser("$PUB_XML")
addon_name = "$ADDON_NAME"
addon_type = "$ADDON_TYPE"
addon_ver = "$ADDON_VER"

if os.path.exists(pub_path):
    try:
        tree = ET.parse(pub_path)
        root = tree.getroot()
    except Exception as e:
        # 不能用空配置覆盖：会连带删掉其他 WPS 插件的注册
        bak = pub_path + ".broken-" + time.strftime("%Y%m%d%H%M%S")
        shutil.copy2(pub_path, bak)
        print("publish.xml 无法解析，已原样备份为:", bak)
        print("安装中止（未修改该文件）。请删除或修复 publish.xml 后重试。")
        sys.exit(2)
    shutil.copy2(pub_path, pub_path + ".bak")
else:
    root = ET.Element("jsplugins")
    tree = ET.ElementTree(root)

for node in list(root):
    if node.tag == "jsplugin" and node.attrib.get("name") == addon_name:
        root.remove(node)

ET.SubElement(root, "jsplugin", {
    "name": addon_name,
    "enable": "enable_dev",
    "url": "file://",
    "type": addon_type,
    "version": addon_ver
})

if hasattr(ET, "indent"):  # Python >= 3.9
    ET.indent(tree, space="  ")
tmp = pub_path + ".tmp"
tree.write(tmp, encoding="utf-8", xml_declaration=True)
os.replace(tmp, pub_path)
print("[2/2] 已安全注册到:", pub_path)
PYEOF
PY_RC=$?
set -e
if [ $PY_RC -ne 0 ]; then
  echo ""
  echo "注册失败（退出码 ${PY_RC}），插件文件已复制但尚未生效。"
  read -p "按回车键关闭窗口..."
  exit 1
fi

echo ""
echo "安装完成！请按 Cmd+Q 完全退出并重启 Mac 版 WPS Office："
echo "在顶部菜单栏点击「AI 配图工作台 -> 打开 AI 工作台」即可使用。"
echo "提示：请确保 Mac 版 WPS 已更新至最新版本（7.5+ / 28492+）。"
echo "若面板连不上 AI 网关：在面板「设置 → 连接诊断」里点「检测网关连接」，按提示处理即可"
read -p "按回车键关闭窗口..."
