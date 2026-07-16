# Yimo 桥接服务（Bridge）

微信云函数 `deviceApi` 与 MQTT 设备之间的桥。方案三走 JSON 协议。

## 目录
```
bridge/
├── src/index.js             # 主服务：HTTP /control + 订阅 up/+
├── src/cloudSink.js         # 可选：状态回写微信云数据库
├── tools/device-simulator.js# 假设备，阶段0冒烟用
├── package.json
├── Dockerfile / docker-compose.yml
└── .env.example
```

## 阶段 0 · 本地冒烟（不装 Docker，不依赖硬件）
```bash
cd bridge
npm install
cp .env.example .env
# 编辑 .env：BROKER_URL=mqtt://broker.emqx.io:1883 （公共免费 Broker）
node src/index.js                      # 终端1：桥接
node tools/device-simulator.js         # 终端2：假设备 dev001
# 终端3：下发开第1路
curl -X POST http://localhost:8080/control -H 'Content-Type: application/json' \
  -d '{"deviceId":"dev001","action":"set","ch":1,"on":true}'
```
预期：桥接打印 `下发 down/dev001` → 模拟器打印 `第1路 -> 开` 并 `上报状态` → 桥接打印 `设备状态更新 dev001`。

## 阶段 1 · 飞牛 FnOS 部署
```bash
# 把 bridge/ 传到 /vol1/1000/docker/yimo/bridge/
cd /vol1/1000/docker/yimo/bridge
cp .env.example .env
# 编辑 .env：BROKER_URL=mqtt://yimo-emqx:1883（与 EMQX 同 yimo-net 网络，容器名直连）
#               BROKER_USER/PASS 为 bridge 账号（与 EMQX 内置账号一致）
#               BRIDGE_TOKEN 设一个随机串（云函数要带）
docker compose up -d --build
```
- 路由器端口转发 `8080 -> NAS`（仅云函数调，强烈建议加 `BRIDGE_TOKEN` 鉴权）
- 微信云函数 `deviceApi` 配环境变量 `BRIDGE_URL=http://你的域名:8080`、`BRIDGE_TOKEN=同上`

## 设备固件需实现（方案三）
- 连 Broker（`你的域名:1883`，账号用 device 那个；EMQX 原生 MQTT 标准端口）
- 订阅 `down/<deviceId>`，收到 `{"action":"set","ch":N,"on":bool}` 控制第 N 路 GPIO
- 状态变化时 / 上线时 发布 `up/<deviceId>`：`{"r1".."r8":0|1,"online":true}`
- 安全：上电默认全关 + 看门狗 + 关键负载加接触器

## 状态回写微信云（可选）
`.env` 填 `WX_ENV / WX_SECRET_ID / WX_SECRET_KEY`（微信云开发控制台→环境→密钥）后，
桥接会把状态 upsert 到云数据库 `device_states` 集合。小程序用 `deviceApi.getDeviceStates` 读取。
不填则只打印 + 本地 `state/` 缓存。
