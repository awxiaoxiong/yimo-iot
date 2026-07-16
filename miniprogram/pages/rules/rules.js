const app = getApp();
const { LocalStore } = require('../../utils/bridgeApi.js');
const { aggregateByPhysical } = require('../../utils/aggregate.js');

const CONDITION_OPTIONS = [
  { value: 'gt', label: '高于 (>)' },
  { value: 'lt', label: '低于 (<)' },
  { value: 'eq', label: '等于 (=)' }
];

const WEEKDAY_OPTIONS = [
  { value: '1', label: '一' },
  { value: '2', label: '二' },
  { value: '3', label: '三' },
  { value: '4', label: '四' },
  { value: '5', label: '五' },
  { value: '6', label: '六' },
  { value: '7', label: '日' }
];

const REPEAT_OPTIONS = [
  { value: 'daily', label: '每天' },
  { value: 'weekdays', label: '工作日' },
  { value: 'weekends', label: '周末' },
  { value: 'custom', label: '自定义' }
];

function pad(n) { return ('0' + n).slice(-2); }
function beijingDateStr() {
  const d = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}

// 将后端 UTC 时间戳/ISO 字符串/旧 "YYYY-MM-DD HH:MM" 字符串都安全转为北京时间友好文本
// iOS 不支持 "yyyy-MM-dd HH:mm" 格式（new Date 失败），需手动解析
// 关键：老 stamp 格式 "YYYY-MM-DD HH:MM" 来自 todayStamp()=beijingNow() 再读 UTC 方法，
// 即"被 +8h 偏移后再读 UTC 方法"——y/mo/d/h/m 是真实 Beijing 时刻的"UTC 形式"。
// 要还原真实 epoch 必须先 -8h 撤销偏移，否则显示成 Beijing + 16h（差 8 小时）。
function formatLastFired(ts) {
  if (!ts) return '';
  var d = null;
  if (ts instanceof Date) {
    d = ts;
  } else if (typeof ts === 'string') {
    // 旧 stamp 格式 "YYYY-MM-DD HH:MM[:SS]"
    var m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(ts);
    if (m) {
      // 撤销生成时的 +8h 偏移：构造 UTC(y,mo,d,h,mi,sec) 得到的是"被偏移后的 epoch"，
      // 减去 8h 即真实 epoch
      var shiftedEpoch = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
      d = new Date(shiftedEpoch - 8 * 60 * 60 * 1000);
    } else {
      d = new Date(ts);
    }
  } else if (typeof ts === 'number') {
    d = new Date(ts);
  } else if (ts && typeof ts === 'object' && ts.seconds) {
    d = new Date(ts.seconds * 1000);
  } else {
    d = new Date(ts);
  }
  if (!d || isNaN(d.getTime())) return '';
  const bj = new Date(d.getTime() + 8 * 60 * 60 * 1000);
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
  const hhmm = pad(bj.getUTCHours()) + ':' + pad(bj.getUTCMinutes());
  if (bj.getUTCFullYear() === now.getUTCFullYear() &&
      bj.getUTCMonth() === now.getUTCMonth() &&
      bj.getUTCDate() === now.getUTCDate()) {
    return '今天 ' + hhmm;
  }
  return pad(bj.getUTCMonth() + 1) + '-' + pad(bj.getUTCDate()) + ' ' + hhmm;
}

/* 默认示例规则（禁用状态，供用户参考学习，可编辑可删除） */
const DEFAULT_EXAMPLE_RULES = [
  {
    id: 'def_1001', name: '🌡️ 高温自动开启风扇', enabled: false,
    triggerType: 'temp', sourceChannelId: '', triggerCondition: 'gt', thresholdValue: '30',
    actionChannelId: '', actionValue: true, _isDefault: true
  },
  {
    id: 'def_1002', name: '💧 湿度过高自动开除湿机', enabled: false,
    triggerType: 'humidity', sourceChannelId: '', triggerCondition: 'gt', thresholdValue: '75',
    actionChannelId: '', actionValue: true, _isDefault: true
  },
  {
    id: 'def_1003', name: '☀️ 每天早上7点自动开灯', enabled: false,
    triggerType: 'time', timeMode: 'single', repeat: 'daily', repeatDays: [],
    triggerValue: '07:00', actionChannelId: '', actionValue: true, _isDefault: true
  },
  {
    id: 'def_1004', name: '🌙 每晚11点自动关闭设备', enabled: false,
    triggerType: 'time', timeMode: 'single', repeat: 'daily', repeatDays: [],
    triggerValue: '23:00', actionChannelId: '', actionValue: false, _isDefault: true
  },
  {
    id: 'def_1005', name: '🔗 主灯开启时关闭辅灯（互锁）', enabled: false,
    triggerType: 'linkage', sourceChannelId: '', sourceState: 'on', mode: 'interlock',
    actionChannelId: '', actionValue: true, _isDefault: true
  },
  {
    id: 'def_1006', name: '📡 设备上线自动开灯', enabled: false,
    triggerType: 'event', sourceChannelId: '', eventType: 'online',
    actionChannelId: '', actionValue: true, _isDefault: true
  }
];

Page({
  data: {
    activeSubTab: 'time',
    activeSubTabIndex: 0,
    isAddModalOpen: false,
    editingRuleId: '',
    triggeredRuleId: null,

    rules: [],
    devices: [],
    filteredRules: [],

    relayDevices: [],
    actionChannels: [],

    conditionOptions: CONDITION_OPTIONS,
    weekdayOptions: WEEKDAY_OPTIONS,
    repeatOptions: REPEAT_OPTIONS,

    // ===== 编辑草稿 =====
    ruleName: '',
    triggerType: 'time',

    // 定时
    timeMode: 'single',
    repeat: 'daily',
    repeatDays: [],
    repeatDaysMap: {},
    triggerValue: '18:00',
    onTime: '18:00',
    offTime: '22:00',
    onceDate: beijingDateStr(),
    onceTime: '18:00',

    // 传感器
    sourceDeviceIndex: 0,
    sourceChannelIndex: 0,
    sourceChannelId: '',
    triggerConditionIndex: 0,
    thresholdValue: '28',

    // 联动
    sourceState: 'on',
    mode: 'normal',

    // 事件
    eventType: 'online',

    // 动作
    actionDeviceIndex: 0,
    actionChannelIndex: 0,
    actionChannelId: '',
    actionValue: true,
    actionValueVisible: true,

    sourceDevices: [],
    sourceChannels: [],

    // ===== 触发历史面板 =====
    fireLogsModalOpen: false,
    fireLogsRuleName: '',
    fireLogsRuleId: '',
    fireLogsList: [],
    fireLogsLoading: false,

    // ===== 引擎心跳 =====
    engineStatus: null,        // { lastRunAt, lastCheckedAt, lastFired, lastScanned, lastSkipped, lastError, totalRuns, totalFired, lastRuns[], engineVersion }
    engineStatusText: '检测中...', // 顶部面板展示用
    engineStatusAge: -1,        // 上次扫描距今秒数；>120 标灰
    engineStatusLoading: false,
    manualScanning: false,      // 手动扫描按钮的 loading 态
    engineCodeOld: false,       // 旧版云函数（未重传）—— 提示用户去云开发控制台重传
    engineWriteError: '',       // 最近一次心跳写库的错误（collection 不存在等）

    // ===== 调试面板 =====
    debugModalOpen: false,
    debugResult: null,
    debugLoading: false
  },

  // 计算「动作值选择」是否可见（组合开关/互锁时由系统决定，无需用户选）
  _computeActionValueVisible(override) {
    const d = override || this.data;
    const visible = !((d.triggerType === 'time' && d.timeMode === 'pair') ||
                      (d.triggerType === 'linkage' && d.mode === 'interlock'));
    return visible;
  },

  _computeRepeatDaysMap(days) {
    const m = {};
    (days || []).forEach(function (k) { m[k] = true; });
    return m;
  },

  onLoad() { this.loadData(); },

  onShow() {
    if (app.startStatusPolling) app.startStatusPolling();
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    const self = this;
    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.fetchUserConfig().then(() => self.loadData()).catch(() => self.loadData());
    } else {
      this.loadData();
    }
    // 拉取引擎心跳（用户进入规则页立刻能看到定时器是否在跑）
    this.onLoadEngineStatus();
  },

  onHide() {
    if (app.stopStatusPolling) app.stopStatusPolling();
  },

  // 在线且有可控通道的物理设备（动作目标）
  _buildRelayDevices(flat) {
    const phys = aggregateByPhysical(flat);
    return phys.filter(function (p) {
      return p.online && p.channels.some(function (c) {
        return c.type && c.type.indexOf('sensor') !== 0 && c.enabled !== false;
      });
    }).map(function (p) {
      return Object.assign({}, p, { label: p.name + ' (' + p.unid + ')' });
    });
  },

  _buildActionChannels(device) {
    if (!device) return [];
    return device.channels.filter(function (c) {
      return c.type && c.type.indexOf('sensor') !== 0 && c.enabled !== false;
    }).map(function (c) {
      return Object.assign({}, c, { label: '通道 ' + (c.num || c.channel || c._channel || '?') + ' (' + c.name + ')' });
    });
  },

  // 源设备（触发条件所在设备）：传感器=带传感通道；联动=带可控通道；事件=任意设备
  _buildSourceDevices(flat, triggerType) {
    const phys = aggregateByPhysical(flat);
    let list = [];
    if (triggerType === 'temp' || triggerType === 'humidity') {
      list = phys.filter(p => p.channels.some(c => c.type && c.type.indexOf('sensor') === 0));
    } else if (triggerType === 'linkage') {
      list = phys.filter(p => p.channels.some(c => c.type && c.type.indexOf('sensor') !== 0 && c.enabled !== false));
    } else if (triggerType === 'event') {
      list = phys;
    } else {
      list = [];
    }
    return list.map(function (p) {
      return Object.assign({}, p, { label: p.name + ' (' + p.unid + ')' });
    });
  },

  _buildSourceChannels(device, triggerType) {
    if (!device) return [];
    if (triggerType === 'temp' || triggerType === 'humidity') {
      return device.channels.filter(c => c.type && c.type.indexOf('sensor') === 0 && c.enabled !== false)
        .map(c => Object.assign({}, c, { label: '传感通道 ' + (c.num || c.channel || '?') + ' (' + c.name + ')' }));
    }
    // linkage
    return device.channels.filter(c => c.type && c.type.indexOf('sensor') !== 0 && c.enabled !== false)
      .map(c => Object.assign({}, c, { label: '通道 ' + (c.num || c.channel || '?') + ' (' + c.name + ')' }));
  },

  // 根据当前 triggerType 重建源设备/通道列表
  _refreshSourceLists() {
    const { devices, triggerType, sourceDeviceIndex, sourceDevices } = this.data;
    const newSourceDevices = this._buildSourceDevices(devices, triggerType);
    let sdi = Math.min(sourceDeviceIndex, Math.max(0, newSourceDevices.length - 1));
    // 切换分类后旧索引可能指向别的设备，保持最小安全值即可
    if (newSourceDevices.length === 0) sdi = 0;
    const srcDev = newSourceDevices[sdi];
    const sourceChannels = srcDev ? this._buildSourceChannels(srcDev, triggerType) : [];
    this.setData({
      sourceDevices: newSourceDevices,
      sourceDeviceIndex: sdi,
      sourceChannels: sourceChannels,
      sourceChannelIndex: 0,
      sourceChannelId: sourceChannels.length > 0 ? sourceChannels[0].id : ''
    });
  },

  loadData() {
    let rules = (app.globalData.rules || []).slice();
    const flat = (app.globalData.devices || []);

    if (rules.some(r => !r || !r.triggerType)) {
      rules = rules.filter(r => r && r.triggerType);
    }

    let needSeed = true;
    try { needSeed = !wx.getStorageSync('yimo_default_rules_seeded'); } catch (e) { needSeed = true; }
    if (needSeed) {
      const existingIds = rules.map(r => r.id);
      const toAdd = DEFAULT_EXAMPLE_RULES.filter(d => existingIds.indexOf(d.id) === -1);
      if (toAdd.length > 0) rules = rules.concat(toAdd);
      try { wx.setStorageSync('yimo_default_rules_seeded', true); } catch (e) {}
    }

    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.globalData.rules = rules;
      app.saveLocalConfig();
      app.saveRulesToCloud(rules).catch(function () {});
    }

    const relayDevices = this._buildRelayDevices(flat);
    let actionDeviceIndex = 0;
    let actionChannels = [];
    if (relayDevices.length > 0) {
      actionChannels = this._buildActionChannels(relayDevices[0]);
    }

    this.setData({
      rules,
      devices: flat,
      relayDevices,
      actionChannels,
      actionDeviceIndex,
      actionChannelIndex: 0
    });

    this.updateFilteredRules();
  },

  // 将规则映射为展示用文本
  processRules(rules, flat) {
    const flatMap = {};
    const deviceNameByUnid = {};
    (flat || []).forEach(d => {
      if (!d) return;
      flatMap[d.id] = d;
      const key = d.unid || d.deviceId || d.id;
      if (key && !deviceNameByUnid[key]) {
        deviceNameByUnid[key] = (d.deviceName && d.deviceName.trim()) ||
          (d.boxName && d.boxName.trim()) ||
          ((d.name || '').indexOf('通道') !== 0 ? d.name : '') || key;
      }
    });

    function chanName(rec) {
      if (!rec) return '指定通道';
      return rec.name || ('通道 ' + (rec.channel || '?'));
    }
    function repeatText(rule) {
      const rep = rule.repeat || 'daily';
      if (rep === 'daily') return '每天';
      if (rep === 'weekdays') return '工作日';
      if (rep === 'weekends') return '周末';
      if (rep === 'custom') {
        const names = { '1': '一', '2': '二', '3': '三', '4': '四', '5': '五', '6': '六', '7': '日' };
        const days = (rule.repeatDays || []).slice().sort().map(d => names[d]).join('');
        return '每周' + (days || '?');
      }
      return '';
    }

    return rules.map(rule => {
      const targetRec = rule.actionChannelId ? flatMap[rule.actionChannelId] : null;
      const sourceRec = rule.sourceChannelId ? flatMap[rule.sourceChannelId] : null;
      const sourceDevName = sourceRec ? (deviceNameByUnid[sourceRec.unid || sourceRec.deviceId] || '某设备') :
        (rule.sourceChannelId ? (deviceNameByUnid[rule.sourceChannelId] || '指定设备') : '');

      let triggerText = '';
      let triggerIcon = '⏱️';
      if (rule.triggerType === 'time') {
        triggerIcon = '⏱️';
        if (rule.timeMode === 'pair') {
          triggerText = repeatText(rule) + ' ' + (rule.onTime || '--:--') + ' 开 / ' + (rule.offTime || '--:--') + ' 关';
        } else if (rule.timeMode === 'once') {
          triggerText = '单次 ' + (rule.onceAt || '') + ' ' + (rule.actionValue !== false ? '开启' : '关闭');
        } else {
          triggerText = repeatText(rule) + ' ' + (rule.triggerValue || '--:--') + ' ' + (rule.actionValue !== false ? '开启' : '关闭');
        }
      } else if (rule.triggerType === 'temp') {
        triggerIcon = '🌡️';
        const op = rule.triggerCondition === 'gt' ? '高于' : rule.triggerCondition === 'lt' ? '低于' : '等于';
        triggerText = (sourceDevName ? sourceDevName + ' ' : '') + '温度 ' + op + ' ' + rule.thresholdValue + '℃';
      } else if (rule.triggerType === 'humidity') {
        triggerIcon = '💧';
        const op = rule.triggerCondition === 'gt' ? '高于' : rule.triggerCondition === 'lt' ? '低于' : '等于';
        triggerText = (sourceDevName ? sourceDevName + ' ' : '') + '湿度 ' + op + ' ' + rule.thresholdValue + '%';
      } else if (rule.triggerType === 'linkage') {
        triggerIcon = '🔗';
        const srcName = sourceRec ? chanName(sourceRec) : '源通道';
        const tgtName = targetRec ? chanName(targetRec) : '目标通道';
        const arrow = rule.mode === 'interlock' ? '互锁→取相反' : (rule.actionValue !== false ? '开启' : '关闭');
        triggerText = srcName + ' 变' + (rule.sourceState === 'on' ? '开' : '关') + ' → ' + tgtName + ' ' + arrow;
      } else if (rule.triggerType === 'event') {
        triggerIcon = '📡';
        const ev = rule.eventType === 'online' ? '上线' : '离线';
        triggerText = (sourceDevName || '指定设备') + ' ' + ev;
      }

      const actionText = (targetRec ? chanName(targetRec) : '指定通道')
        + ' ➔ ' + (rule.actionValue ? '开启🟢' : '关闭🔴');

      const deviceName = targetRec
        ? (deviceNameByUnid[targetRec.unid || targetRec.deviceId] || '未知设备')
        : '未知设备';

      return Object.assign({}, rule, {
        deviceName: deviceName,
        triggerText: triggerText,
        triggerIcon: triggerIcon,
        actionText: actionText,
        lastFiredText: formatLastFired(rule.lastFired)
      });
    });
  },

  updateFilteredRules() {
    const { rules, devices, activeSubTab } = this.data;
    const processedRules = this.processRules(rules, devices);
    const filtered = processedRules.filter(rule => {
      if (activeSubTab === 'time') return rule.triggerType === 'time';
      if (activeSubTab === 'sensor') return rule.triggerType === 'temp' || rule.triggerType === 'humidity';
      if (activeSubTab === 'linkage') return rule.triggerType === 'linkage';
      if (activeSubTab === 'event') return rule.triggerType === 'event';
      return true;
    });
    this.setData({ filteredRules: filtered });
  },

  onSwitchSubTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (!tab || tab === this.data.activeSubTab) return;
    this._switchTab(tab);
  },

  onTabChange(e) {
    const tab = e.detail.name;
    if (!tab || tab === this.data.activeSubTab) return;
    this._switchTab(tab);
  },

  _switchTab(tab) {
    const tabMap = { time: 0, sensor: 1, linkage: 2, event: 3 };
    this.setData({
      activeSubTab: tab,
      activeSubTabIndex: tabMap[tab] !== undefined ? tabMap[tab] : 0
    });
    this.updateFilteredRules();
  },

  onToggleRule(e) {
    const id = e.currentTarget.dataset.id;
    let newEnabled;
    if (e.detail && typeof e.detail.value === 'boolean') {
      newEnabled = e.detail.value;
    } else {
      const target = this.data.rules.find(r => r.id === id);
      if (!target) return;
      newEnabled = !target.enabled;
    }
    const rules = this.data.rules.map(r => {
      if (r.id === id) return Object.assign({}, r, { enabled: newEnabled });
      return r;
    });
    const target = rules.find(r => r.id === id);
    app.globalData.rules = rules;
    app.saveLocalConfig();
    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.saveRulesToCloud(rules).catch(function () {});
    }
    LocalStore.appendLog('规则【' + (target ? target.name : '') + '】已' + (target && target.enabled ? '启用' : '停用'), 'info');
    this.setData({ rules });
    this.updateFilteredRules();
  },

  onDeleteRule(e) {
    const id = e.currentTarget.dataset.id;
    const rule = this.data.rules.find(r => r.id === id);
    wx.showModal({
      title: '确认删除',
      content: '确定要删除规则「' + (rule ? rule.name : '') + '」吗？',
      confirmColor: '#E11D48',
      success: (res) => {
        if (res.confirm) {
          const rules = this.data.rules.filter(r => r.id !== id);
          app.globalData.rules = rules;
          app.saveLocalConfig();
          if (!app.globalData.isDemoMode && app.globalData.userInfo) {
            app.saveRulesToCloud(rules).catch(function () {});
          }
          LocalStore.appendLog('删除规则【' + (rule ? rule.name : '') + '】', 'warn');
          this.setData({ rules });
          this.updateFilteredRules();
          wx.showToast({ title: '已删除', icon: 'success' });
        }
      }
    });
  },

  onTestTrigger(e) {
    const id = e.currentTarget.dataset.id;
    const rule = this.data.rules.find(r => r.id === id);
    if (!rule || !rule.enabled) return;
    this.executeRuleAction(rule);
    this.setData({ triggeredRuleId: id });
    setTimeout(() => { this.setData({ triggeredRuleId: null }); }, 1500);
  },

  // 模拟触发：仅下发动作部分（与后端 executeRule 同逻辑，按通道记录 id 定位）
  executeRuleAction(rule) {
    const flat = (app.globalData.devices || []).slice();
    let rec = null;
    for (let i = 0; i < flat.length; i++) {
      if (flat[i].id === rule.actionChannelId) { rec = flat[i]; break; }
    }
    if (!rec) {
      wx.showToast({ title: '未找到目标通道', icon: 'none' });
      return;
    }
    const newState = rule.actionValue !== false;
    app.toggleDevice(rec.id, newState)
      .then((res) => {
        if (res.success) {
          LocalStore.appendLog('触发规则【' + rule.name + '】：' + (newState ? '开启' : '关闭') + ' ' + (rec.name || '通道'), 'success');
        }
      });
  },

  // 打开新建：默认触发类型跟随当前子Tab
  onOpenAddModal() {
    const map = { time: 'time', sensor: 'temp', linkage: 'linkage', event: 'event' };
    const triggerType = map[this.data.activeSubTab] || 'time';
    this.resetDraft(triggerType);
  },

  resetDraft(triggerType) {
    const { relayDevices, devices } = this.data;
    const isSensor = triggerType === 'temp' || triggerType === 'humidity';
    const draft = {
      isAddModalOpen: true,
      editingRuleId: '',
      ruleName: '',
      triggerType: triggerType,
      timeMode: 'single',
      repeat: 'daily',
      repeatDays: [],
      repeatDaysMap: {},
      triggerValue: '18:00',
      onTime: '18:00',
      offTime: '22:00',
      onceDate: beijingDateStr(),
      onceTime: '18:00',
      sourceDeviceIndex: 0,
      sourceChannelIndex: 0,
      sourceChannelId: '',
      triggerConditionIndex: 0,
      thresholdValue: triggerType === 'humidity' ? '65' : '28',
      sourceState: 'on',
      mode: 'normal',
      eventType: 'online',
      actionDeviceIndex: 0,
      actionChannelIndex: 0,
      actionChannelId: '',
      actionValue: true,
      actionValueVisible: true
    };

    let actionChannels = [];
    if (relayDevices.length > 0) actionChannels = this._buildActionChannels(relayDevices[0]);

    this.setData(Object.assign({}, draft, {
      relayDevices,
      actionChannels,
      devices
    }));

    this._refreshSourceLists();
    // 默认选中第一个动作通道
    if (actionChannels.length > 0) {
      this.setData({ actionChannelId: actionChannels[0].id });
    }
  },

  onEditRule(e) {
    const id = e.currentTarget.dataset.id;
    const rule = this.data.rules.find(r => r.id === id);
    if (!rule) return;

    const { relayDevices, devices, conditionOptions } = this.data;
    const triggerType = rule.triggerType || 'time';

    let conditionIdx = 0;
    if (rule.triggerCondition) {
      const idx = conditionOptions.findIndex(o => o.value === rule.triggerCondition);
      if (idx >= 0) conditionIdx = idx;
    }

    const draft = {
      isAddModalOpen: true,
      editingRuleId: id,
      ruleName: rule.name || '',
      triggerType: triggerType,
      timeMode: rule.timeMode || 'single',
      repeat: rule.repeat || 'daily',
      repeatDays: rule.repeatDays ? rule.repeatDays.slice() : [],
      triggerValue: rule.triggerValue || '18:00',
      onTime: rule.onTime || '18:00',
      offTime: rule.offTime || '22:00',
      onceDate: (rule.onceAt || '').split(' ')[0] || beijingDateStr(),
      onceTime: (rule.onceAt || '').split(' ')[1] || '18:00',
      sourceDeviceIndex: 0,
      sourceChannelIndex: 0,
      sourceChannelId: rule.sourceChannelId || '',
      triggerConditionIndex: conditionIdx,
      thresholdValue: rule.thresholdValue != null ? String(rule.thresholdValue) : '28',
      sourceState: rule.sourceState || 'on',
      mode: rule.mode || 'normal',
      eventType: rule.eventType || 'online',
      actionDeviceIndex: 0,
      actionChannelIndex: 0,
      actionChannelId: rule.actionChannelId || '',
      actionValue: rule.actionValue !== false,
      repeatDaysMap: this._computeRepeatDaysMap(rule.repeatDays),
      actionValueVisible: this._computeActionValueVisible({
        triggerType: triggerType,
        timeMode: rule.timeMode || 'single',
        mode: rule.mode || 'normal'
      })
    };

    // 定位动作设备/通道索引
    let actionChannels = [];
    if (rule.actionChannelId && relayDevices.length > 0) {
      const adi = relayDevices.findIndex(d => d.channels.some(c => c.id === rule.actionChannelId));
      if (adi >= 0) {
        draft.actionDeviceIndex = adi;
        actionChannels = this._buildActionChannels(relayDevices[adi]);
        const aci = actionChannels.findIndex(c => c.id === rule.actionChannelId);
        if (aci >= 0) draft.actionChannelIndex = aci;
      }
    } else if (relayDevices.length > 0) {
      actionChannels = this._buildActionChannels(relayDevices[0]);
    }

    this.setData(Object.assign({}, draft, { relayDevices, actionChannels, devices }));
    this._refreshSourceLists();

    // 定位源设备/通道索引（事件类 sourceChannelId 存的是设备 unid）
    if (rule.sourceChannelId) {
      const { sourceDevices } = this.data;
      if (triggerType === 'event') {
        const sdi = sourceDevices.findIndex(d => d.unid === rule.sourceChannelId);
        if (sdi >= 0) this.setData({ sourceDeviceIndex: sdi });
      } else {
        const sdi = sourceDevices.findIndex(d => d.channels.some(c => c.id === rule.sourceChannelId));
        if (sdi >= 0) {
          const sch = this._buildSourceChannels(sourceDevices[sdi], triggerType);
          const sci = sch.findIndex(c => c.id === rule.sourceChannelId);
          this.setData({
            sourceDeviceIndex: sdi,
            sourceChannels: sch,
            sourceChannelIndex: sci >= 0 ? sci : 0,
            sourceChannelId: rule.sourceChannelId
          });
        }
      }
    }
  },

  onCloseAddModal() {
    this.setData({ isAddModalOpen: false, editingRuleId: '' });
  },

  noop() {},

  onRuleNameInput(e) { this.setData({ ruleName: e.detail.value }); },

  // 选择触发类型（5 类）
  onSelectTriggerType(e) {
    const type = e.currentTarget.dataset.type;
    this.setData({ triggerType: type, actionValueVisible: this._computeActionValueVisible({ triggerType: type, timeMode: this.data.timeMode, mode: this.data.mode }) });
    if (type === 'humidity') this.setData({ thresholdValue: '65' });
    else if (type === 'temp') this.setData({ thresholdValue: '28' });
    this._refreshSourceLists();
  },

  // ===== 定时相关 =====
  onSelectTimeMode(e) {
    const mode = e.currentTarget.dataset.mode;
    this.setData({ timeMode: mode, actionValueVisible: this._computeActionValueVisible({ triggerType: this.data.triggerType, timeMode: mode, mode: this.data.mode }) });
  },
  onSelectRepeat(e) {
    this.setData({ repeat: e.currentTarget.dataset.repeat });
  },
  onToggleRepeatDay(e) {
    const day = e.currentTarget.dataset.day;
    const days = this.data.repeatDays.slice();
    const i = days.indexOf(day);
    if (i >= 0) days.splice(i, 1); else days.push(day);
    this.setData({ repeatDays: days, repeatDaysMap: this._computeRepeatDaysMap(days) });
  },
  onTriggerValueInput(e) { this.setData({ triggerValue: e.detail.value }); },
  onSingleTimeChange(e) { this.setData({ triggerValue: e.detail.value }); },
  onOnTimeChange(e) { this.setData({ onTime: e.detail.value }); },
  onOffTimeChange(e) { this.setData({ offTime: e.detail.value }); },
  onOnceDateChange(e) { this.setData({ onceDate: e.detail.value }); },
  onOnceTimeChange(e) { this.setData({ onceTime: e.detail.value }); },

  // ===== 传感器相关 =====
  onTriggerConditionChange(e) {
    this.setData({ triggerConditionIndex: parseInt(e.detail.value, 10) || 0 });
  },
  onThresholdInput(e) { this.setData({ thresholdValue: e.detail.value }); },

  // ===== 联动相关 =====
  onSelectSourceState(e) { this.setData({ sourceState: e.currentTarget.dataset.state }); },
  onSelectMode(e) {
    const mode = e.currentTarget.dataset.mode;
    this.setData({ mode: mode, actionValueVisible: this._computeActionValueVisible({ triggerType: this.data.triggerType, timeMode: this.data.timeMode, mode: mode }) });
  },

  // ===== 事件相关 =====
  onSelectEventType(e) { this.setData({ eventType: e.currentTarget.dataset.type }); },

  // ===== 源设备/通道 =====
  onSourceDeviceChange(e) {
    const idx = parseInt(e.detail.value, 10) || 0;
    const { sourceDevices, triggerType } = this.data;
    if (!sourceDevices[idx]) return;
    const sourceChannels = this._buildSourceChannels(sourceDevices[idx], triggerType);
    this.setData({
      sourceDeviceIndex: idx,
      sourceChannels: sourceChannels,
      sourceChannelIndex: 0,
      sourceChannelId: sourceChannels.length > 0 ? sourceChannels[0].id : ''
    });
  },
  onSourceChannelChange(e) {
    const idx = parseInt(e.detail.value, 10) || 0;
    const { sourceChannels } = this.data;
    if (!sourceChannels[idx]) return;
    this.setData({
      sourceChannelIndex: idx,
      sourceChannelId: sourceChannels[idx].id
    });
  },

  // ===== 动作设备/通道 =====
  onActionDeviceChange(e) {
    const idx = parseInt(e.detail.value, 10) || 0;
    const { relayDevices } = this.data;
    if (!relayDevices[idx]) return;
    const actionChannels = this._buildActionChannels(relayDevices[idx]);
    this.setData({
      actionDeviceIndex: idx,
      actionChannels: actionChannels,
      actionChannelIndex: 0,
      actionChannelId: actionChannels.length > 0 ? actionChannels[0].id : ''
    });
  },
  onActionChannelChange(e) {
    const idx = parseInt(e.detail.value, 10) || 0;
    const { actionChannels } = this.data;
    if (!actionChannels[idx]) return;
    this.setData({ actionChannelIndex: idx, actionChannelId: actionChannels[idx].id });
  },
  onSelectActionValue(e) {
    this.setData({ actionValue: e.currentTarget.dataset.val === 'true' });
  },

  onSaveRule() {
    const d = this.data;
    const isEdit = !!d.editingRuleId;
    const t = d.triggerType;

    if (!d.ruleName || !d.ruleName.trim()) {
      wx.showToast({ title: '请填写规则名称', icon: 'none' });
      return;
    }
    if (d.relayDevices.length === 0) {
      wx.showToast({ title: '没有可控制的继电器', icon: 'none' });
      return;
    }
    if (!d.actionChannelId) {
      wx.showToast({ title: '请选择动作目标通道', icon: 'none' });
      return;
    }
    if ((t === 'temp' || t === 'humidity' || t === 'linkage') && !d.sourceChannelId) {
      wx.showToast({ title: '请选择触发源通道', icon: 'none' });
      return;
    }
    if (t === 'event' && d.sourceDevices.length === 0) {
      wx.showToast({ title: '没有可选设备', icon: 'none' });
      return;
    }

    // 构造规则对象（仅保留该类型相关字段）
    const rule = {
      id: d.editingRuleId || ('rule_' + Math.floor(1000 + Math.random() * 9000)),
      name: d.ruleName.trim(),
      enabled: true,
      triggerType: t
    };

    if (t === 'time') {
      rule.timeMode = d.timeMode;
      rule.repeat = d.repeat;
      rule.repeatDays = d.repeat === 'custom' ? d.repeatDays.slice() : [];
      if (d.timeMode === 'single') {
        rule.triggerValue = d.triggerValue;
        rule.actionValue = d.actionValue;
      } else if (d.timeMode === 'pair') {
        rule.onTime = d.onTime;
        rule.offTime = d.offTime;
        rule.actionValue = true;
      } else if (d.timeMode === 'once') {
        rule.onceAt = (d.onceDate + ' ' + d.onceTime).trim();
        rule.actionValue = d.actionValue;
      }
      rule.actionChannelId = d.actionChannelId;
    } else if (t === 'temp' || t === 'humidity') {
      rule.sourceChannelId = d.sourceChannelId;
      rule.triggerCondition = d.conditionOptions[d.triggerConditionIndex].value;
      rule.thresholdValue = String(d.thresholdValue);
      rule.actionChannelId = d.actionChannelId;
      rule.actionValue = d.actionValue;
    } else if (t === 'linkage') {
      rule.sourceChannelId = d.sourceChannelId;
      rule.sourceState = d.sourceState;
      rule.mode = d.mode;
      rule.actionChannelId = d.actionChannelId;
      rule.actionValue = d.mode === 'interlock' ? true : d.actionValue;
    } else if (t === 'event') {
      rule.sourceChannelId = d.sourceDevices[d.sourceDeviceIndex]
        ? d.sourceDevices[d.sourceDeviceIndex].unid : '';
      rule.eventType = d.eventType;
      rule.actionChannelId = d.actionChannelId;
      rule.actionValue = d.actionValue;
    }

    let updatedRules;
    let logMsg;
    const rules = d.rules;
    if (isEdit) {
      const idx = rules.findIndex(r => r.id === d.editingRuleId);
      if (idx >= 0) {
        const old = rules[idx];
        updatedRules = rules.slice();
        updatedRules[idx] = Object.assign({}, old, rule);
        logMsg = '修改规则【' + rule.name + '】';
      } else {
        updatedRules = rules.concat([rule]);
        logMsg = '创建规则【' + rule.name + '】';
      }
    } else {
      updatedRules = rules.concat([rule]);
      logMsg = '创建规则【' + rule.name + '】';
    }

    app.globalData.rules = updatedRules;
    app.saveLocalConfig();
    if (!app.globalData.isDemoMode && app.globalData.userInfo) {
      app.saveRulesToCloud(updatedRules).catch(function () {});
    }
    LocalStore.appendLog(logMsg, 'success');

    this.setData({
      rules: updatedRules,
      isAddModalOpen: false,
      editingRuleId: ''
    });
    this.updateFilteredRules();
    wx.showToast({ title: isEdit ? '已保存' : '规则已保存', icon: 'success' });
  },

  // ===== 触发历史 =====
  onViewFireHistory(e) {
    const id = e.currentTarget.dataset.id;
    const rule = this.data.rules.find(r => r.id === id);
    if (!rule) return;
    this.setData({
      fireLogsModalOpen: true,
      fireLogsRuleName: rule.name || '',
      fireLogsRuleId: id,
      fireLogsList: [],
      fireLogsLoading: true
    });
    const self = this;
    wx.cloud.callFunction({
      name: 'ruleEngine',
      data: { action: 'queryFireLogs', options: { ruleId: id, limit: 30 } }
    }).then(function (res) {
      var logs = ((res && res.result && res.result.logs) || []).map(function (log) {
        // createdAt 是 UTC，转北京时间
        log._timeText = formatLastFired(log.createdAt);
        return log;
      });
      self.setData({ fireLogsList: logs, fireLogsLoading: false });
    }).catch(function () {
      self.setData({ fireLogsLoading: false });
      wx.showToast({ title: '获取日志失败', icon: 'none' });
    });
  },

  onCloseFireLogs() {
    this.setData({ fireLogsModalOpen: false, fireLogsList: [] });
  },

  // ===== 引擎心跳 =====
  // 拉取云端引擎心跳，渲染顶部"引擎状态"面板
  onLoadEngineStatus() {
    const self = this;
    this.setData({ engineStatusLoading: true });
    wx.cloud.callFunction({
      name: 'ruleEngine',
      data: { action: 'getEngineStatus' }
    }).then(function (res) {
      var r = (res && res.result) || {};
      // 旧版云函数没有 getEngineStatus action，调用会落到 runTimeRules 分支，
      // 返回 {success:true, checkedAt, fired, ...}。识别这个形状 → 提示重传。
      if (r && r.success && !r.ok && r.checkedAt && !r.heartbeat && !r.engineVersion) {
        self.setData({
          engineStatusLoading: false,
          engineStatusText: '云函数代码未更新（旧版本）',
          engineStatusAge: -1,
          engineStatus: null,
          engineCodeOld: true
        });
        return;
      }
      var hb = r.heartbeat || null;
      self._applyEngineStatus(hb);
      // 区分"老代码写的心跳（没 engineVersion）"——也要提示
      if (hb && !hb.engineVersion) {
        self.setData({ engineCodeOld: true });
      } else {
        self.setData({ engineCodeOld: false });
      }
    }).catch(function () {
      self.setData({
        engineStatusLoading: false,
        engineStatusText: '心跳拉取失败（云函数未部署？）',
        engineStatusAge: -1
      });
    });
  },

  _applyEngineStatus(hb) {
    var text = '尚未运行';
    var age = -1;
    var writeErr = '';
    if (hb && hb.lastRunAt) {
      var t = new Date(hb.lastRunAt).getTime();
      if (!isNaN(t)) age = Math.max(0, Math.floor((Date.now() - t) / 1000));
      var ago = age < 60 ? age + ' 秒前' : Math.floor(age / 60) + ' 分钟前';
      var checked = hb.lastCheckedAt || '--:--';
      var scanned = hb.lastScanned || 0;
      var fired = hb.lastFired || 0;
      var skipped = hb.lastSkipped || 0;
      text = '上次扫描 ' + ago + ' · 检查点 ' + checked +
             ' · 扫 ' + scanned + ' 用户 / 命中 ' + fired +
             (skipped ? ' / 跳过 ' + skipped : '');
      // 心跳写库时若 lastError 字段有值（云函数里被设为 s.rule + ': ' + s.reason）→ 标灰
      if (hb.lastError) writeErr = hb.lastError;
    }
    this.setData({
      engineStatus: hb,
      engineStatusText: text,
      engineStatusAge: age,
      engineStatusLoading: false,
      engineWriteError: writeErr
    });
  },

  // 立即手动触发一次定时器扫描
  onManualScan() {
    if (this.data.manualScanning) return;
    const self = this;
    this.setData({ manualScanning: true });
    wx.showLoading({ title: '扫描中...', mask: true });
    wx.cloud.callFunction({
      name: 'ruleEngine',
      data: { action: 'manualScan' }
    }).then(function (res) {
      wx.hideLoading();
      self.setData({ manualScanning: false });
      var r = (res && res.result) || {};
      if (r.success) {
        var toastTitle = '已扫 ' + r.fired + ' 条' + (r.fired === 0 ? '（无命中）' : '');
        wx.showToast({ title: toastTitle, icon: r.fired > 0 ? 'success' : 'none', duration: 1600 });
        // 如果心跳写库失败，立刻在面板上提示（因为面板本身会刷新，但用户看不到细节）
        var hb = r.heartbeatWrite;
        if (hb && hb.ok === false) {
          setTimeout(function () {
            wx.showModal({
              title: '心跳写入失败',
              content: (hb.hint || '请检查云函数日志') + '\n\n错误：' + (hb.error || '未知'),
              showCancel: false,
              confirmText: '我知道了'
            });
          }, 1800);
        }
      } else {
        wx.showToast({ title: '扫描失败: ' + (r.error || '未知'), icon: 'none' });
      }
      // 立刻刷新一次心跳
      self.onLoadEngineStatus();
    }).catch(function (e) {
      wx.hideLoading();
      self.setData({ manualScanning: false });
      wx.showToast({ title: '调用失败: ' + (e && e.errMsg || ''), icon: 'none' });
    });
  },

  // 调试：调云端 debugTimeRules 返回当前时间 + 所有 time 规则的详细评估
  onDebugRules() {
    const self = this;
    this.setData({ debugModalOpen: true, debugResult: null, debugLoading: true });
    // 显式传 openid：云函数匿名鉴权下 cloud.getWXContext().openid 可能是空的
    // openid 存在 app.globalData.userInfo.openid（登录时写入），不在 globalData.openid
    var openid = (app && app.globalData && app.globalData.userInfo && app.globalData.userInfo.openid) || '';
    wx.cloud.callFunction({
      name: 'ruleEngine',
      data: { action: 'debugTimeRules', openid: openid }
    }).then(function (res) {
      self.setData({ debugResult: (res && res.result) || {}, debugLoading: false });
    }).catch(function (e) {
      self.setData({
        debugLoading: false,
        debugResult: { error: '调用失败: ' + (e && e.errMsg || '') }
      });
    });
  },

  // 一键复制调试结果（粘给开发者排查）
  onCopyDebugResult() {
    if (!this.data.debugResult) return;
    var text;
    try {
      text = JSON.stringify(this.data.debugResult, null, 2);
    } catch (e) {
      text = String(this.data.debugResult);
    }
    wx.setClipboardData({
      data: text,
      success: function () { wx.showToast({ title: '已复制', icon: 'success' }); }
    });
  },

  onCloseDebugModal() {
    this.setData({ debugModalOpen: false, debugResult: null });
  }
});
