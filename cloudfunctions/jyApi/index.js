// 云函数入口文件 - 聚英云平台 API 代理
// 聚英云 key 由管理员在云开发控制台配置，用户无感知
const cloud = require('wx-server-sdk');
const axios = require('axios');
const crypto = require('crypto');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

// 管理员配置的聚英云信息存储在 admin_config 集合
const ADMIN_CONFIG_COLLECTION = 'admin_config';
const ADMIN_CONFIG_DOC_ID = 'jy_credentials';

// HTTP 请求封装
async function httpRequest(url, method, data, headers = {}) {
  try {
    const response = await axios({
      url: url,
      method: method || 'GET',
      data: data,
      headers: {
        'Content-Type': 'application/json',
        ...headers
      },
      timeout: 10000
    });

    return {
      success: true,
      data: response.data,
      statusCode: response.status
    };
  } catch (error) {
    console.error('[HTTP] Request failed:', error.message);
    return {
      success: false,
      message: error.message,
      statusCode: error.response?.status || 500
    };
  }
}

function normalizeJyResponse(result) {
  if (!result.success) {
    return result;
  }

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

// 获取管理员配置的聚英云凭据
async function getAdminJyConfig(db) {
  try {
    const config = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();

    if (!config.data || !config.data.appKey) {
      return null;
    }

    return {
      appKey: config.data.appKey,
      appSecret: config.data.appSecret,
      appSecretKey: config.data.appSecretKey,
      accessToken: config.data.accessToken || '',
      refreshToken: config.data.refreshToken || '',
      admins: config.data.admins || [],
      adminOpenids: config.data.adminOpenids || []  // 兼容旧字段
    };
  } catch (err) {
    console.error('[Admin] 获取配置失败:', err);
    return null;
  }
}

// 读取管理员配置（admin_config/global）的整体数据
async function getAdminConfigDoc(db) {
  try {
    const res = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();
    return res.data || {};
  } catch (err) {
    return {};
  }
}

// 从管理员配置中提取所有管理员 openid（兼容旧版 adminOpenids 数组）
function extractAdminOpenids(adminDoc) {
  const admins = (adminDoc && adminDoc.admins) || [];
  const openids = admins.map(function(a) { return a.openid; }).filter(Boolean);
  // 兼容老格式
  const legacy = (adminDoc && adminDoc.adminOpenids) || [];
  legacy.forEach(function(id) { if (openids.indexOf(id) === -1) openids.push(id); });
  return openids;
}

// 从管理员配置中提取超级管理员 openid
function extractSuperAdminOpenids(adminDoc) {
  const admins = (adminDoc && adminDoc.admins) || [];
  return admins.filter(function(a) { return a.role === 'super_admin'; }).map(function(a) { return a.openid; });
}

// 判断角色
function getRoleOf(adminDoc, openid) {
  if (!openid) return null;
  const admins = (adminDoc && adminDoc.admins) || [];
  const legacy = (adminDoc && adminDoc.adminOpenids) || [];
  // 旧版 openids 全部视为 super_admin（向后兼容）
  if (legacy.indexOf(openid) !== -1) return 'super_admin';
  const found = admins.find(function(a) { return a.openid === openid; });
  return found ? (found.role || 'admin') : null;
}

// 保存更新的 token 到管理员配置
async function saveAdminTokens(db, accessToken, refreshToken) {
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
    console.error('[Admin] 保存 Token 失败:', err);
    return false;
  }
}

// 刷新聚英云 Token
async function refreshJyToken(db, jyConfig) {
  if (!jyConfig.refreshToken) {
    return { success: false, message: '没有 refreshToken' };
  }

  const result = await httpRequest(
    'https://oauthapi.iot02.com/api/v1/user/refresh',
    'POST',
    jyConfig.refreshToken
  );

  if (result.success && result.data.success) {
    const newAccessToken = result.data.data?.accessToken || result.data.data?.accesstoken;
    const newRefreshToken = result.data.data?.refreshToken || jyConfig.refreshToken;

    await saveAdminTokens(db, newAccessToken, newRefreshToken);

    return {
      success: true,
      accessToken: newAccessToken,
      refreshToken: newRefreshToken
    };
  }

  return { success: false, message: 'Token 刷新失败' };
}

// 云函数入口函数
exports.main = async (event, context) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;

  const db = cloud.database();
  const { action } = event;
  const params = event.params || {};

  switch (action) {
    case 'getAdminStatus':
      return await getAdminStatus(db, openid);
    case 'adminGetStats':
      return await adminGetStats(db, openid);
    case 'adminListUsers':
      return await adminListUsers(db, openid);
    case 'adminGetUserConfig':
      return await adminGetUserConfig(db, openid, params);
    case 'adminSaveUserDevices':
      return await adminSaveUserDevices(db, openid, params);
    case 'adminSaveUserRules':
      return await adminSaveUserRules(db, openid, params);
    case 'adminSaveUserProfile':
      return await adminSaveUserProfile(db, openid, params);
    case 'adminDeleteUser':
      return await adminDeleteUser(db, openid, params);
    case 'adminToggleUserStatus':
      return await adminToggleUserStatus(db, openid, params);
    case 'adminGetJyConfig':
      return await adminGetJyConfig(db, openid);
    case 'adminSaveJyConfig':
      return await adminSaveJyConfig(db, openid, params);
    case 'adminTestJyConfig':
      return await adminTestJyConfig(db, openid, params);
    case 'adminGetAdminList':
      return await adminGetAdminList(db, openid);
    case 'adminAddAdmin':
      return await adminAddAdmin(db, openid, params);
    case 'adminRemoveAdmin':
      return await adminRemoveAdmin(db, openid, params);
    case 'adminResetUserPassword':
      return await adminResetUserPassword(db, openid, params);
  }

  switch (action) {
    case 'getUserDevices':
      return await getUserDevices(db, openid);
    case 'saveUserDevices':
      return await saveUserDevices(db, openid, params);
    case 'getUserRules':
      return await getUserRules(db, openid);
    case 'saveUserRules':
      return await saveUserRules(db, openid, params);
    case 'getUserInfo':
      return await getUserInfo(db, openid);
    case 'getUserConfig':
      return await getUserConfig(db, openid);
  }

  // ========== 其他操作需要管理员配置 ==========

  let jyConfig = await getAdminJyConfig(db);

  if (!jyConfig) {
    return {
      success: false,
      message: '管理员未配置聚英云平台，请联系管理员',
      code: 'JY_NOT_CONFIGURED'
    };
  }

  // 如果没有 accessToken，先登录获取
  if (!jyConfig.accessToken) {
    const autoLoginResult = await httpRequest(
      'https://oauthapi.iot02.com/api/v1/user/login-app',
      'POST',
      {
        appKey: jyConfig.appKey,
        appSecret: jyConfig.appSecret,
        appSecretKey: jyConfig.appSecretKey,
        clientType: 'miniprogram'
      }
    );

    if (autoLoginResult.success && autoLoginResult.data.success) {
      jyConfig.accessToken = autoLoginResult.data.data?.accessToken || autoLoginResult.data.data?.accesstoken;
      jyConfig.refreshToken = autoLoginResult.data.data?.refreshToken || '';

      await saveAdminTokens(db, jyConfig.accessToken, jyConfig.refreshToken);
    } else {
      return {
        success: false,
        message: '聚英云平台授权失败',
        code: 'JY_AUTH_FAILED'
      };
    }
  }

  let accessToken = jyConfig.accessToken;

  // 根据操作类型执行不同逻辑
  switch (action) {
    // 刷新 Token
    case 'refreshToken':
      const refreshResult = await refreshJyToken(db, jyConfig);
      return refreshResult;

    // 获取所有设备状态
    case 'getAllEquipState':
      const stateResult = await httpRequest(
        'https://oauthapi.iot02.com/api/v1/equip-read/all-equip-state',
        'GET',
        null,
        { 'Authorization': `Bearer ${accessToken}` }
      );

      // 如果 token 过期，尝试刷新
      if (stateResult.statusCode === 401) {
        const refresh = await refreshJyToken(db, jyConfig);
        if (refresh.success) {
          accessToken = refresh.accessToken;
          // 重试请求
          return normalizeJyResponse(await httpRequest(
            'https://oauthapi.iot02.com/api/v1/equip-read/all-equip-state',
            'GET',
            null,
            { 'Authorization': `Bearer ${accessToken}` }
          ));
        }
      }

      return normalizeJyResponse(stateResult);

    // 控制设备 - 开启
    case 'equipOpen':
      return await equipOperation(accessToken, 'open', params, db, jyConfig);

    // 控制设备 - 关闭
    case 'equipClose':
      return await equipOperation(accessToken, 'close', params, db, jyConfig);

    // 获取设备状态
    case 'getEquipState':
      return await getEquipState(accessToken, params);

    // 获取用户设备列表（从用户的 doc 中获取）
    case 'getUserDevices':
      return await getUserDevices(db, openid);

    // 保存用户设备列表
    case 'saveUserDevices':
      return await saveUserDevices(db, openid, params);

    // 获取用户规则列表
    case 'getUserRules':
      return await getUserRules(db, openid);

    // 保存用户规则列表
    case 'saveUserRules':
      return await saveUserRules(db, openid, params);

    // 获取用户信息
    case 'getUserInfo':
      return await getUserInfo(db, openid);

    // 获取完整用户配置
    case 'getUserConfig':
      return await getUserConfig(db, openid);

    default:
      return {
        success: false,
        message: '未知操作类型'
      };
  }
};

// 设备操作
async function equipOperation(accessToken, operation, params, db, jyConfig) {
  const { unid, io } = params;

  const url = operation === 'open'
    ? 'https://oauthapi.iot02.com/api/v1/equip-opr/equip-open'
    : 'https://oauthapi.iot02.com/api/v1/equip-opr/equip-close';

  const result = await httpRequest(
    url,
    'POST',
    { unid, io },
    { 'Authorization': `Bearer ${accessToken}` }
  );

  // 如果 token 过期，尝试刷新后重试
  if (result.statusCode === 401) {
    const refresh = await refreshJyToken(db, jyConfig);
    if (refresh.success) {
      accessToken = refresh.accessToken;
      // 重试请求
      return normalizeJyResponse(await httpRequest(
        url,
        'POST',
        { unid, io },
        { 'Authorization': `Bearer ${accessToken}` }
      ));
    }
  }

  return normalizeJyResponse(result);
}

// 获取单个设备状态
async function getEquipState(accessToken, params) {
  const { unid } = params;

  const result = await httpRequest(
    `https://oauthapi.iot02.com/api/v1/equip-read/equip-state?unid=${unid}`,
    'GET',
    null,
    { 'Authorization': `Bearer ${accessToken}` }
  );

  return normalizeJyResponse(result);
}

// ========== 用户数据操作 ==========

// 获取用户设备列表
async function getUserDevices(db, openid) {
  try {
    const user = await db.collection('users').where({ openid }).get();

    if (user.data.length === 0) {
      return {
        success: true,
        data: []
      };
    }

    return {
      success: true,
      data: user.data[0].devices || []
    };
  } catch (err) {
    console.error('[DB] 获取用户设备失败:', err);
    return {
      success: false,
      message: '获取设备列表失败'
    };
  }
}

// 保存用户设备列表
async function saveUserDevices(db, openid, params) {
  const { devices } = params;

  try {
    const user = await db.collection('users').where({ openid }).get();

    if (user.data.length === 0) {
      // 创建新用户
      await db.collection('users').add({
        data: {
          openid: openid,
          devices: devices || [],
          rules: [],
          createdAt: new Date(),
          updatedAt: new Date()
        }
      });
    } else {
      // 更新现有用户
      await db.collection('users').doc(user.data[0]._id).update({
        data: {
          devices: devices || [],
          updatedAt: new Date()
        }
      });
    }

    return {
      success: true,
      message: '设备配置已保存'
    };
  } catch (err) {
    console.error('[DB] 保存用户设备失败:', err);
    return {
      success: false,
      message: '保存设备配置失败'
    };
  }
}

// 获取用户规则列表
async function getUserRules(db, openid) {
  try {
    const user = await db.collection('users').where({ openid }).get();

    if (user.data.length === 0) {
      return {
        success: true,
        data: []
      };
    }

    return {
      success: true,
      data: user.data[0].rules || []
    };
  } catch (err) {
    console.error('[DB] 获取用户规则失败:', err);
    return {
      success: false,
      message: '获取规则列表失败'
    };
  }
}

// 保存用户规则列表
async function saveUserRules(db, openid, params) {
  const { rules } = params;

  try {
    const user = await db.collection('users').where({ openid }).get();

    if (user.data.length === 0) {
      // 创建新用户
      await db.collection('users').add({
        data: {
          openid: openid,
          devices: [],
          rules: rules || [],
          createdAt: new Date(),
          updatedAt: new Date()
        }
      });
    } else {
      // 更新现有用户
      await db.collection('users').doc(user.data[0]._id).update({
        data: {
          rules: rules || [],
          updatedAt: new Date()
        }
      });
    }

    return {
      success: true,
      message: '规则配置已保存'
    };
  } catch (err) {
    console.error('[DB] 保存用户规则失败:', err);
    return {
      success: false,
      message: '保存规则配置失败'
    };
  }
}

// 获取用户基本信息
async function getUserInfo(db, openid) {
  try {
    const user = await db.collection('users').where({ openid }).get();

    if (user.data.length === 0) {
      return {
        success: true,
        data: {
          openid: openid,
          devices: [],
          rules: []
        }
      };
    }

    const u = user.data[0];
    return {
      success: true,
      data: {
        openid: u.openid,
        nickname: u.nickname || '',
        phone: u.phone || '',
        remark: u.remark || '',
        location: u.location || '',
        avatar: u.avatar || '',
        createdAt: u.createdAt,
        devices: u.devices || [],
        rules: u.rules || []
      }
    };
  } catch (err) {
    console.error('[DB] 获取用户信息失败:', err);
    return {
      success: false,
      message: '获取用户信息失败'
    };
  }
}

// 获取完整用户配置
async function getUserConfig(db, openid) {
  const userResult = await getUserInfo(db, openid);

  return {
    success: true,
    data: {
      openid: openid,
      userInfo: {
        nickname: userResult.data?.nickname || '',
        phone: userResult.data?.phone || '',
        remark: userResult.data?.remark || '',
        location: userResult.data?.location || '',
        avatar: userResult.data?.avatar || ''
      },
      devices: userResult.data?.devices || [],
      rules: userResult.data?.rules || []
    }
  };
}

async function isAdmin(db, openid) {
  const adminDoc = await getAdminConfigDoc(db);
  if (!openid) return false;
  if (extractAdminOpenids(adminDoc).indexOf(openid) !== -1) return true;
  return false;
}

async function getRole(db, openid) {
  const adminDoc = await getAdminConfigDoc(db);
  return getRoleOf(adminDoc, openid);
}

async function isSuperAdmin(db, openid) {
  const role = await getRole(db, openid);
  return role === 'super_admin';
}

async function requireAdmin(db, openid) {
  const allowed = await isAdmin(db, openid);
  if (!allowed) {
    return {
      success: false,
      message: '无管理员权限',
      code: 'NO_ADMIN_PERMISSION'
    };
  }
  return null;
}

// 仅超管可调用的前置检查
async function requireSuperAdmin(db, openid) {
  const ok = await isSuperAdmin(db, openid);
  if (!ok) {
    return {
      success: false,
      message: '此操作仅限超级管理员',
      code: 'NO_SUPER_ADMIN_PERMISSION'
    };
  }
  return null;
}

async function getAdminStatus(db, openid) {
  const adminDoc = await getAdminConfigDoc(db);
  const role = getRoleOf(adminDoc, openid);
  return {
    success: true,
    data: {
      isAdmin: !!role,
      isSuperAdmin: role === 'super_admin',
      role: role,
      openid: openid,
      totalAdmins: extractAdminOpenids(adminDoc).length,
      totalSuperAdmins: extractSuperAdminOpenids(adminDoc).length
    }
  };
}

async function adminListUsers(db, openid) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  try {
    const result = await db.collection('users').orderBy('lastLoginAt', 'desc').limit(100).get();
    return {
      success: true,
      data: result.data.map(user => ({
        _id: user._id,
        openid: user.openid,
        nickname: user.nickname || '',
        phone: user.phone || '',
        hasPhone: !!user.phone,
        hasPassword: !!user.passwordHash,
        remark: user.remark || '',
        location: user.location || '',
        avatar: user.avatar || '',
        deviceCount: Array.isArray(user.devices) ? user.devices.length : 0,
        ruleCount: Array.isArray(user.rules) ? user.rules.length : 0,
        status: user.status || 'active',
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt,
        passwordResetAt: user.passwordResetAt || null
      }))
    };
  } catch (err) {
    console.error('[Admin] 获取用户列表失败:', err);
    return {
      success: false,
      message: '获取用户列表失败'
    };
  }
}

async function adminGetUserConfig(db, openid, params) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  const targetOpenid = params.openid;
  if (!targetOpenid) {
    return { success: false, message: '缺少用户 openid' };
  }

  return await getUserConfig(db, targetOpenid);
}

async function adminSaveUserDevices(db, openid, params) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  const targetOpenid = params.openid;
  if (!targetOpenid) {
    return { success: false, message: '缺少用户 openid' };
  }

  return await saveUserDevices(db, targetOpenid, { devices: params.devices || [] });
}

async function adminSaveUserRules(db, openid, params) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  const targetOpenid = params.openid;
  if (!targetOpenid) {
    return { success: false, message: '缺少用户 openid' };
  }

  return await saveUserRules(db, targetOpenid, { rules: params.rules || [] });
}

async function adminSaveUserProfile(db, openid, params) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  const targetOpenid = params.openid;
  const profile = params.profile || {};
  if (!targetOpenid) {
    return { success: false, message: '缺少用户 openid' };
  }

  try {
    const user = await db.collection('users').where({ openid: targetOpenid }).get();
    const data = {
      nickname: profile.nickname || '',
      phone: profile.phone || '',
      remark: profile.remark || '',
      location: profile.location || '',
      updatedAt: new Date()
    };

    if (user.data.length === 0) {
      await db.collection('users').add({
        data: Object.assign({}, data, {
          openid: targetOpenid,
          devices: [],
          rules: [],
          createdAt: new Date()
        })
      });
    } else {
      await db.collection('users').doc(user.data[0]._id).update({ data });
    }

    return { success: true, message: '用户信息已保存' };
  } catch (err) {
    console.error('[Admin] 保存用户信息失败:', err);
    return {
      success: false,
      message: '保存用户信息失败'
    };
  }
}

async function adminDeleteUser(db, openid, params) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  const targetOpenid = params.openid;
  if (!targetOpenid) {
    return { success: false, message: '缺少用户 openid' };
  }

  try {
    const result = await db.collection('users').where({ openid: targetOpenid }).get();
    if (result.data.length === 0) {
      return { success: true, message: '用户不存在或已删除' };
    }

    await db.collection('users').doc(result.data[0]._id).remove();
    return { success: true, message: '用户已删除' };
  } catch (err) {
    console.error('[Admin] 删除用户失败:', err);
    return {
      success: false,
      message: '删除用户失败'
    };
  }
}

// ========== 管理员 - 用户状态管理 ==========

async function adminToggleUserStatus(db, openid, params) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  const targetOpenid = params.openid;
  if (!targetOpenid) {
    return { success: false, message: '缺少用户 openid' };
  }

  // 不能禁用自己
  if (targetOpenid === openid) {
    return { success: false, message: '不能禁用自己的账号' };
  }

  try {
    const result = await db.collection('users').where({ openid: targetOpenid }).get();
    if (result.data.length === 0) {
      return { success: false, message: '用户不存在' };
    }

    const currentStatus = result.data[0].status || 'active';
    const newStatus = currentStatus === 'active' ? 'disabled' : 'active';

    await db.collection('users').doc(result.data[0]._id).update({
      data: {
        status: newStatus,
        updatedAt: new Date()
      }
    });

    return {
      success: true,
      message: newStatus === 'active' ? '用户已启用' : '用户已禁用',
      data: { status: newStatus }
    };
  } catch (err) {
    console.error('[Admin] 切换用户状态失败:', err);
    return {
      success: false,
      message: '操作失败'
    };
  }
}

// ========== 管理员 - 聚英云配置管理 ==========

async function adminGetJyConfig(db, openid) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  try {
    const config = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();

    if (!config.data) {
      return {
        success: true,
        data: {
          appKey: '',
          appSecret: '',
          appSecretKey: '',
          hasToken: false,
          admins: [],
          updatedAt: null
        }
      };
    }

    const d = config.data;
    return {
      success: true,
      data: {
        appKey: d.appKey || '',
        // 脱敏返回
        appSecret: d.appSecret ? d.appSecret.substring(0, 4) + '****' + d.appSecret.substring(d.appSecret.length - 4) : '',
        appSecretKey: d.appSecretKey ? d.appSecretKey.substring(0, 4) + '****' + d.appSecretKey.substring(d.appSecretKey.length - 4) : '',
        hasToken: !!d.accessToken,
        tokenExpiry: d.tokenExpiry || null,
        admins: d.admins || [],
        updatedAt: d.updatedAt || null
      }
    };
  } catch (err) {
    console.error('[Admin] 获取聚英云配置失败:', err);
    return {
      success: true,
      data: {
        appKey: '',
        appSecret: '',
        appSecretKey: '',
        hasToken: false,
        admins: [],
        updatedAt: null
      }
    };
  }
}

async function adminSaveJyConfig(db, openid, params) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  const { appKey, appSecret, appSecretKey } = params;

  if (!appKey || !appSecret || !appSecretKey) {
    return { success: false, message: '请填写完整的聚英云配置信息' };
  }

  try {
    // 读取现有配置
    let existingConfig = {};
    try {
      const existing = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();
      if (existing.data) {
        existingConfig = existing.data;
      }
    } catch (e) {
      // 文档不存在，使用空对象
    }

    // 如果传入的是脱敏值（包含 ****），则保留原值
    const finalAppSecret = appSecret.includes('****') ? (existingConfig.appSecret || '') : appSecret;
    const finalAppSecretKey = appSecretKey.includes('****') ? (existingConfig.appSecretKey || '') : appSecretKey;

    // 保存配置，清空旧 token（key 变了需要重新获取）
    const saveData = {
      appKey: appKey,
      appSecret: finalAppSecret,
      appSecretKey: finalAppSecretKey,
      accessToken: '',
      refreshToken: '',
      // 兼容旧字段：保留 adminOpenids；如果已有 admins 数组则一并保留
      adminOpenids: existingConfig.adminOpenids || extractAdminOpenids(existingConfig),
      admins: existingConfig.admins || ((existingConfig.adminOpenids || [openid]).map(function(id) {
        return { openid: id, role: 'super_admin', addedBy: 'legacy', addedAt: new Date() };
      })),
      updatedAt: new Date()
    };

    // upsert
    try {
      await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).set({
        data: saveData
      });
    } catch (e) {
      // 如果 set 不行，尝试 add
      await db.collection(ADMIN_CONFIG_COLLECTION).add({
        data: Object.assign({ _id: ADMIN_CONFIG_DOC_ID }, saveData)
      });
    }

    return {
      success: true,
      message: '聚英云配置已保存，Token 将在下次调用时自动获取'
    };
  } catch (err) {
    console.error('[Admin] 保存聚英云配置失败:', err);
    return {
      success: false,
      message: '保存配置失败: ' + err.message
    };
  }
}

async function adminTestJyConfig(db, openid, params) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  try {
    const config = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();

    if (!config.data || !config.data.appKey) {
      return { success: false, message: '请先保存聚英云配置' };
    }

    const d = config.data;

    // 尝试用配置的 key 登录
    const loginResult = await httpRequest(
      'https://oauthapi.iot02.com/api/v1/user/login-app',
      'POST',
      {
        appKey: d.appKey,
        appSecret: d.appSecret,
        appSecretKey: d.appSecretKey,
        clientType: 'miniprogram'
      }
    );

    if (loginResult.success && loginResult.data && loginResult.data.success) {
      const accessToken = loginResult.data.data?.accessToken || loginResult.data.data?.accesstoken;
      const refreshToken = loginResult.data.data?.refreshToken || '';

      // 保存 token
      await saveAdminTokens(db, accessToken, refreshToken);

      return {
        success: true,
        message: '聚英云连接测试成功，Token 已自动获取',
        data: {
          hasToken: true,
          accessTokenPreview: accessToken ? accessToken.substring(0, 8) + '...' : ''
        }
      };
    } else {
      return {
        success: false,
        message: '聚英云连接失败: ' + (loginResult.data?.message || loginResult.message || '未知错误'),
        code: 'JY_TEST_FAILED'
      };
    }
  } catch (err) {
    console.error('[Admin] 测试聚英云配置失败:', err);
    return {
      success: false,
      message: '测试失败: ' + err.message
    };
  }
}

// ========== 管理员 - 管理员列表管理 ==========

async function adminGetAdminList(db, openid) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  try {
    const adminDoc = await getAdminConfigDoc(db);
    const adminOpenids = extractAdminOpenids(adminDoc);
    const superOpenids = extractSuperAdminOpenids(adminDoc);

    // 获取管理员用户信息
    const adminUsers = [];
    for (const adminOpenid of adminOpenids) {
      const userResult = await db.collection('users').where({ openid: adminOpenid }).get();
      const role = superOpenids.indexOf(adminOpenid) !== -1 ? 'super_admin' : 'admin';
      if (userResult.data.length > 0) {
        const u = userResult.data[0];
        adminUsers.push({
          openid: adminOpenid,
          nickname: u.nickname || '',
          phone: u.phone || '',
          role: role,
          isSelf: adminOpenid === openid
        });
      } else {
        adminUsers.push({
          openid: adminOpenid,
          nickname: '(未注册)',
          phone: '',
          role: role,
          isSelf: adminOpenid === openid
        });
      }
    }

    return {
      success: true,
      data: {
        admins: adminUsers,
        currentOpenid: openid,
        currentRole: getRoleOf(adminDoc, openid),
        totalAdmins: adminOpenids.length,
        totalSuperAdmins: superOpenids.length
      }
    };
  } catch (err) {
    console.error('[Admin] 获取管理员列表失败:', err);
    return {
      success: false,
      message: '获取管理员列表失败'
    };
  }
}

async function adminAddAdmin(db, openid, params) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  const targetOpenid = (params.openid || '').trim();
  const requestedRole = params.role === 'super_admin' ? 'super_admin' : 'admin';
  if (!targetOpenid) {
    return { success: false, message: '请输入用户 openid' };
  }

  // 越权保护：只有超级管理员可以添加/提升超级管理员
  const adminDoc = await getAdminConfigDoc(db);
  const myRole = getRoleOf(adminDoc, openid);
  if (requestedRole === 'super_admin' && myRole !== 'super_admin') {
    return { success: false, message: '只有超级管理员可以添加超级管理员', code: 'NO_PERMISSION' };
  }

  try {
    const existingAdmins = (adminDoc.admins || []).slice();
    const existingOpenids = existingAdmins.map(function(a) { return a.openid; });

    if (existingOpenids.indexOf(targetOpenid) !== -1) {
      // 已经在列表里：如果请求的角色和当前一致，提示；否则超级管理员可以升级/降级
      if (myRole !== 'super_admin') {
        return { success: false, message: '该用户已是管理员，修改角色需超管权限' };
      }
      const idx = existingAdmins.findIndex(function(a) { return a.openid === targetOpenid; });
      if (idx >= 0) {
        existingAdmins[idx].role = requestedRole;
        existingAdmins[idx].updatedBy = openid;
        existingAdmins[idx].updatedAt = new Date();
      }
    } else {
      // 查询目标用户的昵称作为记录
      let nickname = '';
      try {
        const u = await db.collection('users').where({ openid: targetOpenid }).get();
        if (u.data && u.data.length > 0) {
          nickname = u.data[0].nickname || '';
        }
      } catch (e) {}

      existingAdmins.push({
        openid: targetOpenid,
        role: requestedRole,
        nickname: nickname,
        addedBy: openid,
        addedAt: new Date()
      });
    }

    await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).update({
      data: {
        admins: existingAdmins,
        updatedAt: new Date()
      }
    });

    return {
      success: true,
      message: requestedRole === 'super_admin' ? '已添加为超级管理员' : '已添加为普通管理员',
      data: { admins: existingAdmins }
    };
  } catch (err) {
    console.error('[Admin] 添加管理员失败:', err);
    return {
      success: false,
      message: '添加管理员失败'
    };
  }
}

async function adminRemoveAdmin(db, openid, params) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  const targetOpenid = (params.openid || '').trim();
  if (!targetOpenid) {
    return { success: false, message: '缺少用户 openid' };
  }

  // 不能移除自己
  if (targetOpenid === openid) {
    return { success: false, message: '不能移除自己的管理员权限' };
  }

  try {
    const adminDoc = await getAdminConfigDoc(db);
    const myRole = getRoleOf(adminDoc, openid);
    const targetRole = getRoleOf(adminDoc, targetOpenid);

    // 普通管理员只能移除普通管理员
    if (targetRole === 'super_admin' && myRole !== 'super_admin') {
      return { success: false, message: '只有超级管理员可以移除超级管理员', code: 'NO_PERMISSION' };
    }

    const existingAdmins = (adminDoc.admins || []).slice();
    const newAdmins = existingAdmins.filter(function(a) { return a.openid !== targetOpenid; });

    if (newAdmins.length === existingAdmins.length) {
      return { success: false, message: '该用户不是管理员' };
    }

    if (newAdmins.length === 0) {
      return { success: false, message: '至少需要保留一个管理员' };
    }

    // 至少保留一个超级管理员
    const superRemaining = newAdmins.filter(function(a) { return a.role === 'super_admin'; });
    if (targetRole === 'super_admin' && superRemaining.length === 0) {
      return { success: false, message: '至少需要保留一个超级管理员' };
    }

    await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).update({
      data: {
        admins: newAdmins,
        updatedAt: new Date()
      }
    });

    return {
      success: true,
      message: '管理员已移除',
      data: { admins: newAdmins }
    };
  } catch (err) {
    console.error('[Admin] 移除管理员失败:', err);
    return {
      success: false,
      message: '移除管理员失败'
    };
  }
}

// ========== 管理员 - 重置用户密码 ==========
// 超管可重置任意用户密码；普通管理员可重置普通用户密码
async function adminResetUserPassword(db, openid, params) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  const { targetOpenid, newPassword } = params || {};
  if (!targetOpenid) {
    return { success: false, message: '缺少目标用户 openid' };
  }
  if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 32) {
    return { success: false, code: 'INVALID_PASSWORD', message: '密码长度需在 6-32 位之间' };
  }

  try {
    const adminDoc = await getAdminConfigDoc(db);
    const myRole = getRoleOf(adminDoc, openid);
    const targetRole = getRoleOf(adminDoc, targetOpenid);

    // 普通管理员不能重置超管的密码
    if (targetRole === 'super_admin' && myRole !== 'super_admin') {
      return { success: false, message: '只有超级管理员可以重置超级管理员的密码', code: 'NO_PERMISSION' };
    }

    // 不能重置自己（避免误操作把自己锁出）
    if (targetOpenid === openid) {
      return { success: false, message: '请使用"修改密码"功能修改自己的密码' };
    }

    // 检查用户存在
    const userRes = await db.collection('users').where({ openid: targetOpenid }).get();
    if (!userRes.data || userRes.data.length === 0) {
      return { success: false, code: 'USER_NOT_FOUND', message: '用户不存在' };
    }

    // 生成新密码的 hash
    const salt = crypto.randomBytes(8).toString('hex');
    const hash = crypto.createHash('sha256').update(newPassword + ':' + salt).digest('hex');

    await db.collection('users').doc(userRes.data[0]._id).update({
      data: {
        passwordSalt: salt,
        passwordHash: hash,
        passwordResetAt: new Date(),
        passwordResetBy: openid
      }
    });

    return {
      success: true,
      message: '密码已重置'
    };
  } catch (err) {
    console.error('[Admin] 重置密码失败:', err);
    return {
      success: false,
      message: '重置密码失败'
    };
  }
}

// ========== 管理员 - 仪表盘统计 ==========

async function adminGetStats(db, openid) {
  const denied = await requireAdmin(db, openid);
  if (denied) return denied;

  try {
    const _ = db.command;

    // 用户统计
    const userCountResult = await db.collection('users').count();
    const totalUsers = userCountResult.total;

    const activeUsersResult = await db.collection('users').where({
      status: _.neq('disabled')
    }).count();
    const activeUsers = activeUsersResult.total;

    const disabledUsersResult = await db.collection('users').where({
      status: 'disabled'
    }).count();
    const disabledUsers = disabledUsersResult.total;

    // 今日新增
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const newTodayResult = await db.collection('users').where({
      createdAt: _.gte(todayStart)
    }).count();
    const newToday = newTodayResult.total;

    // 设备和规则统计（需要遍历用户，限制100条）
    let totalDevices = 0;
    let totalRules = 0;
    const userList = await db.collection('users').limit(100).get();
    for (const user of userList.data) {
      totalDevices += Array.isArray(user.devices) ? user.devices.length : 0;
      totalRules += Array.isArray(user.rules) ? user.rules.length : 0;
    }

    // 聚英云连接状态
    let jyStatus = 'not_configured';
    try {
      const config = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();
      if (config.data) {
        if (config.data.accessToken) {
          jyStatus = 'connected';
        } else if (config.data.appKey) {
          jyStatus = 'configured_no_token';
        }
      }
    } catch (e) {
      // 配置不存在
    }

    // 管理员数量
    let adminCount = 0;
    let superAdminCount = 0;
    try {
      const cfg = await getAdminConfigDoc(db);
      const all = extractAdminOpenids(cfg);
      adminCount = all.length;
      superAdminCount = extractSuperAdminOpenids(cfg).length;
    } catch (e) {
      adminCount = 0;
      superAdminCount = 0;
    }

    return {
      success: true,
      data: {
        totalUsers,
        activeUsers,
        disabledUsers,
        newToday,
        totalDevices,
        totalRules,
        jyStatus,
        adminCount,
        superAdminCount
      }
    };
  } catch (err) {
    console.error('[Admin] 获取统计信息失败:', err);
    return {
      success: false,
      message: '获取统计信息失败',
      data: {
        totalUsers: 0,
        activeUsers: 0,
        disabledUsers: 0,
        newToday: 0,
        totalDevices: 0,
        totalRules: 0,
        jyStatus: 'error',
        adminCount: 0,
        superAdminCount: 0
      }
    };
  }
}