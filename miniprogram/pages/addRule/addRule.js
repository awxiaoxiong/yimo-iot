const app = getApp();

Page({
  data: {
    isEdit: false,
    editId: '',
    ruleType: 'timer',
    formData: {
      name: '',
      icon: '🎬',
      enabled: true,
      config: {
        triggerTime: '08:00',
        repeat: 'daily',
        weekdays: [],
        operator: '>',
        value: '',
        logic: 'AND',
        delay: 0,
        actions: []
      }
    },
    sceneIcons: ['🎬', '🏠', '🌙', '☀️', '🎉', '🍽️', '😴', '🏃', '📚', '🎮', '🎵', '🌿'],
    sensorDevices: [],
    switchDevices: [],
    selectedSensorName: '',
    showDevicePicker: false
  },
  
  onLoad(options) {
    this.loadDevices();
    
    if (options.type) {
      this.setData({ ruleType: options.type });
    }
    
    if (options.id) {
      this.setData({
        isEdit: true,
        editId: options.id
      });
      this.loadRule(options.id);
    }
  },
  
  loadDevices() {
    const devices = app.normalizeDevices ? app.normalizeDevices(app.globalData.devices) : app.globalData.devices;
    
    this.setData({
      sensorDevices: devices.filter(d => d.type === 'sensor'),
      switchDevices: devices.filter(d => d.type === 'switch' || d.type === 'relay')
    });
  },
  
  loadRule(id) {
    const rules = app.globalData.rules;
    const rule = rules.find(r => r.id === id);
    
    if (rule) {
      this.setData({
        ruleType: rule.type,
        formData: Object.assign({}, rule),
        selectedSensorName: rule.config.sensorName || ''
      });
    }
  },
  
  onTypeChange(e) {
    const type = e.currentTarget.dataset.type;
    this.setData({ ruleType: type });
  },
  
  onNameInput(e) {
    this.setData({
      'formData.name': e.detail.value
    });
  },
  
  onIconSelect(e) {
    const icon = e.currentTarget.dataset.icon;
    this.setData({
      'formData.icon': icon
    });
  },
  
  onTimeChange(e) {
    this.setData({
      'formData.config.triggerTime': e.detail.value
    });
  },
  
  onRepeatSelect(e) {
    const repeat = e.currentTarget.dataset.repeat;
    this.setData({
      'formData.config.repeat': repeat
    });
  },
  
  onWeekdayToggle(e) {
    const day = parseInt(e.currentTarget.dataset.day);
    const weekdays = (this.data.formData.config.weekdays || []).slice();
    const index = weekdays.indexOf(day);
    
    if (index > -1) {
      weekdays.splice(index, 1);
    } else {
      weekdays.push(day);
    }
    
    this.setData({
      'formData.config.weekdays': weekdays
    });
  },
  
  onSensorChange(e) {
    const index = e.detail.value;
    const sensor = this.data.sensorDevices[index];
    
    if (sensor) {
      this.setData({
        'formData.config.sensorId': sensor.id,
        'formData.config.sensorName': sensor.name,
        selectedSensorName: sensor.name
      });
    }
  },
  
  onOperatorSelect(e) {
    const op = e.currentTarget.dataset.op;
    this.setData({
      'formData.config.operator': op
    });
  },
  
  onValueInput(e) {
    this.setData({
      'formData.config.value': e.detail.value
    });
  },
  
  onLogicSelect(e) {
    const logic = e.currentTarget.dataset.logic;
    this.setData({
      'formData.config.logic': logic
    });
  },
  
  onDelayInput(e) {
    this.setData({
      'formData.config.delay': parseInt(e.detail.value) || 0
    });
  },
  
  onAddAction() {
    if (this.data.switchDevices.length === 0) {
      wx.showToast({
        title: '请先添加开关设备',
        icon: 'none'
      });
      return;
    }
    
    this.setData({ showDevicePicker: true });
  },
  
  onCloseDevicePicker() {
    this.setData({ showDevicePicker: false });
  },
  
  onDeviceSelect(e) {
    const device = e.currentTarget.dataset.device;
    const actions = (this.data.formData.config.actions || []).slice();
    
    actions.push({
      deviceId: device.id,
      deviceName: device.name,
      unid: device.unid,
      channel: device.channel,
      action: 'open'
    });
    
    this.setData({
      'formData.config.actions': actions,
      showDevicePicker: false
    });
  },
  
  onActionTypeChange(e) {
    const { index, action } = e.currentTarget.dataset;
    const actions = (this.data.formData.config.actions || []).slice();
    actions[index].action = action;
    
    this.setData({
      'formData.config.actions': actions
    });
  },
  
  onRemoveAction(e) {
    const index = e.currentTarget.dataset.index;
    const actions = (this.data.formData.config.actions || []).slice();
    actions.splice(index, 1);
    
    this.setData({
      'formData.config.actions': actions
    });
  },
  
  onSave() {
    const { formData, ruleType } = this.data;
    
    if (!formData.name.trim()) {
      wx.showToast({ title: '请输入规则名称', icon: 'none' });
      return;
    }
    
    if (formData.config.actions.length === 0) {
      wx.showToast({ title: '请添加执行动作', icon: 'none' });
      return;
    }
    
    // 生成唯一ID
    if (!formData.id) {
      formData.id = 'rule_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }
    formData.type = ruleType;
    
    // 添加或更新规则
    let rules = app.globalData.rules;
    
    if (this.data.isEdit) {
      const index = rules.findIndex(r => r.id === this.data.editId);
      if (index !== -1) {
        rules[index] = formData;
      }
    } else {
      rules.push(formData);
    }
    
    app.globalData.rules = rules;
    app.saveLocalConfig();
    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.saveRulesToCloud(rules).catch(() => {});
    }
    
    wx.showToast({
      title: this.data.isEdit ? '更新成功' : '创建成功',
      icon: 'success'
    });
    
    setTimeout(() => {
      wx.navigateBack();
    }, 1000);
  },
  
  onDeleteRule() {
    wx.showModal({
      title: '确认删除',
      content: '确定要删除这条规则吗？',
      confirmColor: '#f5222d',
      success: (res) => {
        if (res.confirm) {
          let rules = app.globalData.rules;
          rules = rules.filter(r => r.id !== this.data.editId);
          
          app.globalData.rules = rules;
          app.saveLocalConfig();
          if (!app.globalData.isDemoMode && app.globalData.userInfo) {
            app.saveRulesToCloud(rules).catch(() => {});
          }
          
          wx.showToast({ title: '已删除', icon: 'success' });
          setTimeout(() => {
            wx.navigateBack();
          }, 1000);
        }
      }
    });
  },
  
  onCancel() {
    wx.navigateBack();
  },
  
  onBack() {
    wx.navigateBack();
  }
});
