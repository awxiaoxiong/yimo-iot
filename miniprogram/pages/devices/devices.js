const app = getApp();

Page({
  data: {
    devices: [],
    filteredDevices: [],
    groups: [],
    groupCounts: {},
    currentGroup: 'all'
  },
  
  onLoad() {
    this.loadDevices();
  },
  
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    
    this.loadDevices();
    
    // 注册状态监听
    this._onStatusUpdate = () => {
      this.loadDevices();
    };
    app.onDeviceStatusChange(this._onStatusUpdate);
  },

  onHide() {
    if (this._onStatusUpdate) {
      app.offDeviceStatusChange(this._onStatusUpdate);
      this._onStatusUpdate = null;
    }
  },
  
  // 加载设备
  loadDevices() {
    const devices = app.normalizeDevices ? app.normalizeDevices(app.globalData.devices) : (app.globalData.devices || []);
    const groupMap = {};
    devices.forEach(device => {
      groupMap[device.group || '默认分组'] = true;
    });
    const groups = Object.keys(groupMap);
    
    // 预计算每个分组的设备数量
    const groupCounts = {};
    groups.forEach(group => {
      groupCounts[group] = devices.filter(d => (d.group || '默认分组') === group).length;
    });
    
    const currentGroup = this.data.currentGroup;
    let filteredDevices = devices;
    if (currentGroup !== 'all' && groupMap[currentGroup]) {
      filteredDevices = devices.filter(d => (d.group || '默认分组') === currentGroup);
    }

    this.setData({
      devices,
      groups,
      groupCounts,
      currentGroup: groupMap[currentGroup] ? currentGroup : 'all',
      filteredDevices
    });
  },
  
  // 分组切换
  onChangeGroup(e) {
    const group = e.currentTarget.dataset.group;
    let filteredDevices = this.data.devices;
    
    if (group !== 'all') {
      filteredDevices = this.data.devices.filter(d => (d.group || '默认分组') === group);
    }
    
    this.setData({
      currentGroup: group,
      filteredDevices
    });
  },
  
  // 添加设备
  onAddDevice() {
    wx.navigateTo({ url: '/pages/addDevice/addDevice' });
  },
  
  // 设备详情
  onDeviceDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/deviceDetail/deviceDetail?id=${id}` });
  },
  
  // 切换设备状态
  onToggleDevice(e) {
    e.stopPropagation();
    const id = e.currentTarget.dataset.id;
    app.toggleDevice(id);
  },
  
  // 同步设备 - 从云端获取最新状态
  onSyncDevices() {
    if (app.globalData.isDemoMode) {
      wx.showToast({ title: '演示模式无需同步', icon: 'none' });
      return;
    }

    wx.showLoading({ title: '同步中...' });

    app.pollDeviceStatus()
      .then(() => {
        wx.hideLoading();
        this.loadDevices();
        const devices = app.normalizeDevices ? app.normalizeDevices(app.globalData.devices) : app.globalData.devices;
        const onlineCount = devices.filter(d => d.online !== false).length;
        wx.showToast({
          title: `已同步 ${onlineCount} 个在线设备`,
          icon: 'success'
        });
      })
      .catch(() => {
        wx.hideLoading();
        wx.showToast({ title: '同步失败', icon: 'none' });
      });
  },
  
  // 返回
  onBack() {
    wx.switchTab({ url: '/pages/index/index' });
  }
});
