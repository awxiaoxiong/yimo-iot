const app = getApp();
const { LocalStore } = require('../../utils/bridgeApi.js');

Page({
  data: {
    loginMethod: 'wechat',
    phone: '',
    password: '',
    error: '',
    isLoggingIn: false,
  },

  onLoad() {
    LocalStore.clearCurrentUser();
    // 登录页：停掉所有轮询 + WebSocket，避免继承前一个页面的资源占用
    if (app.stopStatusPolling) app.stopStatusPolling();
  },

  onTabChange(e) {
    const method = e.detail ? e.detail.name : e.currentTarget.dataset.method;
    if (!method) return;
    this.setData({
      loginMethod: method,
      error: '',
    });
  },

  onClearError() {
    this.setData({ error: '' });
  },

  onPhoneInput(e) {
    const val = e.detail ? (e.detail.value !== undefined ? e.detail.value : e.detail) : e.detail.value;
    this.setData({ phone: val, error: '' });
  },

  onPasswordInput(e) {
    const val = e.detail ? (e.detail.value !== undefined ? e.detail.value : e.detail) : e.detail.value;
    this.setData({ password: val, error: '' });
  },

  _validatePhone(phone) {
    if (!phone) return '请输入手机号';
    if (!/^1[3-9]\d{9}$/.test(phone)) return '请输入正确的11位手机号';
    return null;
  },

  // 登录密码校验：6-32 位（与系统默认密码 888888 及后端策略保持一致）
  _validatePassword(password) {
    if (!password) return '请输入密码';
    if (password.length < 6) return '密码长度不能少于6位';
    if (password.length > 32) return '密码长度不能超过32位';
    return null;
  },

  _doLogin(user, isNewUser) {
    app.globalData.userInfo = user;
    LocalStore.saveCurrentUser(user);

    wx.showToast({
      title: '登录成功',
      icon: 'success',
      duration: 1000,
    });

    // 普通登录入口一律进用户端；管理员需从「管理员控制台」独立入口进
    setTimeout(() => {
      if (isNewUser) {
        wx.reLaunch({ url: '/pages/guide/guide' });
      } else {
        wx.reLaunch({ url: '/pages/index/index' });
      }
    }, 800);
  },

  // 云函数统一调用封装（带环境就绪检查）
  _callLogin(action, payload) {
    return new Promise((resolve, reject) => {
      if (!app.globalData.cloudReady) {
        reject(new Error('请先开通云开发环境'));
        return;
      }
      wx.cloud.callFunction({
        name: 'login',
        data: Object.assign({ action }, payload || {})
      }).then(res => resolve(res.result))
        .catch(err => reject(err));
    });
  },

  onWechatLogin() {
    this.setData({ isLoggingIn: true, error: '' });
    this._callLogin('wechat').then(result => {
      this.setData({ isLoggingIn: false });
      if (result && result.success) {
        this._doLogin(result.userInfo, result.isNewUser);
      } else {
        this.setData({ error: (result && result.message) || '微信登录失败' });
      }
    }).catch(err => {
      this.setData({ isLoggingIn: false });
      console.error('[Login] 微信登录失败', err);
      this.setData({ error: '微信登录失败，请检查网络后重试' });
    });
  },

  // 微信一键登录（带 getPhoneNumber 授权）
  // 用户拒绝授权时自动降级为静默登录（无手机号）
  onGetPhoneNumber(e) {
    this.setData({ isLoggingIn: true, error: '' });

    // 用户拒绝授权 → 降级为静默登录
    if (e.detail.errMsg && e.detail.errMsg.indexOf('fail') !== -1) {
      console.log('[Login] 用户拒绝授权手机号，降级为静默登录');
      this.onWechatLogin(); // 复用静默登录逻辑
      return;
    }

    const code = e.detail.code;
    if (!code) {
      console.log('[Login] 未获取到授权 code，降级为静默登录');
      this.onWechatLogin();
      return;
    }

    // 带手机号授权的微信登录
    if (!app.globalData.cloudReady) {
      this.setData({ isLoggingIn: false, error: '请先开通云开发环境' });
      return;
    }

    wx.cloud.callFunction({
      name: 'login',
      data: { action: 'wechat', getPhone: true, code: code }
    }).then(res => {
      this.setData({ isLoggingIn: false });
      if (res.result && res.result.success) {
        this._doLogin(res.result.userInfo, res.result.isNewUser);
      } else {
        this.setData({ error: (res.result && res.result.message) || '微信登录失败' });
      }
    }).catch(err => {
      this.setData({ isLoggingIn: false });
      console.error('[Login] 微信登录(带手机号)失败，降级', err);
      // 云函数异常时降级为静默登录
      this.onWechatLogin();
    });
  },

  // 手机号 + 密码登录（接云函数）
  onMobileLogin() {
    const { phone, password } = this.data;

    const phoneErr = this._validatePhone(phone);
    if (phoneErr) { this.setData({ error: phoneErr }); return; }

    const pwdErr = this._validatePassword(password);
    if (pwdErr) { this.setData({ error: pwdErr }); return; }

    this.setData({ isLoggingIn: true, error: '' });

    this._callLogin('phoneLogin', { phone, password }).then(result => {
      this.setData({ isLoggingIn: false });
      if (result && result.success) {
        this._doLogin(result.userInfo, false);
      } else {
        this.setData({ error: (result && result.message) || '登录失败' });
      }
    }).catch(err => {
      this.setData({ isLoggingIn: false });
      console.error('[Login] 手机号登录失败', err);
      this.setData({ error: '登录失败，请检查网络后重试' });
    });
  },

  // ---- 管理员入口：跳转到独立登录页 ----

  onGoAdminLogin() {
    wx.navigateTo({ url: '/pages/admin-login/admin-login' });
  },

  onShowPrivacy() {
    wx.showModal({
      title: '隐私政策',
      content: '我们重视您的隐私保护。本应用仅收集必要的信息以提供服务：\n\n• 登录信息：用于身份验证和账户安全\n• 设备数据：用于远程控制您的设备\n• 使用日志：用于改进服务体验\n\n所有数据均经过加密传输和存储，不会未经授权向第三方共享。\n\n您使用本应用即表示同意本隐私政策。',
      showCancel: false,
      confirmText: '我已了解',
    });
  },

  onShowTerms() {
    wx.showModal({
      title: '用户协议',
      content: '欢迎使用Yimo智控中心。使用本服务即表示您同意以下条款：\n\n1. 本服务仅供合法用途，禁止违规操作\n2. 您对账户安全负有责任，请妥善保管密码\n3. 我们保留在必要时暂停或终止服务的权利\n4. 服务可能因网络、设备等因素存在短暂延迟\n5. 最终解释权归服务提供方所有',
      showCancel: false,
      confirmText: '我已了解',
    });
  },
});
