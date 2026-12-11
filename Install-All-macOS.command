#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo ""
echo "====================================================="
echo "   AI 生图工作台 · 四端合一安装器 (macOS)"
echo "   Photoshop · Illustrator · WPS 演示 · WPS 文字"
echo "====================================================="
echo ""
echo "请选择安装方式："
echo "  [1] 一键安装全部四端 (Photoshop + Illustrator + WPS 演示 + WPS 文字)"
echo "  [2] 仅安装 Adobe 系列 (Photoshop + Illustrator)"
echo "  [3] 仅安装 WPS 系列 (WPS 演示 + WPS 文字)"
echo "  [4] 按需自定义选装"
echo "  [0] 退出"
echo ""

read -r -p "请输入选项编号 (默认 1): " CHOICE
CHOICE="${CHOICE:-1}"
if [ "$CHOICE" = "0" ]; then
  echo "已取消安装。"
  exit 0
fi

SELECTED=""
case "$CHOICE" in
  1) SELECTED="ps ai ppt word" ;;
  2) SELECTED="ps ai" ;;
  3) SELECTED="ppt word" ;;
  4)
    echo ""
    echo "可选组件："
    echo "  1 = Photoshop (UXP 面板)"
    echo "  2 = Illustrator (CEP 面板)"
    echo "  3 = WPS 演示 (PPT)"
    echo "  4 = WPS 文字 (Word)"
    read -r -p "请输入要安装的编号，用空格或逗号分隔 (例如: 1,2): " RAW
    RAW="${RAW//,/ }"
    for tok in $RAW; do
      case "$tok" in
        1) SELECTED="$SELECTED ps" ;;
        2) SELECTED="$SELECTED ai" ;;
        3) SELECTED="$SELECTED ppt" ;;
        4) SELECTED="$SELECTED word" ;;
      esac
    done
    ;;
  *)
    echo "[错误] 无效选项: $CHOICE"
    read -r -p "按回车键退出..."
    exit 1
    ;;
esac

if [ -z "$SELECTED" ]; then
  echo "未选择任何组件，已退出。"
  read -r -p "按回车键退出..."
  exit 0
fi

install_ps() {
  echo ">>> 正在安装 [Photoshop UXP 面板]..."
  local SRC="$SCRIPT_DIR/photoshop"
  local TARGET_ROOT="$HOME/Library/Application Support/Adobe/UXP/Plugins/External"
  local TARGET="$TARGET_ROOT/aiimgbrg"
  mkdir -p "$TARGET_ROOT"
  rm -rf "$TARGET"
  mkdir -p "$TARGET"
  for item in "$SRC"/*; do
    local base
    base="$(basename "$item")"
    case "$base" in
      Install-Windows.bat|Install-macOS.command|README.md) continue ;;
      *) cp -R "$item" "$TARGET/" ;;
    esac
  done
  echo "[OK] Photoshop 插件已安装到: $TARGET"
}

install_ai() {
  echo ">>> 正在安装 [Illustrator CEP 面板]..."
  # 传入换行自动跳过子脚本末尾的 read -p
  printf "\n" | bash "$SCRIPT_DIR/illustrator/Install-Illustrator-macOS.command"
}

install_ppt() {
  echo ">>> 正在安装 [WPS 演示 (PPT)]..."
  printf "\n" | bash "$SCRIPT_DIR/wps-ppt/Install-WPS-macOS.command"
}

install_word() {
  echo ">>> 正在安装 [WPS 文字 (Word)]..."
  printf "\n" | bash "$SCRIPT_DIR/wps-word/Install-WPS-macOS.command"
}

OK_LIST=""
FAIL_LIST=""

echo ""
for item in $SELECTED; do
  case "$item" in
    ps)   if install_ps;   then OK_LIST="$OK_LIST Photoshop";   else FAIL_LIST="$FAIL_LIST Photoshop";   fi ;;
    ai)   if install_ai;   then OK_LIST="$OK_LIST Illustrator"; else FAIL_LIST="$FAIL_LIST Illustrator"; fi ;;
    ppt)  if install_ppt;  then OK_LIST="$OK_LIST WPS演示";     else FAIL_LIST="$FAIL_LIST WPS演示";     fi ;;
    word) if install_word; then OK_LIST="$OK_LIST WPS文字";     else FAIL_LIST="$FAIL_LIST WPS文字";     fi ;;
  esac
  echo ""
done

echo "====================================================="
echo "安装汇总："
[ -n "$OK_LIST" ]   && echo "  成功:$OK_LIST"
[ -n "$FAIL_LIST" ] && echo "  失败:$FAIL_LIST"
echo ""
echo "请完全退出 (Cmd+Q) 并重启对应软件后使用。"
echo "====================================================="
read -r -p "按回车键关闭窗口..."
