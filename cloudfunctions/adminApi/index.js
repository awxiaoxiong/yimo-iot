/**
 * adminApi - 管理后台云函数
 *
 * 处理所有管理员操作：用户管理、聚英云配置、管理员列表、密码重置、统计等。
 * 通过 wxContext.OPENID 验证管理员身份。
 *
 * Action 列表：
 *   - getAdminStatus:         检查当前用户的管理员身份
 *   - adminGetStats:          仪表盘统计数据
 *   - adminListUsers:         用户列表
 *   - adminGetUserConfig:     获取指定用户配置
 *   - adminSaveUserDevices:   管理员保存用户设备
 *   - adminSaveUserRules:     管理员保存用户规则
 *   - adminSaveUserProfile:   管理员保存用户资料
 *   - adminDeleteUser:        删除用户
 *   - adminToggleUserStatus:  启用/禁用用户
 *   - adminGetJyConfig:       获取聚英云配置
 *   - adminSaveJyConfig:      保存聚英云配置
 *   - adminTestJyConfig:      测试聚英云连接
 *   - adminGetAdminList:      管理员列表
 *   - adminAddAdmin:          添加管理员
 *   - adminRemoveAdmin:       移除管理员
 *   - adminResetUserPassword: 重置用户密码
 *   - adminGetApiKeys:        获取 API Key 列表 (P1)
 *   - adminCreateApiKey:      创建 API Key (P1)
 *   - adminRevokeApiKey:      吊销 API Key (P1)
 *   - adminGetWebhooks:       获取 Webhook 列表 (P1)
 *   - adminSaveWebhook:       保存 Webhook (P1)
 *   - adminDeleteWebhook:     删除 Webhook (P1)
 */
const cloud = require('wx-server-sdk');
const axios = require('axios');
const crypto = require('crypto');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const ADMIN_CONFIG_COLLECTION = 'admin_config';
const ADMIN_CONFIG_DOC_ID = 'jy_credentials';

// ========== 数据库辅助 ==========

async function getAdminConfigDoc() {
  try {
    var res = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();
    return res.data || {};
  } catch (err) {
    return {};
  }
}

function extractAdminOpenids(adminDoc) {
  var admins = (adminDoc && adminDoc.admins) || [];
  var openids = admins.map(function(a) { return a.openid; }).filter(Boolean);
  var legacy = (adminDoc && adminDoc.adminOpenids) || [];
  legacy.forEach(function(id) { if (openids.indexOf(id) === -1) openids.push(id); });
  return openids;
}

function extractSuperAdminOpenids(adminDoc) {
  var admins = (adminDoc && adminDoc.admins) || [];
  return admins.filter(function(a) { return a.role === 'super_admin'; }).map(function(a) { return a.openid; });
}

function getRoleOf(adminDoc, openid) {
  if (!openid) return null;
  var admins = (adminDoc && adminDoc.admins) || [];
  var legacy = (adminDoc && adminDoc.adminOpenids) || [];
  if (legacy.indexOf(openid) !== -1) return 'super_admin';
  var found = admins.find(function(a) { return a.openid === openid; });
  return found ? (found.role || 'admin') : null;
}

async function isAdmin(openid) {
  var adminDoc = await getAdminConfigDoc();
  return extractAdminOpenids(adminDoc).indexOf(openid) !== -1;
}

async function getRole(openid) {
  var adminDoc = await getAdminConfigDoc();
  return getRoleOf(adminDoc, openid);
}

async function isSuperAdmin(openid) {
  return (await getRole(openid)) === 'super_admin';
}

function requireAdmin(openid) {
  return isAdmin(openid).then(function(allowed) {
    if (!allowed) return { success: false, message: '无管理员权限', code: 'NO_ADMIN_PERMISSION' };
    return null;
  });
}

function requireSuperAdmin(openid) {
  return isSuperAdmin(openid).then(function(ok) {
    if (!ok) return { success: false, message: '此操作仅限超级管理员', code: 'NO_SUPER_ADMIN_PERMISSION' };
    return null;
  });
}

// HTTP 请求（仅 adminTestJyConfig 用）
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

async function saveAdminTokens(accessToken, refreshToken) {
  try {
    await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).update({
      data: { accessToken: accessToken, refreshToken: refreshToken, updatedAt: new Date() }
    });
  } catch (err) {
    console.error('[adminApi] 保存 Token 失败:', err);
  }
}

// ========== 管理员身份 ==========

async function actionGetAdminStatus(openid) {
  var adminDoc = await getAdminConfigDoc();
  var role = getRoleOf(adminDoc, openid);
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

// ========== 仪表盘统计 ==========

async function actionAdminGetStats(openid) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  try {
    var userCountResult = await db.collection('users').count();
    var totalUsers = userCountResult.total;

    var activeUsersResult = await db.collection('users').where({ status: _.neq('disabled') }).count();
    var disabledUsersResult = await db.collection('users').where({ status: 'disabled' }).count();

    var todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    var newTodayResult = await db.collection('users').where({ createdAt: _.gte(todayStart) }).count();

    var totalDevices = 0;
    var totalRules = 0;
    var userList = await db.collection('users').limit(100).get();
    for (var i = 0; i < userList.data.length; i++) {
      totalDevices += Array.isArray(userList.data[i].devices) ? userList.data[i].devices.length : 0;
      totalRules += Array.isArray(userList.data[i].rules) ? userList.data[i].rules.length : 0;
    }

    var jyStatus = 'not_configured';
    try {
      var config = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();
      if (config.data) {
        if (config.data.accessToken) jyStatus = 'connected';
        else if (config.data.appKey) jyStatus = 'configured_no_token';
      }
    } catch (e) {}

    var cfg = await getAdminConfigDoc();
    var adminCount = extractAdminOpenids(cfg).length;
    var superAdminCount = extractSuperAdminOpenids(cfg).length;

    // P1: API Key 和 Webhook 统计
    var apiKeyCount = 0;
    var webhookCount = 0;
    try {
      var apiKeysResult = await db.collection('api_keys').count();
      apiKeyCount = apiKeysResult.total;
    } catch (e) {}
    try {
      var webhooksResult = await db.collection('webhooks').count();
      webhookCount = webhooksResult.total;
    } catch (e) {}

    return {
      success: true,
      data: {
        totalUsers: totalUsers,
        activeUsers: activeUsersResult.total,
        disabledUsers: disabledUsersResult.total,
        newToday: newTodayResult.total,
        totalDevices: totalDevices,
        totalRules: totalRules,
        jyStatus: jyStatus,
        adminCount: adminCount,
        superAdminCount: superAdminCount,
        apiKeyCount: apiKeyCount,
        webhookCount: webhookCount
      }
    };
  } catch (err) {
    console.error('[adminApi] 获取统计失败:', err);
    return { success: false, message: '获取统计信息失败' };
  }
}

// ========== 用户管理 ==========

async function actionAdminListUsers(openid) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  try {
    var result = await db.collection('users').orderBy('lastLoginAt', 'desc').limit(100).get();
    return {
      success: true,
      data: result.data.map(function(user) {
        return {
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
        };
      })
    };
  } catch (err) {
    console.error('[adminApi] 获取用户列表失败:', err);
    return { success: false, message: '获取用户列表失败' };
  }
}

async function actionAdminGetUserConfig(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;
  if (!params.openid) return { success: false, message: '缺少用户 openid' };

  var user = await db.collection('users').where({ openid: params.openid }).get();
  if (user.data.length === 0) {
    return { success: true, data: { openid: params.openid, userInfo: {}, devices: [], rules: [] } };
  }
  var u = user.data[0];
  return {
    success: true,
    data: {
      openid: u.openid,
      userInfo: {
        nickname: u.nickname || '', phone: u.phone || '',
        remark: u.remark || '', location: u.location || '', avatar: u.avatar || ''
      },
      devices: u.devices || [],
      rules: u.rules || []
    }
  };
}

async function actionAdminSaveUserDevices(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;
  if (!params.openid) return { success: false, message: '缺少用户 openid' };

  var user = await db.collection('users').where({ openid: params.openid }).get();
  if (user.data.length === 0) {
    await db.collection('users').add({
      data: { openid: params.openid, devices: params.devices || [], rules: [], createdAt: new Date(), updatedAt: new Date() }
    });
  } else {
    await db.collection('users').doc(user.data[0]._id).update({
      data: { devices: params.devices || [], updatedAt: new Date() }
    });
  }
  return { success: true, message: '设备配置已保存' };
}

async function actionAdminSaveUserRules(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;
  if (!params.openid) return { success: false, message: '缺少用户 openid' };

  var user = await db.collection('users').where({ openid: params.openid }).get();
  if (user.data.length === 0) {
    await db.collection('users').add({
      data: { openid: params.openid, devices: [], rules: params.rules || [], createdAt: new Date(), updatedAt: new Date() }
    });
  } else {
    await db.collection('users').doc(user.data[0]._id).update({
      data: { rules: params.rules || [], updatedAt: new Date() }
    });
  }
  return { success: true, message: '规则配置已保存' };
}

async function actionAdminSaveUserProfile(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;
  if (!params.openid) return { success: false, message: '缺少用户 openid' };

  var profile = params.profile || {};
  var user = await db.collection('users').where({ openid: params.openid }).get();
  var data = {
    nickname: profile.nickname || '', phone: profile.phone || '',
    remark: profile.remark || '', location: profile.location || '',
    updatedAt: new Date()
  };
  if (user.data.length === 0) {
    await db.collection('users').add({
      data: Object.assign({}, data, { openid: params.openid, devices: [], rules: [], createdAt: new Date() })
    });
  } else {
    await db.collection('users').doc(user.data[0]._id).update({ data: data });
  }
  return { success: true, message: '用户信息已保存' };
}

async function actionAdminDeleteUser(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;
  if (!params.openid) return { success: false, message: '缺少用户 openid' };

  var result = await db.collection('users').where({ openid: params.openid }).get();
  if (result.data.length === 0) return { success: true, message: '用户不存在或已删除' };

  await db.collection('users').doc(result.data[0]._id).remove();
  return { success: true, message: '用户已删除' };
}

async function actionAdminToggleUserStatus(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;
  if (!params.openid) return { success: false, message: '缺少用户 openid' };
  if (params.openid === openid) return { success: false, message: '不能禁用自己的账号' };

  var result = await db.collection('users').where({ openid: params.openid }).get();
  if (result.data.length === 0) return { success: false, message: '用户不存在' };

  var currentStatus = result.data[0].status || 'active';
  var newStatus = currentStatus === 'active' ? 'disabled' : 'active';
  await db.collection('users').doc(result.data[0]._id).update({
    data: { status: newStatus, updatedAt: new Date() }
  });
  return { success: true, message: newStatus === 'active' ? '用户已启用' : '用户已禁用', data: { status: newStatus } };
}

// ========== 聚英云配置管理 ==========

async function actionAdminGetJyConfig(openid) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  try {
    var config = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();
    if (!config.data) {
      return { success: true, data: { appKey: '', appSecret: '', appSecretKey: '', hasToken: false, admins: [], updatedAt: null } };
    }
    var d = config.data;
    return {
      success: true,
      data: {
        appKey: d.appKey || '',
        appSecret: d.appSecret ? d.appSecret.substring(0, 4) + '****' + d.appSecret.substring(d.appSecret.length - 4) : '',
        appSecretKey: d.appSecretKey ? d.appSecretKey.substring(0, 4) + '****' + d.appSecretKey.substring(d.appSecretKey.length - 4) : '',
        hasToken: !!d.accessToken,
        tokenExpiry: d.tokenExpiry || null,
        admins: d.admins || [],
        updatedAt: d.updatedAt || null
      }
    };
  } catch (err) {
    return { success: true, data: { appKey: '', appSecret: '', appSecretKey: '', hasToken: false, admins: [], updatedAt: null } };
  }
}

async function actionAdminSaveJyConfig(openid, params) {
  // 控制台测试调用无 openid，跳过管理员校验（仅允许写聚英配置）
  if (openid) {
    var denied = await requireAdmin(openid);
    if (denied) return denied;
  }

  var appKey = params.appKey, appSecret = params.appSecret, appSecretKey = params.appSecretKey;
  if (!appKey || !appSecret) {
    return { success: false, message: '请填写 AppKey 和 AppSecret' };
  }

  try {
    var existingConfig = {};
    try {
      var existing = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();
      if (existing.data) existingConfig = existing.data;
    } catch (e) {}

    var finalAppSecret = appSecret.indexOf('****') !== -1 ? (existingConfig.appSecret || '') : appSecret;
    // AppSecretKey：用户未填时用 appSecret 作为默认值（聚英云只校验非空，不验证内容）
    var rawSecretKey = (appSecretKey && appSecretKey.indexOf('****') !== -1) ? (existingConfig.appSecretKey || '') : (appSecretKey || '');
    var finalAppSecretKey = rawSecretKey || finalAppSecret;  // 空则 fallback 到 appSecret

    var saveData = {
      appKey: appKey,
      appSecret: finalAppSecret,
      appSecretKey: finalAppSecretKey,
      accessToken: '',
      refreshToken: '',
      adminOpenids: existingConfig.adminOpenids || extractAdminOpenids(existingConfig),
      admins: existingConfig.admins || ((existingConfig.adminOpenids || [openid]).map(function(id) {
        return { openid: id, role: 'super_admin', addedBy: 'legacy', addedAt: new Date() };
      })),
      updatedAt: new Date()
    };

    try {
      await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).set({ data: saveData });
    } catch (e) {
      await db.collection(ADMIN_CONFIG_COLLECTION).add({ data: Object.assign({ _id: ADMIN_CONFIG_DOC_ID }, saveData) });
    }

    return { success: true, message: '聚英云配置已保存，Token 将在下次调用时自动获取' };
  } catch (err) {
    return { success: false, message: '保存配置失败: ' + err.message };
  }
}

async function actionAdminTestJyConfig(openid) {
  // 控制台测试调用无 openid，跳过管理员校验
  if (openid) {
    var denied = await requireAdmin(openid);
    if (denied) return denied;
  }

  try {
    var config = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();
    if (!config.data || !config.data.appKey) {
      return { success: false, message: '请先保存聚英云配置' };
    }

    var d = config.data;
    // 构建登录参数（AppSecretKey 校验"不能为空"但不验证内容，
    // 个人版未提供时用 appSecret 作为默认值）
    var effectiveSecretKey = d.appSecretKey || d.appSecret;
    var loginResult = await httpRequest(
      'https://oauthapi.iot02.com/api/v1/user/login-app', 'POST',
      { appKey: d.appKey, appSecret: d.appSecret, appSecretKey: effectiveSecretKey, clientType: 'svr' }
    );

    if (loginResult.success && loginResult.data && loginResult.data.success) {
      var accessToken = (loginResult.data.data && loginResult.data.data.accessToken) || (loginResult.data.data && loginResult.data.data.accesstoken);
      var refreshToken = (loginResult.data.data && loginResult.data.data.refreshToken) || '';
      await saveAdminTokens(accessToken, refreshToken);
      return {
        success: true,
        message: '聚英云连接测试成功，Token 已自动获取',
        data: { hasToken: true, accessTokenPreview: accessToken ? accessToken.substring(0, 8) + '...' : '' }
      };
    } else {
      return {
        success: false,
        message: '聚英云连接失败: ' + ((loginResult.data && loginResult.data.message) || loginResult.message || '未知错误'),
        code: 'JY_TEST_FAILED'
      };
    }
  } catch (err) {
    return { success: false, message: '测试失败: ' + err.message };
  }
}

/**
 * 诊断动作：列出聚英云上当前 appKey 下能看到的所有设备
 * 用于排查"小程序里加的设备在聚英云那边找不到"的问题
 * 通常设备需要先在聚英开放平台后台「设备管理」添加到该应用下
 *
 * 实现注意：微信云函数不允许跨函数 require，所以这里直接 HTTP 调用聚英云
 * （不引 juyingAdapter，adminApi 本身已有 axios）
 */
async function actionAdminListJyDevices(openid) {
  if (openid) {
    var denied = await requireAdmin(openid);
    if (denied) return denied;
  }
  try {
    var config = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();
    if (!config.data || !config.data.appKey) {
      return { success: false, message: '请先保存聚英云配置', code: 'JY_NOT_CONFIGURED' };
    }
    var d = config.data;
    if (!d.accessToken) {
      return { success: false, message: '尚无 accessToken，请先点"测试连接"', code: 'JY_NO_TOKEN' };
    }

    // 1) token 失效 → 自动重登一次
    // 注意设备读写接口在 openapi.iot02.com（非 oauthapi），否则返回 404 FAIL
    var fetchOnce = async function (token) {
      return await httpRequest(
        'https://openapi.iot02.com/api/v1/equip-read/all-equip-state',
        'GET', null, { 'Authorization': 'Bearer ' + token }
      );
    };
    var result = await fetchOnce(d.accessToken);
    if (result.statusCode === 401) {
      var loginRes = await httpRequest(
        'https://oauthapi.iot02.com/api/v1/user/login-app', 'POST',
        {
          appKey: d.appKey,
          appSecret: d.appSecret,
          appSecretKey: d.appSecretKey || d.appSecret,
          clientType: 'svr'
        }
      );
      if (!loginRes.success || !(loginRes.data && loginRes.data.success)) {
        return { success: false, message: 'Token 失效且重新登录失败: ' + (loginRes.data && loginRes.data.message), code: 'JY_AUTH_FAILED' };
      }
      var newToken = (loginRes.data.data && (loginRes.data.data.accesstoken || loginRes.data.data.accessToken)) || '';
      var newRefresh = (loginRes.data.data && loginRes.data.data.refreshToken) || '';
      await saveAdminTokens(newToken, newRefresh);
      result = await fetchOnce(newToken);
    }

    if (!result.success) {
      return { success: false, message: '拉取设备列表失败: ' + result.message, code: 'JY_FETCH_FAILED' };
    }
    var payload = result.data || {};
    if (payload.success === false) {
      return { success: false, message: '聚英云返回失败: ' + (payload.message || '未知'), code: 'JY_RETURNED_FAIL' };
    }
    var list = Array.isArray(payload.data) ? payload.data : [];

    // 2) 提取精简列表给前端
    var summary = list.map(function (dev) {
      return {
        unid: dev.unid,
        name: dev.name,
        doCount: Array.isArray(dev.do) ? dev.do.length : 0,
        aiCount: Array.isArray(dev.ai) ? dev.ai.length : 0,
        diCount: Array.isArray(dev.di) ? dev.di.length : 0,
        aoCount: Array.isArray(dev.ao) ? dev.ao.length : 0,
        firstDoValue: Array.isArray(dev.do) && dev.do.length > 0 ? dev.do[0].value : null
      };
    });
    return {
      success: true,
      data: {
        count: summary.length,
        devices: summary,
        hint: '如果列表里没有你小程序里加的 unid，说明该设备尚未在聚英开放平台「设备管理」里添加到当前应用（appKey）。需先去聚英云后台添加设备，或确认 unid 正确。'
      }
    };
  } catch (err) {
    return { success: false, message: '诊断失败: ' + err.message };
  }
}

// ========== 管理员列表管理 ==========

async function actionAdminGetAdminList(openid) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  var adminDoc = await getAdminConfigDoc();
  var adminOpenids = extractAdminOpenids(adminDoc);
  var superOpenids = extractSuperAdminOpenids(adminDoc);
  var adminUsers = [];

  for (var i = 0; i < adminOpenids.length; i++) {
    var adminOpenid = adminOpenids[i];
    var role = superOpenids.indexOf(adminOpenid) !== -1 ? 'super_admin' : 'admin';
    var userResult = await db.collection('users').where({ openid: adminOpenid }).get();
    if (userResult.data.length > 0) {
      var u = userResult.data[0];
      adminUsers.push({ openid: adminOpenid, nickname: u.nickname || '', phone: u.phone || '', role: role, isSelf: adminOpenid === openid });
    } else {
      adminUsers.push({ openid: adminOpenid, nickname: '(未注册)', phone: '', role: role, isSelf: adminOpenid === openid });
    }
  }

  return {
    success: true,
    data: {
      admins: adminUsers, currentOpenid: openid,
      currentRole: getRoleOf(adminDoc, openid),
      totalAdmins: adminOpenids.length, totalSuperAdmins: superOpenids.length
    }
  };
}

async function actionAdminAddAdmin(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  var targetOpenid = (params.openid || '').trim();
  var requestedRole = params.role === 'super_admin' ? 'super_admin' : 'admin';
  if (!targetOpenid) return { success: false, message: '请输入用户 openid' };

  var adminDoc = await getAdminConfigDoc();
  var myRole = getRoleOf(adminDoc, openid);
  if (requestedRole === 'super_admin' && myRole !== 'super_admin') {
    return { success: false, message: '只有超级管理员可以添加超级管理员', code: 'NO_PERMISSION' };
  }

  var existingAdmins = (adminDoc.admins || []).slice();
  var existingOpenids = existingAdmins.map(function(a) { return a.openid; });

  if (existingOpenids.indexOf(targetOpenid) !== -1) {
    if (myRole !== 'super_admin') {
      return { success: false, message: '该用户已是管理员，修改角色需超管权限' };
    }
    var idx = existingAdmins.findIndex(function(a) { return a.openid === targetOpenid; });
    if (idx >= 0) {
      existingAdmins[idx].role = requestedRole;
      existingAdmins[idx].updatedBy = openid;
      existingAdmins[idx].updatedAt = new Date();
    }
  } else {
    var nickname = '';
    try {
      var u = await db.collection('users').where({ openid: targetOpenid }).get();
      if (u.data && u.data.length > 0) nickname = u.data[0].nickname || '';
    } catch (e) {}
    existingAdmins.push({ openid: targetOpenid, role: requestedRole, nickname: nickname, addedBy: openid, addedAt: new Date() });
  }

  await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).update({
    data: { admins: existingAdmins, updatedAt: new Date() }
  });
  return { success: true, message: requestedRole === 'super_admin' ? '已添加为超级管理员' : '已添加为普通管理员', data: { admins: existingAdmins } };
}

async function actionAdminRemoveAdmin(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  var targetOpenid = (params.openid || '').trim();
  if (!targetOpenid) return { success: false, message: '缺少用户 openid' };
  if (targetOpenid === openid) return { success: false, message: '不能移除自己的管理员权限' };

  var adminDoc = await getAdminConfigDoc();
  var myRole = getRoleOf(adminDoc, openid);
  var targetRole = getRoleOf(adminDoc, targetOpenid);

  if (targetRole === 'super_admin' && myRole !== 'super_admin') {
    return { success: false, message: '只有超级管理员可以移除超级管理员', code: 'NO_PERMISSION' };
  }

  var existingAdmins = (adminDoc.admins || []).slice();
  var newAdmins = existingAdmins.filter(function(a) { return a.openid !== targetOpenid; });
  if (newAdmins.length === existingAdmins.length) return { success: false, message: '该用户不是管理员' };
  if (newAdmins.length === 0) return { success: false, message: '至少需要保留一个管理员' };

  var superRemaining = newAdmins.filter(function(a) { return a.role === 'super_admin'; });
  if (targetRole === 'super_admin' && superRemaining.length === 0) {
    return { success: false, message: '至少需要保留一个超级管理员' };
  }

  await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).update({
    data: { admins: newAdmins, updatedAt: new Date() }
  });
  return { success: true, message: '管理员已移除', data: { admins: newAdmins } };
}

// ========== 密码重置 ==========

async function actionAdminResetUserPassword(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  var targetOpenid = params.targetOpenid, newPassword = params.newPassword;
  if (!targetOpenid) return { success: false, message: '缺少目标用户 openid' };
  if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 32) {
    return { success: false, code: 'INVALID_PASSWORD', message: '密码长度需在 6-32 位之间' };
  }

  var adminDoc = await getAdminConfigDoc();
  var myRole = getRoleOf(adminDoc, openid);
  var targetRole = getRoleOf(adminDoc, targetOpenid);

  if (targetRole === 'super_admin' && myRole !== 'super_admin') {
    return { success: false, message: '只有超级管理员可以重置超级管理员的密码', code: 'NO_PERMISSION' };
  }
  // 普通管理员重置自己密码请用「修改密码」；但超级管理员允许自助重置（防止忘记密码后手机登录死锁）
  if (targetOpenid === openid && myRole !== 'super_admin') {
    return { success: false, message: '请使用"修改密码"功能修改自己的密码' };
  }

  var userRes = await db.collection('users').where({ openid: targetOpenid }).get();
  if (!userRes.data || userRes.data.length === 0) {
    return { success: false, code: 'USER_NOT_FOUND', message: '用户不存在' };
  }

  var salt = crypto.randomBytes(8).toString('hex');
  var hash = crypto.createHash('sha256').update(newPassword + ':' + salt).digest('hex');

  await db.collection('users').doc(userRes.data[0]._id).update({
    data: { passwordSalt: salt, passwordHash: hash, passwordResetAt: new Date(), passwordResetBy: openid }
  });
  return { success: true, message: '密码已重置' };
}

// ========== P1: API Key 管理 ==========

async function actionAdminGetApiKeys(openid) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  try {
    var result = await db.collection('api_keys').orderBy('createdAt', 'desc').limit(100).get();
    return {
      success: true,
      data: result.data.map(function(key) {
        return {
          _id: key._id,
          keyId: key.keyId,
          name: key.name || '',
          permissions: key.permissions || [],
          status: key.status || 'active',
          createdAt: key.createdAt,
          lastUsedAt: key.lastUsedAt || null,
          // 只返回 key 的前缀，完整 key 只在创建时显示一次
          keyPreview: key.keyPrefix ? key.keyPrefix + '****' : ''
        };
      })
    };
  } catch (err) {
    // 集合不存在时返回空
    return { success: true, data: [] };
  }
}

async function actionAdminCreateApiKey(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  var name = params.name || '';
  var permissions = params.permissions || ['device:read'];
  if (!name) return { success: false, message: '请输入 API Key 名称' };

  // 生成 API Key: ym_ + 32位随机hex
  var rawKey = 'ym_' + crypto.randomBytes(16).toString('hex');
  var keyId = crypto.randomBytes(4).toString('hex');
  var keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
  var keyPrefix = rawKey.substring(0, 10);

  try {
    await db.collection('api_keys').add({
      data: {
        keyId: keyId,
        name: name,
        keyHash: keyHash,
        keyPrefix: keyPrefix,
        permissions: permissions,
        status: 'active',
        createdBy: openid,
        createdAt: new Date(),
        lastUsedAt: null,
        usageCount: 0
      }
    });
    return {
      success: true,
      message: 'API Key 已创建，请妥善保管（仅显示一次）',
      data: { keyId: keyId, apiKey: rawKey, name: name, permissions: permissions }
    };
  } catch (err) {
    return { success: false, message: '创建 API Key 失败: ' + err.message };
  }
}

async function actionAdminRevokeApiKey(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  if (!params.keyId) return { success: false, message: '缺少 keyId' };

  try {
    await db.collection('api_keys').where({ keyId: params.keyId }).update({
      data: { status: 'revoked', revokedAt: new Date(), revokedBy: openid }
    });
    return { success: true, message: 'API Key 已吊销' };
  } catch (err) {
    return { success: false, message: '吊销失败: ' + err.message };
  }
}

// ========== P1: Webhook 管理 ==========

async function actionAdminGetWebhooks(openid) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  try {
    var result = await db.collection('webhooks').orderBy('createdAt', 'desc').limit(50).get();
    return { success: true, data: result.data };
  } catch (err) {
    return { success: true, data: [] };
  }
}

async function actionAdminSaveWebhook(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  var url = (params.url || '').trim();
  if (!url) return { success: false, message: '请输入 Webhook URL' };
  if (url.indexOf('https://') !== 0) return { success: false, message: 'Webhook URL 必须是 HTTPS' };

  var events = params.events || ['device.state_change'];
  var data = {
    url: url,
    name: params.name || '',
    events: events,
    status: 'active',
    updatedAt: new Date()
  };

  try {
    if (params._id) {
      await db.collection('webhooks').doc(params._id).update({ data: data });
    } else {
      data.createdBy = openid;
      data.createdAt = new Date();
      await db.collection('webhooks').add({ data: data });
    }
    return { success: true, message: 'Webhook 已保存' };
  } catch (err) {
    return { success: false, message: '保存失败: ' + err.message };
  }
}

async function actionAdminDeleteWebhook(openid, params) {
  var denied = await requireAdmin(openid);
  if (denied) return denied;

  if (!params._id) return { success: false, message: '缺少 _id' };
  await db.collection('webhooks').doc(params._id).remove();
  return { success: true, message: 'Webhook 已删除' };
}

// ========== 入口 ==========

exports.main = async (event, context) => {
  var wxContext = cloud.getWXContext();
  var openid = wxContext.OPENID;
  var action = event.action;
  var params = event.params || {};

  try {
    switch (action) {
      case 'getAdminStatus':
        return await actionGetAdminStatus(openid);
      case 'adminGetStats':
        return await actionAdminGetStats(openid);
      case 'adminListUsers':
        return await actionAdminListUsers(openid);
      case 'adminGetUserConfig':
        return await actionAdminGetUserConfig(openid, params);
      case 'adminSaveUserDevices':
        return await actionAdminSaveUserDevices(openid, params);
      case 'adminSaveUserRules':
        return await actionAdminSaveUserRules(openid, params);
      case 'adminSaveUserProfile':
        return await actionAdminSaveUserProfile(openid, params);
      case 'adminDeleteUser':
        return await actionAdminDeleteUser(openid, params);
      case 'adminToggleUserStatus':
        return await actionAdminToggleUserStatus(openid, params);
      case 'adminGetJyConfig':
        return await actionAdminGetJyConfig(openid);
      case 'adminSaveJyConfig':
        return await actionAdminSaveJyConfig(openid, params);
      case 'adminTestJyConfig':
        return await actionAdminTestJyConfig(openid);
      case 'adminListJyDevices':
        return await actionAdminListJyDevices(openid);
      case 'adminGetAdminList':
        return await actionAdminGetAdminList(openid);
      case 'adminAddAdmin':
        return await actionAdminAddAdmin(openid, params);
      case 'adminRemoveAdmin':
        return await actionAdminRemoveAdmin(openid, params);
      case 'adminResetUserPassword':
        return await actionAdminResetUserPassword(openid, params);
      // P1: API Key
      case 'adminGetApiKeys':
        return await actionAdminGetApiKeys(openid);
      case 'adminCreateApiKey':
        return await actionAdminCreateApiKey(openid, params);
      case 'adminRevokeApiKey':
        return await actionAdminRevokeApiKey(openid, params);
      // P1: Webhook
      case 'adminGetWebhooks':
        return await actionAdminGetWebhooks(openid);
      case 'adminSaveWebhook':
        return await actionAdminSaveWebhook(openid, params);
      case 'adminDeleteWebhook':
        return await actionAdminDeleteWebhook(openid, params);
      default:
        return { success: false, message: '未知操作类型: ' + action, code: 'UNKNOWN_ACTION' };
    }
  } catch (err) {
    console.error('[adminApi] Error action=' + action, err);
    return { success: false, message: '操作失败: ' + (err.message || '未知错误'), code: 'INTERNAL_ERROR' };
  }
};
