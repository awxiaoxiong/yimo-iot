# NAS 自建低成本后端方案（替代聚英云）

> 目标：硬件重新购买，后端免费或跑在自有 NAS 上，低成本先把整套链路跑起来。
> 适用：方案二（4G DTU + Modbus 继电器）与方案三（STM32 + 4G 模组）**云端部分完全一致**，本方案两种硬件通用。

---

## 0. 核心思路

把"聚英云开放平台"这一层彻底拿掉，换成我们自己在 NAS 上跑的两样东西：

1. **MQTT Broker**（Mosquitto / NanoMQ）—— 设备和小程序后端通信的中枢
2. **桥接服务（Bridge）** —— 常驻在 NAS 上的 Node 服务，负责：
   - 接收小程序下发的控制指令 → 转成 MQTT 消息发给设备
   - 订阅设备上行消息 → 解析状态 → 写回微信云数据库

**微信云开发（云函数 + 云数据库）继续保留**，只用来做：微信登录（openid）、用户库、设备元数据、状态库。免费额度对个人完全够用，省掉自己搭用户系统的麻烦。

成本：NAS 电费 ≈ 0 新增；Broker + Bridge 是 Docker 两个容器；若家里没公网 IP，用 Oracle 永久免费 VPS 做 frp 中继，也是 0 元。

---

## 1. 目标架构

```
┌─────────────┐     HTTPS      ┌──────────────────────────┐     MQTT      ┌──────────────┐
│  微信小程序  │ ──callJyApi──▶ │   微信云函数 deviceApi     │ ──POST /control─▶│  NAS 桥接服务 │
│  (前端零改动) │ ◀─状态刷新──   │  (路由 + 鉴权 + 转发)      │ ◀──状态回写──── │  Bridge      │
└─────────────┘                └──────────────────────────┘               └──────┬───────┘
                                                                                  │ MQTT
                                                                                  ▼
                                                                          ┌──────────────┐
                                                                          │  MQTT Broker  │  (Mosquitto / NanoMQ, Docker)
                                                                          └──────┬───────┘
                                                                                  │ MQTT (公网/内网)
                                                                                  ▼
                                                                          ┌──────────────┐
                                                                          │  4G 设备       │  (方案二 DTU / 方案三 STM32)
                                                                          │  UNID/deviceId│
                                                                          └──────────────┘
```

要点：
- 小程序 `callJyApi('equipOpen', {unid, ch})` 的 action 名**不变** → 前端零改动
- `deviceApi` 云函数从"调聚英云 REST"改为"HTTP 调 NAS 桥接服务的 `/control`"
- 桥接服务是唯一和硬件协议打交道的地方（组 Modbus 帧 或 转发 JSON），其余代码与硬件无关

---

## 2. 网络：4G 设备怎么连到家里 NAS（最关键的一环）

NAS 通常在家庭内网（NAT），而 4G 设备在外网，**设备必须能主动连上你的 Broker**。三种情况，按你家宽带对号入座：

### A. 有公网 IPv4（最省事）
- 路由器开 DDNS（花生壳 / 自有域名），把 Broker 端口（1883 或 8883）做端口转发
- 设备填 `你的域名:1883` 即可直连
- 判断：路由器 WAN 口 IP 与 `ip138.com` 显示的一致 = 有公网 IP

### B. 有 IPv6（推荐，越来越多 ISP 默认给）
- 光猫/路由器开 IPv6 下发，NAS 拿到公网 IPv6 地址
- DDNS 用 AAAA 记录指向 NAS IPv6
- 设备（4G 模组基本都支持 IPv6）填 `域名:1883` 直连
- 不需要公网 IPv4，也不需要端口转发

### C. 都没有（运营商 CGNAT，最普遍）
- 用 **Oracle 永久免费 VPS**（Ampere A1：4 核 / 24G / 200G 存储，永久免费）跑 `frps`
- NAS 上跑 `frpc`，把本地 1883 反代到 VPS 公网 IP
- 设备连 `VPS公网IP:1883` → frp 转发到 NAS 的 Broker
- 成本：0 元，VPS 永久免费
- （备选：腾讯云/阿里云轻量最便宜档 ≈ 30~60 元/月，但没必要，Oracle 免费够用）

> ⚠️ **别用 Cloudflare Tunnel 给设备暴露裸 MQTT**：它擅长 HTTP/HTTPS，原始 TCP MQTT 经常连不上（已有大量踩坑案例）。它只适合给"桥接服务的管理接口"做 HTTPS 反代，不适合设备链路。

---

## 3. Broker 选型（NAS 上跑）

| 选型 | 内存占用 | 特点 | 建议 |
|---|---|---|---|
| **Mosquitto** | ~5 MB | 最经典、配置最简单、单文件 | ✅ 默认首选 |
| **NanoMQ** | ~15 MB | MQTT 5、多线程、边缘优化 | 想要 MQTT5 / 高并发时 |
| EMQX | 数百 MB | 功能全但重 | ❌ NAS 上没必要 |

Docker 一行即可：
```bash
docker run -d --name mosquitto -p 1883:1883 -v /volume1/docker/mosquitto:/mosquitto eclipse-mosquitto:2
```
`mosquitto.conf` 里开 `allow_anonymous false` + 账号密码文件（先跑通再上 TLS）。

---

## 4. 桥接服务（NAS 常驻，核心代码）

一个 Node.js 容器，长连 MQTT，提供两个能力：

**(1) 下行：接收云函数指令 → 发 MQTT 给设备**
```
POST /control  { deviceId, action: "set", ch: 1, on: true }
  → 桥接服务 publish 到 topic:  down/<deviceId>
  → 载荷：方案二 = Modbus 写线圈帧(01 05 00 01 FF 00 +CRC)
           方案三 = JSON {"action":"set","ch":1,"on":true}
```

**(2) 上行：订阅设备消息 → 写状态库**
```
订阅 up/<deviceId>
  → 解析回包（Modbus 读线圈 / JSON 状态）
  → 调用微信云函数 deviceApi.reportState 或 直接用云开发 Node SDK 写云数据库
```

桥接服务用微信云开发 Node SDK（`cloud.init({ env, secretId, secretKey })`）写状态，保证状态只有一份来源（云数据库）。

> 普通云函数是无状态的、按需启停，撑不住 MQTT 长连接；所以**长连必须放在 NAS 常驻容器里**，这是和"聚英云"对接时最大的架构差别。

---

## 5. 分阶段落地（低成本先跑起来）

### 阶段 0 · 免费冒烟测试（0 部署，当天可验）
- 设备（DTU/4G 模组）和你的笔记本都连**公共免费 Broker**：`broker.emqx.io:1883` 或 `test.mosquitto.org:1883`
- 笔记本跑桥接服务（或先用 `mosquitto_pub` 手动发帧）
- 验证整条链：下发 → 设备动作 → 上行 → 状态回写
- 目的：在买硬件、配 NAS 之前，先把协议和桥接逻辑跑通

### 阶段 1 · NAS 自托管（真上线）
- NAS Docker 装 Mosquitto + 桥接容器
- 按第 2 节网络情况暴露 Broker（DDNS / IPv6 / Oracle frp）
- 云函数 `deviceApi` 改为调 NAS 桥接 `/control`

### 阶段 2 · 稳定 + 安全
- Broker 上 TLS（Let's Encrypt，配合 DDNS）
- 强密码 / 客户端证书鉴权
- 桥接服务断线重连、状态持久化、指令超时与重试
- 设备"上电默认全关 + 看门狗"（尤其方案三自研固件必须）

---

## 6. 对现有小程序的改动（很小）

| 文件 | 改动 |
|---|---|
| `cloudfunctions/deviceApi/index.js` | 原 `juyingAdapter` 调用 → 改为 HTTP 调 NAS 桥接 `/control`；新增 `reportState` 给桥接回写 |
| 新增 `cloudfunctions/deviceApi/bridgeClient.js` | 封装对 NAS 桥接的 HTTPS 调用 |
| `miniprogram/utils/callJyApi.js` | action 名不变，**前端零改动** |
| `users.devices` 集合 | 加 `platform`（ebyte/juying）、`deviceId`（MQTT 主题标识）字段 |
| 管理端"设备云配置"页 | 填 NAS 桥接地址 / Broker 地址（替代原聚英云 KEY） |

> 适配器模式已经预留（`PlatformAdapter` 基类），方案二/三 只是桥接服务内部"组帧 vs 转发 JSON"的区别，小程序侧完全一致。

---

## 7. 硬件重新购买建议

无论选哪条，下单前**必须确认：设备（DTU 或 4G 模组）支持 MQTT Client，且能配 Broker 地址 / 端口 / 账号**。

| 路线 | 硬件 | 桥接服务要做的 | 门槛 |
|---|---|---|---|
| **方案二（省事）** | 4G DTU（亿佰特 E840-CAT1 / 合宙 Air724 等，支持 MQTT）+ Modbus 继电器板 | 组 Modbus 写线圈帧 + CRC16 | 仅配置，零固件开发 |
| **方案三（自主）** | STM32 + 4G 模组，自写固件走 JSON 协议 | 直接转发 JSON，最简 | 需 STM32 固件能力（~5 人天） |

- 想**最快跑通、不想碰固件** → 方案二（DTU 现成，桥接组帧即可）
- 想**长期成本最低、完全自主、设备无限扩** → 方案三（JSON 协议最简单，但固件是门槛）
- 既然后端已自托管且 JSON 友好，**方案三的桥接反而比方案二更简单**（不用算 CRC），只是固件那一关要有人扛

---

## 8. 已锁定决策（2026-07-10 确认）

| 项 | 决策 |
|---|---|
| 硬件路线 | **方案三**（STM32 + 4G 模组，固件走 JSON 协议） |
| NAS 系统 | **飞牛 FnOS**（Docker / Compose，命令行通用） |
| 网络暴露 | **公网 IPv4** → 路由器 DDNS + 端口转发 1883，设备直连 |
| 后端范围 | **保留微信云开发**（登录/用户/状态库），仅 MQTT+桥接自托管 |
| 协议 | 下行 `{"action":"set","ch":1,"on":true}` / 上行 `{"r1".."r8","online":true}` |

→ 已据此生成可运行代码：`SmartControl/self-hosted/`（Mosquitto 配置 + 桥接服务 + 假设备模拟器 + deviceApi 改造）

---

## 9. 实施计划（飞牛 FnOS 具体步骤）

### 9.1 飞牛 FnOS 上装 Docker
- FnOS 应用中心装「Docker」/「Compose」（或开启 SSH 后用命令行，下面步骤通用）
- 在 FnOS 文件管理器建共享目录，例如 `/vol1/1000/docker/yimo/`，下面放 `mosquitto/` 和 `bridge/` 两个子目录
- 把 `self-hosted/mosquitto/` 和 `self-hosted/bridge/` 内容分别传进去

### 9.2 阶段 0 · 免费冒烟（不依赖硬件，当天可验）
1. 不装任何东西，先在笔记本跑桥接 + 模拟器，连公共免费 Broker `broker.emqx.io:1883`
   ```bash
   cd self-hosted/bridge
   npm install
   # 编辑 .env：BROKER_URL=mqtt://broker.emqx.io:1883 其余可空
   node src/index.js            # 终端1：桥接服务
   node tools/device-simulator.js  # 终端2：模拟一台方案三设备
   curl -X POST http://localhost:8080/control -H 'Content-Type: application/json' \
     -d '{"deviceId":"dev001","action":"set","ch":1,"on":true}'   # 终端3：下发
   ```
2. 看到：桥接收到 /control → 发 `down/dev001` → 模拟器收到并回 `up/dev001` → 桥接打印/写入状态 = **整条链打通**
3. 这一步验证了协议、桥接逻辑、JSON 帧，跟硬件完全无关

### 9.3 阶段 1 · 飞牛 NAS 自托管
1. FnOS 上 `docker compose -f mosquitto/docker-compose.yml up -d`（已映射 1883）
2. 设 Broker 账号密码（见 `mosquitto/README.md` 的 `mosquitto_passwd` 步骤）
3. `docker compose -f bridge/docker-compose.yml up -d`（映射 8080）
4. 路由器：DDNS（自有域名或花生壳）+ 虚拟服务器/端口转发 把 `1883`→NAS，把 `8080`→NAS（8080 仅云函数调，建议加 token 鉴权或仅内网/白名单）
5. 微信云函数 `deviceApi` 配置环境变量 `BRIDGE_URL=http://你的域名:8080`、`BRIDGE_TOKEN=xxxx`，上传部署
6. 设备固件连 `你的域名:1883`（公网 IPv4），订阅 `down/<deviceId>`、发布 `up/<deviceId>`

### 9.4 阶段 2 · 稳定 + 安全（上线前）
- Broker 加 TLS（Let's Encrypt，FnOS 有证书工具）→ 设备/桥接走 `mqtts://`
- 强密码 + 客户端证书；`8080` 管理口加 `BRIDGE_TOKEN` 鉴权（桥接已校验）
- 桥接断线重连、状态本地持久化（`state/` 卷）、指令超时
- 固件安全：上电默认全关 + 看门狗 + 关键负载加接触器

### 9.5 deviceApi 改造落点（详见 self-hosted/bridge/README.md）
- 新增 `cloudfunctions/deviceApi/bridgeClient.js`：HTTPS 调 NAS 桥接 `/control`
- `deviceApi/index.js`：按 `users.devices[].platform` 路由——`ebyte` 走桥接，`juying` 走原适配器（保留兼容）
- 新增 `getDeviceStates` action：读云数据库 `device_states`（由桥接回写）
- `users.devices` 加 `platform:'ebyte'`、`deviceId` 字段；`callJyApi` action 名不变 → 前端零改动
- ⚠️ `BRIDGE_URL`/`BRIDGE_TOKEN` 在微信云开发控制台「云函数→deviceApi→配置→环境变量」里填，不入库
