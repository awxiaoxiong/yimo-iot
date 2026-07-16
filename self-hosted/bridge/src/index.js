/**
 * Yimo 桥接服务（方案三 JSON 协议 + Modbus RTU 协议）
 *
 * 职责：
 *   1. 接收微信云函数 deviceApi 的 HTTPS 控制请求 → 翻译成 MQTT 下行帧发给设备
 *   2. 订阅设备上行 MQTT → 解析状态 → 回写微信云数据库（可选）+ 本地缓存
 *   3. 支持塔石 4G DTU (TAS-KS-301) 的 Modbus RTU 透传协议
 *
 * 协议（方案三 JSON）：
 *   下行 down/<deviceId>:  { "action": "set", "ch": 1, "on": true }
 *   上行 up/<deviceId>:    { "r1":1,"r2":0,...,"rN":1, "online": true }   (N 路数不限)
 *                        或单路 { "ch": 1, "on": true, "online": true }   (ch 任意路数)
 *
 * 协议（Modbus RTU 透传 - 塔石 DTU）：
 *   下行 modbus/<deviceId>: 二进制 Modbus RTU 请求帧
 *   上行 modbus/<deviceId>: 二进制 Modbus RTU 响应帧
 */

'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const mqtt = require('mqtt');
const https = require('https');
const http = require('http');
const modbusParser = require('./modbusParser');

// ---- 极简 .env 加载（避免额外依赖）----
function loadEnv() {
  const p = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(p)) return;
  const txt = fs.readFileSync(p, 'utf8');
  txt.split('\n').forEach((line) => {
    const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  });
}
loadEnv();

const BROKER_URL = process.env.BROKER_URL || 'mqtt://yimo-emqx:1883';
const BROKER_USER = process.env.BROKER_USER || '';
const BROKER_PASS = process.env.BROKER_PASS || '';
const BRIDGE_PORT = parseInt(process.env.BRIDGE_PORT || '8080', 10);
const BRIDGE_TOKEN = process.env.BRIDGE_TOKEN || '';

// 状态本地缓存目录
const STATE_DIR = path.join(__dirname, '..', 'state');
if (!fs.existsSync(STATE_DIR)) fs.mkdirSync(STATE_DIR, { recursive: true });

// 云状态回写（可选）
let cloudSink = null;
if (process.env.WX_ENV && process.env.WX_SECRET_ID && process.env.WX_SECRET_KEY) {
  try {
    cloudSink = require('./cloudSink');
    cloudSink.init({
      env: process.env.WX_ENV,
      secretId: process.env.WX_SECRET_ID,
      secretKey: process.env.WX_SECRET_KEY,
    });
    console.log('[bridge] 微信云状态回写已启用');
  } catch (e) {
    console.warn('[bridge] 微信云 SDK 初始化失败，仅本地缓存:', e.message);
  }
} else {
  console.log('[bridge] 未配置微信云密钥，状态仅打印 + 本地缓存');
}

// ============ MQTT ============
const client = mqtt.connect(BROKER_URL, {
  username: BROKER_USER || undefined,
  password: BROKER_PASS || undefined,
  reconnectPeriod: 3000,
  clean: true,
  clientId: 'yimo-bridge-' + Math.random().toString(16).slice(2, 8),
});

client.on('connect', () => {
  console.log('[bridge] MQTT 已连接:', BROKER_URL);
  client.subscribe('up/+', (err) => {
    if (err) console.error('[bridge] 订阅 up/+ 失败:', err.message);
    else console.log('[bridge] 已订阅 up/+');
  });
  client.subscribe('modbus/+', (err) => {
    if (err) console.error('[bridge] 订阅 modbus/+ 失败:', err.message);
    else console.log('[bridge] 已订阅 modbus/+');
  });
});
client.on('error', (e) => console.error('[bridge] MQTT 错误:', e.message));
client.on('reconnect', () => console.log('[bridge] MQTT 重连中...'));
client.on('close', () => console.log('[bridge] MQTT 断开'));

// ============ 状态处理 ============
// 状态变更后触发云端联动引擎（设备互锁/传感器/事件）。经 deviceApi HTTP 网关，
// 复用已配置的 CLOUD_FUNC_URL 与 BRIDGE_TOKEN，无需额外鉴权通道。
function triggerLinkage(deviceId, channels, online) {
  const url = process.env.CLOUD_FUNC_URL;
  if (!url) return Promise.resolve();
  const body = JSON.stringify({
    action: 'triggerLinkage',
    params: {
      deviceId: deviceId,
      channels: channels || {},
      online: online !== false,
      token: process.env.BRIDGE_TOKEN || '',
    },
  });
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(e); }
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request({
      hostname: u.hostname,
      port: u.port || (u.protocol === 'http:' ? 80 : 443),
      path: u.pathname + (u.search || ''),
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, (res) => {
      res.on('data', () => {});
      res.on('end', () => resolve());
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function persistState(deviceId, state) {
  const file = path.join(STATE_DIR, deviceId + '.json');
  const payload = Object.assign({ deviceId, updatedAt: new Date().toISOString() }, state);
  try {
    fs.writeFileSync(file, JSON.stringify(payload, null, 2));
  } catch (e) {
    console.error('[bridge] 写本地状态失败:', e.message);
  }
  if (cloudSink) cloudSink.upsertState(deviceId, payload).catch((e) => {
    console.error('[bridge] 云状态回写失败:', e.message);
  });
  // 状态变更 → 触发云端联动引擎（设备互锁/传感器/事件）
  triggerLinkage(deviceId, payload.channels, payload.online).catch((e) => {
    console.error('[bridge] 联动触发失败:', e.message);
  });
}

/**
 * 解析上行负载（兼容整包 r1..rN 或单路 ch/on；路数不限）
 */
function parseUplink(deviceId, raw) {
  let msg;
  try {
    msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (e) {
    console.warn('[bridge] 上行非 JSON，忽略:', raw);
    return;
  }
  const channels = {};
  // 整包格式：扫描所有 r<数字> 字段（r1..rN，N 不限）
  const rKeys = Object.keys(msg)
    .map((k) => (/^r(\d+)$/.exec(k) ? parseInt(RegExp.$1, 10) : 0))
    .filter((n) => n > 0);
  if (rKeys.length) {
    rKeys.forEach((i) => { channels[i] = !!msg['r' + i]; });
  } else if (typeof msg.ch !== 'undefined' && typeof msg.on !== 'undefined') {
    // 单路格式：ch 任意路数
    channels[msg.ch] = !!msg.on;
  } else {
    console.warn('[bridge] 上行字段无法识别:', raw);
    return;
  }
  const state = { channels, online: msg.online !== false };
  console.log('[bridge] 设备状态更新', deviceId, JSON.stringify(state));
  persistState(deviceId, state);
}

/**
 * 解析 Modbus RTU 上行响应（塔石 DTU 透传）
 */
function parseModbusUplink(deviceId, payload) {
  if (!Buffer.isBuffer(payload)) {
    payload = Buffer.from(payload, 'base64');
  }
  if (!modbusParser.validateResponse(payload)) {
    console.warn('[bridge] Modbus 响应 CRC 校验失败，忽略');
    return;
  }
  const slaveId = payload[0];
  const functionCode = payload[1];
  const channels = {};
  if (functionCode === 0x01) {
    const coils = modbusParser.parseReadCoilsResponse(payload);
    if (coils) {
      coils.forEach((value, index) => {
        channels[index + 1] = value;
      });
    }
  } else if (functionCode === 0x05) {
    const result = modbusParser.parseWriteCoilResponse(payload);
    if (result) {
      channels[result.address + 1] = result.value;
    }
  }
  if (Object.keys(channels).length > 0) {
    const state = { channels, online: true };
    console.log('[bridge] Modbus RTU 状态更新', deviceId, JSON.stringify(state));
    persistState(deviceId, state);
  }
}

client.on('message', (topic, payload) => {
  const parts = topic.split('/');
  if (!parts[1]) return;
  if (parts[0] === 'up') {
    parseUplink(parts[1], payload.toString());
  } else if (parts[0] === 'modbus') {
    parseModbusUplink(parts[1], payload);
  }
});

// ============ HTTP 接口 ============
const app = express();
app.use(express.json());

function auth(req, res, next) {
  if (!BRIDGE_TOKEN) return next();
  const auth = req.headers['authorization'] || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : (req.query.token || '');
  if (token !== BRIDGE_TOKEN) {
    return res.status(401).json({ success: false, message: 'unauthorized' });
  }
  next();
}

// 健康检查
app.get('/health', (req, res) => {
  res.json({ success: true, mqtt: client.connected });
});

// 设备控制：下发到 down/<deviceId>（JSON 协议）
app.post('/control', auth, (req, res) => {
  const { deviceId, action, ch, on } = req.body || {};
  if (!deviceId) return res.status(400).json({ success: false, message: 'missing deviceId' });
  if (action !== 'set' || !ch || typeof on !== 'boolean') {
    return res.status(400).json({ success: false, message: 'expect {action:"set", ch:1, on:true}' });
  }
  if (!client.connected) {
    return res.status(503).json({ success: false, message: 'mqtt disconnected' });
  }
  const topic = 'down/' + deviceId;
  const payload = JSON.stringify({ action: 'set', ch: parseInt(ch, 10), on });
  client.publish(topic, payload, { qos: 1 }, (err) => {
    if (err) return res.status(500).json({ success: false, message: err.message });
    console.log('[bridge] 下发', topic, payload);
    res.json({ success: true, topic, payload: JSON.parse(payload) });
  });
});

// Modbus RTU 设备控制：下发到 modbus/<deviceId>（塔石 DTU）
app.post('/modbus-control', auth, (req, res) => {
  const { deviceId, ch, on, slaveId = 1 } = req.body || {};
  if (!deviceId) return res.status(400).json({ success: false, message: 'missing deviceId' });
  if (!ch || typeof on !== 'boolean') {
    return res.status(400).json({ success: false, message: 'expect {ch:1, on:true}' });
  }
  if (!client.connected) {
    return res.status(503).json({ success: false, message: 'mqtt disconnected' });
  }
  const coilAddress = parseInt(ch, 10) - 1;
  const modbusFrame = modbusParser.buildWriteCoil(slaveId, coilAddress, on);
  const topic = 'modbus/' + deviceId;
  client.publish(topic, modbusFrame, { qos: 1 }, (err) => {
    if (err) return res.status(500).json({ success: false, message: err.message });
    console.log('[bridge] Modbus 下发', topic, 'ch=' + ch, 'on=' + on);
    res.json({ success: true, topic, ch, on, slaveId });
  });
});

// Modbus RTU 读取状态：下发读取指令到 modbus/<deviceId>（塔石 DTU）
app.post('/modbus-read', auth, (req, res) => {
  const { deviceId, startCh = 1, count = 8, slaveId = 1 } = req.body || {};
  if (!deviceId) return res.status(400).json({ success: false, message: 'missing deviceId' });
  if (!client.connected) {
    return res.status(503).json({ success: false, message: 'mqtt disconnected' });
  }
  const startAddress = parseInt(startCh, 10) - 1;
  const modbusFrame = modbusParser.buildReadCoils(slaveId, startAddress, parseInt(count, 10));
  const topic = 'modbus/' + deviceId;
  client.publish(topic, modbusFrame, { qos: 1 }, (err) => {
    if (err) return res.status(500).json({ success: false, message: err.message });
    console.log('[bridge] Modbus 读取', topic, 'startCh=' + startCh, 'count=' + count);
    res.json({ success: true, topic, startCh, count, slaveId });
  });
});

app.listen(BRIDGE_PORT, () => {
  console.log('[bridge] HTTP 监听 :' + BRIDGE_PORT + '  (token ' + (BRIDGE_TOKEN ? '已开启' : '未设') + ')');
});

module.exports = app;
