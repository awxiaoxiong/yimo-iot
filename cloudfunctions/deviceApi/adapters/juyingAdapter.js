/**
 * JuyingAdapter - 聚英云平台适配器
 *
 * 封装所有聚英云 API 调用，聚英云 URL 只存在于此文件中。
 * 上层代码通过 PlatformAdapter 接口调用，不直接接触聚英云 API。
 */
const PlatformAdapter = require('./platformAdapter');
const axios = require('axios');

// 聚英云 API 地址（按官方文档拆分两个 host）：
// - 认证（login-app / refresh）：oauthapi.iot02.com
// - 设备读写 / 控制（equip-read / equip-opr）：openapi.iot02.com
//   注意：所有设备数据接口打在 oauthapi 上会返回 404 FAIL（之前的根因）。
const JY_AUTH_URL = 'https://oauthapi.iot02.com/api/v1';
const JY_API_URL = 'https://openapi.iot02.com/api/v1';

// HTTP 请求封装
async function httpRequest(url, method, data, headers) {
  try {
    const response = await axios({
      url: url,
      method: method || 'GET',
      data: data,
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}),
      timeout: 10000
    });
    return {
      success: true,
      data: response.data,
      statusCode: response.status
    };
  } catch (error) {
    console.error('[JuyingAdapter] HTTP 请求失败:', error.message);
    return {
      success: false,
      message: error.message,
      statusCode: (error.response && error.response.status) || 500
    };
  }
}

// 标准化聚英云响应
function normalizeJyResponse(result) {
  if (!result.success) return result;

  const body = result.data;
  if (body && typeof body === 'object' && Object.prototype.hasOwnProperty.call(body, 'success')) {
    return {
      success: !!body.success,
      data: body.data,
      message: body.message || body.msg || '',
      code: body.code,
      statusCode: result.statusCode
    };
  }
  return result;
}

class JuyingAdapter extends PlatformAdapter {
  constructor(config) {
    super(config);
    this.platformName = 'juying';
    this.baseUrl = JY_API_URL; // 设备数据/控制接口走 openapi
  }

  /**
   * 登录聚英云获取 token
   */
  async login() {
    // 构建登录参数（AppSecretKey 聚英云校验"不能为空"但不验证内容，
    // 个人版不提供此字段时，用 appSecret 作为默认值）
    var effectiveSecretKey = this.config.appSecretKey || this.config.appSecret;
    // clientType 按聚英二次开发文档 1.4.1 节固定为 'svr'
    const result = await httpRequest(
      JY_AUTH_URL + '/user/login-app',
      'POST',
      {
        appKey: this.config.appKey,
        appSecret: this.config.appSecret,
        appSecretKey: effectiveSecretKey,
        clientType: 'svr'
      }
    );

    if (result.success && result.data && result.data.success) {
      const data = result.data.data || {};
      // 文档示例字段全小写 'accesstoken'，兼容驼峰命名
      this.accessToken = data.accesstoken || data.accessToken || '';
      this.refreshToken = data.refreshToken || '';
      return {
        success: true,
        accessToken: this.accessToken,
        refreshToken: this.refreshToken
      };
    }

    return {
      success: false,
      message: (result.data && result.data.message) || result.message || '聚英云登录失败'
    };
  }

  /**
   * 刷新 token
   */
  async refreshAccessToken() {
    if (!this.refreshToken) {
      return { success: false, message: '没有 refreshToken' };
    }

    const result = await httpRequest(
      JY_AUTH_URL + '/user/refresh',
      'POST',
      this.refreshToken
    );

    if (result.success && result.data && result.data.success) {
      const data = result.data.data || {};
      this.accessToken = data.accessToken || data.accesstoken || '';
      this.refreshToken = data.refreshToken || this.refreshToken;
      return {
        success: true,
        accessToken: this.accessToken,
        refreshToken: this.refreshToken
      };
    }

    return { success: false, message: 'Token 刷新失败' };
  }

  /**
   * 获取所有设备状态
   */
  async getAllDevices() {
    const result = await this.withTokenRetry(
      (token) => httpRequest(
        this.baseUrl + '/equip-read/all-equip-state',
        'GET',
        null,
        { 'Authorization': 'Bearer ' + token }
      ),
      null // token 保存由上层处理
    );
    return normalizeJyResponse(result);
  }

  /**
   * 获取单个设备状态
   */
  async getDeviceState(unid) {
    const result = await this.withTokenRetry(
      (token) => httpRequest(
        this.baseUrl + '/equip-read/equip-state?unid=' + unid,
        'GET',
        null,
        { 'Authorization': 'Bearer ' + token }
      ),
      null
    );
    return normalizeJyResponse(result);
  }

  /**
   * 开启设备
   */
  async openDevice(unid, io) {
    const result = await this.withTokenRetry(
      (token) => httpRequest(
        this.baseUrl + '/equip-opr/equip-open',
        'POST',
        { unid: unid, io: io },
        { 'Authorization': 'Bearer ' + token }
      ),
      null
    );
    return normalizeJyResponse(result);
  }

  /**
   * 关闭设备
   */
  async closeDevice(unid, io) {
    const result = await this.withTokenRetry(
      (token) => httpRequest(
        this.baseUrl + '/equip-opr/equip-close',
        'POST',
        { unid: unid, io: io },
        { 'Authorization': 'Bearer ' + token }
      ),
      null
    );
    return normalizeJyResponse(result);
  }

  /**
   * 将聚英云原始设备数据转换为标准 DeviceSchema
   * 聚英云设备格式：{ unid, do: [{io,name,value}], ai: [{io,name,value,unit}], di: [...], ao: [...] }
   */
  normalizeDevice(raw) {
    if (!raw || typeof raw !== 'object') return null;

    var channels = [];
    var state = false;
    var sensorValue = null;
    var sensorUnit = '';

    // 继电器输出 (do = digital output)
    if (Array.isArray(raw.do)) {
      raw.do.forEach(function(ch) {
        channels.push({
          io: ch.io,
          name: ch.name || ('DO-' + ch.io),
          type: 'do',
          value: ch.value,
          unit: ''
        });
      });
      if (raw.do.length > 0) state = !!raw.do[0].value;
    }

    // 模拟输入 (ai = analog input)
    if (Array.isArray(raw.ai)) {
      raw.ai.forEach(function(ch) {
        channels.push({
          io: ch.io,
          name: ch.name || ('AI-' + ch.io),
          type: 'ai',
          value: ch.value,
          unit: ch.unit || ''
        });
      });
      if (raw.ai.length > 0) {
        sensorValue = raw.ai[0].value;
        sensorUnit = raw.ai[0].unit || '';
      }
    }

    // 数字输入 (di = digital input)
    if (Array.isArray(raw.di)) {
      raw.di.forEach(function(ch) {
        channels.push({
          io: ch.io,
          name: ch.name || ('DI-' + ch.io),
          type: 'di',
          value: ch.value,
          unit: ''
        });
      });
    }

    // 模拟输出 (ao = analog output)
    if (Array.isArray(raw.ao)) {
      raw.ao.forEach(function(ch) {
        channels.push({
          io: ch.io,
          name: ch.name || ('AO-' + ch.io),
          type: 'ao',
          value: ch.value,
          unit: ''
        });
      });
    }

    return {
      unid: raw.unid,
      name: raw.name || raw.unid,
      type: sensorValue !== null ? 'sensor' : 'switch',
      platform: 'juying',
      state: state,
      online: true,
      channels: channels,
      platformMeta: raw, // 保留原始数据
      // 兼容字段（前端 mergeCloudDeviceState 使用）
      do: raw.do || [],
      ai: raw.ai || [],
      di: raw.di || [],
      ao: raw.ao || [],
      value: sensorValue,
      unit: sensorUnit
    };
  }

  /**
   * 批量标准化设备列表
   */
  normalizeDevices(rawList) {
    if (!Array.isArray(rawList)) return [];
    return rawList.map((raw) => this.normalizeDevice(raw)).filter(Boolean);
  }
}

module.exports = JuyingAdapter;
