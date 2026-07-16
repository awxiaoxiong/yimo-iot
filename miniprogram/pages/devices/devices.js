/**
 * 设备页 - 数据层迁移到云端扁平模型
 * 数据源：app.globalData.devices（users.devices，一通道一条）
 * 展示：aggregateByPhysical 聚合为「物理设备 → 通道」
 * 控制：app.toggleDevice → 云函数 deviceApi
 * 持久化：app.saveDevicesToCloud（添加/编辑）
 */
const app = getApp();
const { LocalStore, getTheme } = require('../../utils/bridgeApi.js');
const { aggregateByPhysical } = require('../../utils/aggregate.js');

Page({
  data: {
    devices: [],
    filteredDevices: [],
    searchQuery: '',

    isSorting: false,
    selectedIndex: -1,

    isAddOpen: false,
    newName: '',
    newUnid: '',
    newPlatform: 'ebyte', // 'ebyte'=本地网关(Air780E)  'juying'=云端接入(聚英云)
    newChannels: [],
  },

  onLoad() {
    this._loadData();
  },

  onShow() {
    if (app.startStatusPolling) app.startStatusPolling();
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    this._statusHandler = () => this._loadData();
    app.onDeviceStatusChange(this._statusHandler);
    this._loadData();
  },

  onHide() {
    if (app.stopStatusPolling) app.stopStatusPolling();
    if (this._statusHandler) {
      app.offDeviceStatusChange(this._statusHandler);
      this._statusHandler = null;
    }
  },

  onUnload() {
    if (this._statusHandler) {
      app.offDeviceStatusChange(this._statusHandler);
      this._statusHandler = null;
    }
  },

  onPullDownRefresh() {
    this._loadData();
    setTimeout(function () { wx.stopPullDownRefresh(); }, 600);
  },

  _getSignalStrength(rssi) {
    if (rssi >= -70) return { label: '优秀', bars: 4 };
    if (rssi >= -85) return { label: '良好', bars: 3 };
    if (rssi >= -95) return { label: '一般', bars: 2 };
    return { label: '极弱', bars: 1 };
  },

  // 从云端扁平记录重建物理设备聚合列表
  _buildRaw() {
    return aggregateByPhysical(app.globalData.devices || []);
  },

  _loadData() {
    var settings = LocalStore.getSettings();
    var theme = getTheme(settings.themeColor);
    var devices = this._buildRaw();

    this._rawDevices = devices;
    this.setData({
      themeGradientFrom: theme.gradientFrom,
      themeGradientTo: theme.gradientTo,
      themePrimary: theme.primary,
    });
    this._refreshDisplay(devices, this.data.searchQuery);
  },

  _refreshDisplay(devices, searchQuery) {
    var safeDevices = Array.isArray(devices) ? devices : [];
    var query = (searchQuery || '').toLowerCase();

    var filtered = safeDevices.filter(function (d) {
      if (!d) return false;
      var nameMatch = (d.name || '').toLowerCase().indexOf(query) !== -1;
      var idMatch = (d.id || '').indexOf(query) !== -1;
      return nameMatch || idMatch;
    });

    var that = this;
    var displayDevices = filtered.map(function (d) {
      var rssi = d.rssi !== undefined ? d.rssi : -72;
      var sig = that._getSignalStrength(rssi);

      var relayChannels = [];
      var hasSensor = false;
      var temperature = '--';
      var humidity = '--';

      var channels = d.channels || [];
      channels.forEach(function (ch) {
        var isSensor = ch.type && ch.type.indexOf('sensor') === 0;
        if (isSensor) {
          hasSensor = true;
          if (ch.type === 'sensor_temp') {
            temperature = typeof ch.status === 'number' ? ch.status.toFixed(1) : '--';
          } else if (ch.type === 'sensor_humidity') {
            humidity = typeof ch.status === 'number' ? ch.status : '--';
          }
        } else {
          var chEnabled = ch.enabled !== false;  // 默认启用
          // 优先取通道手动配置的 icon/color；其次从 d.style/设备名自动派生
          var chIcon = ch.icon || (d.style && d.style.icon) || '🔌';
          var chColor = (ch.style && ch.style.color) || (d.style && d.style.color) || '#007AFF';
          relayChannels.push({
            id: ch.id,
            num: ch.num,
            name: ch.name,
            state: d.online && ch.status === true,
            enabled: chEnabled,
            icon: chIcon,
            color: chColor,
          });
        }
      });

      return {
        id: d.id,
        name: d.name,
        online: d.online,
        rssi: rssi,
        signalBars: sig.bars,
        signalLabel: sig.label,
        hasRelayChannels: relayChannels.length > 0,
        relayChannels: relayChannels,
        hasSensor: hasSensor,
        temperature: temperature,
        humidity: humidity,
        imei: d.imei || d.id,
        iccid: d.iccid || '',
      };
    });

    // 应用已保存的设备排序顺序（仅 UI 偏好）
    var savedOrder = LocalStore.getDeviceSortOrder();
    if (savedOrder && savedOrder.length > 0) {
      displayDevices.sort(function (a, b) {
        var ai = savedOrder.indexOf(a.id);
        var bi = savedOrder.indexOf(b.id);
        if (ai === -1 && bi === -1) return 0;
        if (ai === -1) return 1;
        if (bi === -1) return -1;
        return ai - bi;
      });
    }

    this.setData({
      devices: safeDevices,
      filteredDevices: displayDevices,
    });
  },

  onSearchInput(e) {
    var value = e.detail.value;
    this.setData({ searchQuery: value });
    this._refreshDisplay(this._rawDevices, value);
  },

  noop() {},

  // ---- 设备排序 ----
  onToggleSort() {
    var isSorting = !this.data.isSorting;
    this.setData({ isSorting, selectedIndex: -1 });
    if (!isSorting) {
      var order = this.data.filteredDevices.map(function (d) { return d.id; });
      LocalStore.saveDeviceSortOrder(order);
    }
  },

  onSortTap(e) {
    var idx = e.detail && e.detail.index !== undefined ? e.detail.index : e.currentTarget.dataset.index;
    var sel = this.data.selectedIndex;
    var list = this.data.filteredDevices.slice();

    if (sel === -1) {
      this.setData({ selectedIndex: idx });
    } else if (sel === idx) {
      this.setData({ selectedIndex: -1 });
    } else {
      var item = list.splice(sel, 1)[0];
      list.splice(idx, 0, item);
      this.setData({ filteredDevices: list, selectedIndex: idx });
      var order = list.map(function (d) { return d.id; });
      LocalStore.saveDeviceSortOrder(order);
      this._applySortToRaw(order);
    }
  },

  _applySortToRaw(order) {
    var raw = this._rawDevices.slice();
    raw.sort(function (a, b) {
      var ai = order.indexOf(a.id);
      var bi = order.indexOf(b.id);
      if (ai === -1 && bi === -1) return 0;
      if (ai === -1) return 1;
      if (bi === -1) return -1;
      return ai - bi;
    });
    this._rawDevices = raw;
  },

  // 开关通道：统一走 app.toggleDevice（已内置乐观更新/回滚/防抖动）
  onToggleChannel(e) {
    var detail = e.detail || {};
    var channelId = detail.id || e.currentTarget.dataset.channelId;
    var desired = typeof detail.value === 'boolean' ? detail.value : 
                  typeof detail.isOn === 'boolean' ? !detail.isOn : undefined;
    if (!channelId) return;
    app.toggleDevice(channelId, desired)
      .then(function (res) {
        if (res.success) {
          LocalStore.appendLog((res.state ? '开启' : '关闭') + ' ' + (res.name || '通道'), 'success');
        }
      });
  },

  // 设备卡普通模式点击 → 进入设备详情独立页（统一编辑入口）
  onOpenDetail(e) {
    var id = e.detail && e.detail.id ? e.detail.id : e.currentTarget.dataset.id;
    if (!id) return;
    if (this.data.isSorting) return;
    wx.navigateTo({ url: '/pages/deviceDetail/deviceDetail?id=' + id });
  },

  // 删除设备：二次确认 → 从本地+云端移除该设备所有通道记录
  onDeleteDevice(e) {
    var detail = e.detail || {};
    var id = detail.id || e.currentTarget.dataset.id;
    var name = detail.name || e.currentTarget.dataset.name || '该设备';
    var that = this;

    wx.showModal({
      title: '确认删除',
      content: '确定要删除「' + name + '」吗？删除后所有通道配置将清除且无法恢复。',
      confirmText: '删除',
      confirmColor: '#EF4444',
      success: function (res) {
        if (!res.confirm) return;

        // 从聚合原始数据中移除
        var raw = that._rawDevices.slice();
        raw = raw.filter(function (d) { return d.id !== id; });
        that._rawDevices = raw;

        // 从云端扁平记录中移除同 unid 的所有通道
        var flat = (app.globalData.devices || []).slice();
        var targetUnid = id;  // 聚合后的 id = unid/deviceId
        var remaining = flat.filter(function (f) {
          return (f.unid || '') !== targetUnid && (f.deviceId || '') !== targetUnid;
        });

        app.globalData.devices = app.normalizeDevices(remaining);
        app.saveLocalConfig();

        if (!app.globalData.isDemoMode && app.globalData.userInfo) {
          app.saveDevicesToCloud(app.globalData.devices).catch(function () {});
        }

        LocalStore.appendLog('删除设备: ' + name, 'warn');

        that._refreshDisplay(raw, that.data.searchQuery);
        wx.showToast({ title: '已删除', icon: 'success' });
      }
    });
  },

  onAlignJuyingNames() {
    wx.showToast({ title: '功能开发中', icon: 'none' });
  },

  onOpenAddModal() {
    var defaultChannels = [];
    for (var i = 1; i <= 4; i++) {
      defaultChannels.push({ num: i, name: '通道 ' + i });
    }
    this.setData({
      isAddOpen: true,
      newName: '',
      newUnid: '',
      newPlatform: 'ebyte',
      newChannels: defaultChannels,
    });
  },

  // 添加抽屉：接入平台切换（云端接入=聚英云 / 本地网关=Air780E）
  onPlatformSelect(e) {
    this.setData({ newPlatform: e.currentTarget.dataset.platform });
  },

  _nextChannelNum() {
    var chs = this.data.newChannels;
    if (chs.length === 0) return 1;
    return chs[chs.length - 1].num + 1;
  },

  onAddNewChannel() {
    var chs = this.data.newChannels.slice();
    if (chs.length >= 16) return;
    chs.push({ num: this._nextChannelNum(), name: '通道 ' + this._nextChannelNum() });
    this.setData({ newChannels: chs });
  },

  onRemoveNewChannel(e) {
    var idx = e.currentTarget.dataset.index;
    var chs = this.data.newChannels.slice();
    if (chs.length <= 1) return;
    chs.splice(idx, 1);
    chs.forEach(function (ch, i) { ch.num = i + 1; });
    this.setData({ newChannels: chs });
  },

  onNewChannelNameInput(e) {
    var idx = e.currentTarget.dataset.index;
    var val = e.detail.value;
    var chs = this.data.newChannels.slice();
    if (chs[idx]) chs[idx].name = val;
    this.setData({ newChannels: chs });
  },

  onCloseAddModal() {
    this.setData({ isAddOpen: false });
  },

  onNameInput(e) {
    this.setData({ newName: e.detail.value });
  },

  onUnidInput(e) {
    this.setData({ newUnid: e.detail.value });
  },

  onScanUnid() {
    var that = this;
    if (!wx.scanCode) {
      wx.showToast({ title: '当前环境不支持扫码', icon: 'none' });
      return;
    }
    wx.scanCode({
      onlyCamera: true,
      scanType: ['qrCode', 'barCode'],
      success: function (res) {
        var raw = (res && res.result) ? String(res.result).trim() : '';
        if (!raw) {
          wx.showToast({ title: '未识别到内容', icon: 'none' });
          return;
        }
        // 智能解析：聚英云设备码可能以多种形式出现在 QR 中
        // 1) 纯 unid: JY452603353v9PvU
        // 2) URL 末段: https://oauthapi.iot02.com/device/JY452603353v9PvU
        // 3) JSON: {"unid":"JY452603353v9PvU","type":"dam"}
        // 4) 带分隔符: JY-4526-0335-3v9PvU / JY 4526 0335 3v9PvU
        var unid = '';
        // 3) JSON 优先
        if (raw.charAt(0) === '{') {
          try {
            var obj = JSON.parse(raw);
            unid = (obj.unid || obj.UNID || obj.deviceId || obj.device_id || obj.sn || obj.SN || '').toString().trim();
          } catch (e) { /* 解析失败继续往下 */ }
        }
        // 1) 纯 unid（16 字符 JY 前缀 + 14 个字母数字）
        if (!unid) {
          var m = raw.match(/[Jj][Yy]\d{4}[A-Za-z0-9]{10,12}/);
          if (m) unid = m[0];
        }
        // 2) URL 末段兜底
        if (!unid) {
          try {
            var url = new URL(raw);
            var lastSeg = url.pathname.split('/').filter(Boolean).pop() || '';
            unid = lastSeg;
          } catch (e) { /* 不是 URL */ }
        }
        // 4) 去常见分隔符
        if (unid) unid = unid.replace(/[-_\s]/g, '');

        if (!unid || !/^[A-Za-z0-9_\-]{3,32}$/.test(unid)) {
          wx.showModal({
            title: '扫码内容无法识别',
            content: '扫到的内容:\n' + raw.substring(0, 80) + (raw.length > 80 ? '...' : '') + '\n\n请手动输入设备 UNID。',
            showCancel: false,
            confirmText: '我知道了'
          });
          return;
        }
        that.setData({ newUnid: unid });
        wx.showToast({ title: '已填入设备码: ' + unid, icon: 'success', duration: 2000 });
      },
      fail: function () {
        wx.showToast({ title: '扫码已取消', icon: 'none' });
      }
    });
  },

  // 添加设备：写入云端扁平模型
  // platform='ebyte' → 本地网关(Air780E自建)；platform='juying' → 云端接入(聚英云存量)
  onSubmitAdd() {
    var newName = this.data.newName.trim();
    var newUnid = this.data.newUnid.trim();
    var platform = this.data.newPlatform || 'ebyte';

    if (!newName) {
      wx.showToast({ title: '请输入设备昵称', icon: 'none' });
      return;
    }
    if (!newUnid) {
      wx.showToast({ title: platform === 'juying' ? '请输入设备UNID' : '请输入设备标识', icon: 'none' });
      return;
    }
    // 格式校验：本地网关强制 YIMO 前缀；云端接入放宽聚英 UNID 规则
    if (platform === 'ebyte') {
      if (!/^YIMO-[A-Za-z0-9]{4,12}$/.test(newUnid)) {
        wx.showToast({ title: '设备码格式应为 YIMO-XXXXXX', icon: 'none' });
        return;
      }
    } else {
      if (!/^[A-Za-z0-9_\-]{3,32}$/.test(newUnid)) {
        wx.showToast({ title: 'UNID 格式应为 3-32 位字母/数字', icon: 'none' });
        return;
      }
    }

    var flat = (app.globalData.devices || []).slice();
    var dup = flat.some(function (d) { return (d.unid || '') === newUnid; });
    if (dup) {
      wx.showToast({ title: '该设备码已添加过', icon: 'none' });
      return;
    }

    var now = Date.now();
    var newRecords = [];
    var rawChannels = this.data.newChannels || [];
    for (var i = 0; i < rawChannels.length; i++) {
      var ch = rawChannels[i];
      var rec = {
        id: 'device_' + now + '_' + i + '_' + Math.random().toString(36).substr(2, 6),
        unid: newUnid,
        channel: ch.num,
        io: 'io_' + ch.num,
        name: (ch.name || ('通道 ' + ch.num)).trim() || ('通道 ' + ch.num),
        type: 'relay',
        group: '默认分组',
        icon: '🔌',
        style: { type: 'slider', color: '#007AFF' },
        state: false,
        enabled: true,
        platform: platform,
      };
      // 本地网关设备：标记 MQTT deviceId 与电箱名
      if (platform === 'ebyte') {
        rec.deviceId = newUnid;
        rec.boxName = newName;
      }
      newRecords.push(rec);
    }

    newRecords.forEach(function (r) { flat.push(r); });
    app.globalData.devices = app.normalizeDevices(flat);
    app.saveLocalConfig();
    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.saveDevicesToCloud(app.globalData.devices).catch(function () {});
    }

    LocalStore.appendLog('绑定新硬件: ' + newName, 'success');

    this.setData({ isAddOpen: false });
    this._rawDevices = this._buildRaw();
    this._refreshDisplay(this._rawDevices, this.data.searchQuery);
    wx.showToast({ title: '绑定成功', icon: 'success' });
  },
});
