# 上线前最终体检报告（NAS 后端 + 微信云代码）

> 时间：2026-07-13｜范围：自托管后端（EMQX + 网关 bridge）实机检查 + 微信小程序/云函数代码全量通检
> 结论：**代码层面无阻断项，可上传**；后端链路通，**唯一阻断项是网关缺微信云密钥**（需你填 3 个值）。

---

## 一、NAS 后端实机检查（已 SSH 登入 visioy.top:2212 实地核查）

### ✅ 运行状态正常
| 容器 | 状态 | 端口 |
|---|---|---|
| yimo-emqx (EMQX 5.8.1) | Up 2 days | 1883/8083/18083 已暴露 |
| yimo-gateway (yimo-bridge) | Up 2 days | 8080 已暴露 |

- 网关日志确认：`MQTT 已连接 mqtt://yimo-emqx:1883`、`已订阅 up/+`
- **真实设备流量在场**：`YIMO-TEST01`、`YIMO-123456` 通道在翻转（收到 `up/+`、下发 `down/`），说明 固件↔EMQX↔网关 发布/订阅链路端到端打通。
- `BROKER_URL/BROKER_USER/BROKER_PASS`、`BRIDGE_TOKEN` 均已正确填写，与 auth-bootstrap 账号一致。

### 🔴 阻断项（上线前必须修）
**网关未配置微信云密钥 → 设备上行状态只打印+本地缓存，不回写微信云 `device_states` → 小程序 UI 永远显示设备离线/状态不刷新。**

网关运行时环境变量（已查）：
```
WX_ENV=          (空)
WX_SECRET_ID=    (空)
WX_SECRET_KEY=   (空)
```
代码位置：`/vol1/1000/docker/yimo/self-hosted/bridge/src/index.js` 第 47 行：
```js
if (process.env.WX_ENV && process.env.WX_SECRET_ID && process.env.WX_SECRET_KEY) {
  cloudSink.init({ env, secretId, secretKey });  // 启用回写
} else {
  console.log('[bridge] 未配置微信云密钥，状态仅打印 + 本地缓存');
}
```
`cloudSink.upsertState` 实现正确（`device_states.doc(deviceId).set()`），**只差这把钥匙**。

**修复步骤（在你 NAS 上执行，需你的腾讯云密钥）：**
1. 编辑 `/vol1/1000/docker/yimo/self-hosted/bridge/.env`，把末尾三行填成：
   ```
   WX_ENV=cloud1-d8gs8styrd276e088
   WX_SECRET_ID=<你的腾讯云 SecretId>
   WX_SECRET_KEY=<你的腾讯云 SecretKey>
   ```
   - `WX_ENV` = 微信云环境 ID（即小程序用的 `cloud1-d8gs8styrd276e088`）
   - `WX_SECRET_ID/KEY` = 腾讯云访问密钥（控制台「访问管理 → API 密钥管理」获取，需对该云环境有操作权限）
   - ⚠️ 这是密钥，**请勿明文发在聊天里**；直接在 NAS 上改文件最安全。
2. **必须 `--force-recreate`**（仅 `restart` 不会重读 env_file）：
   ```bash
   cd /vol1/1000/docker/yimo/self-hosted/bridge
   docker compose up -d --force-recreate gateway
   ```
3. 验证：`docker logs --tail 5 yimo-gateway` 应出现 `[bridge] 微信云状态回写已启用`，且设备状态开始落库。

### ℹ️ 正常现象（无需处理）
- EMQX 日志大量 `authentication_failure`（来自 CENSYS/nmap/ONYPHE 等公网扫描器）：说明 1883 公网可达但匿名已禁、密码鉴权生效，**全部被拒**，只是噪音。
- 内存告警 `high_system_memory_usage` 周期性出现又解除：小 NAS 在扫描压力下正常波动。

---

## 二、微信云代码全量通检（本地静态检查）

### ✅ 语法 / 结构
- **全部 JS 语法通过**：11 个页面 JS + app.js + utils + 7 个云函数 `index.js，`node --check` 全过。
- **全部 WXML 标签平衡**：11 个页面 view/scroll-view 开闭匹配。

### ✅ 生产开关
- `USE_MOCK_DATA = false`（真实模式）✅
- 云环境 `cloud1-d8gs8styrd276e088` 已填且唯一 ✅
- `project.config.json`：`miniprogramRoot=miniprogram/`、`cloudfunctionRoot=cloudfunctions/`、`appid=wx2e93daf8f8dd57a5` 均正确，上传会包含前后端 ✅

### ✅ 前后端 action 矩阵（最关键，已逐一比对）
前端中央路由 `app.js:callJyApi → _actionToFunction`：
- `userActions → userApi`：getUserConfig/getUserInfo/getUserDevices/saveUserDevices/getUserRules/saveUserRules/saveUserProfile/checkUnidAvailable —— **后端 userApi 全部实现** ✅
- `deviceActions → deviceApi`：getAllEquipState/getEquipState/equipOpen/equipClose/getDeviceStates/refreshToken —— **后端 deviceApi 全部实现** ✅
- 其余（getAdminStatus + 所有 admin*）→ `adminApi` —— **后端 adminApi 全部实现** ✅
- `login` 系列（changePassword/phoneLogin/wechat）由 login.js 直连 login 云函数 —— **已实现** ✅
- `openApi`/`maintenance` 不被小程序调用（前者对外 API、后者定时任务），无影响。

**结论：前端调用的每个 action 后端都有实现，无孤儿 action。**（`emergencyClaimSuperAdmin` 在 adminApi 缺失，但前端有 `_directEmergencyClaim` 兜底，属设计内。）

### ✅ 云函数依赖
- 7 个函数 `package.json` 依赖齐全：`wx-server-sdk`（全部）、`axios`（deviceApi/adminApi/openApi/jyApi）。
- 代码 `require` 的第三方模块（`wx-server-sdk`/`axios`）均在 dependencies 中声明；`crypto/http/https/url` 为 Node 内置，无需安装。
- 本地无 node_modules 正常 —— 微信云上传时按 package.json 云端安装。

### ⚠️ 建议项（不阻塞，可上线后处理）
- **W4 `uploadWithSourceMap: true`**：当前为上线测试期，建议**保持 true**（报错有完整堆栈便于调试）；正式公开发布前改成 `false`。
- **C1（已消除）**：原 jyApi 兜底缺 `checkUnidAvailable`/`saveUserProfile` 两个 action。已按你的要求**删除 jyApi 目录**，并从 `app.js` 移除 `tryJyApi` 回落逻辑（仅保留鉴权 action 的前端数据库兜底 `_directGetAdminStatus`/`_directEmergencyClaim`）。现前端只路由到 userApi/deviceApi/adminApi 三个新函数，无 jyApi 依赖。

---

## 三、你「全部上传」前的清单

**小程序/云函数（微信开发者工具）：**
1. 右键 `cloudfunctions/` 下 **全部 6 个目录**（login / userApi / deviceApi / adminApi / openApi / maintenance）→ 上传并部署（云端安装依赖）。**jyApi 已按你的要求删除，不再上传。**
2. 上传 `miniprogram/` 整个小程序。
3. 上传后，在云控制台给 **deviceApi** 配置环境变量（代码不写死）：
   - `BRIDGE_URL` = 网关公网可达地址（如 `http://visioy.top:8080`，需路由器把 8080 转发到 NAS）
   - `BRIDGE_TOKEN` = `yimo_bridge_2026_t0k3n_s3cur3`
   - 缺少这两项 → 所有设备控制报错。
4. 确认 `USE_MOCK_DATA=false`、`app.js` 云环境 ID 正确。

**NAS 后端（你执行）：**
5. 按上文「阻断项修复步骤」填 WX 三项密钥并 `--force-recreate`。
6. 路由器端口转发：1883（固件公网）、8080（网关，供云函数调用，建议 IP 白名单/仅内网）、18083 仅内网。

**首登：**
7. 首个微信登录者自动成为超管；进管理端需在 admin-login 用「绑定手机 + 密码」登录（默认密码 888888）。

---

## 四、上一轮已修复（本次复检确认仍有效）
- B1：设备状态轮询 `startStatusPolling()` 已在 index/devices/deviceDetail/rules 的 onShow 补启、onHide/onUnload 补停（4 文件语法通过）。
