const app = getApp();
const { LocalStore } = require('../../utils/bridgeApi.js');

Page({
  data: {
    phone: '',
    password: '',
    error: '',
    isLoggingIn: false,
  },

  onLoad() {
    // 预填：如果当前已有用户信息且是管理员，自动填充手机号
    const currentUser = LocalStore.getCurrentUser();
    if (currentUser && currentUser.phone) {
      this.setData({ phone: currentUser.phone });
    }
  },

  onGoBack() {
    wx.navigateBack({ fail: () => wx.navigateTo({ url: '/pages/login/login' }) });
  },

  onPhoneInput(e) {
    const val = typeof e.detail === 'string' ? e.detail : (e.detail.value || '');
    this.setData({ phone: val, error: '' });
  },

  onPasswordInput(e) {
    const val = typeof e.detail === 'string' ? e.detail : (e.detail.value || '');
    this.setData({ password: val, error: '' });
  },

  onClearError() {
    this.setData({ error: '' });
  },

  onLogin() {
    var that = this;
    var phone = that.data.phone;
    var password = that.data.password;

    // 校验
    if (!phone) {
      that.setData({ error: '请输入管理员手机号' });
      return;
    }
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      that.setData({ error: '请输入正确的11位手机号' });
      return;
    }
    if (!password) {
      that.setData({ error: '请输入密码' });
      return;
    }
    if (password.length < 6) {
      that.setData({ error: '密码长度不能少于6位' });
      return;
    }

    that.setData({ isLoggingIn: true, error: '' });

    // 调用云函数验证
    wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'phoneLogin',
        phone: phone,
        password: password,
      }
    }).then(function(res) {
      that.setData({ isLoggingIn: false });
      if (res.result && res.result.success) {
        var user = res.result.userInfo;
        // 检查是否为管理员
        if (user.role === 'admin' || user.role === 'super_admin') {
          app.globalData.userInfo = user;
          LocalStore.saveCurrentUser(user);
          wx.showToast({ title: '验证成功', icon: 'success' });
          setTimeout(function() {
            wx.redirectTo({ url: '/pages/admin/admin' });
          }, 600);
        } else {
          that.setData({ error: '该账号无管理员权限，请联系超管授权' });
        }
      } else {
        that.setData({ error: (res.result && res.result.message) || '账号或密码错误' });
      }
    }).catch(function(err) {
      that.setData({ isLoggingIn: false });
      console.error('[AdminLogin] 验证失败', err);
      that.setData({ error: '网络异常，请检查连接后重试' });
    });
  },
});
