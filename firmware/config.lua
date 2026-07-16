-- ============================================================
--  Yimo智控 · Air780E 电箱配置（独立于主逻辑，免重烧迁移）
--  烧录位置：模块 /lua/config.lua（与 air780e_relay.lua 同目录）
--  主固件通过 require("config") 加载此文件；
--  若本文件不存在/出错，主固件回退 CFG_DEFAULT 仍能启动。
--
--  【迁移零烧录核心原则】
--    BROKER_HOST 必须填【域名】而非 IP。
--    家NAS→云服务器迁移时，只改 DNS 解析指向新 IP，
--    设备自动跟随 —— 本文件与主固件都【无需重烧】。
-- ============================================================

local config = {

    ---- MQTT Broker（中心云端）----
    BROKER_HOST = "mqtt.visioy.top",     -- ← 你的域名（DDNS 自动解析）
    -- 原生 MQTT 标准端口 1883（EMQX 直听，家公有 IP / 云服务器直接暴露，无需 21883 映射）
    BROKER_PORT = 1883,                   -- 生产改 8883 + BROKER_TLS=true（EMQX 配证书）
    BROKER_TLS  = false,                  -- true 需 LuatOS mqtt 支持 secure 参数
    BROKER_USER = "yimo_device",           -- Mosquitto 设备账号（与桥接/测试 App 共享）
    BROKER_PASS = "Yimo2026!Device",       -- ← 设备账号密码（mosquitto 禁用匿名，必填）

    ---- 继电器硬件 ----
    RELAY_PINS  = {13, 14, 15, 16},       -- 板上 4 路 GPIO（扩路改此数组）
    ON_LEVEL    = 1,                       -- 高电平吸合=1；低电平板填 0
    RESTORE_ON_BOOT = false,               -- 来电恢复记忆(false=强制全关，电机必选)

    ---- 网络 ----
    NET_PRIORITY   = "4G_FIRST",           -- "4G_FIRST" 或 "WIFI_FIRST"
    WIFI_UART_ID   = 1,                    -- WiFi 兜底子板 UART 号
    WIFI_UART_BAUD= 115200,
    PROBE_WIFI     = false,                -- 阶段一先关 WiFi 兜底（省电）；插子板后改 true
    HEALTH_TIMEOUT = 45000,                -- 无通信超时(ms) → 切备链路
}

return config
