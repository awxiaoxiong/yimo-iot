const app = getApp();

Page({
  data: {
    appName: 'Yimo智控',
    greetingText: '欢迎使用',
    refreshing: false,
    showEditName: false,
    tempName: '',
    devices: [],
    sensors: [],
    onlineCount: 0,
    offlineCount: 0,
    onCount: 0,
    sensorCount: 0,
    recentLogs: [],
    isSorting: false,
    dragIndex: -1,
    _dragStartY: 0,
    _dragStartIndex: 0
  },
  
  onLoad() {
    this.setData({
      appName: app.globalData.appConfig.name,
      greetingText: this.getGreeting()
    });
    
    this.loadDevices();
  },
  
  getGreeting() {
    const hour = new Date().getHours();
    if (hour < 6) return '夜深了';
    if (hour < 9) return '早上好';
    if (hour < 12) return '上午好';
    if (hour < 14) return '中午好';
    if (hour < 18) return '下午好';
    if (hour < 22) return '晚上好';
    return '夜深了';
  },
  
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
    
    this.setData({ appName: app.globalData.appConfig.name });
    this.loadDevices();
    
    // 注册设备状态变更监听
    this._onStatusUpdate = (devices) => {
      this.updateDeviceDisplay(devices);
    };
    app.onDeviceStatusChange(this._onStatusUpdate);
    
    // 确保轮询运行
    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.startStatusPolling();
    }
  },
  
  onHide() {
    // 注销监听
    if (this._onStatusUpdate) {
      app.offDeviceStatusChange(this._onStatusUpdate);
      this._onStatusUpdate = null;
    }
  },
  
  onUnload() {
    if (this._onStatusUpdate) {
      app.offDeviceStatusChange(this._onStatusUpdate);
      this._onStatusUpdate = null;
    }
  },
  
  onPullDownRefresh() {
    this.loadDevices();
    setTimeout(() => {
      wx.stopPullDownRefresh();
    }, 1000);
  },
  
  // 加载设备数据
  loadDevices() {
    this.updateDeviceDisplay(app.globalData.devices);
    this.fetchDeviceStates();
  },

  // 更新设备显示（从 globalData 或轮询回调调用）
  updateDeviceDisplay(devices) {
    const safeDevices = app.normalizeDevices ? app.normalizeDevices(devices) : (devices || []);
    const sensors = safeDevices.filter(d => d.type === 'sensor');
    
    const sensorsWithPercent = sensors.map(s => {
      let percent = 50;
      if (s.unit === '°C' && s.value !== undefined) {
        percent = Math.min(100, Math.max(0, ((s.value - 15) / 20) * 100));
      } else if (s.unit === '%' && s.value !== undefined) {
        percent = s.value;
      }
      return Object.assign({}, s, { percent: Math.round(percent) });
    });
    
    // 真实在线状态统计
    const controllableDevices = safeDevices.filter(d => d.type !== 'sensor');
    const onlineCount = controllableDevices.filter(d => d.online !== false).length;
    const offlineCount = controllableDevices.filter(d => d.online === false).length;
    const onCount = safeDevices.filter(d => d.state === true && d.type !== 'sensor').length;
    
    this.setData({
      devices: safeDevices,
      sensors: sensorsWithPercent.slice(0, 5),
      onlineCount,
      offlineCount,
      onCount,
      sensorCount: sensors.length
    });
  },
  
  // 从云端获取设备状态（初始加载和下拉刷新用）
  fetchDeviceStates() {
    // 演示模式不获取云端状态
    if (app.globalData.isDemoMode) {
      return;
    }

    app.pollDeviceStatus();
  },
  
  // 切换设备状态
  onToggleDevice(e) {
    const { id } = e.currentTarget.dataset;

    app.toggleDevice(id, {
      onSuccess: (dev, newState) => {
        this.addLog({
          icon: dev.icon || '🔌',
          text: `${newState ? '开启' : '关闭'} ${dev.name}`,
          time: this.formatTime(new Date())
        });
      }
    });
  },
  
  // 添加操作日志
  addLog(log) {
    const logs = [log].concat(this.data.recentLogs).slice(0, 5);
    this.setData({ recentLogs: logs });
  },
  
  // 格式化时间
  formatTime(date) {
    const h = date.getHours().toString().padStart(2, '0');
    const m = date.getMinutes().toString().padStart(2, '0');
    return `${h}:${m}`;
  },
  
  // 刷新
  onRefresh() {
    this.setData({ refreshing: true });
    this.loadDevices();
    setTimeout(() => {
      this.setData({ refreshing: false });
    }, 1000);
  },
  
  // 跳转到设备管理
  goToDevices() {
    wx.switchTab({ url: '/pages/devices/devices' });
  },
  
  // 添加设备
  onAddDevice() {
    wx.navigateTo({ url: '/pages/addDevice/addDevice' });
  },
  
  // 编辑名称
  onEditName() {
    this.setData({
      showEditName: true,
      tempName: this.data.appName
    });
  },
  
  // 关闭编辑弹窗
  onCloseEditName() {
    this.setData({ showEditName: false });
  },
  
  // 名称输入
  onNameInput(e) {
    this.setData({ tempName: e.detail.value });
  },
  
  // 保存名称
  onSaveName() {
    const name = this.data.tempName.trim();
    if (!name) {
      wx.showToast({
        title: '名称不能为空',
        icon: 'none'
      });
      return;
    }
    
    app.globalData.appConfig.name = name;
    app.saveLocalConfig();
    
    this.setData({
      appName: name,
      showEditName: false
    });
    
    // 更新导航栏标题
    wx.setNavigationBarTitle({ title: name });
  },

  // 切换排序模式
  onToggleSort() {
    const newSorting = !this.data.isSorting;
    this.setData({
      isSorting: newSorting,
      dragIndex: -1
    });

    if (!newSorting) {
      app.saveLocalConfig();
      this._notifyDevicesChanged();
      
      if (!app.globalData.isDemoMode && app.globalData.userInfo) {
        app.saveDevicesToCloud(app.globalData.devices).catch(() => {});
      }
    } else {
      wx.vibrateShort && wx.vibrateShort({ type: 'light' });
    }
  },

  // 拖拽开始
  onDragStart(e) {
    const index = e.currentTarget.dataset.index;
    const touch = e.touches[0];
    
    this.setData({
      dragIndex: index,
      _dragStartY: touch.clientY,
      _dragStartIndex: index
    });

    wx.vibrateShort && wx.vibrateShort({ type: 'medium' });
  },

  // 拖拽移动
  onDragMove(e) {
    if (this.data.dragIndex < 0) return;
    
    const index = e.currentTarget.dataset.index;
    const dragIndex = this.data.dragIndex;
    
    if (index === dragIndex) return;
    
    const devices = this.data.devices.slice();
    const item = devices[dragIndex];
    
    devices.splice(dragIndex, 1);
    devices.splice(index, 0, item);
    
    app.globalData.devices = devices;
    app.saveLocalConfig();
    
    this.setData({
      devices: devices,
      dragIndex: index
    });
  },

  // 拖拽结束
  onDragEnd() {
    this.setData({ dragIndex: -1 });
  },

  _notifyDevicesChanged() {
    app._notifyStatusChange && app._notifyStatusChange(app.globalData.devices);
  }
});
