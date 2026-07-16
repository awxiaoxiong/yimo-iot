/**
 * userApi - 用户数据云函数
 *
 * 纯数据库操作，不涉及第三方平台 API 调用。
 * 通过 wxContext.OPENID 实现用户数据隔离。
 *
 * Action 列表：
 *   - getUserConfig:        获取完整用户配置（信息+设备+规则）
 *   - getUserInfo:          获取用户基本信息
 *   - getUserDevices:       获取用户设备列表
 *   - saveUserDevices:      保存用户设备列表
 *   - getUserRules:         获取用户规则列表
 *   - saveUserRules:        保存用户规则列表
 *   - getUserScenes:        获取用户场景列表
 *   - saveUserScenes:       保存用户场景列表
 *   - saveUserProfile:      保存用户资料（昵称、备注等）
 *   - checkUnidAvailable:   检查 UNID 是否可被当前用户绑定（跨用户隔离）
 */
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

// ========== 用户数据操作 ==========

// 获取用户基本信息
async function getUserInfo(openid) {
  try {
    var user = await db.collection('users').where({ openid: openid }).get();
    if (user.data.length === 0) {
      return {
        success: true,
        data: { openid: openid, devices: [], rules: [] }
      };
    }
    var u = user.data[0];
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
    console.error('[userApi] 获取用户信息失败:', err);
    return { success: false, message: '获取用户信息失败' };
  }
}

// 获取完整用户配置
async function getUserConfig(openid) {
  var userResult = await getUserInfo(openid);
  return {
    success: true,
    data: {
      openid: openid,
      userInfo: {
        nickname: (userResult.data && userResult.data.nickname) || '',
        phone: (userResult.data && userResult.data.phone) || '',
        remark: (userResult.data && userResult.data.remark) || '',
        location: (userResult.data && userResult.data.location) || '',
        avatar: (userResult.data && userResult.data.avatar) || ''
      },
      devices: (userResult.data && userResult.data.devices) || [],
      rules: (userResult.data && userResult.data.rules) || [],
      scenes: (userResult.data && userResult.data.scenes) || []
    }
  };
}

// 获取用户设备列表
async function getUserDevices(openid) {
  try {
    var user = await db.collection('users').where({ openid: openid }).get();
    return { success: true, data: (user.data[0] && user.data[0].devices) || [] };
  } catch (err) {
    console.error('[userApi] 获取设备列表失败:', err);
    return { success: false, message: '获取设备列表失败' };
  }
}

// 保存用户设备列表
async function saveUserDevices(openid, params) {
  var devices = params.devices || [];
  try {
    var user = await db.collection('users').where({ openid: openid }).get();
    if (user.data.length === 0) {
      await db.collection('users').add({
        data: {
          openid: openid,
          devices: devices,
          rules: [],
          createdAt: new Date(),
          updatedAt: new Date()
        }
      });
    } else {
      await db.collection('users').doc(user.data[0]._id).update({
        data: { devices: devices, updatedAt: new Date() }
      });
    }
    return { success: true, message: '设备配置已保存' };
  } catch (err) {
    console.error('[userApi] 保存设备列表失败:', err);
    return { success: false, message: '保存设备配置失败' };
  }
}

// 获取用户规则列表
async function getUserRules(openid) {
  try {
    var user = await db.collection('users').where({ openid: openid }).get();
    return { success: true, data: (user.data[0] && user.data[0].rules) || [] };
  } catch (err) {
    console.error('[userApi] 获取规则列表失败:', err);
    return { success: false, message: '获取规则列表失败' };
  }
}

// 保存用户规则列表
async function saveUserRules(openid, params) {
  var rules = params.rules || [];
  try {
    var user = await db.collection('users').where({ openid: openid }).get();
    if (user.data.length === 0) {
      await db.collection('users').add({
        data: {
          openid: openid,
          devices: [],
          rules: rules,
          createdAt: new Date(),
          updatedAt: new Date()
        }
      });
    } else {
      await db.collection('users').doc(user.data[0]._id).update({
        data: { rules: rules, updatedAt: new Date() }
      });
    }
    return { success: true, message: '规则配置已保存' };
  } catch (err) {
    console.error('[userApi] 保存规则列表失败:', err);
    return { success: false, message: '保存规则配置失败' };
  }
}

// 获取用户场景列表
async function getUserScenes(openid) {
  try {
    var user = await db.collection('users').where({ openid: openid }).get();
    return { success: true, data: (user.data[0] && user.data[0].scenes) || [] };
  } catch (err) {
    console.error('[userApi] 获取场景列表失败:', err);
    return { success: false, message: '获取场景列表失败' };
  }
}

// 保存用户场景列表
async function saveUserScenes(openid, params) {
  var scenes = params.scenes || [];
  try {
    var user = await db.collection('users').where({ openid: openid }).get();
    if (user.data.length === 0) {
      await db.collection('users').add({
        data: {
          openid: openid,
          devices: [],
          rules: [],
          scenes: scenes,
          createdAt: new Date(),
          updatedAt: new Date()
        }
      });
    } else {
      await db.collection('users').doc(user.data[0]._id).update({
        data: { scenes: scenes, updatedAt: new Date() }
      });
    }
    return { success: true, message: '场景配置已保存' };
  } catch (err) {
    console.error('[userApi] 保存场景列表失败:', err);
    return { success: false, message: '保存场景配置失败' };
  }
}

// 保存用户资料
async function saveUserProfile(openid, params) {
  var profile = params.profile || {};
  try {
    var user = await db.collection('users').where({ openid: openid }).get();
    var data = {
      nickname: profile.nickname || '',
      phone: profile.phone || '',
      remark: profile.remark || '',
      location: profile.location || '',
      updatedAt: new Date()
    };
    if (user.data.length === 0) {
      await db.collection('users').add({
        data: Object.assign({}, data, {
          openid: openid,
          devices: [],
          rules: [],
          createdAt: new Date()
        })
      });
    } else {
      await db.collection('users').doc(user.data[0]._id).update({ data: data });
    }
    return { success: true, message: '用户信息已保存' };
  } catch (err) {
    console.error('[userApi] 保存用户资料失败:', err);
    return { success: false, message: '保存用户信息失败' };
  }
}

// 检查 UNID 是否可被当前用户绑定（跨用户隔离）
// 同一个 UNID 只能被一个账号绑定，防止多用户控制同一台物理设备
async function checkUnidAvailable(openid, params) {
  var unid = (params.unid || '').trim();
  if (!unid) {
    return { success: false, message: '缺少参数 unid' };
  }

  try {
    // 优化：用数据库查询代替全量遍历
    // 通过点号语法查询 devices 数组中 unid 字段匹配的文档
    // 同时排除当前用户（允许给自己已有 UNID 添加更多通道）
    var result = await db.collection('users')
      .where({
        openid: _.neq(openid),
        'devices.unid': unid
      })
      .field({ nickname: true })
      .limit(1)
      .get();

    if (result.data && result.data.length > 0) {
      return {
        success: false,
        available: false,
        message: '该设备已被其他账号绑定',
        ownerNickname: result.data[0].nickname || ''
      };
    }

    return { success: true, available: true, message: '设备ID可用' };
  } catch (err) {
    console.error('[userApi] 检查UNID可用性失败:', err);
    return { success: false, message: '检查设备ID失败' };
  }
}

// ========== 入口 ==========

exports.main = async (event, context) => {
  var wxContext = cloud.getWXContext();
  var openid = wxContext.OPENID;
  var action = event.action;
  var params = event.params || {};

  try {
    switch (action) {
      case 'getUserConfig':
        return await getUserConfig(openid);
      case 'getUserInfo':
        return await getUserInfo(openid);
      case 'getUserDevices':
        return await getUserDevices(openid);
      case 'saveUserDevices':
        return await saveUserDevices(openid, params);
      case 'getUserRules':
        return await getUserRules(openid);
      case 'saveUserRules':
        return await saveUserRules(openid, params);
      case 'getUserScenes':
        return await getUserScenes(openid);
      case 'saveUserScenes':
        return await saveUserScenes(openid, params);
      case 'saveUserProfile':
        return await saveUserProfile(openid, params);
      case 'checkUnidAvailable':
        return await checkUnidAvailable(openid, params);
      default:
        return { success: false, message: '未知操作类型: ' + action, code: 'UNKNOWN_ACTION' };
    }
  } catch (err) {
    console.error('[userApi] Error action=' + action, err);
    return { success: false, message: '操作失败: ' + (err.message || '未知错误'), code: 'INTERNAL_ERROR' };
  }
};
