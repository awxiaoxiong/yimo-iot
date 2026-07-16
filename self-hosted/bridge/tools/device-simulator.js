/**
 * 方案三「假设备」模拟器（阶段 0 冒烟测试用，无需真实硬件）
 *
 * 模拟一台 8 路继电器：
 *   - 订阅 down/<deviceId> 接收控制指令
 *   - 收到 {action:"set",ch,on} 后切换对应路，并发布 up/<deviceId> 全量状态
 *
 * 用法：
 *   BROKER_URL=mqtt://broker.emqx.io:1883 node tools/device-simulator.js
 *   （可用环境变量 DEVICE_ID 改设备号，BROKER_USER/BROKER_PASS 填 Broker 账号）
 */
'use strict';

const mqtt = require('mqtt');
const fs = require('fs');
const path = require('path');

// 读 .env（与桥接服务同样极简解析）
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf8').split('\n').forEach((l) => {
    const m = l.match(/^\s*([\w.-]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
}

const BROKER_URL = process.env.BROKER_URL || 'mqtt://broker.emqx.io:1883';
const DEVICE_ID = process.env.DEVICE_ID || 'dev001';
const USER = process.env.BROKER_USER || undefined;
const PASS = process.env.BROKER_PASS || undefined;

// 8 路状态：1=开 0=关
const state = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0 };

const client = mqtt.connect(BROKER_URL, {
  username: USER,
  password: PASS,
  clientId: 'sim-' + DEVICE_ID + '-' + Math.random().toString(16).slice(2, 6),
});

function publishState() {
  const payload = { online: true };
  for (let i = 1; i <= 8; i++) payload['r' + i] = state[i];
  client.publish('up/' + DEVICE_ID, JSON.stringify(payload), { qos: 1 });
  console.log('[sim] 上报状态', JSON.stringify(payload));
}

client.on('connect', () => {
  console.log('[sim] 设备', DEVICE_ID, '已连 Broker，订阅 down/' + DEVICE_ID);
  client.subscribe('down/' + DEVICE_ID);
  publishState(); // 上线即上报一次
});
client.on('error', (e) => console.error('[sim] 错误:', e.message));

client.on('message', (topic, buf) => {
  if (topic !== 'down/' + DEVICE_ID) return;
  let msg;
  try { msg = JSON.parse(buf.toString()); } catch (e) { return; }
  if (msg.action === 'set' && msg.ch >= 1 && msg.ch <= 8) {
    state[msg.ch] = msg.on ? 1 : 0;
    console.log('[sim] 第' + msg.ch + '路 ->', msg.on ? '开' : '关');
    publishState();
  }
});

process.on('SIGINT', () => { client.end(); process.exit(0); });
