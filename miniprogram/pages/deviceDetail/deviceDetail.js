const app = getApp();
const { ICON_OPTIONS, COLOR_OPTIONS } = require('../../utils/bridgeApi.js');

const GROUP_OPTIONS = ['默认分组', '客厅', '卧室', '厨房', '书房', '卫生间', '阳台', '其他'];
const UNIT_OPTIONS = ['°C', '%', 'ppm', 'V', 'A', 'Pa', 'kPa', 'm/s', 'lx', 'dB', 'μg/m³'];

Page({
  data: {
    isMultiChannel: false,
    deviceUnid: '',
    deviceName: '',
    platform: '',
    channels: [],
    onCount: 0,
    totalChannels: 0,
    // 单通道兼容（旧模式）
    device: { style: { type: 'slider', color: '#007AFF' } },
    typeText: '',
    // 设备信息编辑面板
    infoEditorOpen: false,
    editDeviceName: '',
    editGroup: '默认分组',
    groupOptions: GROUP_OPTIONS,
    // 通道编辑面板（名称/类型/单位/图标/颜色 合一）
    channelEditorOpen: false,
    editingChannelId: '',
    chEditName: '',
    chEditType: 'switch',
    chEditUnit: '',
    unitOptions: UNIT_OPTIONS,
    chIcon: '🔌',
    chColor: '#007AFF',
    iconOptions: [],
    colorOptions: [],
    // 独立图标/颜色面板（🎨，对应"带图标版"）
    styleEditorOpen: false,
    styleChannelId: '',
    styleIcon: '🔌',
    styleColor: '#007AFF'
  },

  onLoad(options) {
    if (options.id) {
      this.loadDevice(options.id);
    }
  },

  onShow() {
    if (app.startStatusPolling) app.startStatusPolling();
    this._onStatusUpdate = (devices) => {
      if (this.data.isMultiChannel) {
        this.refreshMultiChannel(devices);
      } else {
        const updatedDevice = devices.find(d => d.id === this.data.device.id);
        if (updatedDevice) {
          this.setData({ device: app.normalizeDevice ? app.normalizeDevice(updatedDevice) : updatedDevice });
        }
      }
    };
    app.onDeviceStatusChange(this._onStatusUpdate);
    // 从后台返回或首次显示时，立即用当前全局数据刷新一次
    const id = this.data.deviceUnid || (this.data.device && this.data.device.id);
    if (id) this.loadDevice(id);
  },

  onHide() {
    if (app.stopStatusPolling) app.stopStatusPolling();
    if (this._onStatusUpdate) { app.offDeviceStatusChange(this._onStatusUpdate); this._onStatusUpdate = null; }
  },

  onUnload() {
    if (this._onStatusUpdate) { app.offDeviceStatusChange(this._onStatusUpdate); this._onStatusUpdate = null; }
  },

  // 加载设备：判断是物理设备 ID（多通道）还是单条记录 ID（单通道）
  loadDevice(id) {
    var allDevices = app.globalData.devices || [];

    // 先尝试按物理设备查找（unid/deviceId 匹配）
    var physDevs = allDevices.filter(function (d) {
      return (d.unid || d.deviceId || d.id) === id;
    });

    if (physDevs.length > 1 || (physDevs.length === 1 && physDevs[0].channel)) {
      // 多通道设备
      this.loadMultiChannel(id, physDevs);
    } else if (physDevs.length === 1) {
      // 单通道设备（如云端接入只有 1 路）
      this.loadSingleChannel(physDevs[0]);
    } else {
      // 按 id 查找（兜底）
      var rawDevice = allDevices.find(function (d) { return d.id === id; });
      if (rawDevice) {
        this.loadSingleChannel(rawDevice);
      } else {
        wx.showToast({ title: '设备不存在', icon: 'none' });
        setTimeout(function () { wx.navigateBack(); }, 1000);
      }
    }
  },

  // 单通道设备
  loadSingleChannel(rawDevice) {
    var device = rawDevice && app.normalizeDevice ? app.normalizeDevice(rawDevice) : rawDevice;
    var typeMap = { switch: '开关', sensor: '传感器', relay: '继电器' };
    this.setData({
      isMultiChannel: false,
      device: device,
      typeText: typeMap[device.type] || '开关'
    });
  },

  // 多通道设备
  loadMultiChannel(unid, records) {
    var norm = records.map(function (r) {
      return app.normalizeDevice ? app.normalizeDevice(r) : r;
    }).sort(function (a, b) {
      return (a.channel || 1) - (b.channel || 1);
    });

    var onCount = norm.filter(function (c) { return c.state === true; }).length;
    var online = norm.some(function (c) { return c.online !== false; });
    var first = norm[0];
    var devName = (first.deviceName && first.deviceName.trim()) ||
      ((first.name || '').indexOf('通道') !== 0 ? first.name : '') ||
      ('电箱 ' + unid);

    this.setData({
      isMultiChannel: true,
      deviceUnid: unid,
      deviceName: devName,
      platform: first.platform || 'juying',
      channels: norm.map(function (c) {
        return {
          id: c.id,
          channel: c.channel || 1,
          name: c.name || ('通道' + (c.channel || 1)),
          icon: c.icon || '🔌',
          state: c.state === true,
          online: c.online !== false,
          color: (c.style && c.style.color) || '#007AFF',
          type: c.type || 'switch'
        };
      }),
      onCount: onCount,
      totalChannels: norm.length,
      device: {
        name: devName, unid: unid,
        style: { type: 'slider', color: (first.style && first.style.color) || '#007AFF' },
        state: onCount > 0, online: online
      }
    });
  },

  refreshMultiChannel(devices) {
    if (!this.data.isMultiChannel) return;
    var key = this.data.deviceUnid;
    var chs = (devices || [])
      .map(function (d) { return app.normalizeDevice ? app.normalizeDevice(d) : d; })
      .filter(function (d) { return (d.unid || d.deviceId || d.id) === key; })
      .sort(function (a, b) { return (a.channel || 1) - (b.channel || 1); });

    if (!chs.length) return;
    var onCount = chs.filter(function (c) { return c.state === true; }).length;
    this.setData({
      channels: chs.map(function (c) {
        return {
          id: c.id, channel: c.channel || 1,
          name: c.name || ('通道' + (c.channel || 1)),
          icon: c.icon || '🔌',
          state: c.state === true, online: c.online !== false,
          color: (c.style && c.style.color) || '#007AFF', type: c.type || 'switch'
        };
      }),
      onCount: onCount,
      'device.state': onCount > 0
    });
  },

  // 单通道切换
  onToggle() {
    if (!this.data.isMultiChannel) {
      app.toggleDevice(this.data.device.id);
    }
  },

  onToggleChannel(e) {
    // van-switch 的 bind:change 回调：e.detail 为 checked 值
    var id = e.currentTarget.dataset.id;
    var desired = e.detail && typeof e.detail.value === 'boolean' ? e.detail.value : undefined;
    if (!id) return;
    app.toggleDevice(id, desired);
  },

  // 添加通道：往该 unid 下新增一条通道记录
  onAddChannel() {
    if (!this.data.isMultiChannel) {
      wx.showToast({ title: '单通道设备不支持', icon: 'none' });
      return;
    }
    var unid = this.data.deviceUnid;
    var all = app.globalData.devices || [];
    var records = all.filter(function (d) { return (d.unid || d.deviceId || d.id) === unid; });
    var maxCh = records.reduce(function (m, r) { return Math.max(m, r.channel || 0); }, 0);
    var newCh = maxCh + 1;
    var tpl = records[0] || {};
    var newRec = {
      id: unid + '_ch' + newCh + '_' + Date.now(),
      unid: unid,
      channel: newCh,
      name: '通道' + newCh,
      type: tpl.type || 'switch',
      state: false,
      online: false,
      platform: tpl.platform || 'juying',
      group: tpl.group || '默认分组',
      deviceName: tpl.deviceName || this.data.deviceName,
      style: tpl.style || { type: 'slider', color: '#007AFF' }
    };
    app.globalData.devices = all.concat(newRec);
    app.saveLocalConfig();
    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.saveDevicesToCloud(app.globalData.devices).catch(function () {});
    }
    this.loadMultiChannel(unid, (app.globalData.devices || []).filter(function (d) { return (d.unid || d.deviceId || d.id) === unid; }));
    wx.showToast({ title: '已添加 通道' + newCh, icon: 'success' });
  },

  // 删除通道：移除该 id 对应记录（至少保留 1 路）
  onDeleteChannel(e) {
    if (!this.data.isMultiChannel) return;
    var self = this;
    var chId = e.currentTarget.dataset.id;
    var ch = (this.data.channels || []).filter(function (c) { return c.id === chId; })[0];
    if (!ch) return;
    if (this.data.totalChannels <= 1) {
      wx.showToast({ title: '至少保留 1 路通道', icon: 'none' });
      return;
    }
    wx.showModal({
      title: '删除通道',
      content: '确定删除「' + ch.name + '」（CH ' + ch.channel + '）吗？',
      confirmColor: '#f5222d',
      success: function (res) {
        if (res.confirm) {
          var unid = self.data.deviceUnid;
          app.globalData.devices = (app.globalData.devices || []).filter(function (d) { return d.id !== chId; });
          app.saveLocalConfig();
          if (!app.globalData.isDemoMode && app.globalData.userInfo) {
            app.saveDevicesToCloud(app.globalData.devices).catch(function () {});
          }
          self.loadMultiChannel(unid, (app.globalData.devices || []).filter(function (d) { return (d.unid || d.deviceId || d.id) === unid; }));
          wx.showToast({ title: '已删除', icon: 'success' });
        }
      }
    });
  },

  // ===== 设备信息编辑（名称 / 分组，单通道附带图标+颜色）=====
  onOpenInfoEditor() {
    if (this.data.isMultiChannel) {
      this.setData({
        infoEditorOpen: true,
        editDeviceName: this.data.deviceName || '',
        editGroup: this._commonGroup() || '默认分组'
      });
    } else {
      var dev = this.data.device || {};
      this.setData({
        infoEditorOpen: true,
        editDeviceName: dev.name || '',
        editGroup: dev.group || '默认分组',
        chIcon: (dev.icon || '🔌'),
        chColor: (dev.style && dev.style.color) || '#007AFF',
        iconOptions: ICON_OPTIONS,
        colorOptions: COLOR_OPTIONS
      });
    }
  },

  _commonGroup() {
    var chs = this.data.channels || [];
    if (!chs.length) return '默认分组';
    var g = chs[0].group;
    for (var i = 1; i < chs.length; i++) {
      if (chs[i].group !== g) return '';
    }
    return g;
  },

  onInfoNameInput(e) { this.setData({ editDeviceName: e.detail }); },
  onInfoGroupInput(e) { this.setData({ editGroup: e.detail }); },
  onInfoGroupSelect(e) { this.setData({ editGroup: e.currentTarget.dataset.group }); },
  onCloseInfoEditor() { this.setData({ infoEditorOpen: false }); },

  onSaveInfo() {
    var self = this;
    var name = (this.data.editDeviceName || '').trim();
    var group = (this.data.editGroup || '').trim() || '默认分组';
    if (!name) { wx.showToast({ title: '名称不能为空', icon: 'none' }); return; }
    var devices = (app.globalData.devices || []).map(function (d) { return Object.assign({}, d); });
    if (this.data.isMultiChannel) {
      var key = this.data.deviceUnid;
      devices = devices.map(function (d) {
        if ((d.unid || d.deviceId || d.id) === key) {
          d.deviceName = name;
          d.group = group;
        }
        return d;
      });
    } else {
      devices = devices.map(function (d) {
        if (d.id === self.data.device.id) {
          d.name = name;
          d.group = group;
          d.icon = self.data.chIcon;
          d.style = Object.assign({}, d.style || {}, { color: self.data.chColor });
        }
        return d;
      });
    }
    this._persist(devices, function () {
      if (self.data.isMultiChannel) {
        self.loadMultiChannel(self.data.deviceUnid, (app.globalData.devices || []).filter(function (d) {
          return (d.unid || d.deviceId || d.id) === self.data.deviceUnid;
        }));
      } else {
        self.loadSingleChannel((app.globalData.devices || []).filter(function (d) { return d.id === self.data.device.id; })[0]);
      }
      self.setData({ infoEditorOpen: false });
      wx.showToast({ title: '已保存', icon: 'success' });
    });
  },

  // ===== 通道编辑（名称 / 类型 / 单位 / 图标 / 颜色）=====
  onOpenChannelEditor(e) {
    var chId = e.currentTarget.dataset.id;
    var ch = (this.data.channels || []).filter(function (c) { return c.id === chId; })[0];
    if (!ch) return;
    this.setData({
      channelEditorOpen: true,
      editingChannelId: chId,
      chEditName: ch.name || '',
      chEditType: ch.type || 'switch',
      chEditUnit: ch.unit || '',
      chIcon: ch.icon || '🔌',
      chColor: ch.color || '#007AFF',
      iconOptions: ICON_OPTIONS,
      colorOptions: COLOR_OPTIONS
    });
  },

  onChEditNameInput(e) { this.setData({ chEditName: e.detail }); },
  onChEditTypeSelect(e) { this.setData({ chEditType: e.currentTarget.dataset.type }); },
  onChEditUnitChange(e) { this.setData({ chEditUnit: this.data.unitOptions[e.detail.value] }); },
  onPickIcon(e) { this.setData({ chIcon: e.currentTarget.dataset.icon }); },
  onPickColor(e) { this.setData({ chColor: e.currentTarget.dataset.color }); },
  onCloseChannelEditor() { this.setData({ channelEditorOpen: false }); },

  onSaveChannel() {
    var self = this;
    var chId = this.data.editingChannelId;
    if (!chId) return;
    var name = (this.data.chEditName || '').trim();
    if (!name) { wx.showToast({ title: '通道名称不能为空', icon: 'none' }); return; }
    var type = this.data.chEditType;
    var unit = type === 'sensor' ? (this.data.chEditUnit || '') : '';
    var icon = this.data.chIcon;
    var color = this.data.chColor;
    var devices = (app.globalData.devices || []).map(function (d) { return Object.assign({}, d); });
    devices = devices.map(function (d) {
      if (d.id === chId) {
        d.name = name;
        d.type = type;
        d.unit = unit;
        d.icon = icon;
        d.style = Object.assign({}, d.style || {}, { color: color, type: d.style ? d.style.type : 'slider' });
      }
      return d;
    });
    this._persist(devices, function () {
      self.loadMultiChannel(self.data.deviceUnid, (app.globalData.devices || []).filter(function (d) {
        return (d.unid || d.deviceId || d.id) === self.data.deviceUnid;
      }));
      self.setData({ channelEditorOpen: false });
      wx.showToast({ title: '已保存', icon: 'success' });
    });
  },

  // ===== 独立图标/颜色面板（🎨，"带图标版"）=====
  onOpenStyleEditor(e) {
    var chId = e.currentTarget.dataset.id;
    var ch = (this.data.channels || []).filter(function (c) { return c.id === chId; })[0];
    if (!ch) return;
    this.setData({
      styleEditorOpen: true,
      styleChannelId: chId,
      styleIcon: ch.icon || '🔌',
      styleColor: ch.color || '#007AFF',
      iconOptions: ICON_OPTIONS,
      colorOptions: COLOR_OPTIONS
    });
  },

  onPickStyleIcon(e) { this.setData({ styleIcon: e.currentTarget.dataset.icon }); },
  onPickStyleColor(e) { this.setData({ styleColor: e.currentTarget.dataset.color }); },
  onCloseStyleEditor() { this.setData({ styleEditorOpen: false }); },

  onSaveStyle() {
    var self = this;
    var chId = this.data.styleChannelId;
    if (!chId) return;
    var icon = this.data.styleIcon;
    var color = this.data.styleColor;
    var devices = (app.globalData.devices || []).map(function (d) { return Object.assign({}, d); });
    devices = devices.map(function (d) {
      if (d.id === chId) {
        d.icon = icon;
        d.style = Object.assign({}, d.style || {}, { color: color, type: d.style ? d.style.type : 'slider' });
      }
      return d;
    });
    this._persist(devices, function () {
      self.loadMultiChannel(self.data.deviceUnid, (app.globalData.devices || []).filter(function (d) {
        return (d.unid || d.deviceId || d.id) === self.data.deviceUnid;
      }));
      self.setData({ styleEditorOpen: false });
      wx.showToast({ title: '已保存', icon: 'success' });
    });
  },

  // 统一写回：本地 + 云端
  _persist(devices, cb) {
    app.globalData.devices = devices;
    app.saveLocalConfig();
    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.saveDevicesToCloud(devices).catch(function () {});
    }
    if (cb) cb();
  },

  onCopyUnid() {
    wx.setClipboardData({
      data: this.data.device.unid || this.data.deviceUnid,
      success: () => { wx.showToast({ title: '已复制', icon: 'success' }); }
    });
  },

  onDelete() {
    var self = this;
    if (this.data.isMultiChannel) {
      wx.showModal({
        title: '确认删除',
        content: '确定删除设备"' + self.data.deviceName + '"及其全部 ' + self.data.totalChannels + ' 路通道吗？',
        confirmColor: '#f5222d',
        success: function (res) {
          if (res.confirm) {
            var key = self.data.deviceUnid;
            app.globalData.devices = (app.globalData.devices || []).filter(
              function (d) { return (d.unid || d.deviceId || d.id) !== key; }
            );
            app.saveLocalConfig();
            if (!app.globalData.isDemoMode && app.globalData.userInfo) {
              app.saveDevicesToCloud(app.globalData.devices).catch(function () {});
            }
            wx.showToast({ title: '已删除', icon: 'success' });
            setTimeout(function () { wx.navigateBack(); }, 1000);
          }
        }
      });
      return;
    }

    wx.showModal({
      title: '确认删除',
      content: '确定要删除"' + self.data.device.name + '"吗？',
      confirmColor: '#f5222d',
      success: function (res) {
        if (res.confirm) {
          var devices = app.globalData.devices.filter(function (d) { return d.id !== self.data.device.id; });
          app.globalData.devices = devices;
          app.saveLocalConfig();
          if (!app.globalData.isDemoMode && app.globalData.userInfo) {
            app.saveDevicesToCloud(devices).catch(function () {});
          }
          wx.showToast({ title: '已删除', icon: 'success' });
          setTimeout(function () { wx.navigateBack(); }, 1000);
        }
      }
    });
  },

  onBack() {
    wx.navigateBack();
  }
});
