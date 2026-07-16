# Yimo 智控 · Air780E 继电器模块刷机指南

> ⚠️ **本文档已更新，针对当前 Air780E + LuatOS 方案。**
> 目录中 `relay_controller.ino` / `wifi_bridge.ino` 是早期 ESP32-C3 + SIM7600(Arduino) 方案的遗留代码，**与本套方案无关，请勿使用**。

---

## 一、产品概述

- **硬件**：Air780E（合宙 Cat.1 4G 模组）+ 多路继电器板（AC/DC 供电）
- **固件平台**：LuatOS（Lua 脚本，非 Arduino）
- **通信**：MQTT over 4G（WiFi 兜底可选）
- **云端**：小程序直连腾讯云 CloudBase 云函数 → NAS/云服务器 EMQX Broker → Air780E
- **适用场景**：工业/家居电控箱，插电插卡即用，零配置

**架构全景（协议已对齐）：**

```
小程序 → wx.cloud.callFunction → deviceApi(云函数) → bridgeClient.js
    ↓
Bridge HTTP /control → EMQX MQTT Broker → down/<deviceId>
    ↓
Air780E 收到 → gpio.set 继电器 → publishState → up/<deviceId>
    ↓
Bridge cloudSink → HTTPS POST → deviceApi.reportState → device_states 集合
    ↓
小程序轮询 → 显示实时状态
```

---

## 二、硬件准备

| 项目 | 说明 |
|------|------|
| Air780E 继电器模块 | 艾尔赛 4G 联网 4 路继电器模块（4 路，AC/DC 供电） |
| USB 数据线 | Type-C 数据线（**带数据传输功能**，非纯充电线） |
| SIM 卡 | Nano-SIM，**已开通 4G 数据流量**（物联卡或手机副卡） |
| 供电电源 | DC 9~24V（模块自带 AC 220V 变压器可选），**4G 模组峰值电流可达 2A** |
| 电脑（Windows） | 用于烧录，Luatools 仅支持 Windows |
| Luatools | 合宙官方烧录工具，位于 `对接协议/Air780E.../Tools/LuaTools 3.0.7/` |

### 硬件关键参数

- **工作电压**：DC 14~26V 或 AC 220V（模块自带变压器）
- **继电器触点**：10A 250VAC / 10A 30VDC（每路独立）
- **天线**：4G 胶棒天线（SMA 接口，出厂已配好，别弄丢）
- **SIM 卡座**：自弹式 Nano-SIM，模块侧边
- **指示灯**：4 颗 LED（对应 4 路继电器状态，由 Air780E GPIO 驱动）

> 📌 **确认 GPIO-继电器的对应关系**
> 模块出厂固件测试程序已预烧，你买到的板子继电器对应的 GPIO 引脚**可能因批次不同而有差异**。
> 请在烧录前确认实际 RELAY_PINS 值，详见第 5 节 **配 config.lua**。

---

## 三、固件文件清单

以下三个文件组成了完整的 Yimo 智控固件：

| 文件 | 烧录位置 | 作用 | 是否可单独重烧 |
|------|---------|------|:------------:|
| `LuatOS-SoC_V1113_EC618_FULL.soc` | 底层 | Air780E 的 LuatOS 核心固件 | 极少（除非升级） |
| `air780e_relay.lua` | `/lua/main.lua` | 主逻辑：MQTT 连接、GPIO 控制、心跳、容灾 | **是** |
| `config.lua` | `/lua/config.lua` | 配置：Broker 地址/密码、继电器引脚、网络策略 | **是**（最常改） |

**关键设计**：`config.lua` 与主逻辑独立。改配置（如换 Broker 域名/密码、扩继电器路数）**只需重烧 `config.lua` 一个文件**，不动主逻辑。如果 `config.lua` 不存在或出错，固件会回退使用内置默认值，保证仍能启动。

---

## 四、烧录环境搭建

### 1. 下载/打开 Luatools

- 路径：`对接协议/Air780E.../Tools/LuaTools 3.0.7/`
- 或从合宙官网下载最新版：https://luatos.com/luatools/download
- 打开 Luatools.exe（免安装）

### 2. 接线

- 模块 USB Type-C 口直连电脑
- 模块会自动上电，Luatools 检测到串口

### 3. 首次连接确认

Luatools 左下角 "已连接的设备" 列表中出现 Air780E 设备，或串口列表能看到 COM 端口号。
如未出现：
- 换 USB 线（很多线只能充电，无数据线功能）
- 安 CH340/CH9102 驱动（模块用的 USB 转串口芯片）
- 试试按模块上的 RST 键

---

## 五、刷机步骤

### 第 1 步：烧录底层 LuatOS Core（.soc 文件）

1. Luatools → **"固件烧录"**（或按 `F1`）
2. 弹窗中选 "EC618"（Air780E 的芯片平台）
3. 选择 `LuatOS-SoC_V1113_EC618_FULL.soc` 文件
4. 点击"开始烧录"
5. 模块会自动进入下载模式，进度 100% 完成
6. 烧录完成后模块自动重启

> 💡 **注意**：此 .soc 文件是对接协议目录中原厂带的版本（V1113）。
> 如需更新，可从合宙官网下最新的 EC618 系列 SOC 固件覆盖。

### 第 2 步：烧录脚本（main.lua + config.lua）

1. Luatools → **"脚本烧录"**（或按 `F5`）
2. 确保文件列表：
   - `air780e_relay.lua` → 烧录为 `/lua/main.lua`
   - `config.lua` → 烧录为 `/lua/config.lua`
3. Luatools 会自动识别 main.lua 作为入口
4. 点击"开始烧录"
5. 完成后模块自动重启

> ⚠️ **Luatools 文件选择方法**：在"脚本烧录"界面，点击"添加文件"或直接把 .lua 文件拖进去。Luatools 会把所有 .lua 文件烧进模块的 `/lua/` 目录。主入口文件（main.lua）必须命名为 `main.lua`，配置文件（config.lua）会作为 `config.lua`。

### 第 3 步：仅改配置（免重烧主逻辑）

如果只改 `config.lua`（如换 Broker 地址、改密码、扩路数）：

**只需单独重烧 config.lua 一个文件**，主逻辑不动：

1. Luatools → **"脚本烧录"**
2. 删除文件列表中已有的 main.lua
3. 只添加 `config.lua`（烧为 `/lua/config.lua`）
4. 开始烧录 → 重启即可

---

## 六、配置详解

编辑 `config.lua` 文件（用任何文本编辑器打开），重点参数如下：

```lua
-- MQTT Broker（云端）
BROKER_HOST = "mqtt.visioy.top"   -- ← 域名（DDNS 自动解析到你家公网 IP）
BROKER_PORT = 1883                  -- 端口（EMQX 直听 1883 / 生产建议 8883）
BROKER_TLS  = false                 -- 是否 TLS
BROKER_USER = "yimo_device"         -- 设备 MQTT 账号
BROKER_PASS = "Yimo2026!Device"     -- 设备 MQTT 密码

-- 继电器 GPIO（对应模块实际引脚！）
RELAY_PINS  = {13, 14, 15, 16}     -- 4 路；扩路改此数组（如 8 路加 17,18,19,23）

-- 继电器触发电平
ON_LEVEL    = 1                     -- 高电平吸合=1；低电平板填 0

-- 上电恢复
RESTORE_ON_BOOT = false             -- 电机/水泵绝对 false（上电全关，防误吸合）

-- 网络策略
NET_PRIORITY   = "4G_FIRST"         -- "4G_FIRST" 或 "WIFI_FIRST"
PROBE_WIFI     = false              -- 默认不开 WiFi 兜底（省电），插了 ESP-01S 子板才改 true
```

### ⚠️ 关于 RELAY_PINS 的坑

这是最容易踩的坑。出厂固件用的是 **GPIO 13, 14, 15, 16**，但：
- 不同批次的板子 GPIO 映射**可能不同**
- 如果你不确定，**先刷机测试**：刷好后用小程序控制，观察哪个继电器动作，再对照修正

**快速验证方法**：刷完固件后看 Luatools 的串口日志（见第七节），会打印 `deviceId=YIMO-XXXXXX`。然后用小程序绑定、控制通道 1~4，看对应的继电器有没有正确动作。如果不匹配，修改 `config.lua` 的 `RELAY_PINS` 顺序。

---

## 七、验证（看串口日志）

Luatools 自带串口监视器，刷机后自动抓取模块日志。关键输出行：

```
# 配置加载成功（看到这条说明 config.lua 已生效）
[cfg] 已加载 /lua/config.lua

# 设备 ID（记录此值，绑定要用）
[net] 4G 就绪 deviceId= YIMO-3A4F2C

# MQTT 连接成功（关键！）
[net] 4G 在线

# 收到下行控制
#（小程序控制时会打印）

# 心跳上报（每 30 秒一次）
#（说明链路正常）
```

**如果看到以下错误**：

| 日志 | 原因 | 解决 |
|------|------|------|
| `socket.dns` 失败 | 域名 `mqtt.visioy.top` 解析不到 | 检查 DNS 配置 / SIM 卡流量 |
| `mqtt.confail` | Broker 连不上 | 检查端口转发 / Broker 是否运行 |
| `mqtt.authfail` | 账号密码错误 | 检查 `BROKER_USER` / `BROKER_PASS` |
| 长时间无输出 | 模块死机或没电 | 看硬件供电、RST 键 |

---

## 八、小程序绑定

1. 打开 Yimo 智控小程序
2. **添加设备** → 在底部抽屉选择 **「📡 本地网关」**
3. 输入设备码：`YIMO-3A4F2C`（替换为日志中的实际 deviceId）
4. 设置通道数和名称
5. 完成

**deviceId 格式**：`YIMO-` + IMEI 后 6 位（字母大写）
- 从日志中 `deviceId= YIMO-XXXXXX` 直接获取
- 或贴标签：烧录完打印标签贴设备外壳，用户只需扫码/输入

---

## 九、出厂流程（量产）

如果你要批量烧录多个模块：

1. **预烧底层**：用 Luatools 给所有模块批量烧 `.soc`（只需一次）
2. **预烧主逻辑**：烧 `air780e_relay.lua` 为 main.lua（只需一次）
3. **个性化 config**：每个模块烧录 `config.lua`（设备账号密码、GPIO 配置相同，一般无需个性化）
4. **确定 deviceId**：每个模块上电看日志，记录 `deviceId=YIMO-XXXXXX`
5. **贴标签**：打印不干胶标签 `YIMO-XXXXXX` 贴设备外壳
6. **出厂测试**：用配网 SIM 卡上电，小程序绑定、控制，确认每路继电器正常

> 💡 **注意**：四路模块走 8 路 CFG_DEFAULT：`air780e_relay.lua` 内置默认 `RELAY_PINS` 为 8 路（`{13,14,15,16,17,18,19,23}`）。如果只配 4 路，确保 `config.lua` 的 `RELAY_PINS` 只写 4 个值，然后烧入 `config.lua` 覆盖默认。固件启动时会优先加载 `/lua/config.lua`。

---

## 十、通信协议（参考）

| 方向 | MQTT 主题 | 负载格式 | 说明 |
|------|-----------|---------|------|
| 下行控制 | `down/<deviceId>` | `{"action":"set","ch":1,"on":true}` | `ch`=通道号(1开始)，`on`=true开/false关 |
| 状态上报 | `up/<deviceId>` | `{"r1":0,"r2":1,"online":true}` | `rN`=第 N 路状态 0/1 |

设备 MQTT 客户端 ID = `DEVICE_ID` = `YIMO-` + IMEI 后 6 位

---

## 十一、⚠️ 坑和注意事项（必读）

1. **刷机别用旧方案代码**：本目录的 `relay_controller.ino` / `wifi_bridge.ino` 是早期 ESP32-C3 + Arduino 方案的遗留文件，与本套 Air780E + LuatOS **完全无关**，不要打开或烧录。刷机只认 `.lua` + `.soc`。

2. **RELAY_PINS 务必先验证**：不同批次板子的 GPIO 映射可能不同。刷后一定要控制测试一下，确认继电器对应关系正确。

3. **SIM 卡必须有数据流量**：仅语音的 SIM 卡不能用于 4G MQTT 通信。优先用物联卡。

4. **BROKER_HOST 填域名，不要填 IP**：`config.lua` 的注释已写明 —— 用域名 + DDNS，将来迁云服务器只需改 DNS 解析，**设备不重烧**。

5. **mqtt.visioy.top 需要 DNS 解析到你家公网 IP**：
   - 已在 DNS 管理后台配了 A 记录 `mqtt.visioy.top → 你家的公网 IP`
   - 需要在**路由器**上把端口 1883 / 8083 转发到 NAS 内网 IP（EMQX 所在机器）
   - 你的家宽公网 IP 是动态的，推荐在路由器/NAS 上配置 DDNS 自动更新 DNS

6. **刷机只刷 config.lua 改配置**：换 Broker 地址、改密码、扩路数 —— 只重烧 `config.lua` 一个文件，不碰 `main.lua`。这叫"免重烧迁移"。

7. **紧急恢复**：如果 `config.lua` 写错了导致设备连不上，可以重新烧录正确的 `config.lua`，不需要重刷底层 core。

8. **先测试后批量**：先烧一个，看日志确认 MQTT 连接成功 + 小程序控制正常，再批量烧录其他模块。

---

## 十二、故障排查

| 现象 | 可能原因 | 解决方案 |
|------|---------|---------|
| 模块上电灯不亮 | 供电不足或USB线接触不良 | 检查电源和USB线 |
| Luatools 识别不到 COM 口 | 驱动问题/线无数据功能 | 装 CH340 驱动/换带数据的 USB 线 |
| 烧录失败（红字） | 模块未进入下载模式 | 手动按一下 BOOT 键（如有）/ 重插 USB |
| 日志持续 `socket.dns` 错误 | 域名解析不到 | 检查 DNS 配置 / 流量卡 |
| 日志持续 `mqtt.confail` | Broker 端口不通 | 检查路由器端口转发 / EMQX 是否运行 |
| 日志持续 `mqtt.authfail` | 账号密码错误 | 检查 config.lua 的 BROKER_USER/PASS |
| 小程序控制无反应 | 设备未在线 / 通道号错误 | 看日志确认 "4G 在线" / 检查 RELAY_PINS |
| 控制某个通道却动作了另一个 | RELAY_PINS 顺序不对 | 调换 `RELAY_PINS` 数组中的 GPIO 号 |

---

> **版本历史**
> - v1.0.3 — 本文档完全重写，替代旧 ESP32-C3 Arduino 方案文档。对接协议已全链路验证通过（小程序 ↔ 云函数 ↔ Bridge ↔ EMQX ↔ 固件）。
