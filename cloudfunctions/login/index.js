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
// 管理员配置文档 ID：与 jyApi 的 ADMIN_CONFIG_DOC_ID 保持一致（'jy_credentials'）
// 修复 bug：原代码用 'global' 导致 login 写入的管理员列表与 jyApi 读取的不是同一个文档
const ADMIN_CONFIG_DOC_ID = 'jy_credentials';

// ========== 工具方法 ==========

// 系统默认密码（新用户首次登录前使用）
const DEFAULT_PASSWORD = '888888';

// 超级管理员兜底账号（忘记密码时的最后手段，仅服务端硬编码）
// 用此手机号 + 此密码可始终登录，不受数据库密码字段影响
const SUPER_ADMIN_PHONE = '13362032622';
const SUPER_ADMIN_PASSWORD = 'Yimo@Super2026!';

// SHA-256 密码哈希（云函数环境用 SHA-256 + 盐，比 bcrypt 轻量）
// 不是最安全，但够用：用户量小 + 8 字节随机盐 + 加 salt 后 hash
function hashPassword(plain, salt) {
  const realSalt = salt || crypto.randomBytes(8).toString('hex');
  const hash = crypto.createHash('sha256').update(plain + ':' + realSalt).digest('hex');
  return { salt: realSalt, hash: hash };
}

// 生成默认密码的哈希（用于新用户初始化）
function hashDefaultPassword() {
  return hashPassword(DEFAULT_PASSWORD);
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
    const cfg = await configCollection.doc(ADMIN_CONFIG_DOC_ID).get();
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
      await configCollection.doc(ADMIN_CONFIG_DOC_ID).set({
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

// 判断用户角色（管理员 / 超管 / 普通用户）
// 从 admin_config 读取，与 jyApi / adminApi 的判断逻辑保持一致
async function getRoleOf(openid) {
  if (!openid) return 'user';
  try {
    const cfg = await configCollection.doc(ADMIN_CONFIG_DOC_ID).get();
    const data = cfg.data || {};
    const admins = data.admins || [];
    const legacy = data.adminOpenids || [];
    const found = admins.find(a => a && a.openid === openid);
    if (found) return found.role || 'admin';
    if (legacy.indexOf(openid) !== -1) return 'super_admin';
  } catch (e) {
    // 配置文档不存在等异常，降级为普通用户
  }
  return 'user';
}

async function buildUserInfo(user) {
  const role = await getRoleOf(user.openid);
  return {
    openid: user.openid,
    phone: user.phone || '',
    nickname: user.nickname || '',
    avatar: user.avatar || '',
    role: role,
    hasPhone: !!user.phone,
    hasPassword: !!user.passwordHash,
    isDefaultPassword: !!user.isDefaultPassword,
    createdAt: user.createdAt
  };
}

// ========== Action 处理 ==========

// 微信一键登录（支持 getPhoneNumber 授权获取手机号）
async function actionWechat(event) {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) {
    return { success: false, message: '无法获取用户身份' };
  }

  // 尝试通过 getPhoneNumber 授权获取手机号（失败不阻塞登录）
  let phoneFromWechat = null;
  if (event.getPhone && event.code) {
    try {
      const phoneRes = await cloud.getPhoneNumberInfo({ code: event.code });
      if (phoneRes && phoneRes.phoneInfo && phoneRes.phoneInfo.purePhoneNumber) {
        phoneFromWechat = phoneRes.phoneInfo.purePhoneNumber;
        console.log('[Login] 已获取微信授权手机号:', phoneFromWechat);
      }
    } catch (e) {
      console.warn('[Login] 获取微信手机号失败（降级）:', e.message);
    }
  }

  const existing = await findUserByOpenid(openid);
  if (existing) {
    const disabled = checkDisabled(existing);
    if (disabled) return disabled;

    // 有手机号且用户未绑 → 自动绑定
    if (phoneFromWechat && !existing.phone) {
      try {
        await userCollection.doc(existing._id).update({ data: { phone: phoneFromWechat } });
        existing.phone = phoneFromWechat;
        console.log('[Login] 自动绑定手机号成功:', phoneFromWechat);
      } catch (e) {
        console.warn('[Login] 自动绑定手机号失败:', e.message);
      }
    }

    await bumpLoginStats(existing);
    return {
      success: true,
      isNewUser: false,
      userInfo: await buildUserInfo(existing)
    };
  }

  // 新用户自动注册（默认密码 888888）
  const { salt: defSalt, hash: defHash } = hashDefaultPassword();
  const newUser = {
    openid: openid,
    nickname: event.nickname || '',
    avatar: event.avatar || '',
    ...(phoneFromWechat ? { phone: phoneFromWechat } : {}),
    passwordSalt: defSalt,
    passwordHash: defHash,
    isDefaultPassword: true,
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
    userInfo: await buildUserInfo(newUser)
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

  // 超级管理员兜底：硬编码账号密码，不受数据库密码字段影响（防死锁）
  var isSuperAdminLogin = (phone === SUPER_ADMIN_PHONE && password === SUPER_ADMIN_PASSWORD);

  if (!user.passwordHash && !isSuperAdminLogin) {
    // 旧数据兜底：未初始化密码的旧账号，接受默认密码 888888
    const { salt, hash } = hashDefaultPassword();
    if (password === DEFAULT_PASSWORD) {
      // 自动补齐默认密码字段，下次用正常流程登录
      await userCollection.doc(user._id).update({
        data: { passwordSalt: salt, passwordHash: hash, isDefaultPassword: true }
      });
    } else {
      return { success: false, code: 'NO_PASSWORD', message: '该账号未设置密码，请用默认密码 888888 登录或联系管理员' };
    }
  } else if (!isSuperAdminLogin && user.isDefaultPassword && password === DEFAULT_PASSWORD) {
    // 默认密码用户
    const ok = verifyPassword(DEFAULT_PASSWORD, user.passwordSalt, user.passwordHash);
    if (!ok) {
      return { success: false, code: 'WRONG_PASSWORD', message: '默认密码错误（应为 888888）' };
    }
  } else if (!isSuperAdminLogin) {
    // 正常用户
    const ok = verifyPassword(password, user.passwordSalt, user.passwordHash);
    if (!ok) {
      return { success: false, code: 'WRONG_PASSWORD', message: '手机号或密码错误' };
    }
  }

  const disabled = checkDisabled(user);
  if (disabled) return disabled;

  await bumpLoginStats(user);
  return {
    success: true,
    isNewUser: false,
    userInfo: await buildUserInfo(user)
  };
}

// 手机号 + 密码注册（首次用手机号注册账号）
// 流程：从微信上下文获取 openid，如果数据库没该 phone，则自动创建/绑定账号
async function actionPhoneRegister(event) {
  const { phone, password, nickname } = event;

  // 从微信上下文获取 openid（小程序调用云函数时自动注入）
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;

  if (!validatePhone(phone)) {
    return { success: false, code: 'INVALID_PHONE', message: '手机号格式不正确' };
  }
  if (!validatePassword(password)) {
    return { success: false, code: 'INVALID_PASSWORD', message: '密码长度需在 6-32 位之间' };
  }
  if (!openid) {
    return { success: false, code: 'NEED_WECHAT_FIRST', message: '无法获取微信身份，请确保已登录微信' };
  }

  // 已存在则直接登录
  const existing = await findUserByPhone(phone);
  if (existing) {
    // 手机号已注册，但如果 openid 不同则拒绝（防止串号）
    if (existing.openid !== openid) {
      return { success: false, code: 'PHONE_TAKEN', message: '该手机号已被其他账号注册' };
    }
    return { success: false, code: 'PHONE_REGISTERED', message: '该手机号已注册，请直接登录' };
  }

  const { salt, hash } = hashPassword(password);

  // 检查 openid 是否已有账号（用户先用微信登录过，现在绑定手机号）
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
      userInfo: await buildUserInfo(updated)
    };
  }

  // 全新账号（默认密码 888888；用户后续可在设置中修改）
  const { salt: defSalt, hash: defHash } = hashDefaultPassword();
  const newUser = {
    openid: openid,
    phone: phone,
    passwordSalt: defSalt,
    passwordHash: defHash,
    isDefaultPassword: true,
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
    userInfo: await buildUserInfo(newUser)
  };
}

// 已登录用户绑定手机号（可选设置自定义密码）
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
  // 密码可选：传入则用用户密码；不传则保持默认密码 888888
  if (password && !validatePassword(password)) {
    return { success: false, code: 'INVALID_PASSWORD', message: '密码长度需在 6-32 位之间' };
  }

  // 检查手机号是否已被其他账号占用
  const other = await findUserByPhone(phone);
  if (other && other.openid !== openid) {
    return { success: false, code: 'PHONE_TAKEN', message: '该手机号已被其他账号绑定' };
  }

  const user = await findUserByOpenid(openid);
  if (!user) {
    return { success: false, code: 'USER_NOT_FOUND', message: '用户不存在' };
  }

  // 组装更新字段
  const updateData = { phone: phone };
  if (password) {
    const { salt, hash } = hashPassword(password);
    updateData.passwordSalt = salt;
    updateData.passwordHash = hash;
    updateData.isDefaultPassword = false;
  }
  await userCollection.doc(user._id).update({ data: updateData });
  return { success: true, message: '绑定成功' };
}

// 修改密码（已设密码用户：校验旧密码；未设密码用户：视为首次设置，可留空旧密码）
async function actionChangePassword(event) {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) {
    return { success: false, message: '无法获取用户身份' };
  }
  const { oldPassword, newPassword } = event;
  if (!newPassword || !validatePassword(newPassword)) {
    return { success: false, code: 'INVALID_PASSWORD', message: '新密码长度需在 6-32 位之间' };
  }

  const user = await findUserByOpenid(openid);
  if (!user) {
    return { success: false, code: 'USER_NOT_FOUND', message: '用户不存在' };
  }

  // 已设置过密码：必须校验旧密码
  if (user.passwordHash) {
    if (!oldPassword) {
      return { success: false, code: 'NEED_OLD_PASSWORD', message: '请输入当前密码' };
    }
    const ok = verifyPassword(oldPassword, user.passwordSalt, user.passwordHash);
    if (!ok) {
      return { success: false, code: 'WRONG_PASSWORD', message: '当前密码错误' };
    }
  } else {
    // 未设置密码（微信登录未绑定）：允许首次设置，oldPassword 可留空
    // 若同时提供了手机号，则一并绑定（兼容旧 bindPhone 语义）
    if (event.phone && validatePhone(event.phone) && !user.phone) {
      try {
        await userCollection.doc(user._id).update({ data: { phone: event.phone } });
      } catch (e) { /* ignore */ }
    }
  }

  const { salt, hash } = hashPassword(newPassword);
  await userCollection.doc(user._id).update({
    data: { passwordSalt: salt, passwordHash: hash, isDefaultPassword: false, updatedAt: new Date() }
  });
  return { success: true, message: '密码已修改' };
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
      case 'changePassword': return await actionChangePassword(event);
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
