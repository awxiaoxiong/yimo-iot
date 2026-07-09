/**
 * deviceApi - 设备控制云函数
 *
 * 通过 PlatformAdapter 适配器层对接各智能平台（当前仅聚英云，后续可扩展涂鸦/米家）。
 * 所有聚英云 URL 只存在于 JuyingAdapter 内部，本文件不直接调用聚英云 API。
 *
 * Action 列表：
 *   - getAllEquipState: 获取所有设备状态
 *   - getEquipState:    获取单个设备状态
 *   - equipOpen:        开启设备
 *   - equipClose:       关闭设备
 *   - refreshToken:     刷新平台 token
 */
const cloud = require('wx-server-sdk');
const JuyingAdapter = require('./adapters/juyingAdapter');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const ADMIN_CONFIG_COLLECTION = 'admin_config';
const ADMIN_CONFIG_DOC_ID = 'jy_credentials';

// ========== 数据库辅助 ==========

async function getAdminJyConfig() {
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
    console.error('[deviceApi] 获取管理员配置失败:', err);
    return null;
  }
}

async function saveAdminTokens(accessToken, refreshToken) {
  try {
    await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).update({
      data: {
        accessToken: accessToken,
        refreshToken: refreshToken,
        updatedAt: new Date()
      }
    });
    return true;
  } catch (err) {
    console.error('[deviceApi] 保存 Token 失败:', err);
    return false;
  }
}

/**
 * 获取已初始化的适配器实例（聚英云）
 * 如果没有 accessToken，自动登录获取
 */
async function getAdapter() {
  var jyConfig = await getAdminJyConfig();
  if (!jyConfig) {
    return {
      error: {
        success: false,
        message: '管理员未配置聚英云平台，请联系管理员',
        code: 'JY_NOT_CONFIGURED'
      }
    };
  }

  var adapter = new JuyingAdapter(jyConfig);

  // 没有 accessToken，自动登录
  if (!adapter.accessToken) {
    var loginResult = await adapter.login();
    if (loginResult.success) {
      await saveAdminTokens(loginResult.accessToken, loginResult.refreshToken);
    } else {
      return {
        error: {
          success: false,
          message: '聚英云平台授权失败',
          code: 'JY_AUTH_FAILED'
        }
      };
    }
  }

  return { adapter: adapter, config: jyConfig };
}

// ========== Action 处理 ==========

// 获取所有设备状态
async function actionGetAllEquipState() {
  var { adapter, config, error } = await getAdapter();
  if (error) return error;

  var result = await adapter.getAllDevices();

  // 如果 token 过期，adapter 内部已自动刷新重试
  // 如果重试也失败，尝试重新登录
  if (result.statusCode === 401 || (!result.success && result.statusCode === 401)) {
    var loginResult = await adapter.login();
    if (loginResult.success) {
      await saveAdminTokens(loginResult.accessToken, loginResult.refreshToken);
      result = await adapter.getAllDevices();
    }
  }

  return result;
}

// 获取单个设备状态
async function actionGetEquipState(params) {
  var { adapter, error } = await getAdapter();
  if (error) return error;

  var result = await adapter.getDeviceState(params.unid);

  if (result.statusCode === 401) {
    var loginResult = await adapter.login();
    if (loginResult.success) {
      await saveAdminTokens(loginResult.accessToken, loginResult.refreshToken);
      result = await adapter.getDeviceState(params.unid);
    }
  }

  return result;
}

// 开启设备
async function actionEquipOpen(params) {
  var { adapter, error } = await getAdapter();
  if (error) return error;

  var result = await adapter.openDevice(params.unid, params.io);

  if (result.statusCode === 401) {
    var loginResult = await adapter.login();
    if (loginResult.success) {
      await saveAdminTokens(loginResult.accessToken, loginResult.refreshToken);
      result = await adapter.openDevice(params.unid, params.io);
    }
  }

  return result;
}

// 关闭设备
async function actionEquipClose(params) {
  var { adapter, error } = await getAdapter();
  if (error) return error;

  var result = await adapter.closeDevice(params.unid, params.io);

  if (result.statusCode === 401) {
    var loginResult = await adapter.login();
    if (loginResult.success) {
      await saveAdminTokens(loginResult.accessToken, loginResult.refreshToken);
      result = await adapter.closeDevice(params.unid, params.io);
    }
  }

  return result;
}

// 刷新 token
async function actionRefreshToken() {
  var { adapter, error } = await getAdapter();
  if (error) return error;

  var result = await adapter.refreshAccessToken();
  if (result.success) {
    await saveAdminTokens(result.accessToken, result.refreshToken);
  }
  return result;
}

// ========== 入口 ==========

exports.main = async (event, context) => {
  var action = event.action;
  var params = event.params || {};

  try {
    switch (action) {
      case 'getAllEquipState':
        return await actionGetAllEquipState();
      case 'getEquipState':
        return await actionGetEquipState(params);
      case 'equipOpen':
        return await actionEquipOpen(params);
      case 'equipClose':
        return await actionEquipClose(params);
      case 'refreshToken':
        return await actionRefreshToken();
      default:
        return {
          success: false,
          message: '未知操作类型: ' + action,
          code: 'UNKNOWN_ACTION'
        };
    }
  } catch (err) {
    console.error('[deviceApi] Error action=' + action, err);
    return {
      success: false,
      message: '设备操作失败: ' + (err.message || '未知错误'),
      code: 'INTERNAL_ERROR'
    };
  }
};
