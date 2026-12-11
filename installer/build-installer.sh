#!/bin/sh
# 构建 Windows 图形安装器（NSIS）。
#
#   ./build-installer.sh 1.7.5              # 输出到 releases/
#   ./build-installer.sh 1.7.5 /tmp/t.exe   # 只验证能否编译，不碰 releases/
#
# 前提：仓库 releases/ 下已有 dsh-console-<版本>.tar.gz，且系统装了 makensis
#      （Debian/Ubuntu: apt-get install nsis）。
# 产出：releases/dsh-console-<版本>-setup.exe
# 之后照常 node tools/release.mjs sign releases/ —— exe 会一起写进 SHA256SUMS。
set -e
VER=${1:?"用法: ./build-installer.sh <版本号> [输出路径]"}
# 第二个参数用来做"只验证编译"：给正式版本号重编会覆盖 releases/ 里的产物，
# 清单里的哈希就和线上对不上了（1.7.7 收尾时踩过一次）。
OUT=${2:-}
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
if [ -z "$OUT" ]; then
  OUT="$ROOT/releases/dsh-console-$VER-setup.exe"
elif [ "${OUT#/}" = "$OUT" ]; then
  OUT="$(pwd)/$OUT"
fi
makensis -DAPPVER="$VER" -DDIST="$DIST" -DOUTFILE="$OUT" "$(pwd)/nsis/setup.nsi"
echo "已生成 $OUT"
