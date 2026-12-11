#!/bin/sh
# 构建 Windows 图形安装器（NSIS）。
#
#   ./build-installer.sh 1.7.5
#
# 前提：仓库 releases/ 下已有 dsh-console-<版本>.tar.gz，且系统装了 makensis
#      （Debian/Ubuntu: apt-get install nsis）。
# 产出：releases/dsh-console-<版本>-setup.exe
# 之后照常 node tools/release.mjs sign releases/ —— exe 会一起写进 SHA256SUMS。
set -e
VER=${1:?"用法: ./build-installer.sh <版本号>，例如 ./build-installer.sh 1.7.5"}
cd "$(dirname "$0")"
ROOT=$(cd .. && pwd)

SRC="$ROOT/releases/dsh-console-$VER.tar.gz"
[ -f "$SRC" ] || { echo "找不到 $SRC，先打 tar 包" >&2; exit 1; }
command -v makensis >/dev/null 2>&1 || { echo "缺少 makensis（apt-get install nsis）" >&2; exit 1; }

DIST="$(pwd)/build/dist"
rm -rf build
mkdir -p "$DIST"
tar -xzf "$SRC" -C "$DIST" --strip-components=1

# 脚本路径必须给绝对的：${__FILEDIR__} 是相对 .nsi 自身的路径，
# 相对路径会让 Icon 指令找错地方（报 can't open file）
makensis -DAPPVER="$VER" -DDIST="$DIST" -DOUTFILE="$ROOT/releases/dsh-console-$VER-setup.exe" "$(pwd)/nsis/setup.nsi"
echo "已生成 releases/dsh-console-$VER-setup.exe"
