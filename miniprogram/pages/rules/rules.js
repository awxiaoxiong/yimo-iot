const app = getApp();

Page({
  data: {
    currentTab: 'timer',
    timerRules: [],
    signalRules: [],
    sceneRules: []
  },
  
  onLoad() {
    this.loadRules();
  },
  
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    
    this.loadRules();
  },
  
  // 加载规则
  loadRules() {
    const rules = app.globalData.rules;
    
    this.setData({
      timerRules: rules.filter(r => r.type === 'timer'),
      signalRules: rules.filter(r => r.type === 'signal' || r.type === 'sensor'),
      sceneRules: rules.filter(r => r.type === 'scene')
    });
  },
  
  // 切换标签
  onTabChange(e) {
    const tab = e.currentTarget.dataset.tab;
    this.setData({ currentTab: tab });
  },
  
  // 添加规则
  onAddRule() {
    const type = this.data.currentTab;
    wx.navigateTo({ 
      url: `/pages/addRule/addRule?type=${type}` 
    });
  },
  
  // 规则详情
  onRuleDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({
      url: `/pages/addRule/addRule?id=${id}`
    });
  },
  
  // 规则开关切换
  onRuleToggle(e) {
    const id = e.currentTarget.dataset.id;
    let rules = app.globalData.rules;
    
    const index = rules.findIndex(r => r.id === id);
    if (index !== -1) {
      rules[index].enabled = e.detail.value;
      app.globalData.rules = rules;
      app.saveLocalConfig();
      if (!app.globalData.isDemoMode && app.globalData.userInfo) {
        app.saveRulesToCloud(rules).catch(() => {});
      }
      
      this.loadRules();
    }
  },
  
  // 执行场景
  onExecuteScene(e) {
    const id = e.currentTarget.dataset.id;
    const scene = this.data.sceneRules.find(s => s.id === id);
    
    if (!scene) return;
    
    wx.showLoading({ title: '执行中...' });
    
    const actions = scene.config.actions;
    let completed = 0;
    let failed = 0;
    
    actions.forEach(action => {
      const apiPromise = action.action === 'open'
        ? app.equipOpen(action.unid, action.channel)
        : app.equipClose(action.unid, action.channel);
      
      apiPromise.then(() => {
        completed++;
        if (completed + failed === actions.length) {
          wx.hideLoading();
          wx.showToast({
            title: failed > 0 ? '部分执行成功' : '执行成功',
            icon: 'success'
          });
        }
      }).catch(() => {
        failed++;
        if (completed + failed === actions.length) {
          wx.hideLoading();
          wx.showToast({
            title: failed > 0 ? '部分执行成功' : '执行成功',
            icon: failed > 0 ? 'none' : 'success'
          });
        }
      });
    });
  },
  
  // 返回
  onBack() {
    wx.switchTab({ url: '/pages/index/index' });
  },

  noop() {}
});
