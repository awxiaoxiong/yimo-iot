const app = getApp();

var _defaultColors = ['#1890ff', '#52c41a', '#faad14', '#f5222d', '#722ed1', '#13c2c2', '#eb2f96', '#fa8c16', '#1890ff', '#52c41a'];

function makeChannel(idx) {
  return {
    name: '',
    type: 'switch',
    icon: '🔌',
    color: _defaultColors[idx % _defaultColors.length],
    styleType: 'slider',
    enabled: false,       // 默认不启用——用户点选配置后才保存（避免 8 路全变设备）
    unit: '',
    configured: false
  };
}

Page({
  data: {
    // ===== 添加模式：多步骤 =====
    step: 1,  // 1=设备信息  2=通道网格  3=单通道配置
    platform: 'juying', // 接入平台：'juying'=云端接入 'ebyte'=本地网关 'tastek'=塔石DTU
    unid: '',
    boxName: '',
    channelCount: 4,
    channels: [],
    enabledCount: 0,  // 已启用通道数（步骤2工具栏显示用）
    group: '默认分组',
    currentChannelIdx: -1,  // 当前正在配置的通道索引

    // 共用
    groupList: ['默认分组', '客厅', '卧室', '厨房', '书房', '卫生间', '阳台', '其他'],
    unitList: ['°C', '%', 'ppm', 'V', 'A', 'Pa', 'kPa', 'm/s', 'lx', 'dB', 'μg/m³'],
    iconList: ['🔌', '💡', '🌡️', '💨', '📺', '🎵', '🧊', '🔥', '💧', '⚡', '🔋', '🚿', '🌀', '🌬️', '💻', '📱'],
    colorList: ['#1890ff', '#52c41a', '#faad14', '#f5222d', '#722ed1', '#13c2c2', '#eb2f96', '#fa8c16'],

    // 单通道配置的临时字段（平铺到顶层，避免嵌套路径 bug）
    chName: '',
    chType: 'switch',
    chIcon: '🔌',
    chColor: '#1890ff',
    chStyleType: 'slider',
    chEnabled: true,
    chUnit: ''
  },

  onLoad() {
    this.refreshGroupList();
    this._initChannels(4);
  },

  refreshGroupList() {
    var defaultGroups = ['默认分组', '客厅', '卧室', '厨房', '书房', '卫生间', '阳台', '其他'];
    var groupMap = {};
    var groupList = [];
    defaultGroups.forEach(function (g) {
      if (!groupMap[g]) { groupMap[g] = true; groupList.push(g); }
    });
    (app.globalData.devices || []).forEach(function (d) {
      var g = d.group || '默认分组';
      if (!groupMap[g]) { groupMap[g] = true; groupList.push(g); }
    });
    this.setData({ groupList: groupList });
  },

  _initChannels(count) {
    var channels = [];
    for (var i = 0; i < count; i++) {
      channels.push(makeChannel(i));
    }
    this.setData({ channels: channels, channelCount: count, enabledCount: this._countEnabled(channels) });
  },

  // ========== 步骤1：设备信息 ==========
  // 接入平台切换：云端接入 / 本地网关
  onPlatformSelect(e) {
    this.setData({ platform: e.currentTarget.dataset.platform });
  },

  onUnidInput(e) {
    this.setData({ unid: e.detail });
  },

  onBoxNameInput(e) {
    this.setData({ boxName: e.detail });
  },

  onScanCode() {
    var self = this;
    wx.scanCode({
      onlyFromCamera: false,
      scanType: ['qrCode', 'barCode'],
      success: function (res) {
        var code = (res.result || '').trim();
        if (code) {
          self.setData({ unid: code });
          wx.showToast({ title: '扫码成功', icon: 'success' });
        }
      },
      fail: function () {
        wx.showToast({ title: '扫码取消', icon: 'none' });
      }
    });
  },

  // van-stepper 的 bind:change 回调：e.detail 为新值
  onStepperChange(e) {
    var val = parseInt(e.detail) || 1;
    if (val < 1) val = 1;
    if (val > 32) val = 32;
    this.setData({ channelCount: val });
  },

  // 通道数量改变时（失焦或加减后）重建通道数组
  onChannelCountBlur() {
    var count = this.data.channelCount;
    var oldChannels = this.data.channels;
    var newChannels = [];
    for (var i = 0; i < count; i++) {
      if (oldChannels[i]) {
        newChannels.push(oldChannels[i]);
      } else {
        newChannels.push(makeChannel(i));
      }
    }
    this.setData({ channels: newChannels, enabledCount: this._countEnabled(newChannels) });
  },

  onGroupInput(e) {
    this.setData({ group: e.detail });
  },

  onGroupSelect(e) {
    this.setData({ group: e.currentTarget.dataset.group });
  },

  // 步骤1 → 步骤2（含 UNID 跨用户隔离校验）
  onNextStep() {
    var self = this;
    var unid = (this.data.unid || '').trim();
    if (!unid) {
      wx.showToast({ title: '请输入设备UNID', icon: 'none' });
      return;
    }
    var count = this.data.channelCount;
    if (!count || count < 1) {
      wx.showToast({ title: '通道数量至少为1', icon: 'none' });
      return;
    }

    // 1. 检查 UNID 是否已在当前用户自己的设备列表中（添加更多通道）
    var existingDevices = app.globalData.devices || [];
    var hasExisting = false;
    for (var i = 0; i < existingDevices.length; i++) {
      if (existingDevices[i].unid === unid) { hasExisting = true; break; }
    }
    if (hasExisting) {
      wx.showModal({
        title: '设备已存在',
        content: '该UNID已在你的设备列表中，是否继续添加更多通道？',
        confirmColor: '#007AFF',
        success: function (res) {
          if (res.confirm) {
            self._proceedToStep2();
          }
        }
      });
      return;
    }

    // 2. 检查 UNID 是否已被其他用户绑定（跨用户隔离）
    wx.showLoading({ title: '检查设备ID...' });
    app.callJyApi('checkUnidAvailable', { unid: unid })
      .then(function (res) {
        wx.hideLoading();
        if (res && res.available === false) {
          self._showUnidTaken(res);
          return;
        }
        self._proceedToStep2();
      })
      .catch(function (err) {
        wx.hideLoading();
        if (err && err.available === false) {
          // 真实模式：callJyApi 对 success:false 会 reject
          self._showUnidTaken(err);
        } else {
          // 网络或其他错误 — 降级放行（fail open，避免云函数故障阻断用户）
          wx.showModal({
            title: '无法验证',
            content: '暂时无法验证设备ID是否可用：' + ((err && err.message) || '网络错误') + '\n\n是否仍要继续添加？',
            confirmColor: '#f59e0b',
            success: function (res) {
              if (res.confirm) {
                self._proceedToStep2();
              }
            }
          });
        }
      });
  },

  _proceedToStep2() {
    this.onChannelCountBlur();
    this.setData({ step: 2 });
  },

  _showUnidTaken(res) {
    var msg = (res && res.message) || '该设备已被其他账号绑定';
    if (res && res.ownerNickname) {
      msg += '\n（绑定账号：' + res.ownerNickname + '）';
    }
    wx.showModal({
      title: '设备已被绑定',
      content: msg,
      showCancel: false,
      confirmColor: '#ef4444'
    });
  },

  // ========== 步骤2：通道网格 ==========
  // 点击某个通道数字 → 进入步骤3
  onChannelTap(e) {
    var idx = e.currentTarget.dataset.index;
    var ch = this.data.channels[idx];
    if (!ch) return;
    this.setData({
      step: 3,
      currentChannelIdx: idx,
      chName: ch.name || '',
      chType: ch.type || 'switch',
      chIcon: ch.icon || '🔌',
      chColor: ch.color || '#1890ff',
      chStyleType: ch.styleType || 'slider',
      chEnabled: ch.enabled !== false,
      chUnit: ch.unit || ''
    });
  },

  // 步骤2 → 返回步骤1
  onBackToStep1() {
    this.setData({ step: 1 });
  },

  // 步骤2 → 批量启用所有通道
  onBatchEnable() {
    var channels = (this.data.channels || []).map(function (ch) {
      return Object.assign({}, ch, { enabled: true });
    });
    this.setData({ channels: channels, enabledCount: this._countEnabled(channels) });
    wx.showToast({ title: '已全部启用', icon: 'success', duration: 1200 });
  },

  // 步骤2 → 批量禁用所有通道
  onBatchDisable() {
    var that = this;
    wx.showModal({
      title: '全部禁用？',
      content: '禁用所有通道后，保存时不会创建任何通道设备。您可以稍后再单独启用需要的通道。',
      confirmText: '全部禁用',
      confirmColor: '#EF4444',
      success: function (r) {
        if (!r.confirm) return;
        var channels = (that.data.channels || []).map(function (ch) {
          return Object.assign({}, ch, { enabled: false });
        });
        that.setData({ channels: channels, enabledCount: that._countEnabled(channels) });
        wx.showToast({ title: '已全部禁用', icon: 'none', duration: 1200 });
      }
    });
  },

  // 计算已启用通道数
  _countEnabled(channels) {
    return (channels || []).filter(function (c) { return c && c.enabled; }).length;
  },

  // 步骤3 → 切换启用状态（van-switch 的 bind:change 回调：e.detail 为 checked 值）
  onChSwitchChange(e) {
    var newVal = e.detail;
    var idx = this.data.currentChannelIdx;
    var key = 'channels[' + idx + '].enabled';
    var update = { chEnabled: newVal };
    update[key] = newVal;
    this.setData(update);
    // 重新计算已启用数
    var channels = (this.data.channels || []).map(function (c, i) {
      if (i === idx) return Object.assign({}, c, { enabled: newVal });
      return c;
    });
    this.setData({ enabledCount: this._countEnabled(channels) });
  },

  // 步骤2 → 保存所有设备
  onSaveAll() {
    var self = this;
    var unid = (this.data.unid || '').trim();
    var group = (this.data.group || '').trim() || '默认分组';
    var channels = this.data.channels;

    if (!unid) {
      wx.showToast({ title: '请输入设备UNID', icon: 'none' });
      return;
    }

    var enabledChannels = channels.filter(function (ch) { return ch.enabled; });
    if (enabledChannels.length === 0) {
      wx.showToast({ title: '至少启用一个通道', icon: 'none' });
      return;
    }

    var now = Date.now();
    var platform = this.data.platform;
    // 如果该 UNID 已存在，新通道号从最大已有通道号顺延，避免 channel 重复导致 io 映射错乱
    var existingChs = (app.globalData.devices || []).filter(function (d) { return d.unid === unid; });
    var maxExistingCh = existingChs.reduce(function (m, d) { return Math.max(m, d.channel || 0); }, 0);
    var newDevices = [];
    for (var i = 0; i < channels.length; i++) {
      var ch = channels[i];
      if (!ch.enabled) continue;

      var channelNum = maxExistingCh + i + 1;
      var deviceData = {
        id: 'device_' + now + '_' + i + '_' + Math.random().toString(36).substr(2, 6),
        unid: unid,
        channel: channelNum,
        io: 'io_' + channelNum,
        name: (ch.name || '').trim() || ('通道' + channelNum),
        type: ch.type,
        group: group,
        icon: ch.icon,
        style: { type: ch.styleType, color: ch.color },
        state: false,
        enabled: true
      };
      // 本地网关设备：标记 platform 并写入 MQTT deviceId（即模块标识）
      if (platform === 'ebyte') {
        deviceData.platform = 'ebyte';
        deviceData.deviceId = unid;
        deviceData.boxName = (self.data.boxName || '').trim();
      }
      // 塔石 DTU 设备（Modbus RTU）
      if (platform === 'tastek') {
        deviceData.platform = 'tastek';
        deviceData.deviceId = unid;
        deviceData.boxName = (self.data.boxName || '').trim();
      }
      if (ch.type === 'sensor' && ch.unit) {
        deviceData.unit = ch.unit;
      }
      if (app.normalizeDevice) {
        deviceData = app.normalizeDevice(deviceData);
      }
      newDevices.push(deviceData);
    }

    var devices = app.globalData.devices || [];
    newDevices.forEach(function (d) { devices.push(d); });
    app.globalData.devices = app.normalizeDevices ? app.normalizeDevices(devices) : devices;
    app.saveLocalConfig();

    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.saveDevicesToCloud(app.globalData.devices).catch(function () {});
    }

    wx.showToast({ title: '已添加 ' + newDevices.length + ' 个通道', icon: 'success' });
    setTimeout(function () { wx.navigateBack(); }, 1000);
  },

  // ========== 步骤3：单通道配置 ==========
  onChNameInput(e) {
    this.setData({ chName: e.detail });
  },

  onChTypeSelect(e) {
    var type = e.currentTarget.dataset.type;
    var updates = { chType: type };
    if (type === 'sensor') {
      if (this.data.chIcon === '🔌') { updates.chIcon = '🌡️'; }
      if (!this.data.chUnit) { updates.chUnit = '°C'; }
    }
    this.setData(updates);
  },

  onChIconSelect(e) {
    this.setData({ chIcon: e.currentTarget.dataset.icon });
  },

  onChColorSelect(e) {
    this.setData({ chColor: e.currentTarget.dataset.color });
  },

  onChStyleSelect(e) {
    this.setData({ chStyleType: e.currentTarget.dataset.style });
  },

  onChUnitChange(e) {
    this.setData({ chUnit: this.data.unitList[e.detail.value] });
  },

  // 步骤3 → 保存当前通道配置，返回步骤2
  onChannelConfigDone() {
    var idx = this.data.currentChannelIdx;
    if (idx < 0) {
      this.setData({ step: 2 });
      return;
    }
    var ch = this.data.channels[idx];
    var updated = {
      name: this.data.chName,
      type: this.data.chType,
      icon: this.data.chIcon,
      color: this.data.chColor,
      styleType: this.data.chStyleType,
      enabled: this.data.chEnabled,
      unit: this.data.chUnit,
      configured: true
    };
    var key = 'channels[' + idx + ']';
    var data = {};
    data[key] = updated;
    this.setData(data);
    // 重新计算已启用数
    var channels = this.data.channels.map(function (c, i) {
      return i === idx ? Object.assign({}, c, updated) : c;
    });
    this.setData({ step: 2, currentChannelIdx: -1, enabledCount: this._countEnabled(channels) });
  },

  // 步骤3 → 取消，不保存返回步骤2
  onChannelConfigCancel() {
    this.setData({ step: 2, currentChannelIdx: -1 });
  },

  onCancel() {
    wx.navigateBack();
  },

  onBack() {
    wx.navigateBack();
  },

  // 统一导航栏返回：根据当前步骤决定行为
  onNavBack() {
    if (this.data.step === 1) {
      wx.navigateBack();
    } else if (this.data.step === 2) {
      this.setData({ step: 1 });
    } else if (this.data.step === 3) {
      this.setData({ step: 2, currentChannelIdx: -1 });
    }
  }
});
