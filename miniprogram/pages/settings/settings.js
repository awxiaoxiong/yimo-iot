const app = getApp();

Page({
  data: {
    appConfig: {
      name: 'Yimo智控',
      theme: {
        primaryColor: '#6366f1',
        mode: 'light'
      },
      layout: {
        switchStyle: 'slider',
        switchStyleText: '滑动式',
        mode: 'grid',
        modeText: '网格布局'
      },
      refreshInterval: 5000
    },
    userInfo: null,
    hasToken: false,
    isDemoMode: false,
    isAdmin: false,
    isSuperAdmin: false,
    wsConnected: false,
    wsEnabled: true,
    colors: ['#1890ff', '#52c41a', '#faad14', '#f5222d', '#722ed1', '#13c2c2', '#eb2f96', '#fa8c16'],
    switchStyles: ['滑动式', '按钮式', '旋钮式'],
    layoutModes: ['网格布局', '列表布局'],
    refreshIntervals: ['3秒', '5秒', '10秒', '30秒', '60秒'],
    showEditName: false,
    tempName: ''
  },

  onLoad() {
    this.loadConfig();
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 });
    }

    this.loadConfig();
  },

  loadConfig() {
    const appConfig = app.normalizeAppConfig ? app.normalizeAppConfig(app.globalData.appConfig) : app.globalData.appConfig;
    const userInfo = app.globalData.userInfo;
    const hasToken = !!app.globalData.userInfo;
    const isDemoMode = app.globalData.isDemoMode || false;
    const wsConnected = app.globalData.wsConnected;

    const switchStyleMap = { slider: '滑动式', button: '按钮式', knob: '旋钮式' };
    const layoutModeMap = { grid: '网格布局', list: '列表布局' };

    const displayConfig = Object.assign({}, appConfig, {
      layout: Object.assign({}, appConfig.layout, {
        switchStyleText: switchStyleMap[appConfig.layout.switchStyle] || '滑动式',
        modeText: layoutModeMap[appConfig.layout.mode] || '网格布局'
      })
    });

    this.setData({
      appConfig: displayConfig,
      userInfo,
      hasToken,
      isDemoMode,
      wsConnected
    });

    // 演示模式 & 已登录 都去云端/ mock 检查管理员身份
    if (userInfo) {
      this.checkAdminStatus();
    }

    // 真实模式下同步云端数据
    if (userInfo && !isDemoMode) {
      this.syncFromCloud();
    }
  },

  checkAdminStatus() {
    app.callJyApi('getAdminStatus')
      .then(res => {
        this.setData({
          isAdmin: !!(res.data && res.data.isAdmin),
          isSuperAdmin: !!(res.data && (res.data.isSuperAdmin || res.data.role === 'super_admin'))
        });
      })
      .catch(() => {
        this.setData({ isAdmin: false, isSuperAdmin: false });
      });
  },

  onAdminManage() {
    wx.navigateTo({ url: '/pages/admin/admin' });
  },

  _debugTapCount: 0,
  _debugTapTimer: null,
  onDebugTap() {
    // 登录校验：未登录或非管理员不允许通过连点进入管理端
    if (!this.data.isAdmin) {
      wx.showToast({ title: '需要管理员权限', icon: 'none' });
      return;
    }

    this._debugTapCount += 1;
    if (this._debugTapTimer) { clearTimeout(this._debugTapTimer); }
    this._debugTapTimer = setTimeout(function() {
      this._debugTapCount = 0;
    }.bind(this), 800);
    if (this._debugTapCount >= 5) {
      this._debugTapCount = 0;
      // 进入前再次确认（防止刚检查完权限过期）
      app.callJyApi('getAdminStatus').then(res => {
        if (res.data && res.data.isAdmin) {
          wx.navigateTo({ url: '/pages/admin/admin' });
        } else {
          wx.showToast({ title: '权限已变更，请刷新', icon: 'none' });
        }
      }).catch(() => {
        wx.showToast({ title: '权限校验失败', icon: 'none' });
      });
    }
  },

  // 从云端同步配置
  syncFromCloud() {
    app.fetchUserConfig()
      .then(res => {
        if (res.success) {
          const { devices, rules } = res.data;

          // 更新本地数据
          if (devices && devices.length > 0) {
            app.globalData.devices = app.normalizeDevices ? app.normalizeDevices(devices) : devices;
            wx.setStorageSync('devices', app.globalData.devices);
          }

          if (rules && rules.length > 0) {
            app.globalData.rules = rules;
            wx.setStorageSync('rules', rules);
          }

          console.log('[Settings] 云端配置已同步');
        }
      })
      .catch(err => {
        console.warn('[Settings] 云端同步失败:', err);
      });
  },

  // 编辑名称
  onEditName() {
    this.setData({
      showEditName: true,
      tempName: this.data.appConfig.name
    });
  },

  onCloseEditName() {
    this.setData({ showEditName: false });
  },

  onNameInput(e) {
    this.setData({ tempName: e.detail.value });
  },

  onSaveName() {
    const name = this.data.tempName.trim();
    if (!name) {
      wx.showToast({ title: '名称不能为空', icon: 'none' });
      return;
    }

    app.globalData.appConfig.name = name;
    app.saveLocalConfig();

    this.setData({
      'appConfig.name': name,
      showEditName: false
    });

    wx.setNavigationBarTitle({ title: name });
    wx.showToast({ title: '保存成功', icon: 'success' });
  },

  // 颜色变更
  onColorChange(e) {
    const color = e.currentTarget.dataset.color;
    app.globalData.appConfig.theme.primaryColor = color;
    app.saveLocalConfig();

    this.setData({
      'appConfig.theme.primaryColor': color
    });

    wx.showToast({ title: '颜色已更改', icon: 'success' });
  },

  // 样式变更
  onStyleChange(e) {
    const index = e.detail.value;
    const styles = ['slider', 'button', 'knob'];
    const style = styles[index];

    app.globalData.appConfig.layout.switchStyle = style;
    app.saveLocalConfig();

    this.setData({
      'appConfig.layout.switchStyle': style,
      'appConfig.layout.switchStyleText': this.data.switchStyles[index]
    });
  },

  // 布局变更
  onLayoutChange(e) {
    const index = e.detail.value;
    const modes = ['grid', 'list'];
    const mode = modes[index];

    app.globalData.appConfig.layout.mode = mode;
    app.saveLocalConfig();

    this.setData({
      'appConfig.layout.mode': mode,
      'appConfig.layout.modeText': this.data.layoutModes[index]
    });
  },

  // 刷新间隔变更
  onIntervalChange(e) {
    const index = e.detail.value;
    const intervals = [3000, 5000, 10000, 30000, 60000];
    const interval = intervals[index];

    app.globalData.appConfig.refreshInterval = interval;
    app.saveLocalConfig();

    this.setData({
      'appConfig.refreshInterval': interval
    });
  },

  // 退出登录
  onLogout() {
    wx.showModal({
      title: '确认退出',
      content: app.globalData.isDemoMode
        ? '确定要退出演示模式吗？'
        : '确定要退出登录吗？',
      confirmColor: '#f5222d',
      success: (res) => {
        if (res.confirm) {
          // 调用 app.logout 清理所有凭据
          app.logout();

          // 如果是演示模式，也清理演示数据
          if (app.globalData.isDemoMode) {
            app.globalData.devices = [];
            app.globalData.rules = [];
            wx.removeStorageSync('devices');
            wx.removeStorageSync('rules');
          }

          wx.showToast({
            title: '已退出',
            icon: 'success'
          });

          setTimeout(() => {
            wx.reLaunch({ url: '/pages/login/login' });
          }, 1000);
        }
      }
    });
  },

  // 重新授权
  onRelogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  // 导出配置
  onExport() {
    const config = {
      appConfig: app.globalData.appConfig,
      devices: app.globalData.devices,
      rules: app.globalData.rules
    };

    wx.setClipboardData({
      data: JSON.stringify(config, null, 2),
      success: () => {
        wx.showToast({ title: '配置已复制到剪贴板', icon: 'success' });
      }
    });
  },

  // 导入配置
  onImport() {
    wx.showModal({
      title: '导入配置',
      content: '请粘贴之前导出的配置JSON',
      editable: true,
      placeholderText: '粘贴配置...',
      success: (res) => {
        if (res.confirm && res.content) {
          try {
            const config = JSON.parse(res.content);

            // 基本校验
            if (typeof config !== 'object' || config === null) {
              wx.showToast({ title: '配置格式错误', icon: 'none' });
              return;
            }

            // 应用配置
            if (config.appConfig) {
              app.globalData.appConfig = app.normalizeAppConfig
                ? app.normalizeAppConfig(config.appConfig)
                : Object.assign({}, app.globalData.appConfig, config.appConfig);
            }
            if (config.devices && Array.isArray(config.devices)) {
              app.globalData.devices = app.normalizeDevices ? app.normalizeDevices(config.devices) : config.devices;
            }
            if (config.rules && Array.isArray(config.rules)) {
              app.globalData.rules = config.rules;
            }

            app.saveLocalConfig();
            this.loadConfig();

            wx.showToast({ title: '导入成功', icon: 'success' });
          } catch (e) {
            wx.showToast({ title: '配置格式错误', icon: 'none' });
          }
        }
      }
    });
  },

  // 清除数据
  onClearData() {
    wx.showModal({
      title: '警告',
      content: '确定要清除所有数据吗？此操作不可恢复！',
      confirmColor: '#f5222d',
      success: (res) => {
        if (res.confirm) {
          // 调用 logout 清理登录凭据
          app.logout();

          // 清理所有本地存储
          wx.clearStorageSync();

          // 重置 globalData
          app.globalData = {
            userInfo: null,
            isNewUser: false,
            wsUrl: 'wss://oauthapi.iot02.com/ws',
            wsConnected: false,
            appConfig: {
              name: 'Yimo智控',
              theme: { primaryColor: '#6366f1', mode: 'light' },
              layout: { switchStyle: 'slider', mode: 'grid', columns: 2 },
              refreshInterval: 5000
            },
            devices: [],
            rules: [],
            isDemoMode: false
          };

          wx.reLaunch({ url: '/pages/login/login' });
        }
      }
    });
  },

  onBack() {
    wx.switchTab({ url: '/pages/index/index' });
  }
});
