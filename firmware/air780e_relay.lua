-- ============================================================
--  Air780E + LuatOS 电控终端（双网络：4G 主 + WiFi 兜底）
--  对接桥接：down/<deviceId> / up/<deviceId> 协议不变
--  可插拔网络模块：WiFi 兜底子板(ESP-01S)插在 UART 插座，
--                  不插→纯 4G；插上→4G 掉线自动切 WiFi
--  烧录：LuatOS 固件 + 本文件作为 main.lua
--  依赖：mqtt / gpio / json / mobile / fskv / sys / log / uart
--  注：LuatOS 各版本 mqtt API 略有差异，烧录前请核对并酌情微调
-- ============================================================

local mqtt   = require("mqtt")
local gpio   = require("gpio")
local json   = require("json")
local mobile = require("mobile")
local fskv   = require("fskv")
local sys    = require("sys")
local log    = require("log")
local uart   = require("uart")

-- ===================== 配置加载（与主逻辑分离，支持免重烧迁移） =====================
-- 运行时优先加载 /lua/config.lua（require "config"）；
-- 若 config.lua 不存在/出错，则使用下方 CFG_DEFAULT，保证固件仍能启动。
-- 重要（迁移零烧录）：BROKER_HOST 务必填【域名】而非 IP。
--   阶段一(家NAS)：DNS 把该域名解析到你家公网 IPv4（配合 DDNS 自动更新）
--   阶段二(云服务器)：只把 DNS 改解析到云 IP，设备自动跟随 ——
--   主固件与本 config 都【无需重烧】、设备不召回。
--   若必须换域名，只需改 config.lua 重烧这一个文件，不动主逻辑。
local CFG_DEFAULT = {
    BROKER_HOST = "mqtt.visioy.top",   -- ← Yimo智控 MQTT 域名（DDNS 自动解析）
    -- 原生 MQTT 标准端口 1883（EMQX 直听，家公有 IP / 云服务器直接暴露）
    BROKER_PORT = 1883,                    -- 生产建议 8883 + BROKER_TLS=true（EMQX 配证书）
    BROKER_TLS  = false,                   -- true 时需确认所用 LuatOS 版本 mqtt 支持 secure 参数，端口改 8883
    BROKER_USER = "yimo_device",            -- Mosquitto 设备账号（与桥接/测试 App 共享）
    BROKER_PASS = "Yimo2026!Device",        -- 设备账号密码（mosquitto 禁用匿名，必填）
    RELAY_PINS  = {13, 14, 15, 16, 17, 18, 19, 23},  -- 扩路改此数组
    ON_LEVEL    = 1,                       -- 高电平触发=1；低电平触发板填 0
    RESTORE_ON_BOOT = false,               -- 电机/水泵必须 false
    NET_PRIORITY   = "4G_FIRST",           -- "4G_FIRST" 或 "WIFI_FIRST"
    WIFI_UART_ID   = 1,                    -- WiFi 子板接的 UART（按板子实际）
    WIFI_UART_BAUD= 115200,
    PROBE_WIFI     = true,                 -- 是否探测/启用 WiFi 兜底子板
    HEALTH_TIMEOUT = 45000,                -- 超过此毫秒数无 broker 通信 → 切链路
}
local ok_cfg, _cfg = pcall(require, "config")
if ok_cfg and type(_cfg) == "table" then
    CFG = _cfg
    log.info("cfg", "已加载 /lua/config.lua")
else
    log.warn("cfg", "未找到 config.lua，使用内置默认（broker=mqtt.visioy.top）")
    CFG = CFG_DEFAULT
end
-- =====================================================================

local CH_COUNT  = #CFG.RELAY_PINS
local OFF_LEVEL = (CFG.ON_LEVEL == 1) and 0 or 1

-- deviceId = IMEI 后 6 位（烧录即唯一）
local DEVICE_ID  = "YIMO-" .. string.sub(mobile.imei(), -6)
local TOPIC_DOWN = "down/" .. DEVICE_ID
local TOPIC_UP   = "up/"   .. DEVICE_ID

-- 状态表 states[1..N] = 0/1
local states = {}
for i = 1, CH_COUNT do states[i] = 0 end

-- 网络运行态
local active_transport = nil     -- "4G" / "WIFI" / nil
local last_comm_ts     = 0       -- 最近一次 broker 通信时间(ms)
local wifi_present     = false   -- WiFi 子板是否探测到
local wifi_online      = false

local function markComm() last_comm_ts = sys.tick() or os.time()*1000 end

-- ---------- 断电记忆（fskv 写 Flash） ----------
local function saveStates()
    pcall(function()
        fskv.init()
        fskv.set("relay_state", json.encode(states))
    end)
end
local function loadStates()
    pcall(function()
        fskv.init()
        local s = fskv.get("relay_state")
        if s then
            local t = json.decode(s)
            if t then
                for i = 1, CH_COUNT do
                    if t[tostring(i)] ~= nil then states[i] = t[tostring(i)] end
                end
            end
        end
    end)
end

-- ---------- GPIO 初始化（安全：先全关） ----------
local function setupGpio()
    for i = 1, CH_COUNT do
        gpio.setup(CFG.RELAY_PINS[i], OFF_LEVEL)   -- 无论记忆值，先拉安全态
    end
    if CFG.RESTORE_ON_BOOT then loadStates() end
    for i = 1, CH_COUNT do
        gpio.set(CFG.RELAY_PINS[i], (states[i] == 1) and CFG.ON_LEVEL or OFF_LEVEL)
    end
end

-- ---------- 上报状态（走当前激活链路） ----------
local function publishState()
    local payload = { online = true }
    for i = 1, CH_COUNT do payload["r" .. i] = states[i] end
    local s = json.encode(payload)
    if active_transport == "WIFI" and wifi_present then
        uart.write(CFG.WIFI_UART_ID, json.encode({c="pub", t=TOPIC_UP, p=s, q=0, r=0}) .. "\n")
        markComm()
    else
        pcall(function() mqttc:publish(TOPIC_UP, s, 0, 0) end)
    end
end

-- ---------- 处理下行指令 ----------
local function handleCommand(payload)
    local ok, cmd = pcall(json.decode, payload)
    if not ok or type(cmd) ~= "table" then
        log.warn("cmd", "JSON 解析失败，忽略:", payload); return
    end
    if cmd.action == "set" and type(cmd.ch) == "number" and type(cmd.on) == "boolean" then
        local ch = cmd.ch
        if ch < 1 or ch > CH_COUNT then
            log.warn("cmd", "通道越界，忽略 ch=", ch); return
        end
        gpio.set(CFG.RELAY_PINS[ch], (cmd.on and CFG.ON_LEVEL or OFF_LEVEL))
        states[ch] = cmd.on and 1 or 0
        saveStates()
        publishState()   -- 执行后立刻回报新状态
    else
        log.warn("cmd", "字段无法识别，忽略:", payload)
    end
end

-- ============================================================
--  4G 传输（Air780E 原生）
-- ============================================================
local mqttc
local function setup4g()
    mqttc = mqtt.create(nil, CFG.BROKER_HOST, CFG.BROKER_PORT)
    mqttc:auth(DEVICE_ID, CFG.BROKER_USER, CFG.BROKER_PASS, true)
    mqttc:keepalive(30)
    mqttc:autoreconn(true, 3000)   -- 断线自动重连（LuatOS 原生）
    mqttc:on(function(client, event, data, payload)
        if event == "conack" then
            client:subscribe(TOPIC_DOWN, 1)
            publishState()
            markComm()
            log.info("net", "4G 在线")
        elseif event == "recv" then
            if data == TOPIC_DOWN then handleCommand(payload) end
            markComm()
        elseif event == "disconnect" then
            log.warn("net", "4G 断开")
        end
    end)
end

-- ============================================================
--  WiFi 兜底子板传输（UART ↔ ESP-01S 桥接固件）
--  串口协议：Air780E→ESP: {c:"broker"/"sub"/"pub"/"connect"/"wifi"}
--            ESP→Air780E: {c:"present"/"stat"/"msg"}
-- ============================================================
local function wifiSend(obj)
    uart.write(CFG.WIFI_UART_ID, json.encode(obj) .. "\n")
end

local function setupWifiBridge()
    uart.setup(CFG.WIFI_UART_ID, CFG.WIFI_UART_BAUD, 8, uart.NONE, uart.STOP_1)
    uart.on(CFG.WIFI_UART_ID, "receive", function(id, len)
        local s = uart.read(id, len)
        -- 按行解析
        for line in s:gmatch("[^\r\n]+") do
            local ok, m = pcall(json.decode, line)
            if ok and type(m) == "table" then
                if m.c == "present" then
                    wifi_present = true
                    log.info("net", "WiFi 子板在位")
                    -- 下发 Broker 信息 + 订阅下行
                    wifiSend({c="broker", h=CFG.BROKER_HOST, port=CFG.BROKER_PORT, u=CFG.BROKER_USER, p=CFG.BROKER_PASS})
                    wifiSend({c="sub", t=TOPIC_DOWN})
                    wifiSend({c="connect"})
                elseif m.c == "msg" then
                    if m.t == TOPIC_DOWN then handleCommand(m.p) end
                    markComm()
                elseif m.c == "stat" then
                    wifi_online = m.online
                    if m.online then
                        markComm()
                        if active_transport == "WIFI" then
                            wifiSend({c="sub", t=TOPIC_DOWN})
                            publishState()   -- 重连后对账
                        end
                    end
                end
            end
        end
    end)
    -- 探测：等一下子板启动后发一个空 broker 探测（子板会回 present）
    sys.timerStart(function()
        if not wifi_present then
            wifiSend({c="broker", h=CFG.BROKER_HOST, port=CFG.BROKER_PORT, u=CFG.BROKER_USER, p=CFG.BROKER_PASS})
        end
    end, 2000)
end

-- ============================================================
--  链路选择 / 容灾监督器
-- ============================================================
local function tryConnect(transport)
    if transport == "4G" then
        active_transport = "4G"
        pcall(function() mqttc:connect() end)
        log.info("net", "尝试 4G 链路")
    else
        if not wifi_present then
            log.warn("net", "欲切 WiFi 但子板不在位，保持 4G")
            active_transport = "4G"
            return
        end
        active_transport = "WIFI"
        wifiSend({c="connect"})
        log.info("net", "尝试 WiFi 兜底链路")
    end
end

local function supervisor()
    local now = sys.tick() or os.time()*1000
    local stale = (now - last_comm_ts) > CFG.HEALTH_TIMEOUT
    local primary   = (CFG.NET_PRIORITY == "4G_FIRST") and "4G" or "WIFI"
    local secondary = (primary == "4G") and "WIFI" or "4G"

    if not active_transport then
        tryConnect(primary); return
    end
    if not stale then return end

    -- 超时：若当前是主链路且备链路可用 → 切备；否则切回主
    if active_transport == primary then
        if secondary == "WIFI" and wifi_present then
            log.warn("net", "主链路超时，切 WiFi 兜底")
            tryConnect("WIFI")
        elseif secondary == "4G" then
            log.warn("net", "主链路超时，切回 4G")
            tryConnect("4G")
        end
    else
        log.warn("net", "备链路超时，切回主链路")
        tryConnect(primary)
    end
end

-- ============================================================
--  看门狗（防死机卡在 ON）
-- ============================================================
pcall(function()
    local wdt = require("wdt")
    wdt.init(30000)
    sys.timerLoopStart(function() wdt.feed() end, 10000)
end)

-- ============================================================
--  启动
-- ============================================================
setupGpio()
if CFG.PROBE_WIFI then setupWifiBridge() end
setup4g()

sys.taskInit(function()
    sys.waitUntil("IP_READY")   -- 等 4G 拨号
    log.info("net", "4G 就绪 deviceId=", DEVICE_ID)
    tryConnect((CFG.NET_PRIORITY == "4G_FIRST") and "4G" or "WIFI")
end)

sys.timerLoopStart(publishState, 30000)   -- 心跳/对账
sys.timerLoopStart(supervisor, 10000)     -- 容灾监督

sys.run()
