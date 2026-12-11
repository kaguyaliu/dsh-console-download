#!/bin/sh
# 构建 Windows 安装程序：把发行包嵌进 exe。
#
#   ./build.sh 1.7.3
#
# 前提：仓库 releases/ 下已经有 dsh-console-<版本>.tar.gz。
# 产出：releases/dsh-console-<版本>-setup.exe
# 之后照常 node tools/release.mjs sign releases/ —— exe 会被一并写进 SHA256SUMS。
set -e
VER=${1:?"用法: ./build.sh <版本号>，例如 ./build.sh 1.7.3"}
cd "$(dirname "$0")"

SRC="../releases/dsh-console-$VER.tar.gz"
[ -f "$SRC" ] || { echo "找不到 $SRC，先打 tar 包" >&2; exit 1; }

cp "$SRC" payload/dsh-console.tar.gz
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath \
  -ldflags "-s -w -X main.version=$VER" \
  -o "../releases/dsh-console-$VER-setup.exe" .
echo "已生成 releases/dsh-console-$VER-setup.exe"
