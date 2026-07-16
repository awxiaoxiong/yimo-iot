# 飞牛 FnOS 部署指南（阶段一：家 NAS · EMQX 2 容器架构）

> 适用：Yimo 智控后端（**EMQX** 作 MQTT Broker + **yimo-gateway** 桥接服务），部署到家 NAS。
> 架构：**2 个容器** —— `yimo-emqx`（broker，单镜像自带原生 MQTT / WebSocket / 控制台）+ `yimo-gateway`（HTTP /control + 状态回写微信云）。
> 前提：家有**公网 IP + 域名**，`mqtt.visioy.top` 已解析到公网 IP；软路由转发 `1883 / 8083 / 8080` 到 NAS（见第 4 节）。

---

## 0. 前置准备（一次性）

### 0.1 开启飞牛 SSH
飞牛 FnOS → **设置 → 系统 → 远程登录（SSH）** → 开启，记下端口（默认 22）和登录密码。登录账号通常是 `root` 或 admin。

### 0.2 确认 Docker 已装
飞牛「应用中心 / Docker」已安装。之后所有命令在 **SSH 终端**敲（Windows 用 PowerShell 的 `ssh`）。
```bash
ssh 你的用户名@飞牛内网IP      # 例如 ssh admin@192.168.2.50
```

---

## 1. 把文件传到 NAS（三种方式任选）

> ⚠️ **不要上传 `bridge/node_modules`**（体积大、NAS 上不兼容；靠 `Dockerfile` 构建时自动 `npm install`）。
> 离线镜像 tar（`images/`）也别传，部署脚本会单独处理。

### 方式 A：飞牛网页文件管理器上传（推荐新手）
把 `self-hosted/` 压缩成 zip（排除 `bridge/node_modules`）→ 飞牛文件管理进到 `/vol1/1000/docker/yimo/` → 上传并解压。最终：
```
/vol1/1000/docker/yimo/self-hosted/emqx/
/vol1/1000/docker/yimo/self-hosted/bridge/
```

### 方式 B：SSH + scp（有 Git 习惯）
```bash
scp -r --exclude='node_modules' self-hosted admin@192.168.2.50:/vol1/1000/docker/yimo/
```

### 方式 C：GitHub clone
```bash
cd /vol1/1000/docker/yimo && git clone 你的仓库地址 self-hosted
```

---

## 2. 部署 EMQX（MQTT Broker）

EMQX 单镜像自带：原生 MQTT(**1883**) + WebSocket(**8083**,路径 `/mqtt`) + 控制台(**18083**) + TLS(**8883** 预留)。
账号用**内置数据库**，由 `bootstrap.sh` 一键创建（无需手搓 passwd 文件）。

```bash
cd /vol1/1000/docker/yimo/self-hosted/emqx
docker compose up -d
docker logs yimo-emqx | tail -20      # 看到 "EMQX_x.y.z is running now!" 即成功
```

### 2.1 初始化账号（幂等，可重复跑）
```bash
bash ../emqx/bootstrap.sh
# 创建：yimo_device / bridge / admin 三个账号（密码见 bootstrap.sh / acl.conf）
```
账号密码与固件、网关**严格一致**：
| 账号 | 密码 | 用途 |
|---|---|---|
| `yimo_device` | `Yimo2026!Device` | 固件 / 测试 App |
| `bridge` | `Yimo2026!Bridge` | yimo-gateway 下发+订阅 |
| `admin` | `Yimo2026!Admin` | 控制台 / 调试 |

> 控制台：`http://NAS内网IP:18083`，账号 `admin` / `Yimo2026!Admin`（**仅内网访问，勿公网暴露**）。
> 想换密码：在 `bootstrap.sh` 改后重跑，或在控制台「访问控制 → 用户」改。

---

## 3. 部署网关（yimo-gateway）

### 3.1 配置 .env
```bash
cd /vol1/1000/docker/yimo/self-hosted/bridge
cp .env.example .env
vi .env
```
`.env` 关键项（阶段一）：
```ini
# 连 EMQX（同 yimo-net 网络，容器名直连；端口 1883 为原生 MQTT 标准端口）
BROKER_URL=mqtt://yimo-emqx:1883
BROKER_USER=bridge
BROKER_PASS=Yimo2026!Bridge

# 云函数调用网关时的校验 token（填进 deviceApi 云函数环境变量 BRIDGE_TOKEN）
BRIDGE_TOKEN=随便一长串随机字符

# 微信云状态回写：阶段一先留空（只本地缓存），跑通后再配
WX_ENV=
WX_SECRET_ID=
WX_SECRET_KEY=
```

### 3.2 构建并启动
```bash
docker compose up -d --build
docker logs yimo-gateway           # 看到 "HTTP 监听 :8080" 即成功
```
> `--build` 必须带：bridge 是自定义 Dockerfile，现场构建并 `npm install`。

---

## 4. 验证整条链路

### 4.1 看容器都在跑
```bash
docker ps | grep yimo
# 应看到 yimo-emqx 和 yimo-gateway 都是 Up 状态
```

### 4.2 软路由 / 防火墙转发（关键！）
在软路由把以下 **TCP** 端口转发到 NAS 内网 IP：
| 外部端口 | 内部端口 | 说明 |
|---|---|---|
| `1883` | `1883` | 原生 MQTT（固件 / 原生客户端） |
| `8083` | `8083` | WebSocket（浏览器 / H5 / WS 客户端） |
| `8080` | `8080` | 网关 HTTP（仅云函数调，务必加 BRIDGE_TOKEN） |
| `18083` | — | **不要转发**（控制台仅内网） |

> 家有公网 IP + 域名 → 直接用**标准端口 1883**，无需旧方案里的 `21883` 映射补丁。

### 4.3 手机测外网连通（最真实）
手机切 4G，用 **MQTTX**（原生 MQTT 模式）填：
```
Host: mqtt.visioy.top
Port: 1883
Username: yimo_device
Password: Yimo2026!Device
```
能 Connect = 公网端口、软路由转发、飞牛入站、EMQX 认证全通 ✅。
（网页版 MQTTX 只能 `wss://`，需 8083 配 TLS；手机原生 App 连 1883 最直接。）

### 4.4 跑设备模拟器（NAS 上，免硬件验证「设备→broker→网关」）
```bash
cd /vol1/1000/docker/yimo/self-hosted/bridge
node tools/device-simulator.js      # 看到 device online + 模拟开关日志即链路通
```

---

## 5. 常见问题

| 现象 | 原因 | 解决 |
|---|---|---|
| EMQX 启动即退出 | `emqx.conf` 语法错 / 端口被占 | `docker logs yimo-emqx` 看报错，核对 etc/emqx.conf |
| 账号登录被拒 | 没跑 bootstrap.sh / 密码错 | 重跑 `bash ../emqx/bootstrap.sh` |
| 设备能连但收不到指令 | ACL 限制 / 主题错 | 查 `etc/acl.conf`；设备订阅 `down/<id>`，网关发 `down/<id>` |
| 网关连不上 broker | BROKER_URL 写错 | 必须 `mqtt://yimo-emqx:1883`（同网络容器名），不是 localhost |
| 手机连不上 | 端口/协议错 | 原生 App 连 **1883**；WS 客户端连 **8083 + 路径 /mqtt** |
| 控制没反应但状态不回写 | WX 回写未配 | 阶段一可忽略；要回写就填 WX_ENV 等 |

---

## 6. 下一步 / 迁移到云服务器（阶段二）

**迁移零改动（无感）**：固件连的是域名 `mqtt.visioy.top`、小程序调的是微信云函数——**两边都不碰 IP**。
搬服务器时：把 `emqx/` + `bridge/` 原样 `scp` 到云主机 `docker compose up -d`，再把 DNS `mqtt.visioy.top` 改指云 IP，**固件不重烧、设备不召回**。
- 要上 TLS：在 `emqx/etc/emqx.conf` 启用 8883 listener + 挂证书，固件 `BROKER_PORT=8883 / BROKER_TLS=true`（域名不变）。
- 腾讯轻量应用服务器（4核4G 约 38 元/年）即可跑这套，资源严重过剩。

---

## 目录结构（部署后预期）
```
self-hosted/
├── emqx/
│   ├── docker-compose.yml
│   ├── etc/emqx.conf        ← broker 配置（监听/鉴权/授权）
│   ├── etc/acl.conf         ← 访问控制（bridge / device / admin）
│   ├── bootstrap.sh         ← 一键创建内置账号
│   └── data/                ← 自动生成（含账号 DB）
├── bridge/
│   ├── docker-compose.yml
│   ├── Dockerfile / package.json
│   ├── .env                 ← 你从 .env.example 复制配置的
│   ├── src/  tools/
│   └── state/               ← 自动生成（设备状态缓存）
├── images/                  ← 离线镜像 tar
└── scripts/                ← 一键部署脚本
```

---

# 附录 A：离线镜像部署（推荐，已验证）

> **核心结论**：飞牛 NAS 从 Docker Hub 直接 `pull` 镜像会卡死，改用
> **「开发机拉取/构建 → 导出 tar → 上传 NAS → `docker load`」** 离线方式。

## A.1 目录结构（新增部分）
```
self-hosted/
├── images/
│   ├── emqx-5.8.1.tar            (MQTT Broker，离线时放这个)
│   ├── yimo-bridge-latest.tar     (网关服务，含最新代码)
│   └── README.md
└── scripts/
    ├── build-images.sh
    └── deploy-nas.sh
```

## A.2 首次部署（一次性）
开 SSH → 上传代码 → 加载镜像 → 按正文第 2、3 节起服务 + 跑 bootstrap。
```bash
# 开发机：把 images/*.tar 传到 NAS（EMQX 离线时）
scp -P 2212 self-hosted/images/*.tar root@192.168.2.192:/vol1/1000/docker/yimo/
# NAS 上加载
ssh -p 2212 root@192.168.2.192 "docker load -i /vol1/1000/docker/yimo/emqx-5.8.1.tar && docker load -i /vol1/1000/docker/yimo/yimo-bridge-latest.tar"
```

## A.3 再次部署（日常 1 条命令）
```bash
bash scripts/deploy-nas.sh
```
自动：① 打包代码 → ② 上传代码+镜像 tar → ③ NAS 解包+`docker load` → ④ 起 emqx + gateway + 跑 bootstrap。

## A.4 重建网关镜像（改了 bridge 代码才需要）
```bash
bash scripts/build-images.sh && bash scripts/deploy-nas.sh
```

---

# 附录 B：部署中踩过的坑（问题总结）

| # | 现象 | 根因 | 解决 |
|---|---|---|---|
| 1 | `systemctl start docker` 立即崩溃 | 飞牛 Docker 29.x 的 daemon.json `features` 写成字符串 | `cfg['features']={'buildkit':False}` 后重启 |
| 2 | NAS `docker pull` 卡死 | Docker Hub / 国内源在 NAS 网络下不稳定 | 开发机 `docker pull` → `docker save` → scp → NAS `docker load` |
| 3 | `node:20-alpine` 拉不下来 | 同 #2 | 开发机 `docker build` 整镜像导出 → 传 NAS 用 `image: yimo-bridge:latest` |
| 4 | 网关连不上 broker | 容器里 `localhost` 是自己不是 NAS | 同 `yimo-net` 网络，用容器名 `mqtt://yimo-emqx:1883` |

---

# 附录 C：连接信息速查

| 用途 | 值 |
|---|---|
| 设备连 Broker（原生 MQTT） | `mqtt.visioy.top:1883` ／ 用户 `yimo_device` ／ 密码 `Yimo2026!Device` |
| 软路由转发 | `TCP 1883→NAS:1883`（标准端口，家有公网 IP 直暴露，无需 21883 映射）；`8083→NAS:8083`；`8080→NAS:8080` |
| 网关 API | `http://<域名或IP>:8080/control` ／ Token `yimo_bridge_2026_t0k3n_s3cur3` |
| NAS 部署路径 | `/vol1/1000/docker/yimo/self-hosted/{emqx,bridge}/` |
| WX 云回写 | `.env` 的 `WX_ENV/WX_SECRET_ID/WX_SECRET_KEY` 阶段一留空 |
| 手机原生 MQTT 客户端 | Host `mqtt.visioy.top` ／ Port **1883** ／ 关 SSL ／ `yimo_device` / `Yimo2026!Device` |
| 浏览器 / WS 客户端（MQTTX 网页等） | `ws://mqtt.visioy.top:8083/mqtt` ／ `yimo_device` / `Yimo2026!Device` ／ 关 SSL |
| EMQX 控制台 | `http://NAS内网IP:18083` ／ `admin` / `Yimo2026!Admin`（仅内网） |

---

# 附录 D：为什么用 EMQX 替掉旧三容器

旧方案 `eclipse-mosquitto:2` + `yimo-wsbridge` + `yimo-bridge` 三个容器，根因是
官方 Mosquitto 镜像**未编译 WebSocket**，才多出一个 wsbridge 做 WS↔TCP 透传；
又因家宽没有真公网 IP，被迫用 `21883` 端口映射补丁、软路由转发错位频发。

**EMQX 单镜像自带**：原生 MQTT(1883) + WebSocket(8083) + TLS(8883) + 控制台(18083) + 内置账号/ACL。
- **少一个容器**：wsbridge 被吸收进 EMQX，2 容器搞定（emqx + gateway）。
- **端口回归标准**：家有公网 IP + 域名，直接暴露 1883/8083，不再需要 21883 映射补丁。
- **迁移更干净**：换服务器只是改 DNS，与旧方案一致。

> 历史容器（`mosquitto/`、`wsbridge/`、`tcpbridge/`）已全部删除，配置集中在 `emqx/`。

---

# 附录 E：端口为什么从 21883 改回 1883

## 旧根因（2026-07-11 定位）
旧 Mosquitto 容器映射 `21883:1883`：宿主机只监听 21883、容器内 1883。但 `yimo-bridge`、
`yimo-wsbridge` 都连 `host.docker.internal:1883`（宿主 1883 没监听）→ 全断。统一改成连 21883 才通。

## 现在为什么用 1883
- 用户**家有公网 IP + 域名**，EMQX 可直接在标准 `1883` 监听，软路由 `1883→NAS:1883` 转发即可。
- 不再有「容器端口 vs 宿主端口」错位问题，外部/内部都用 `1883`。
- 若某环境只能暴露 21883（如旧软路由规则未改），把软路由改成 `21883→NAS:1883` 也行，
  固件/客户端仍连 `mqtt.visioy.top:21883`——但**首选标准 1883**。

## 排查要点
- `docker ps` 看 yimo-emqx Ports 应有 `0.0.0.0:1883->1883/tcp`、`8083->8083`、`18083->18083`。
- 网关 `.env` 的 `BROKER_URL` 必须用容器名 `mqtt://yimo-emqx:1883`（同 `yimo-net` 网络）。
- 改端口后，所有引用（`.env` / `docker-compose.yml` / 软路由 / 文档）必须同步。
