const app = getApp();

Page({
  data: {
    isEdit: false,
    editId: '',
    formData: {
      name: '',
      unid: '',
      type: 'switch',
      channel: 1,
      group: '默认分组',
      icon: '🔌',
      style: {
        type: 'slider',
        color: '#1890ff'
      },
      state: false
    },
    groupList: ['默认分组', '客厅', '卧室', '厨房', '书房', '卫生间', '阳台', '其他'],
    unitList: ['°C', '%', 'ppm', 'V', 'A', 'Pa', 'kPa', 'm/s', 'lx', 'dB', 'μg/m³'],
    iconList: ['🔌', '💡', '🌡️', '💨', '📺', '🎵', '🧊', '🔥', '💧', '⚡', '🔋', '🚿', '🌀', '🌬️', '💻', '📱'],
    colorList: ['#1890ff', '#52c41a', '#faad14', '#f5222d', '#722ed1', '#13c2c2', '#eb2f96', '#fa8c16']
  },
  
  onLoad(options) {
    this.refreshGroupList();
    if (options.id) {
      // 编辑模式
      const devices = app.globalData.devices;
      const device = devices.find(d => d.id === options.id);
      
      if (device) {
        this.setData({
          isEdit: true,
          editId: options.id,
          formData: app.normalizeDevice ? app.normalizeDevice(device) : Object.assign({}, device)
        });
      }
    }
  },
  
  refreshGroupList() {
    const defaultGroups = ['默认分组', '客厅', '卧室', '厨房', '书房', '卫生间', '阳台', '其他'];
    const groupMap = {};
    const groupList = [];
    defaultGroups.forEach(group => {
      if (!groupMap[group]) {
        groupMap[group] = true;
        groupList.push(group);
      }
    });
    (app.globalData.devices || []).forEach(device => {
      const group = device.group || '默认分组';
      if (!groupMap[group]) {
        groupMap[group] = true;
        groupList.push(group);
      }
    });
    this.setData({ groupList });
  },
  
  onNameInput(e) {
    this.setData({
      'formData.name': e.detail.value
    });
  },
  
  onUnidInput(e) {
    this.setData({
      'formData.unid': e.detail.value
    });
  },
  
  onChannelInput(e) {
    this.setData({
      'formData.channel': parseInt(e.detail.value) || 1
    });
  },
  
  onTypeSelect(e) {
    const type = e.currentTarget.dataset.type;
    const updates = { 'formData.type': type };
    // 传感器默认设置
    if (type === 'sensor') {
      if (!this.data.formData.unit) {
        updates['formData.unit'] = '°C';
      }
      updates['formData.style.type'] = 'slider';
      if (this.data.formData.icon === '🔌') {
        updates['formData.icon'] = '🌡️';
      }
      if (this.data.formData.style.color === '#1890ff') {
        updates['formData.style.color'] = '#13c2c2';
      }
    }
    this.setData(updates);
  },

  onUnitChange(e) {
    this.setData({
      'formData.unit': this.data.unitList[e.detail.value]
    });
  },
  
  onGroupInput(e) {
    this.setData({
      'formData.group': e.detail.value
    });
  },

  onGroupSelect(e) {
    const group = e.currentTarget.dataset.group;
    this.setData({
      'formData.group': group
    });
  },
  
  onIconSelect(e) {
    const icon = e.currentTarget.dataset.icon;
    this.setData({
      'formData.icon': icon
    });
  },
  
  onStyleSelect(e) {
    const style = e.currentTarget.dataset.style;
    this.setData({
      'formData.style.type': style
    });
  },
  
  onColorSelect(e) {
    const color = e.currentTarget.dataset.color;
    this.setData({
      'formData.style.color': color
    });
  },
  
  onSave() {
    const { formData } = this.data;
    const deviceData = app.normalizeDevice ? app.normalizeDevice(formData) : formData;
    
    if (!formData.name.trim()) {
      wx.showToast({
        title: '请输入设备名称',
        icon: 'none'
      });
      return;
    }
    
    if (!formData.unid.trim()) {
      wx.showToast({
        title: '请输入设备UNID',
        icon: 'none'
      });
      return;
    }

    deviceData.name = formData.name.trim();
    deviceData.unid = formData.unid.trim();
    deviceData.group = formData.group && formData.group.trim() ? formData.group.trim() : '默认分组';
    
    // 生成唯一ID
    if (!deviceData.id) {
      deviceData.id = 'device_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }
    
    // 添加或更新设备
    let devices = app.globalData.devices;
    
    if (this.data.isEdit) {
      const index = devices.findIndex(d => d.id === this.data.editId);
      if (index !== -1) {
        devices[index] = deviceData;
      }
    } else {
      devices.push(deviceData);
    }
    
    app.globalData.devices = app.normalizeDevices ? app.normalizeDevices(devices) : devices;
    app.saveLocalConfig();
    
    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.saveDevicesToCloud(devices).catch(() => {});
    }
    
    wx.showToast({
      title: this.data.isEdit ? '更新成功' : '添加成功',
      icon: 'success'
    });
    
    setTimeout(() => {
      wx.navigateBack();
    }, 1000);
  },
  
  onCancel() {
    wx.navigateBack();
  },
  
  onBack() {
    wx.navigateBack();
  }
});
