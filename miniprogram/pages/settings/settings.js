const app = getApp();
const { LocalStore } = require('../../utils/bridgeApi.js');

Page({
  data: {
    userInfo: null,
    isAdmin: false,

    pushOffline: true,
    pushRules: true,
    pushWechat: false,

    showShareModal: false,

    /* 编辑资料 */
    showEditProfile: false,
    editName: '',

    /* 修改密码 */
    showChangePwd: false,
    oldPwd: '',
    newPwd: '',
    confirmPwd: '',
    isChangingPwd: false,

    toastMsg: '',
    _toastTimer: null,
  },

  onLoad() {
    this._loadAllData();
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 });
    }
    this._loadAllData();
  },

  _loadAllData() {
    const settings = LocalStore.getSettings();
    // 优先使用真实登录用户（来自云端），LocalStore 仅作兜底
    const realUser = app.globalData.userInfo;
    const currentUser = realUser || LocalStore.getCurrentUser();
    const isAdmin = currentUser && (currentUser.role === 'admin' || currentUser.role === 'super_admin');

    const notificationConfig = settings.notificationConfig || {};

    const displayUser = {
      name: currentUser.nickname || currentUser.name || currentUser.phone || '未登录',
      phone: currentUser.phone || '',
      avatar: ((currentUser.nickname || currentUser.name || 'JY').slice(0, 1)).toUpperCase(),
      role: currentUser.role || 'user',
      hasPassword: !!currentUser.hasPassword,
    };

    this.setData({
      userInfo: displayUser,
      isAdmin: isAdmin,
      pushOffline: notificationConfig.pushOffline !== false,
      pushRules: notificationConfig.pushRules !== false,
      pushWechat: notificationConfig.pushWechat || false,
    });
  },

  _showToast(msg) {
    if (this.data._toastTimer) {
      clearTimeout(this.data._toastTimer);
    }
    this.setData({ toastMsg: msg });
    const timer = setTimeout(() => {
      this.setData({ toastMsg: '' });
    }, 2500);
    this.setData({ _toastTimer: timer });
  },

  _updateSettings(patch) {
    const settings = LocalStore.getSettings();
    const updated = Object.assign({}, settings, patch);
    LocalStore.saveSettings(updated);
  },

  onTogglePushOffline(e) {
    const newValue = e.detail && typeof e.detail.value === 'boolean'
      ? e.detail.value
      : !this.data.pushOffline;
    this.setData({ pushOffline: newValue });
    this._saveNotificationConfig({ pushOffline: newValue });
  },

  onTogglePushRules(e) {
    const newValue = e.detail && typeof e.detail.value === 'boolean'
      ? e.detail.value
      : !this.data.pushRules;
    this.setData({ pushRules: newValue });
    this._saveNotificationConfig({ pushRules: newValue });
  },

  onTogglePushWechat(e) {
    const newValue = e.detail && typeof e.detail.value === 'boolean'
      ? e.detail.value
      : !this.data.pushWechat;
    this.setData({ pushWechat: newValue });
    this._saveNotificationConfig({ pushWechat: newValue });
  },

  _saveNotificationConfig(patch) {
    const settings = LocalStore.getSettings();
    const current = settings.notificationConfig || {};
    const updated = Object.assign({}, current, patch);
    this._updateSettings({ notificationConfig: updated });
  },

  /* ===== 微信原生分享（真实可用）===== */
  onShareAppMessage() {
    const user = this.data.userInfo || {};
    console.log('[Settings] 触发分享');
    return {
      title: (user.name || '我') + ' 邀请你一起控制智能设备',
      path: '/pages/index/index'
    };
  },

  /* ===== 编辑资料 ===== */
  onOpenEditProfile() {
    this.setData({
      showEditProfile: true,
      editName: (this.data.userInfo && this.data.userInfo.name) || ''
    });
  },

  onCloseEditProfile() {
    this.setData({ showEditProfile: false });
  },

  onEditNameInput(e) {
    this.setData({ editName: e.detail.value });
  },

  onSaveProfile() {
    const name = this.data.editName.trim();
    if (!name) {
      wx.showToast({ title: '请输入昵称', icon: 'none' });
      return;
    }
    if (name.length > 20) {
      wx.showToast({ title: '昵称不能超过20字', icon: 'none' });
      return;
    }
    /* 更新本地 + globalData + 云端 */
    const baseUser = app.globalData.userInfo || this.data.userInfo;
    const updated = Object.assign({}, baseUser, { nickname: name, name: name });
    LocalStore.saveCurrentUser(updated);
    app.globalData.userInfo = updated;
    this.setData({ userInfo: Object.assign({}, this.data.userInfo, { name: name }), showEditProfile: false });
    this._showToast('资料已更新');
    // 同步云端用户资料
    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.callJyApi('saveUserProfile', { profile: { nickname: name } }).catch(function () {});
    }
  },

  /* ===== 修改密码 ===== */
  onOpenChangePwd() {
    this.setData({
      showChangePwd: true,
      oldPwd: '',
      newPwd: '',
      confirmPwd: ''
    });
  },

  onCloseChangePwd() {
    this.setData({ showChangePwd: false, isChangingPwd: false });
  },

  onOldPwdInput(e) { this.setData({ oldPwd: e.detail.value }); },
  onNewPwdInput(e) { this.setData({ newPwd: e.detail.value }); },
  onConfirmPwdInput(e) { this.setData({ confirmPwd: e.detail.value }); },

  onChangePassword() {
    const { oldPwd, newPwd, confirmPwd, userInfo } = this.data;

    // 强度校验：8-32 位、字母+数字
    if (!newPwd) { wx.showToast({ title: '请输入新密码', icon: 'none' }); return; }
    if (newPwd.length < 8 || newPwd.length > 32) {
      wx.showToast({ title: '新密码需 8-32 位', icon: 'none' }); return;
    }
    if (!/[A-Za-z]/.test(newPwd) || !/\d/.test(newPwd)) {
      wx.showToast({ title: '新密码必须含字母和数字', icon: 'none' }); return;
    }
    if (newPwd !== confirmPwd) { wx.showToast({ title: '两次密码不一致', icon: 'none' }); return; }
    if (oldPwd && oldPwd === newPwd) {
      wx.showToast({ title: '新密码不能与旧密码相同', icon: 'none' }); return;
    }
    // 已设密码必须校验旧密码；首次设密码可留空
    if (userInfo && userInfo.hasPassword && !oldPwd) {
      wx.showToast({ title: '请输入当前密码', icon: 'none' }); return;
    }

    this.setData({ isChangingPwd: true });

    wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'changePassword',
        oldPassword: oldPwd,
        newPassword: newPwd,
        phone: this.data.userInfo.phone
      },
      success: (res) => {
        this.setData({ isChangingPwd: false });
        if (res.result && res.result.success) {
          // 同步本地状态：hasPassword=true、userInfo 密码字段刷新
          const updatedUserInfo = Object.assign({}, this.data.userInfo, { hasPassword: true });
          app.globalData.userInfo = updatedUserInfo;
          try { LocalStore.saveCurrentUser(updatedUserInfo); } catch (e) {}

          this.setData({
            showChangePwd: false,
            userInfo: updatedUserInfo,
          });
          wx.showToast({ title: '密码已修改', icon: 'success' });
        } else {
          wx.showToast({ title: (res.result && res.result.message) || '修改失败', icon: 'none' });
        }
      },
      fail: () => {
        this.setData({ isChangingPwd: false });
        wx.showToast({ title: '网络错误，请重试', icon: 'none' });
      }
    });
  },

  onLogout() {
    wx.showModal({
      title: '提示',
      content: '确定要安全退出登录吗？',
      confirmColor: '#E11D48',
      success: (res) => {
        if (res.confirm) {
          LocalStore.clearCurrentUser();
          app.globalData.userInfo = null;
          wx.reLaunch({ url: '/pages/login/login' });
        }
      }
    });
  },

  noop() {},
});
