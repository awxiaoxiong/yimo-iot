// 云函数入口文件 - 用户登录/注册
// 支持两种登录方式：
//   1. action=wechat（默认）：微信静默登录，首次自动注册
//   2. action=phone：手机号 + 密码登录
//   3. action=bindPhone：已登录用户绑定手机号
//   4. action=registerPhone：手机号 + 密码注册（首次用手机号注册账号）
const cloud = require('wx-server-sdk');
const crypto = require('crypto');

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
});

const db = cloud.database();
const userCollection = db.collection('users');
const configCollection = db.collection('admin_config');

// ========== 工具方法 ==========

// SHA-256 密码哈希（云函数环境用 SHA-256 + 盐，比 bcrypt 轻量）
// 不是最安全，但够用：用户量小 + 8 字节随机盐 + 加 salt 后 hash
function hashPassword(plain, salt) {
  const realSalt = salt || crypto.randomBytes(8).toString('hex');
  const hash = crypto.createHash('sha256').update(plain + ':' + realSalt).digest('hex');
  return { salt: realSalt, hash: hash };
}

function verifyPassword(plain, salt, expectedHash) {
  if (!salt || !expectedHash) return false;
  const { hash } = hashPassword(plain, salt);
  return hash === expectedHash;
}

function validatePhone(phone) {
  return /^1[3-9]\d{9}$/.test(phone);
}

function validatePassword(pwd) {
  return typeof pwd === 'string' && pwd.length >= 6 && pwd.length <= 32;
}

// 通用：根据 phone 找用户
async function findUserByPhone(phone) {
  const res = await userCollection.where({ phone: phone }).limit(1).get();
  return res.data && res.data[0] || null;
}

// 通用：根据 openid 找用户
async function findUserByOpenid(openid) {
  const res = await userCollection.where({ openid: openid }).limit(1).get();
  return res.data && res.data[0] || null;
}

// 检查用户是否被禁用
function checkDisabled(user) {
  if (user && user.status === 'disabled') {
    return {
      success: false,
      code: 'USER_DISABLED',
      message: '账号已被禁用，请联系管理员'
    };
  }
  return null;
}

// 检查/初始化首位超管
async function bootstrapFirstAdminIfNeeded(openid, nickname) {
  let isFirstUser = false;
  let bootstrapAdmin = false;
  try {
    const cfg = await configCollection.doc('global').get();
    const adminList = (cfg.data && cfg.data.admins) || [];
    if (adminList.length === 0) {
      bootstrapAdmin = true;
      isFirstUser = true;
    }
  } catch (e) {
    // 文档不存在，视为空配置
    bootstrapAdmin = true;
    isFirstUser = true;
  }
  if (bootstrapAdmin) {
    try {
      await configCollection.doc('global').set({
        data: {
          admins: [{
            openid: openid,
            role: 'super_admin',
            nickname: nickname || '',
            addedBy: 'system',
            addedAt: new Date()
          }],
          updatedAt: new Date()
        }
      });
      console.log('[Login] 已自动将首个登录用户设为超级管理员:', openid);
    } catch (e) {
      console.error('[Login] 初始化超级管理员失败:', e);
    }
  }
  return isFirstUser;
}

// 写入登录统计
async function bumpLoginStats(user) {
  try {
    await userCollection.doc(user._id).update({
      data: {
        lastLoginAt: new Date(),
        loginCount: (user.loginCount || 0) + 1
      }
    });
  } catch (e) {
    console.warn('[Login] 更新登录统计失败:', e);
  }
}

function buildUserInfo(user) {
  return {
    openid: user.openid,
    phone: user.phone || '',
    nickname: user.nickname || '',
    avatar: user.avatar || '',
    hasPhone: !!user.phone,
    hasPassword: !!user.passwordHash,
    createdAt: user.createdAt
  };
}

// ========== Action 处理 ==========

// 微信一键登录
async function actionWechat(event) {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) {
    return { success: false, message: '无法获取用户身份' };
  }

  const existing = await findUserByOpenid(openid);
  if (existing) {
    const disabled = checkDisabled(existing);
    if (disabled) return disabled;
    await bumpLoginStats(existing);
    return {
      success: true,
      isNewUser: false,
      userInfo: buildUserInfo(existing)
    };
  }

  // 新用户自动注册
  const newUser = {
    openid: openid,
    nickname: event.nickname || '',
    avatar: event.avatar || '',
    devices: [],
    rules: [],
    createdAt: new Date(),
    lastLoginAt: new Date(),
    loginCount: 1
  };
  await userCollection.add({ data: newUser });

  const isFirstUser = await bootstrapFirstAdminIfNeeded(openid, newUser.nickname);

  return {
    success: true,
    isNewUser: true,
    isFirstUser: isFirstUser,
    userInfo: buildUserInfo(newUser)
  };
}

// 手机号 + 密码登录
async function actionPhoneLogin(event) {
  const { phone, password } = event;
  if (!validatePhone(phone)) {
    return { success: false, code: 'INVALID_PHONE', message: '手机号格式不正确' };
  }
  if (!validatePassword(password)) {
    return { success: false, code: 'INVALID_PASSWORD', message: '密码长度需在 6-32 位之间' };
  }

  const user = await findUserByPhone(phone);
  if (!user) {
    return { success: false, code: 'USER_NOT_FOUND', message: '该手机号未注册' };
  }
  if (!user.passwordHash) {
    return { success: false, code: 'NO_PASSWORD', message: '该账号未设置密码，请用微信登录后绑定手机号' };
  }

  const ok = verifyPassword(password, user.passwordSalt, user.passwordHash);
  if (!ok) {
    return { success: false, code: 'WRONG_PASSWORD', message: '手机号或密码错误' };
  }

  const disabled = checkDisabled(user);
  if (disabled) return disabled;

  await bumpLoginStats(user);
  return {
    success: true,
    isNewUser: false,
    userInfo: buildUserInfo(user)
  };
}

// 手机号 + 密码注册（首次用手机号注册账号）
// 流程：调用云函数时如果数据库没该 phone，则自动创建账号
// 同时需要用户提供 wxContext.OPENID（已登录微信但未绑定手机号时常见）
// 或留空（纯手机号注册，需要后续绑定微信）
async function actionPhoneRegister(event) {
  const { phone, password, nickname, openid } = event;
  if (!validatePhone(phone)) {
    return { success: false, code: 'INVALID_PHONE', message: '手机号格式不正确' };
  }
  if (!validatePassword(password)) {
    return { success: false, code: 'INVALID_PASSWORD', message: '密码长度需在 6-32 位之间' };
  }

  // 已存在则直接登录
  const existing = await findUserByPhone(phone);
  if (existing) {
    return { success: false, code: 'PHONE_REGISTERED', message: '该手机号已注册，请直接登录' };
  }

  const { salt, hash } = hashPassword(password);

  // 如果没传 openid，则用纯手机号账号（后续可以用 bindPhone 流程绑定微信）
  // 实际项目里：要求必须先微信登录拿到 openid，再调 registerPhone 把 phone 绑到现有 openid 上
  // 所以这里强制要求有 openid（更安全）
  if (!openid) {
    return { success: false, code: 'NEED_WECHAT_FIRST', message: '请先完成微信登录' };
  }

  // 检查 openid 是否已有账号
  const wxUser = await findUserByOpenid(openid);
  if (wxUser) {
    // 现有微信账号，绑定手机号 + 设置密码
    await userCollection.doc(wxUser._id).update({
      data: {
        phone: phone,
        passwordSalt: salt,
        passwordHash: hash,
        nickname: nickname || wxUser.nickname
      }
    });
    const updated = Object.assign({}, wxUser, { phone, nickname: nickname || wxUser.nickname });
    return {
      success: true,
      isNewUser: false,
      userInfo: buildUserInfo(updated)
    };
  }

  // 全新账号
  const newUser = {
    openid: openid,
    phone: phone,
    passwordSalt: salt,
    passwordHash: hash,
    nickname: nickname || ('用户' + phone.slice(-4)),
    avatar: '',
    devices: [],
    rules: [],
    createdAt: new Date(),
    lastLoginAt: new Date(),
    loginCount: 1
  };
  await userCollection.add({ data: newUser });
  const isFirstUser = await bootstrapFirstAdminIfNeeded(openid, newUser.nickname);

  return {
    success: true,
    isNewUser: true,
    isFirstUser: isFirstUser,
    userInfo: buildUserInfo(newUser)
  };
}

// 已登录用户绑定手机号（设置密码）
async function actionBindPhone(event) {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) {
    return { success: false, message: '无法获取用户身份' };
  }
  const { phone, password } = event;
  if (!validatePhone(phone)) {
    return { success: false, code: 'INVALID_PHONE', message: '手机号格式不正确' };
  }
  if (!validatePassword(password)) {
    return { success: false, code: 'INVALID_PASSWORD', message: '密码长度需在 6-32 位之间' };
  }

  // 检查手机号是否已被其他账号占用
  const other = await findUserByPhone(phone);
  if (other && other.openid !== openid) {
    return { success: false, code: 'PHONE_TAKEN', message: '该手机号已被其他账号绑定' };
  }

  const { salt, hash } = hashPassword(password);
  const user = await findUserByOpenid(openid);
  if (!user) {
    return { success: false, code: 'USER_NOT_FOUND', message: '用户不存在' };
  }
  await userCollection.doc(user._id).update({
    data: {
      phone: phone,
      passwordSalt: salt,
      passwordHash: hash
    }
  });
  return { success: true, message: '绑定成功' };
}

// 入口分发
exports.main = async (event, context) => {
  const action = event.action || 'wechat';
  try {
    switch (action) {
      case 'wechat': return await actionWechat(event);
      case 'phoneLogin': return await actionPhoneLogin(event);
      case 'phoneRegister': return await actionPhoneRegister(event);
      case 'bindPhone': return await actionBindPhone(event);
      default:
        return { success: false, message: '未知 action: ' + action };
    }
  } catch (err) {
    console.error('[Login] Error action=' + action, err);
    return {
      success: false,
      message: '登录失败',
      error: err.message
    };
  }
};
