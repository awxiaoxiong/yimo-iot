const app = getApp();

Page({
  data: {
    step: 1,
    loading: false,
    steps: [
      { text: '欢迎' },
      { text: '同步' },
      { text: '完成' }
    ],
  },

  onLoad() {
    // 检查是否已完成引导
    const hasGuide = wx.getStorageSync('hasCompletedGuide');
    if (hasGuide) {
      wx.switchTab({ url: '/pages/index/index' });
    }
  },

  // 下一步
  onNextStep() {
    if (this.data.step < 3) {
      this.setData({ step: this.data.step + 1 });
    }
  },

  // 上一步
  onPrevStep() {
    if (this.data.step > 1) {
      this.setData({ step: this.data.step - 1 });
    }
  },

  // 完成引导
  onFinish() {
    wx.setStorageSync('hasCompletedGuide', true);

    // 从云端获取用户配置
    this.syncUserConfig();
  },

  // 同步用户配置
  syncUserConfig() {
    wx.showLoading({ title: '加载中...' });

    app.fetchUserConfig()
      .then(res => {
        wx.hideLoading();

        if (res.success && res.data) {
          // 更新本地数据
          if (res.data.devices && res.data.devices.length > 0) {
            app.globalData.devices = res.data.devices;
            wx.setStorageSync('devices', res.data.devices);
          }

          if (res.data.rules && res.data.rules.length > 0) {
            app.globalData.rules = res.data.rules;
            wx.setStorageSync('rules', res.data.rules);
          }
        }

        wx.switchTab({ url: '/pages/index/index' });
      })
      .catch(err => {
        wx.hideLoading();
        console.error('[Guide] 同步配置失败:', err);

        // 即使同步失败也进入首页
        wx.switchTab({ url: '/pages/index/index' });
      });
  }
});