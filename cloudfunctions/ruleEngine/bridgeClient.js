/**
 * bridgeClient - 调用 NAS 自建桥接服务的 HTTP 客户端
 *
 * 与 deviceApi/bridgeClient.js 协议完全一致：POST /control 下发设备指令。
 * ruleEngine 作为独立云函数无法 require 其他函数的模块，故在此复制一份。
 *
 * 配置优先级：环境变量 > 下面的默认值。
 * 默认值已按 NAS 生产网关填好，可直接上传使用；
 * 若日后网关地址/令牌变更，在微信云控制台 → ruleEngine → 配置 → 环境变量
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
 * 下发设备控制
 * @param {string} deviceId - MQTT 主题设备号（users.devices[].deviceId）
 * @param {number|string} ch - 通道序号（任意正整数，路数不限）；
 *        兼容小程序存储的 'io_N' 格式与纯数字
 * @param {boolean} on - true 开 / false 关
 */
function controlDevice(deviceId, ch, on) {
  // 兼容 io_N（小程序存储格式）与纯数字通道号，统一转数字下发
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

module.exports = { controlDevice, callBridge };
