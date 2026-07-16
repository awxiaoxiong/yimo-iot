#!/usr/bin/env bash
# ============================================================
# 一键离线部署到飞牛 NAS（2 容器：yimo-emqx + yimo-gateway）
# 适用：代码 / 镜像变更后的再次部署（固件、小程序不动）
# 前提：NAS 已完成首次初始化（SSH 开启、已生成 bridge/.env）
# 用法：bash scripts/deploy-nas.sh
#
# 镜像说明：
#   - emqx:5.8.1  从镜像仓库拉取（NAS 能联网即可；离线则先在能联网机器
#                 `docker save emqx:5.8.1 -o emqx-5.8.1.tar` 放进 images/ 再部署）
#   - yimo-bridge 用预构建 tar（images/yimo-bridge-latest.tar），NAS 无需联网构建
# ============================================================
set -e

# ===== 配置（按你的环境修改） =====
NAS_HOST=192.168.2.192
NAS_PORT=2212
NAS_USER=root
NAS_BASE=/vol1/1000/docker/yimo          # 项目根目录（含 self-hosted/）

# ===== 运行前自检（小白友好）=====
echo "============================================"
echo "  Yimo 智控 · 一键部署到 NAS"
echo "  即将连接：$NAS_USER@$NAS_HOST:$NAS_PORT"
echo "  目标目录：$NAS_BASE"
echo "============================================"
if ! command -v ssh >/dev/null 2>&1 || ! command -v scp >/dev/null 2>&1; then
  echo "❌ 当前环境没有 ssh / scp。"
  echo "   请先安装 Git for Windows，然后在项目文件夹右键「Git Bash Here」再运行本脚本。"
  exit 1
fi
echo "→ 测试能否连上 NAS（会提示输入密码，输入时屏幕不显示属正常）..."
if ! ssh -p "$NAS_PORT" -o ConnectTimeout=8 -o BatchMode=yes "$NAS_USER@$NAS_HOST" "echo OK" 2>/dev/null; then
  echo "⚠️ 无法用免密直连（正常，多数情况用密码）。下面请你输入 NAS 密码。"
  if ! ssh -p "$NAS_PORT" -o ConnectTimeout=8 "$NAS_USER@$NAS_HOST" "echo OK" 2>/dev/null; then
    echo "❌ 连不上 NAS。请检查："
    echo "   1) 上方 IP/端口/用户名是否正确（脚本顶部 4 个变量）"
    echo "   2) 飞牛后台「SSH」是否已开启"
    echo "   3) 电脑和 NAS 是否在同一局域网"
    exit 1
  fi
fi
echo "✅ 可以连上，开始部署..."

SCRIPT_DIR="$(cd "$(dirname "$0")/.." && pwd)"   # self-hosted/
IMAGES_DIR="$SCRIPT_DIR/images"
TMP_TAR=/tmp/yimo-selfhosted-code.tar.gz

echo "==> 确保 NAS 目标目录存在"
ssh -p "$NAS_PORT" "$NAS_USER@$NAS_HOST" "mkdir -p $NAS_BASE"

echo "==> [1/4] 打包代码（排除 node_modules / images / 敏感文件 / 运行时数据）"
cd "$SCRIPT_DIR/.."
tar czf "$TMP_TAR" \
  --exclude='node_modules' --exclude='images' --exclude='.env' \
  --exclude='passwd' --exclude='state' --exclude='data' --exclude='*.tar' \
  self-hosted/

echo "==> [2/4] 上传代码 + 镜像到 NAS"
scp -P $NAS_PORT "$TMP_TAR"                              "$NAS_USER@$NAS_HOST:$NAS_BASE/yimo-selfhosted-code.tar.gz"
scp -P $NAS_PORT "$IMAGES_DIR/yimo-bridge-latest.tar"    "$NAS_USER@$NAS_HOST:$NAS_BASE/" 2>/dev/null || true
# EMQX 离线 tar（若存在）
if [ -f "$IMAGES_DIR/emqx-5.8.1.tar" ]; then
  scp -P $NAS_PORT "$IMAGES_DIR/emqx-5.8.1.tar" "$NAS_USER@$NAS_HOST:$NAS_BASE/"
fi

echo "==> [3/4] 解包代码 + 加载镜像"
ssh -p $NAS_PORT $NAS_USER@$NAS_HOST "
  cd $NAS_BASE && tar xzf yimo-selfhosted-code.tar.gz && rm -f yimo-selfhosted-code.tar.gz
  docker load -i $NAS_BASE/yimo-bridge-latest.tar 2>/dev/null || true
  if [ -f $NAS_BASE/emqx-5.8.1.tar ]; then docker load -i $NAS_BASE/emqx-5.8.1.tar && rm -f $NAS_BASE/emqx-5.8.1.tar; fi
"

echo "==> [4/4] 启动 emqx + gateway + 初始化账号"
ssh -p $NAS_PORT $NAS_USER@$NAS_HOST "
  docker rm -f yimo-emqx yimo-gateway yimo-mosquitto yimo-bridge yimo-wsbridge 2>/dev/null || true
  cd $NAS_BASE/self-hosted/emqx && docker compose up -d
  cd $NAS_BASE/self-hosted/bridge && (test -f .env || cp .env.example .env) && docker compose up -d
  bash $NAS_BASE/self-hosted/emqx/bootstrap.sh
  echo '=== 容器状态 ==='
  docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}' | grep -E 'yimo'
"
echo "✅ 部署完成（2 容器：yimo-emqx + yimo-gateway）"
