#!/usr/bin/env bash
# ============================================================
# 本地构建并导出镜像为 tar（用于离线部署到 NAS）
# 运行环境：开发机（Windows 用 Git Bash / WSL / PowerShell 均可）
# 用法：bash scripts/build-images.sh
# ============================================================
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"   # self-hosted/
IMAGES_DIR="$SCRIPT_DIR/images"
mkdir -p "$IMAGES_DIR"

echo "==> [1/3] 拉取 emqx 基础镜像"
docker pull emqx:5.8.1

echo "==> [2/3] 构建 bridge(gateway) 镜像（含最新代码）"
docker build -t yimo-bridge:latest "$SCRIPT_DIR/bridge"

echo "==> [3/3] 导出镜像 tar 到 $IMAGES_DIR"
docker save emqx:5.8.1        -o "$IMAGES_DIR/emqx-5.8.1.tar"
docker save yimo-bridge:latest -o "$IMAGES_DIR/yimo-bridge-latest.tar"

echo "✅ 完成，镜像已导出："
ls -lh "$IMAGES_DIR"
