/**
 * openApi - 开放 API 云函数
 *
 * 面向第三方系统的开放接口，通过 API Key 认证（不依赖微信 openid）。
 * 提供设备查询和控制能力，支持 Webhook 回调。
 *
 * 认证方式：在 event 中传入 apiKey 字段，或 headers['X-API-Key']
 * 限流：每个 Key 默认 60 次/分钟
 * 审计：每次调用记录到 api_logs 集合
 *
 * Action 列表：
 *   - listDevices:   GET 所有设备状态
 *   - getDevice:     GET 单个设备状态 (params.unid)
 *   - openDevice:    POST 开启设备 (params.unid, params.io)
 *   - closeDevice:   POST 关闭设备 (params.unid, params.io)
 *   - getDeviceInfo: GET 设备元数据（不包含实时状态）
 */
const cloud = require('wx-server-sdk');
const axios = require('axios');
const crypto = require('crypto');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const ADMIN_CONFIG_COLLECTION = 'admin_config';
const ADMIN_CONFIG_DOC_ID = 'jy_credentials';
const RATE_LIMIT_PER_MINUTE = 60;

// ========== HTTP 请求 ==========

async function httpRequest(url, method, data, headers) {
  try {
    var response = await axios({
      url: url, method: method || 'GET', data: data,
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
      timeout: 10000
    });
    return { success: true, data: response.data, statusCode: response.status };
  } catch (error) {
    return { success: false, message: error.message, statusCode: (error.response && error.response.status) || 500 };
  }
}

function normalizeJyResponse(result) {
  if (!result.success) return result;
  var body = result.data;
  if (body && typeof body === 'object' && Object.prototype.hasOwnProperty.call(body, 'success')) {
    return {
      success: !!body.success, data: body.data,
      message: body.message || body.msg || '', code: body.code, statusCode: result.statusCode
    };
  }
  return result;
}

// ========== API Key 认证 ==========

async function authenticate(apiKey) {
  if (!apiKey || typeof apiKey !== 'string') {
    return { success: false, code: 'NO_API_KEY', message: '缺少 API Key' };
  }

  // 计算 hash 查找
  var keyHash = crypto.createHash('sha256').update(apiKey).digest('hex');

  try {
    var result = await db.collection('api_keys').where({ keyHash: keyHash, status: 'active' }).get();
    if (!result.data || result.data.length === 0) {
      return { success: false, code: 'INVALID_API_KEY', message: 'API Key 无效或已吊销' };
    }

    var keyData = result.data[0];
    return { success: true, keyData: keyData };
  } catch (err) {
    console.error('[openApi] 认证失败:', err);
    return { success: false, code: 'AUTH_ERROR', message: '认证服务异常' };
  }
}

// ========== 限流 ==========

async function checkRateLimit(keyData) {
  try {
    var oneMinuteAgo = new Date(Date.now() - 60 * 1000);
    var result = await db.collection('api_logs').where({
      keyId: keyData.keyId,
      timestamp: _.gte(oneMinuteAgo)
    }).count();

    if (result.total >= RATE_LIMIT_PER_MINUTE) {
      return {
        allowed: false,
        code: 'RATE_LIMIT_EXCEEDED',
        message: '请求频率超限（' + RATE_LIMIT_PER_MINUTE + ' 次/分钟），请稍后重试'
      };
    }
    return { allowed: true };
  } catch (err) {
    // 如果 api_logs 集合不存在，跳过限流
    return { allowed: true };
  }
}

// ========== 审计日志 ==========

async function writeAuditLog(keyData, action, params, result) {
  try {
    await db.collection('api_logs').add({
      data: {
        keyId: keyData.keyId,
        keyName: keyData.name || '',
        action: action,
        params: JSON.stringify(params || {}).substring(0, 500),
        success: !!(result && result.success),
        timestamp: new Date(),
        statusCode: result && result.statusCode
      }
    });
  } catch (err) {
    // 审计日志写入失败不影响主流程
    console.warn('[openApi] 审计日志写入失败:', err.message);
  }

  // 更新 Key 使用统计
  try {
    await db.collection('api_keys').where({ keyId: keyData.keyId }).update({
      data: { lastUsedAt: new Date(), usageCount: _.inc(1) }
    });
  } catch (err) {
    // 忽略
  }
}

// ========== 权限检查 ==========

function hasPermission(keyData, requiredPermission) {
  var permissions = keyData.permissions || [];
  if (permissions.indexOf('*') !== -1) return true; // 通配符权限
  return permissions.indexOf(requiredPermission) !== -1;
}

// ========== 聚英云适配器（内联精简版）==========

async function getJyConfig() {
  try {
    var config = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();
    if (!config.data || !config.data.appKey) return null;
    return {
      appKey: config.data.appKey,
      appSecret: config.data.appSecret,
      appSecretKey: config.data.appSecretKey,
      accessToken: config.data.accessToken || '',
      refreshToken: config.data.refreshToken || ''
    };
  } catch (err) {
    return null;
  }
}

async function saveJyTokens(accessToken, refreshToken) {
  try {
    await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).update({
      data: { accessToken: accessToken, refreshToken: refreshToken, updatedAt: new Date() }
    });
  } catch (err) {
    console.error('[openApi] 保存 Token 失败:', err);
  }
}

var JY_BASE_URL = 'https://oauthapi.iot02.com/api/v1';

async function jyLogin(config) {
  var result = await httpRequest(JY_BASE_URL + '/user/login-app', 'POST', {
    appKey: config.appKey, appSecret: config.appSecret,
    appSecretKey: config.appSecretKey, clientType: 'miniprogram'
  });
  if (result.success && result.data && result.data.success) {
    var data = result.data.data || {};
    return {
      success: true,
      accessToken: data.accessToken || data.accesstoken || '',
      refreshToken: data.refreshToken || ''
    };
  }
  return { success: false, message: '聚英云授权失败' };
}

async function jyRefreshToken(refreshToken) {
  if (!refreshToken) return { success: false };
  var result = await httpRequest(JY_BASE_URL + '/user/refresh', 'POST', refreshToken);
  if (result.success && result.data && result.data.success) {
    var data = result.data.data || {};
    return {
      success: true,
      accessToken: data.accessToken || data.accesstoken || '',
      refreshToken: data.refreshToken || refreshToken
    };
  }
  return { success: false };
}

// 带 token 自动刷新的请求
async function jyRequest(path, method, data, config) {
  var token = config.accessToken;
  if (!token) {
    var loginResult = await jyLogin(config);
    if (!loginResult.success) return { success: false, message: '聚英云授权失败', code: 'JY_AUTH_FAILED' };
    token = loginResult.accessToken;
    await saveJyTokens(loginResult.accessToken, loginResult.refreshToken);
  }

  var result = await httpRequest(JY_BASE_URL + path, method, data, { 'Authorization': 'Bearer ' + token });

  // 401 → 刷新 token 重试
  if (result.statusCode === 401) {
    var refreshResult = await jyRefreshToken(config.refreshToken);
    if (refreshResult.success) {
      token = refreshResult.accessToken;
      await saveJyTokens(refreshResult.accessToken, refreshResult.refreshToken);
      result = await httpRequest(JY_BASE_URL + path, method, data, { 'Authorization': 'Bearer ' + token });
    } else {
      // 刷新也失败，尝试重新登录
      var reLogin = await jyLogin(config);
      if (reLogin.success) {
        token = reLogin.accessToken;
        await saveJyTokens(reLogin.accessToken, reLogin.refreshToken);
        result = await httpRequest(JY_BASE_URL + path, method, data, { 'Authorization': 'Bearer ' + token });
      }
    }
  }

  return normalizeJyResponse(result);
}

// ========== Webhook 触发 ==========

async function triggerWebhooks(eventType, payload) {
  try {
    var webhooks = await db.collection('webhooks').where({ status: 'active' }).get();
    if (!webhooks.data || webhooks.data.length === 0) return;

    for (var i = 0; i < webhooks.data.length; i++) {
      var webhook = webhooks.data[i];
      // 检查事件是否匹配
      if (webhook.events && webhook.events.indexOf(eventType) === -1 && webhook.events.indexOf('*') === -1) {
        continue;
      }

      // 异步发送（不等待）
      httpRequest(webhook.url, 'POST', {
        event: eventType,
        timestamp: new Date().toISOString(),
        data: payload
      }, { 'X-Webhook-Event': eventType }).catch(function(err) {
        console.warn('[openApi] Webhook 发送失败:', webhook.url, err.message);
      });
    }
  } catch (err) {
    console.warn('[openApi] Webhook 触发失败:', err.message);
  }
}

// ========== Action 处理 ==========

// 获取所有设备状态
async function actionListDevices(keyData) {
  if (!hasPermission(keyData, 'device:read')) {
    return { success: false, code: 'NO_PERMISSION', message: '无 device:read 权限' };
  }

  var config = await getJyConfig();
  if (!config) return { success: false, message: '平台未配置', code: 'NOT_CONFIGURED' };

  var result = await jyRequest('/equip-read/all-equip-state', 'GET', null, config);
  return result;
}

// 获取单个设备状态
async function actionGetDevice(keyData, params) {
  if (!hasPermission(keyData, 'device:read')) {
    return { success: false, code: 'NO_PERMISSION', message: '无 device:read 权限' };
  }
  if (!params.unid) return { success: false, message: '缺少参数 unid' };

  var config = await getJyConfig();
  if (!config) return { success: false, message: '平台未配置', code: 'NOT_CONFIGURED' };

  var result = await jyRequest('/equip-read/equip-state?unid=' + params.unid, 'GET', null, config);
  return result;
}

// 开启设备
async function actionOpenDevice(keyData, params) {
  if (!hasPermission(keyData, 'device:write')) {
    return { success: false, code: 'NO_PERMISSION', message: '无 device:write 权限' };
  }
  if (!params.unid) return { success: false, message: '缺少参数 unid' };

  var config = await getJyConfig();
  if (!config) return { success: false, message: '平台未配置', code: 'NOT_CONFIGURED' };

  var result = await jyRequest('/equip-opr/equip-open', 'POST', {
    unid: params.unid, io: params.io || 1
  }, config);

  // 触发 Webhook
  if (result.success) {
    await triggerWebhooks('device.state_change', {
      unid: params.unid, io: params.io || 1,
      action: 'open', source: 'api',
      keyId: keyData.keyId
    });
  }

  return result;
}

// 关闭设备
async function actionCloseDevice(keyData, params) {
  if (!hasPermission(keyData, 'device:write')) {
    return { success: false, code: 'NO_PERMISSION', message: '无 device:write 权限' };
  }
  if (!params.unid) return { success: false, message: '缺少参数 unid' };

  var config = await getJyConfig();
  if (!config) return { success: false, message: '平台未配置', code: 'NOT_CONFIGURED' };

  var result = await jyRequest('/equip-opr/equip-close', 'POST', {
    unid: params.unid, io: params.io || 1
  }, config);

  // 触发 Webhook
  if (result.success) {
    await triggerWebhooks('device.state_change', {
      unid: params.unid, io: params.io || 1,
      action: 'close', source: 'api',
      keyId: keyData.keyId
    });
  }

  return result;
}

// ========== 入口 ==========

exports.main = async (event, context) => {
  var action = event.action;
  var params = event.params || {};

  // 提取 API Key（支持 event.apiKey 或 headers['X-API-Key']）
  var apiKey = event.apiKey;
  if (!apiKey && event.headers) {
    apiKey = event.headers['X-API-Key'] || event.headers['x-api-key'];
  }

  // 认证
  var authResult = await authenticate(apiKey);
  if (!authResult.success) {
    return authResult;
  }
  var keyData = authResult.keyData;

  // 限流
  var rateLimitResult = await checkRateLimit(keyData);
  if (!rateLimitResult.allowed) {
    return { success: false, code: rateLimitResult.code, message: rateLimitResult.message };
  }

  // 执行 Action
  var result;
  try {
    switch (action) {
      case 'listDevices':
        result = await actionListDevices(keyData);
        break;
      case 'getDevice':
        result = await actionGetDevice(keyData, params);
        break;
      case 'openDevice':
        result = await actionOpenDevice(keyData, params);
        break;
      case 'closeDevice':
        result = await actionCloseDevice(keyData, params);
        break;
      default:
        result = { success: false, message: '未知操作类型: ' + action, code: 'UNKNOWN_ACTION' };
    }
  } catch (err) {
    console.error('[openApi] Error action=' + action, err);
    result = { success: false, message: '服务异常: ' + (err.message || ''), code: 'INTERNAL_ERROR' };
  }

  // 审计日志（异步，不阻塞返回）
  await writeAuditLog(keyData, action, params, result);

  return result;
};
