const app = getApp();
const { LocalStore, getDeviceIcon, getIconByName, getDeviceColor } = require('../../utils/bridgeApi.js');

Page({
  data: {
    greeting: '',
    totalDevices: 0,
    onlineCount: 0,
    channelsCount: 0,
    activeChannels: 0,
    currentTemp: '--',
    tempPercent: 0,
    currentHumidity: '--',
    humidityPercent: 0,
    totalPower: 22,
    powerPercent: 0,
    hasTempSensor: false,
    hasHumiditySensor: false,
    hasAnySensor: false,
    envCollapsed: false,  // 无传感器时默认折叠
    channelList: [],
    isSorting: false,
    draggingIndex: -1,
    selectedIndex: -1,
    // 场景（手动一键联动）
    scenes: [],
    sceneEditorOpen: false,
    editingSceneId: '',
    sceneName: '',
    sceneIcon: '🎬',
    sceneChannels: [],
  },

  onLoad() {
    this.loadData();
  },

  onShow() {
    // 启动设备实时状态轮询（WebSocket 优先，失败回退轮询）
    if (app.startStatusPolling) app.startStatusPolling();
    // 注册设备状态变更监听：云函数/WebSocket 推送刷新后实时重渲染
    this._statusHandler = () => this.loadData();
    app.onDeviceStatusChange(this._statusHandler);
    this.loadData();
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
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

  loadData() {
    // ===== 真实数据源：云端扁平通道记录（users.devices，一通道一条） =====
    const flat = (app.globalData.devices || []).slice();
    const controllable = flat.filter(d => d && d.type !== 'sensor');

    const hour = new Date().getHours();
    let greeting = '晚上好';
    if (hour < 5) greeting = '深夜好';
    else if (hour < 11) greeting = '早上好';
    else if (hour < 13) greeting = '中午好';
    else if (hour < 17) greeting = '下午好';

    // 物理设备 = 不同 unid；仅统计在线设备
    const physOnline = {};
    flat.forEach(d => {
      if (d && d.type !== 'sensor' && d.online !== false) {
        physOnline[d.unid || d.deviceId || d.id] = true;
      }
    });
    const totalDevices = Object.keys(physOnline).length || controllable.length;
    const onlineCount = Object.keys(physOnline).length;

    let channelsCount = 0;
    let activeChannelsCount = 0;
    flat.forEach(d => {
      if (d && d.type !== 'sensor' && d.enabled !== false) {
        channelsCount++;
        if (d.state === true) activeChannelsCount++;
      }
    });

    // 传感器：温度 / 湿度（兼容 type='sensor_temp'/'sensor_humidity' 及旧 'sensor' 类型）
    let tempSensor = null;
    let humiditySensor = null;
    flat.forEach(d => {
      if (d && d.type === 'sensor_temp') tempSensor = d;
      else if (d && d.type === 'sensor') {
        // 旧 mock 数据用 type='sensor'，按名称或 value 判断
        const n = (d.name || '').toLowerCase();
        if (n.includes('温') || n.includes('temp')) tempSensor = tempSensor || d;
        else if (!humiditySensor) humiditySensor = d;
      }
      if (d && d.type === 'sensor_humidity') humiditySensor = d;
    });

    // 优先读 .state，其次读 .value（适配 mergeCloudDeviceState 写入的 ai 值）
    const hasTemp = !!(tempSensor && (tempSensor.state != null || tempSensor.value != null));
    const hasHum = !!(humiditySensor && (humiditySensor.state != null || humiditySensor.value != null));

    const currentTemp = hasTemp
      ? Number(tempSensor.state != null ? tempSensor.state : tempSensor.value).toFixed(1)
      : '--';
    const tempPercent = hasTemp ? Math.min(100, Math.max(0, (Number(currentTemp) / 40) * 100)) : 0;

    const currentHumidity = hasHum
      ? Number(humiditySensor.state != null ? humiditySensor.state : humiditySensor.value).toFixed(0)
      : '--';
    const humidityPercent = hasHum ? Math.min(100, Math.max(0, Number(currentHumidity))) : 0;

    let totalPower = 22;
    flat.forEach(d => {
      if (d && d.state === true) {
        const n = d.name || '';
        if (n.includes('空调')) totalPower += 1150;
        else if (n.includes('灯')) totalPower += 24;
        else if (n.includes('电视')) totalPower += 85;
        else if (n.includes('加湿') || n.includes('插座')) totalPower += 45;
        else totalPower += 10;
      }
    });
    const powerPercent = Math.min(100, Math.max(0, (totalPower / 1500) * 100));

    // 快捷控制通道列表（仅在线、已启用、非传感器）
    const channelList = [];
    flat.forEach(d => {
      if (d && d.type !== 'sensor' && d.enabled !== false && d.online !== false) {
        const isOn = d.state === true;
        const n = d.name || '';

        // 图标：手动配置优先（d.icon），否则按名称/类型自动匹配
        let icon = d.icon;
        if (!icon || icon === '🔌') {
          icon = getIconByName(n, isOn) || getDeviceIcon(d.type, isOn);
        }

        // 颜色：手动配置优先（d.style.color），否则按类型/名称自动匹配
        const iconColor = (d.style && d.style.color) || getDeviceColor(d.type, n);

        const deviceName = d.deviceName || d.boxName || d.group || d.unid || '';
        channelList.push({
          id: d.id,                              // 通道记录 id（控制时用）
          deviceId: d.unid || d.deviceId,       // 物理设备 unid
          name: n,
          num: d.channel,
          icon: icon,
          iconColor: iconColor,
          isOn: isOn,
          deviceName: deviceName,
        });
      }
    });

    // 应用已保存的排序顺序（localStorage 仅存 UI 偏好）
    const savedOrder = LocalStore.getChannelSortOrder();
    if (savedOrder && savedOrder.length > 0) {
      channelList.sort((a, b) => {
        const ai = savedOrder.indexOf(a.id);
        const bi = savedOrder.indexOf(b.id);
        if (ai !== -1 && bi !== -1) return ai - bi;
        if (ai !== -1) return -1;
        if (bi !== -1) return 1;
        return 0;
      });
    }

    this.setData({
      greeting,
      totalDevices,
      onlineCount,
      channelsCount,
      activeChannels: activeChannelsCount,
      currentTemp,
      tempPercent,
      currentHumidity,
      humidityPercent,
      hasTempSensor: hasTemp,
      hasHumiditySensor: hasHum,
      hasAnySensor: hasTemp || hasHum,
      envCollapsed: !(hasTemp || hasHum),  // 无传感器时默认折叠
      totalPower,
      powerPercent,
      channelList,
      scenes: (app.globalData.scenes || []),
    });
  },

  // 快捷开关：统一走 app.toggleDevice（已内置乐观更新/回滚/防抖动）
  // 支持组件事件格式 { id, isOn } 或 { id, value }
  toggleChannel(e) {
    const detail = e.detail || {};
    const channelId = detail.id || e.currentTarget.dataset.channelId;
    const desired = typeof detail.value === 'boolean' ? detail.value : 
                    typeof detail.isOn === 'boolean' ? !detail.isOn : undefined;
    if (!channelId) return;
    app.toggleDevice(channelId, desired)
      .then((res) => {
        if (res.success) {
          LocalStore.appendLog('[控制中心] 远程下发: ' + (res.name || '通道') + ' -> ' + (res.state ? '开启' : '关闭'), 'success');
        }
      });
  },

  // ========== 场景（手动一键联动） ==========

  // 点击场景卡片：依次下发所有动作
  onTapScene(e) {
    const id = e.detail && e.detail.id ? e.detail.id : e.currentTarget.dataset.id;
    const scenes = app.globalData.scenes || [];
    const scene = scenes.find(s => s.id === id);
    if (!scene || !scene.actions || scene.actions.length === 0) return;

    const flat = app.globalData.devices || [];
    let done = 0;
    let failCount = 0;
    const total = scene.actions.length;

    scene.actions.forEach(a => {
      const rec = flat.find(d => d.id === a.id || (d.unid === a.unid && d.channel === a.channel));
      if (!rec) {
        done++;
        failCount++;
        if (done === total) {
          wx.showToast({ title: failCount > 0 ? '部分动作失败' : '场景已执行', icon: failCount > 0 ? 'none' : 'success' });
        }
        return;
      }
      app.toggleDevice(rec.id, !!a.on)
        .then(() => {
          done++;
          if (done === total) {
            wx.showToast({ title: failCount > 0 ? '部分动作失败' : '场景已执行', icon: failCount > 0 ? 'none' : 'success' });
          }
        })
        .catch(() => {
          done++;
          failCount++;
          if (done === total) {
            wx.showToast({ title: '部分动作失败', icon: 'none' });
          }
        });
    });
    LocalStore.appendLog('执行场景【' + scene.name + '】(' + total + ' 个动作)', 'success');
  },

  // 打开场景编辑器（新建）
  onOpenSceneEditor() {
    const flat = (app.globalData.devices || []).slice();
    const sceneChannels = flat
      .filter(d => d && d.type !== 'sensor' && d.enabled !== false)
      .map(d => ({
        id: d.id,
        unid: d.unid || d.deviceId,
        channel: d.channel,
        name: d.name,
        deviceName: d.deviceName || d.boxName || d.group || d.unid || '',
        target: ''  // '', 'on', 'off'
      }));
    this.setData({
      sceneEditorOpen: true,
      editingSceneId: '',
      sceneName: '',
      sceneIcon: '🎬',
      sceneChannels
    });
  },

  onCloseSceneEditor() {
    this.setData({ sceneEditorOpen: false });
  },

  onSceneNameInput(e) {
    this.setData({ sceneName: e.detail.value });
  },

  onSceneIconInput(e) {
    this.setData({ sceneIcon: e.detail.value });
  },

  onSceneChannelTarget(e) {
    const idx = e.currentTarget.dataset.idx;
    const val = e.currentTarget.dataset.val;
    const key = 'sceneChannels[' + idx + '].target';
    this.setData({ [key]: val });
  },

  // 保存场景（新建/编辑统一）
  onSaveScene() {
    const { sceneName, sceneIcon, sceneChannels, editingSceneId } = this.data;
    if (!sceneName || !sceneName.trim()) {
      wx.showToast({ title: '请填写场景名称', icon: 'none' });
      return;
    }
    const actions = sceneChannels
      .filter(c => c.target === 'on' || c.target === 'off')
      .map(c => ({
        channelId: c.id,
        unid: c.unid,
        channel: c.channel,
        name: c.name,
        deviceName: c.deviceName,
        on: c.target === 'on'
      }));
    if (actions.length === 0) {
      wx.showToast({ title: '至少选择一个要控制的通道', icon: 'none' });
      return;
    }

    let scenes = (app.globalData.scenes || []).slice();
    if (editingSceneId) {
      scenes = scenes.map(s => s.id === editingSceneId
        ? Object.assign({}, s, { name: sceneName, icon: sceneIcon, actions })
        : s);
    } else {
      scenes = scenes.concat([{
        id: 'scene_' + Date.now(),
        name: sceneName,
        icon: sceneIcon || '🎬',
        actions
      }]);
    }

    app.globalData.scenes = scenes;
    app.saveLocalConfig();
    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.saveScenesToCloud(scenes).catch(function () {});
    }
    LocalStore.appendLog('保存场景【' + sceneName + '】', 'success');

    this.setData({ sceneEditorOpen: false, scenes });
    wx.showToast({ title: '已保存', icon: 'success' });
  },

  onToggleSort() {
    const isSorting = !this.data.isSorting;
    this.setData({ isSorting, draggingIndex: -1, selectedIndex: -1 });
    if (!isSorting) {
      const order = this.data.channelList.map(ch => ch.id);
      LocalStore.saveChannelSortOrder(order);
    }
  },

  noop() {},
  noop2() {},

  // 点选排序：点一张选中，再点另一张插入到那里
  onSortTap(e) {
    if (!this.data.isSorting) return;
    const idx = e.currentTarget.dataset.index;
    const sel = this.data.selectedIndex;
    if (sel === -1) {
      this.setData({ selectedIndex: idx });
    } else if (sel === idx) {
      this.setData({ selectedIndex: -1 });
    } else {
      const list = this.data.channelList.slice();
      const [moved] = list.splice(sel, 1);
      list.splice(idx, 0, moved);
      this.setData({ channelList: list, selectedIndex: -1 });
      LocalStore.saveChannelSortOrder(list.map(c => c.id));
    }
  },

  // 拖拽排序：手指按下记录起始位置并测量卡片尺寸
  onSortTouchStart(e) {
    if (!this.data.isSorting) return;
    const index = e.currentTarget.dataset.index;
    const t = e.touches[0];
    wx.createSelectorQuery().in(this)
      .select('.channels-grid').boundingClientRect()
      .select('.channel-card').boundingClientRect()
      .exec(res => {
        const grid = res[0];
        const card = res[1];
        if (!grid || !card) return;
        this._sort = {
          index,
          gridTop: grid.top,
          gridLeft: grid.left,
          gridWidth: grid.width,
          cardHeight: card.height,
          dragging: true,
        };
        this.setData({ draggingIndex: index });
      });
  },

  // 拖拽中：根据手指位置实时计算目标格并插入
  onSortTouchMove(e) {
    const s = this._sort;
    if (!s || !s.dragging) return;
    const t = e.touches[0];
    const col = t.clientX < (s.gridLeft + s.gridWidth / 2) ? 0 : 1;
    let row = Math.floor((t.clientY - s.gridTop) / s.cardHeight);
    const total = this.data.channelList.length;
    const maxRow = Math.ceil(total / 2) - 1;
    row = Math.max(0, Math.min(maxRow, row));
    let target = row * 2 + col;
    target = Math.max(0, Math.min(total - 1, target));
    if (target !== s.index) {
      const list = this.data.channelList.slice();
      const [moved] = list.splice(s.index, 1);
      list.splice(target, 0, moved);
      s.index = target;
      this.setData({ channelList: list });
    }
  },

  // 拖拽结束：清除状态并保存顺序
  onSortTouchEnd() {
    const s = this._sort;
    if (!s) return;
    s.dragging = false;
    this._sort = null;
    this.setData({ draggingIndex: -1 });
    LocalStore.saveChannelSortOrder(this.data.channelList.map(c => c.id));
  },

  onToggleEnv() {
    this.setData({ envCollapsed: !this.data.envCollapsed });
  },

  goToDevices() {
    wx.switchTab({ url: '/pages/devices/devices' });
  },
});
