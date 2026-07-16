# Yimo智控 - 微信云开发架构

## 架构概述（P0-P2 优化后）

```
┌─────────────────────────────────────────────────────┐
│                  前端小程序 (miniprogram)             │
│  app.js → callJyApi() 智能路由 → userApi/adminApi/  │
│                                    deviceApi         │
│  wsManager.js → WebSocket 实时推送 → 断线回退轮询     │
└─────────────────────────────────────────────────────┘
          ↓ wx.cloud.callFunction          ↓ WebSocket
┌──────────────────────┐  ┌───────────────────────────┐
│   云函数 (5个+1个)    │  │   聚英云 WebSocket         │
│                      │  │   wss://oauthapi.iot02.com │
│  userApi   用户数据   │  └───────────────────────────┘
│  adminApi  管理后台   │
│  deviceApi 设备控制   │  ┌───────────────────────────┐
│  openApi   开放接口   │  │   适配器层 (P0)            │
│  login     登录注册   │  │   PlatformAdapter (基类)   │
│  maintenance 定时运维 │  │   JuyingAdapter (聚英云)   │
└──────────────────────┘  │   ────────────────────     │
          ↓               │   后续可扩展:               │
┌──────────────────────┐  │   TuyaAdapter (涂鸦)       │
│   云数据库 (6个集合)   │  │   MiHomeAdapter (米家)     │
│                      │  └───────────────────────────┘
│  admin_config 配置    │            ↓
│  users       用户     │  ┌───────────────────────────┐
│  api_keys    密钥(P1) │  │   聚英云 REST API          │
│  api_logs    审计(P1) │  │   https://oauthapi.iot02   │
│  webhooks    回调(P1) │  └───────────────────────────┘
│  *devices    设备(规划)│
│  backup_*    备份(运维)│
└──────────────────────┘
```

## 核心优势

1. **适配器模式 (P0)**：聚英云 URL 只存在于 JuyingAdapter 内部，接入新平台只需新增适配器
2. **云函数拆分 (P0)**：jyApi 拆为 userApi/adminApi/deviceApi，独立部署、互不影响
3. **开放接口 (P1)**：openApi 提供 API Key 认证的 RESTful 接口，第三方系统可对接
4. **实时通信 (P2)**：WebSocket 推送设备状态，断线自动回退轮询
5. **安全加固 (P1)**：API Key 哈希存储 + 限流 + 审计日志 + Webhook 回调

---

## 云函数一览

| 云函数 | 用途 | 依赖 | 部署方式 |
|--------|------|------|----------|
| login | 微信登录/手机号登录/注册 | wx-server-sdk | 云端安装依赖 |
| userApi | 用户数据 CRUD（设备/规则/资料/UNID校验） | wx-server-sdk | 云端安装依赖 |
| adminApi | 管理后台（用户管理/聚英云配置/API Key/Webhook） | wx-server-sdk, axios | 云端安装依赖 |
| deviceApi | 设备控制（通过适配器层，含 openid 归属校验） | wx-server-sdk, axios | 云端安装依赖 |
| openApi | 开放 API（API Key 认证 + 限流 + 审计） | wx-server-sdk, axios | 云端安装依赖 |
| maintenance | 定时运维（日志清理 + 数据备份 + 过期备份清理） | wx-server-sdk | 云端安装依赖 + 上传触发器 |
| ~~jyApi~~ | ~~旧版（已废弃，保留兼容）~~ | wx-server-sdk, axios | 可选保留 |

### deviceApi 内部结构

```
deviceApi/
├── index.js                    入口，action 路由
├── package.json
└── adapters/
    ├── platformAdapter.js      适配器基类（接口定义）
    └── juyingAdapter.js        聚英云适配器实现
```

---

## 数据库集合

### 1. admin_config（管理员配置）

**文档ID**：`jy_credentials`

| 字段 | 类型 | 说明 |
|------|------|------|
| appKey | string | 聚英云 AppKey |
| appSecret | string | 聚英云 AppSecret |
| appSecretKey | string | 聚英云 AppSecretKey |
| accessToken | string | 访问令牌（自动刷新） |
| refreshToken | string | 刷新令牌 |
| admins | array | 管理员列表 [{openid, role, nickname, addedBy, addedAt}] |
| adminOpenids | array | (兼容旧版) 管理员 openid 数组 |
| updatedAt | date | 最后更新时间 |

**权限**：仅管理员可读写

### 2. users（用户表）

| 字段 | 类型 | 说明 |
|------|------|------|
| openid | string | 微信用户唯一标识 |
| nickname | string | 昵称 |
| phone | string | 手机号 |
| passwordHash | string | 密码哈希（SHA-256 + 盐） |
| passwordSalt | string | 密码盐 |
| devices | array | 设备列表 |
| rules | array | 规则列表 |
| status | string | active / disabled |
| createdAt | date | 注册时间 |
| lastLoginAt | date | 最后登录时间 |
| loginCount | number | 登录次数 |

**权限**：仅创建者可读写

### 3. api_keys（API 密钥 - P1）

| 字段 | 类型 | 说明 |
|------|------|------|
| keyId | string | Key 唯一标识（8位hex） |
| name | string | Key 名称 |
| keyHash | string | SHA-256 哈希（不存明文） |
| keyPrefix | string | 前缀（ym_xxxx，用于展示） |
| permissions | array | 权限列表 ['device:read', 'device:write', '*'] |
| status | string | active / revoked |
| createdBy | string | 创建者 openid |
| createdAt | date | 创建时间 |
| lastUsedAt | date | 最后使用时间 |
| usageCount | number | 总调用次数 |

**权限**：仅管理员可读写

### 4. api_logs（API 审计日志 - P1）

| 字段 | 类型 | 说明 |
|------|------|------|
| keyId | string | 关联的 API Key ID |
| keyName | string | Key 名称 |
| action | string | 调用的 action |
| params | string | 请求参数（截断 500 字符） |
| success | boolean | 是否成功 |
| timestamp | date | 调用时间 |
| statusCode | number | HTTP 状态码 |

**权限**：仅管理员可读写

### 5. webhooks（Webhook 配置 - P1）

| 字段 | 类型 | 说明 |
|------|------|------|
| url | string | 回调 URL（HTTPS） |
| name | string | Webhook 名称 |
| events | array | 订阅事件 ['device.state_change', '*'] |
| status | string | active / inactive |
| createdBy | string | 创建者 openid |
| createdAt | date | 创建时间 |

**权限**：仅管理员可读写

---

## 部署步骤

### 1. 部署云函数

在微信开发者工具中，依次右键以下目录 → **上传并部署（云端安装依赖）**：

1. `cloudfunctions/login`
2. `cloudfunctions/userApi`
3. `cloudfunctions/adminApi`
4. `cloudfunctions/deviceApi`
5. `cloudfunctions/openApi`

> 旧的 `cloudfunctions/jyApi` 可保留不部署（前端已不再调用），也可删除。

### 2. 创建数据库集合

在云开发控制台 → 数据库，创建以下集合：

| 集合名 | 权限 |
|--------|------|
| admin_config | 仅管理员可读写 |
| users | 仅创建者可读写 |
| api_keys | 仅管理员可读写 |
| api_logs | 仅管理员可读写 |
| webhooks | 仅管理员可读写 |

> `admin_config` 和 `users` 如果已存在则跳过。

### 3. 配置环境ID

修改 `miniprogram/app.js`：
```javascript
wx.cloud.init({
  env: 'your-env-id-here',  // 替换为你的环境ID
  traceUser: true
});
```

---

## 前端路由机制

前端 `app.js` 中的 `callJyApi(action, params)` 会自动路由到对应云函数：

```javascript
// action → 云函数映射
getUserConfig, getUserInfo, getUserDevices,
saveUserDevices, getUserRules, saveUserRules,
saveUserProfile                     → userApi

getAllEquipState, getEquipState,
equipOpen, equipClose, refreshToken → deviceApi

getAdminStatus, adminGetStats,
adminListUsers, adminGetUserConfig,
adminSaveUserDevices, adminSaveUserRules,
adminSaveUserProfile, adminDeleteUser,
adminToggleUserStatus, adminGetJyConfig,
adminSaveJyConfig, adminTestJyConfig,
adminGetAdminList, adminAddAdmin,
adminRemoveAdmin, adminResetUserPassword,
adminGetApiKeys, adminCreateApiKey,
adminRevokeApiKey,
adminGetWebhooks, adminSaveWebhook,
adminDeleteWebhook                  → adminApi
```

页面代码无需修改，`app.callJyApi('action', params)` 调用方式不变。

---

## 开放 API 使用方式（P1）

### 创建 API Key

在管理后台调用：
```javascript
app.callJyApi('adminCreateApiKey', {
  name: '我的API Key',
  permissions: ['device:read', 'device:write']
});
// 返回: { apiKey: 'ym_xxxxxxxxxxxxxxxx', keyId: 'xxxxxxxx' }
// ⚠️ 完整 apiKey 只显示一次，请妥善保管
```

### 调用开放 API

通过 `wx.cloud.callFunction` 或 HTTP API 调用 openApi：

```javascript
// 方式1: 云函数调用
wx.cloud.callFunction({
  name: 'openApi',
  data: {
    apiKey: 'ym_xxxxxxxxxxxxxxxx',
    action: 'listDevices',
    params: {}
  }
});

// 方式2: 通过 HTTP API（需配置云函数 HTTP 触发）
// POST https://your-env.service.tcloudbaseapp.com/openApi
// Headers: { "X-API-Key": "ym_xxxxxxxxxxxxxxxx" }
// Body: { "action": "openDevice", "params": { "unid": "xxx", "io": 1 } }
```

### 开放 API Action 列表

| Action | 权限 | 说明 |
|--------|------|------|
| listDevices | device:read | 获取所有设备状态 |
| getDevice | device:read | 获取单个设备状态 |
| openDevice | device:write | 开启设备 |
| closeDevice | device:write | 关闭设备 |

### Webhook 回调

设备状态变化时，openApi 会向配置的 Webhook URL 发送 POST 请求：

```json
{
  "event": "device.state_change",
  "timestamp": "2025-07-09T12:00:00.000Z",
  "data": {
    "unid": "设备ID",
    "io": 1,
    "action": "open",
    "source": "api",
    "keyId": "调用者Key ID"
  }
}
```

---

## 实时通信机制（P2）

### WebSocket 优先策略

```
启动实时通信
    ↓
尝试连接 WebSocket (wss://oauthapi.iot02.com/ws)
    ↓
  ┌─ 连接成功 → 停止轮询，使用 WebSocket 推送
  │
  └─ 连接失败 → 指数退避重连（1s/2s/4s/8s/16s）
                    ↓
              重连5次仍失败 → 回退轮询（setInterval）
                    ↓
              WebSocket 恢复 → 停止轮询，切回推送
```

### 心跳保活

- 每 30 秒发送一次 `{ type: 'ping' }`
- 收到 `{ type: 'pong' }` 确认连接存活

---

## 适配器扩展指南（P0）

要接入新平台（如涂鸦），只需：

1. 在 `deviceApi/adapters/` 新建 `tuyaAdapter.js`
2. 继承 `PlatformAdapter`，实现 6 个方法
3. 在 `deviceApi/index.js` 的 `getAdapter()` 中按平台名选择适配器

```javascript
// tuyaAdapter.js
const PlatformAdapter = require('./platformAdapter');
class TuyaAdapter extends PlatformAdapter {
  constructor(config) {
    super(config);
    this.platformName = 'tuya';
    // ...
  }
  async login() { /* 涂鸦签名认证 */ }
  async getAllDevices() { /* 涂鸦设备列表 API */ }
  async openDevice(unid, io) { /* 涂鸦控制 API */ }
  // ...
}
module.exports = TuyaAdapter;
```

上层代码（deviceApi/index.js）完全不用改。

---

## 安全说明

1. **聚英云密钥**：存储在 admin_config，仅云函数可读，前端不可见
2. **用户数据隔离**：openid 区分，云数据库权限 = 仅创建者可读写
3. **API Key 安全**：SHA-256 哈希存储，明文只在创建时显示一次
4. **限流**：每个 API Key 60 次/分钟
5. **审计日志**：每次 API 调用记录到 api_logs
6. **密码安全**：SHA-256 + 8字节随机盐
7. **越权保护**：普通管理员不能操作超管、不能操作自己
