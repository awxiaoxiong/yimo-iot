#!/usr/bin/env bash
# ============================================================
# EMQX 就绪检查 + 账号说明
#
# ⚠️ EMQX 5.8 的 CLI 没有 `emqx ctl users` 命令，账号不再用命令行创建。
# 账号（yimo_device / bridge / admin）已写在 etc/auth-bootstrap.csv，
# EMQX 首次启动会自动导入到内置数据库（data 持久化后不再重复导入）。
# 本脚本只做：等待 EMQX 就绪 + 打印账号信息，无需手动建号。
#
# 如需新增/改密：用控制台(http://NAS内网IP:18083)「访问控制 → 用户」，
# 或调 HTTP API：
#   curl -u admin:Yimo2026!Admin -X POST \
#     http://localhost:18083/api/v5/authentication/password_based:built_in_database/users \
#     -H 'Content-Type: application/json' \
#     -d '{"user_id":"新账号","password":"密码"}'
# ============================================================
set -e

echo "==> 等待 EMQX 就绪..."
for i in $(seq 1 30); do
  if docker exec yimo-emqx emqx ctl status >/dev/null 2>&1; then
    echo "   EMQX 已就绪"
    break
  fi
  sleep 2
done

echo ""
echo "✅ EMQX 运行中。内置账号（来自 etc/auth-bootstrap.csv，首次启动已自动导入）："
echo "   yimo_device / Yimo2026!Device   —— 固件、测试 App"
echo "   bridge      / Yimo2026!Bridge   —— 网关(yimo-gateway) 下发+订阅"
echo "   admin       / Yimo2026!Admin    —— 控制台 / 调试"
echo ""
echo "   控制台: http://<NAS内网IP>:18083  (仅内网，勿公网暴露)"
