const app = getApp();

Page({
  data: {
    device: {
      style: {
        type: 'slider',
        color: '#6366f1'
      }
    },
    typeText: '',
    styleText: ''
  },
  
  onLoad(options) {
    if (options.id) {
      this.loadDevice(options.id);
    }
  },
  
  onShow() {
    this._onStatusUpdate = (devices) => {
      const updatedDevice = devices.find(d => d.id === this.data.device.id);
      if (updatedDevice) {
        this.setData({ device: app.normalizeDevice ? app.normalizeDevice(updatedDevice) : updatedDevice });
      }
    };
    app.onDeviceStatusChange(this._onStatusUpdate);
  },
  
  onHide() {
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
  
  loadDevice(id) {
    const devices = app.globalData.devices;
    const rawDevice = devices.find(d => d.id === id);
    const device = rawDevice && app.normalizeDevice ? app.normalizeDevice(rawDevice) : rawDevice;
    
    if (device) {
      const typeMap = { switch: '开关', sensor: '传感器', relay: '继电器' };
      const styleMap = { slider: '滑动式', button: '按钮式', knob: '旋钮式' };
      
      this.setData({
        device,
        typeText: typeMap[device.type] || '开关',
        styleText: styleMap[device.style.type] || '滑动式'
      });
    } else {
      wx.showToast({ title: '设备不存在', icon: 'none' });
      setTimeout(() => {
        wx.navigateBack();
      }, 1000);
    }
  },
  
  onToggle() {
    app.toggleDevice(this.data.device.id);
  },
  
  onCopyUnid() {
    wx.setClipboardData({
      data: this.data.device.unid,
      success: () => {
        wx.showToast({ title: '已复制', icon: 'success' });
      }
    });
  },
  
  onEdit() {
    wx.navigateTo({
      url: `/pages/addDevice/addDevice?id=${this.data.device.id}`
    });
  },
  
  onDelete() {
    wx.showModal({
      title: '确认删除',
      content: `确定要删除"${this.data.device.name}"吗？`,
      confirmColor: '#f5222d',
      success: (res) => {
        if (res.confirm) {
          let devices = app.globalData.devices;
          devices = devices.filter(d => d.id !== this.data.device.id);
          
          app.globalData.devices = devices;
          app.saveLocalConfig();
          
          if (!app.globalData.isDemoMode && app.globalData.userInfo) {
            app.saveDevicesToCloud(devices).catch(() => {});
          }
          
          wx.showToast({ title: '已删除', icon: 'success' });
          setTimeout(() => {
            wx.navigateBack();
          }, 1000);
        }
      }
    });
  },
  
  onBack() {
    wx.navigateBack();
  }
});
