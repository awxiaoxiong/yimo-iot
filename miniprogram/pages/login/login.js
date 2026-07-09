const app = getApp();

Page({
  data: {
    appName: 'Yimo智控',
    loading: false,
    agreed: false,
    activeTab: 'wechat', // 'wechat' | 'phone'
    phone: '',
    password: '',
    showPassword: false
  },

  onLoad() {
    if (app.globalData.userInfo || app.globalData.isDemoMode) {
      wx.switchTab({ url: '/pages/index/index' });
    }
  },

  // 切换登录方式 Tab
  onTabChange(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.activeTab) return;
    this.setData({
      activeTab: tab,
      phone: '',
      password: '',
      showPassword: false
    });
  },

  // 微信一键登录
  onWechatLogin() {
    if (!this.data.agreed) {
      wx.showToast({ title: '请先同意用户协议和隐私政策', icon: 'none' });
      return;
    }
    this.setData({ loading: true });

    this._callLogin({
      action: 'wechat'
    }).then(res => {
      this.setData({ loading: false });
      if (res.success) {
        this._onLoginSuccess(res);
      } else {
        wx.showToast({ title: res.message || '登录失败', icon: 'none' });
      }
    }).catch(err => {
      this.setData({ loading: false });
      console.error('[Login] 云函数调用失败', err);
      wx.showToast({ title: '登录失败，请重试', icon: 'none' });
    });
  },

  onPhoneInput(e) {
    this.setData({ phone: e.detail.value });
  },

  onPasswordInput(e) {
    this.setData({ password: e.detail.value });
  },

  onTogglePassword() {
    this.setData({ showPassword: !this.data.showPassword });
  },

  // 手机号 + 密码登录
  onPhoneLogin() {
    if (!this.data.agreed) {
      wx.showToast({ title: '请先同意用户协议和隐私政策', icon: 'none' });
      return;
    }
    const phone = (this.data.phone || '').trim();
    const password = this.data.password || '';
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      wx.showToast({ title: '请输入正确的手机号', icon: 'none' });
      return;
    }
    if (password.length < 6) {
      wx.showToast({ title: '密码至少 6 位', icon: 'none' });
      return;
    }

    this.setData({ loading: true });

    this._callLogin({
      action: 'phoneLogin',
      phone: phone,
      password: password
    }).then(res => {
      this.setData({ loading: false });
      if (res.success) {
        this._onLoginSuccess(res);
      } else if (res.code === 'USER_NOT_FOUND') {
        // 该手机号没注册过，弹窗问用户要不要用这个手机号注册
        this._confirmPhoneRegister(phone, password);
      } else {
        wx.showToast({ title: res.message || '登录失败', icon: 'none' });
      }
    }).catch(err => {
      this.setData({ loading: false });
      console.error('[Login] 手机号登录失败', err);
      wx.showToast({ title: '登录失败，请重试', icon: 'none' });
    });
  },

  // 手机号未注册时的"是否注册"二次确认
  _confirmPhoneRegister(phone, password) {
    wx.showModal({
      title: '该手机号未注册',
      content: '是否使用该手机号注册新账号？注册后可以用手机号+密码登录。',
      confirmText: '注册并登录',
      cancelText: '取消',
      success: (modalRes) => {
        if (modalRes.confirm) {
          this._doPhoneRegister(phone, password);
        }
      }
    });
  },

  _doPhoneRegister(phone, password) {
    this.setData({ loading: true });
    this._callLogin({
      action: 'phoneRegister',
      phone: phone,
      password: password,
      // phoneRegister action 内部处理：优先复用当前 openid；没有 openid 时（极少见）就当成纯手机号账号
      // 此处用云函数 context 自动注入的 openid
    }).then(res => {
      this.setData({ loading: false });
      if (res.success) {
        wx.showToast({ title: '注册成功', icon: 'success' });
        this._onLoginSuccess(res);
      } else {
        wx.showToast({ title: res.message || '注册失败', icon: 'none' });
      }
    }).catch(err => {
      this.setData({ loading: false });
      console.error('[Login] 注册失败', err);
      wx.showToast({ title: '注册失败，请重试', icon: 'none' });
    });
  },

  // 走 login 云函数（云端），或演示模式走 mock
  _callLogin(data) {
    // 演示模式：直接走 mock 流程（保证开发时不依赖云）
    if (app.globalData.isDemoMode) {
      return this._mockLogin(data);
    }
    return new Promise((resolve, reject) => {
      wx.cloud.callFunction({
        name: 'login',
        data: data
      }).then(res => resolve(res.result)).catch(reject);
    });
  },

  // 演示模式下的 mock 登录
  _mockLogin(data) {
    return new Promise((resolve) => {
      setTimeout(() => {
        if (data.action === 'wechat') {
          app.globalData.userInfo = {
            openid: 'mock_user_001',
            phone: '',
            nickname: '张三（超管）',
            avatar: '',
            hasPhone: false,
            hasPassword: false
          };
          resolve({ success: true, isNewUser: false, userInfo: app.globalData.userInfo });
        } else if (data.action === 'phoneLogin') {
          // mock 模式只允许 13800000001 / 密码 123456
          if (data.phone === '13800000001' && data.password === '123456') {
            app.globalData.userInfo = {
              openid: 'mock_user_001',
              phone: data.phone,
              nickname: '张三（超管）',
              avatar: '',
              hasPhone: true,
              hasPassword: true
            };
            resolve({ success: true, isNewUser: false, userInfo: app.globalData.userInfo });
          } else if (data.phone === '13800000002' && data.password === '123456') {
            app.globalData.userInfo = {
              openid: 'mock_user_002',
              phone: data.phone,
              nickname: '李四',
              avatar: '',
              hasPhone: true,
              hasPassword: true
            };
            resolve({ success: true, isNewUser: false, userInfo: app.globalData.userInfo });
          } else if (data.phone === '13800000003' && data.password === '123456') {
            app.globalData.userInfo = {
              openid: 'mock_user_003',
              phone: data.phone,
              nickname: '王五',
              avatar: '',
              hasPhone: true,
              hasPassword: true
            };
            resolve({ success: true, isNewUser: false, userInfo: app.globalData.userInfo });
          } else {
            // 手机号没注册过
            resolve({ success: false, code: 'USER_NOT_FOUND', message: '该手机号未注册' });
          }
        } else if (data.action === 'phoneRegister') {
          // mock 注册：直接绑到 mock_user_001
          app.globalData.userInfo = {
            openid: 'mock_user_001',
            phone: data.phone,
            nickname: '张三（超管）',
            avatar: '',
            hasPhone: true,
            hasPassword: true
          };
          resolve({ success: true, isNewUser: false, userInfo: app.globalData.userInfo });
        } else {
          resolve({ success: false, message: '未知 action: ' + data.action });
        }
      }, 300);
    });
  },

  // 登录成功后的统一处理
  _onLoginSuccess(res) {
    const userInfo = res.userInfo;
    app.globalData.userInfo = userInfo;
    app.globalData.isNewUser = res.isNewUser;

    // 同步设备/规则配置
    app.fetchUserConfig().then(configRes => {
      if (configRes.success && configRes.data) {
        if (configRes.data.devices) {
          app.globalData.devices = configRes.data.devices;
        }
        if (configRes.data.rules) {
          app.globalData.rules = configRes.data.rules;
        }
        app.saveLocalConfig();
      }
    }).catch(() => {});

    wx.showToast({ title: '登录成功', icon: 'success' });
    setTimeout(() => {
      if (res.isNewUser) {
        wx.navigateTo({ url: '/pages/guide/guide' });
      } else {
        wx.switchTab({ url: '/pages/index/index' });
      }
    }, 800);
  },

  onAgreementChange() {
    this.setData({ agreed: !this.data.agreed });
  },

  onAgreementTap() {
    wx.showModal({
      title: '用户协议',
      content: '本小程序用于智能设备配置、状态查看和远程控制。使用前请确认你有权管理相关设备。',
      showCancel: false
    });
  },

  onPrivacyTap() {
    wx.showModal({
      title: '隐私政策',
      content: '本小程序会使用微信云开发获取用户 openid 和手机号信息（仅在你主动登录时），并保存你的设备配置和规则配置，用于提供设备管理服务。',
      showCancel: false
    });
  }
});
