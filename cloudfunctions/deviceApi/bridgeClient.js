/**
 * bridgeClient - 调用 NAS 自建桥接服务的 HTTP 客户端
 *
 * 支持的平台：
 *   - ebyte（自建 MQTT，Air780E）：走 /control 接口
 *   - tastek（塔石 DTU，TAS-KS-301）：走 /modbus-control 和 /modbus-read 接口
 *   - juying：不走这里，走 JuyingAdapter
 *
 * 配置优先级：环境变量 > 下面的默认值。
 * 默认值已按 NAS 生产网关填好，可直接上传使用；
 * 若日后网关地址/令牌变更，可在微信云控制台 → deviceApi → 配置 → 环境变量
 * 里设置 BRIDGE_URL / BRIDGE_TOKEN 覆盖，无需改代码重传。
 */
'use strict';

const https = require('https');
const http = require('http');
const url = require('url');

// 生产默认值（NAS 网关）；环境变量存在时优先用环境变量
const DEFAULT_BRIDGE_URL = 'http://visioy.top:8080';
const DEFAULT_BRIDGE_TOKEN = 'yimo_bridge_2026_t0k3n_s3cur3';

const BRIDGE_URL = process.env.BRIDGE_URL || DEFAULT_BRIDGE_URL;
const BRIDGE_TOKEN = process.env.BRIDGE_TOKEN || DEFAULT_BRIDGE_TOKEN;

function callBridge(payload) {
  if (!BRIDGE_URL) {
    return Promise.reject(new Error('BRIDGE_URL 未配置（请在云函数环境变量设置）'));
  }
  const u = new URL('/control', BRIDGE_URL);
  const bodyStr = JSON.stringify(payload);
  const lib = u.protocol === 'https:' ? https : http;
  const opts = {
    method: 'POST',
    hostname: u.hostname,
    port: u.port,
    path: u.pathname,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': BRIDGE_TOKEN ? 'Bearer ' + BRIDGE_TOKEN : undefined,
      'Content-Length': Buffer.byteLength(bodyStr),
    },
  };

  return new Promise((resolve, reject) => {
    const req = lib.request(opts, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        let json = {};
        try { json = data ? JSON.parse(data) : {}; } catch (e) { /* ignore */ }
        if (res.statusCode >= 200 && res.statusCode < 300 && json.success) {
          resolve(json);
        } else {
          reject(new Error('bridge ' + res.statusCode + ' ' + (json.message || data)));
        }
      });
    });
    req.on('error', reject);
    req.write(bodyStr);
    req.end();
  });
}

/**
 * 下发设备控制（JSON 协议，Air780E）
 * @param {string} deviceId - MQTT 主题设备号（users.devices[].deviceId）
 * @param {number|string} ch - 通道序号（任意正整数，路数不限）；
 *        兼容小程序存储的 'io_N' 格式与纯数字
 * @param {boolean} on - true 开 / false 关
 */
function controlDevice(deviceId, ch, on) {
  let channel = ch;
  if (typeof channel === 'string') {
    const m = /^io_(\d+)$/.exec(channel);
    channel = m ? parseInt(m[1], 10) : parseInt(channel, 10);
  }
  if (typeof channel !== 'number' || isNaN(channel)) {
    return Promise.reject(new Error('无效通道号: ' + ch));
  }
  return callBridge({ deviceId, action: 'set', ch: channel, on });
}

function callBridgeEndpoint(endpoint, payload) {
  if (!BRIDGE_URL) {
    return Promise.reject(new Error('BRIDGE_URL 未配置（请在云函数环境变量设置）'));
  }
  const u = new URL(endpoint, BRIDGE_URL);
  const bodyStr = JSON.stringify(payload);
  const lib = u.protocol === 'https:' ? https : http;
  const opts = {
    method: 'POST',
    hostname: u.hostname,
    port: u.port,
    path: u.pathname,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': BRIDGE_TOKEN ? 'Bearer ' + BRIDGE_TOKEN : undefined,
      'Content-Length': Buffer.byteLength(bodyStr),
    },
  };
  return new Promise((resolve, reject) => {
    const req = lib.request(opts, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        let json = {};
        try { json = data ? JSON.parse(data) : {}; } catch (e) { /* ignore */ }
        if (res.statusCode >= 200 && res.statusCode < 300 && json.success) {
          resolve(json);
        } else {
          reject(new Error('bridge ' + res.statusCode + ' ' + (json.message || data)));
        }
      });
    });
    req.on('error', reject);
    req.write(bodyStr);
    req.end();
  });
}

/**
 * 下发 Modbus RTU 设备控制（塔石 DTU）
 * @param {string} deviceId - MQTT 主题设备号（users.devices[].deviceId）
 * @param {number|string} ch - 通道序号（从1开始）
 * @param {boolean} on - true 开 / false 关
 * @param {number} [slaveId=1] - Modbus 从机地址
 */
function controlModbusDevice(deviceId, ch, on, slaveId) {
  let channel = ch;
  if (typeof channel === 'string') {
    const m = /^io_(\d+)$/.exec(channel);
    channel = m ? parseInt(m[1], 10) : parseInt(channel, 10);
  }
  if (typeof channel !== 'number' || isNaN(channel)) {
    return Promise.reject(new Error('无效通道号: ' + ch));
  }
  const params = { deviceId, ch: channel, on };
  if (slaveId && typeof slaveId === 'number') {
    params.slaveId = slaveId;
  }
  return callBridgeEndpoint('/modbus-control', params);
}

/**
 * 读取 Modbus RTU 设备状态（塔石 DTU）
 * @param {string} deviceId - MQTT 主题设备号
 * @param {number} [startCh=1] - 起始通道号
 * @param {number} [count=8] - 读取通道数量
 * @param {number} [slaveId=1] - Modbus 从机地址
 */
function readModbusDevice(deviceId, startCh, count, slaveId) {
  const params = { deviceId };
  if (startCh) params.startCh = startCh;
  if (count) params.count = count;
  if (slaveId && typeof slaveId === 'number') params.slaveId = slaveId;
  return callBridgeEndpoint('/modbus-read', params);
}

module.exports = { controlDevice, controlModbusDevice, readModbusDevice, callBridge };
