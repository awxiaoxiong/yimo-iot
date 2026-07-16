/**
 * 本地持久化 / 主题色 / 设备图标 工具
 *
 * 历史说明：早期版本曾内置 BridgeApi 直接请求本地桥接服务
 * (http://localhost:8787)。现已统一为「云函数 callJyApi → deviceApi」
 * 控制链路，前端不再直连任何外部地址，故移除该网络模块。
 */

/* ============================================
   主题色系统 - 1:1 对齐 yimo-main THEME_COLORS
   ============================================ */
const THEME_COLORS = [
  { id: 'ios-blue', name: 'iOS 蓝', primary: '#007AFF', gradientFrom: '#007AFF', gradientTo: '#5856D6', bgLight: 'rgba(0, 122, 255, 0.08)', border: 'rgba(0, 122, 255, 0.2)', activeBg: '#007AFF' },
  { id: 'purple', name: '浪漫紫', primary: '#9333EA', gradientFrom: '#9333EA', gradientTo: '#4338CA', bgLight: 'rgba(147, 51, 234, 0.08)', border: 'rgba(147, 51, 234, 0.2)', activeBg: '#9333EA' },
  { id: 'blue', name: '科技蓝', primary: '#2563EB', gradientFrom: '#2563EB', gradientTo: '#0369A1', bgLight: 'rgba(37, 99, 235, 0.08)', border: 'rgba(37, 99, 235, 0.2)', activeBg: '#2563EB' },
  { id: 'green', name: '生机绿', primary: '#059669', gradientFrom: '#059669', gradientTo: '#0F766E', bgLight: 'rgba(5, 150, 105, 0.08)', border: 'rgba(5, 150, 105, 0.2)', activeBg: '#059669' },
  { id: 'orange', name: '活力橙', primary: '#F97316', gradientFrom: '#F97316', gradientTo: '#D97706', bgLight: 'rgba(249, 115, 22, 0.08)', border: 'rgba(249, 115, 22, 0.2)', activeBg: '#F97316' },
  { id: 'red', name: '热情红', primary: '#E11D48', gradientFrom: '#E11D48', gradientTo: '#BE123C', bgLight: 'rgba(225, 29, 72, 0.08)', border: 'rgba(225, 29, 72, 0.2)', activeBg: '#E11D48' },
  { id: 'teal', name: '青碧色', primary: '#0D9488', gradientFrom: '#0D9488', gradientTo: '#059669', bgLight: 'rgba(13, 148, 136, 0.08)', border: 'rgba(13, 148, 136, 0.2)', activeBg: '#0D9488' },
  { id: 'pink', name: '蔷薇粉', primary: '#DB2777', gradientFrom: '#DB2777', gradientTo: '#E11D48', bgLight: 'rgba(219, 39, 119, 0.08)', border: 'rgba(219, 39, 119, 0.2)', activeBg: '#DB2777' },
];

function getTheme(themeId) {
  const theme = THEME_COLORS.find(t => t.id === themeId) || THEME_COLORS[0];
  return theme;
}

const DEFAULT_SETTINGS = {
  themeColor: 'ios-blue',
  switchStyle: 'slide',
  layoutMode: 'grid',
  refreshInterval: 5,
  wechatName: 'Yimo智控',
  avatarUrl: '',
};

/* ============================================
   LocalStore - 本地数据持久化
   ============================================ */
const LocalStore = {
  getDevices() {
    try {
      const saved = wx.getStorageSync('yimo_devices');
      if (saved && Array.isArray(saved)) return saved;
    } catch (e) {}
    return [];
  },
  saveDevices(devices) {
    wx.setStorageSync('yimo_devices', devices);
  },

  getRules() {
    try {
      const saved = wx.getStorageSync('yimo_rules');
      if (saved && Array.isArray(saved)) return saved;
    } catch (e) {}
    return [];
  },
  saveRules(rules) {
    wx.setStorageSync('yimo_rules', rules);
  },

  getLogs() {
    try {
      const saved = wx.getStorageSync('yimo_logs');
      if (saved && Array.isArray(saved)) return saved;
    } catch (e) {}
    return [];
  },
  saveLogs(logs) {
    wx.setStorageSync('yimo_logs', logs);
  },
  appendLog(content, type = 'info') {
    const now = new Date();
    const timestamp = now.getHours().toString().padStart(2, '0') + ':' +
                      now.getMinutes().toString().padStart(2, '0') + ':' +
                      now.getSeconds().toString().padStart(2, '0');
    const logs = this.getLogs();
    logs.unshift({
      id: 'log-' + Date.now() + '-' + Math.random(),
      timestamp,
      content,
      type,
    });
    if (logs.length > 100) logs.length = 100;
    this.saveLogs(logs);
    return logs;
  },

  getSettings() {
    try {
      const saved = wx.getStorageSync('yimo_settings');
      if (saved && typeof saved === 'object') {
        return { ...DEFAULT_SETTINGS, ...saved };
      }
    } catch (e) {}
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  },
  saveSettings(settings) {
    wx.setStorageSync('yimo_settings', settings);
  },

  getUsers() {
    try {
      const saved = wx.getStorageSync('yimo_users');
      if (saved && Array.isArray(saved)) return saved;
    } catch (e) {}
    return [];
  },
  saveUsers(users) {
    wx.setStorageSync('yimo_users', users);
  },

  getCurrentUser() {
    try {
      const saved = wx.getStorageSync('yimo_current_user');
      if (saved && typeof saved === 'object') return saved;
    } catch (e) {}
    return null;
  },
  saveCurrentUser(user) {
    wx.setStorageSync('yimo_current_user', user);
  },
  clearCurrentUser() {
    wx.removeStorageSync('yimo_current_user');
  },

  getChannelSortOrder() {
    try {
      const saved = wx.getStorageSync('yimo_channel_sort_order');
      if (saved && Array.isArray(saved)) return saved;
    } catch (e) {}
    return null;
  },
  saveChannelSortOrder(order) {
    wx.setStorageSync('yimo_channel_sort_order', order);
  },

  getDeviceSortOrder() {
    try {
      const saved = wx.getStorageSync('yimo_device_sort_order');
      if (saved && Array.isArray(saved)) return saved;
    } catch (e) {}
    return null;
  },
  saveDeviceSortOrder(order) {
    wx.setStorageSync('yimo_device_sort_order', order);
  },

  resetAll() {
    wx.removeStorageSync('yimo_devices');
    wx.removeStorageSync('yimo_rules');
    wx.removeStorageSync('yimo_logs');
    wx.removeStorageSync('yimo_settings');
    wx.removeStorageSync('yimo_users');
    wx.removeStorageSync('yimo_current_user');
    wx.removeStorageSync('yimo_channel_sort_order');
    wx.removeStorageSync('yimo_device_sort_order');
  },
};

/* ============================================
   工具函数
   ============================================ */

function getDeviceIcon(type, active) {
  const icons = {
    light: active ? '💡' : '🔅',
    air_conditioner: active ? '❄️' : '🌬️',
    tv: active ? '📺' : '📻',
    socket: active ? '⚡' : '🔌',
    relay: active ? '🌀' : '⚙️',
    fan: active ? '🌀' : '🌪️',
    heater: active ? '🔥' : '🕯️',
    curtain: active ? '🪟' : '🪟',
    camera: active ? '📷' : '📹',
    lock: active ? '🔐' : '🔓',
    pump: active ? '💧' : '🚿',
    custom: active ? '🔌' : '📎',
    sensor_temp: '🌡️',
    sensor_humidity: '💧',
  };
  if (icons[type]) return icons[type];
  return '🔌'; // 默认
}

/**
 * 按名称关键词匹配图标（用于 type 不够具体时）
 * @param {string} name - 设备/通道名称
 * @param {boolean} active - 是否开启
 */
function getIconByName(name, active) {
  if (!name) return null;
  const n = name.toLowerCase();
  const kw = [
    { k: ['灯', '照明', 'light', 'lamp'], i: active ? '💡' : '🔅' },
    { k: ['空调', 'ac', 'air'], i: active ? '❄️' : '🌬️' },
    { k: ['电视', 'tv', '显示'], i: active ? '📺' : '📻' },
    { k: ['插座', '插排', '排插', 'socket'], i: active ? '⚡' : '🔌' },
    { k: ['风扇', '扇', 'fan', '换气', '排气', '排风'], i: active ? '🌀' : '🌪️' },
    { k: ['加湿', 'humidifier'], i: active ? '💧' : '🚿' },
    { k: ['加热', '暖气', '地暖', 'heater'], i: active ? '🔥' : '🕯️' },
    { k: ['窗帘', 'curtain', '卷帘'], i: '🪟' },
    { k: ['摄像', 'camera', '监控'], i: active ? '📷' : '📹' },
    { k: ['门锁', 'lock', '门禁'], i: active ? '🔐' : '🔓' },
    { k: ['水泵', 'pump', '泵'], i: active ? '💧' : '🚿' },
    { k: ['电脑', 'pc', '主机', 'server'], i: active ? '🖥️' : '💻' },
    { k: ['路由', 'router', '网络', 'wifi'], i: active ? '📡' : '📶' },
    { k: ['音箱', '音响', 'speaker'], i: active ? '🔊' : '🔈' },
    { k: ['冰箱', 'fridge', '冰柜'], i: active ? '🧊' : '🧃' },
    { k: ['洗衣机', 'washer', '洗衣'], i: active ? '🫧' : '👕' },
    { k: ['充电', 'charge', 'ev', '车桩'], i: active ? '🔋' : '🪫' },
    { k: ['通道', 'ch', '继电器', 'relay', '开关', 'sw'], i: active ? '🔄' : '⚙️' },
  ];
  for (const item of kw) {
    if (item.k.some(keyword => n.includes(keyword))) return item.i;
  }
  return null;
}

/**
 * 获取设备/通道的主题色（用于卡片图标背景、激活边框等）
 * @param {string} type - 设备类型
 * @param {string} name - 设备/通道名称（用于兜底匹配）
 * @returns {string} CSS 颜色值
 */
function getDeviceColor(type, name) {
  // 按类型精确匹配
  const colorMap = {
    light: '#F59E0B',       // 琥珀-灯
    air_conditioner: '#0EA5E9', // 天蓝-空调
    tv: '#8B5CF6',          // 紫罗兰-电视
    socket: '#10B981',      // 翠绿-插座
    relay: '#6366F1',        // 靛蓝-继电器/通用
    fan: '#06B6D4',         // 青-风扇
    heater: '#EF4444',      // 红-加热
    curtain: '#A855F7',     // 紫-窗帘
    camera: '#EC4899',      // 粉-摄像头
    lock: '#F97316',        // 橙-门锁
    pump: '#14B8A6',        // 蓝绿-水泵
    sensor_temp: '#EF4444', // 红-温度
    sensor_humidity: '#06B6D4', // 青-湿度
    custom: '#64748B',      // 石板灰-自定义
  };
  if (colorMap[type]) return colorMap[type];

  // 按名称关键词兜底
  if (name) {
    const n = name.toLowerCase();
    const nameColors = [
      { k: ['灯', '照明'], c: '#F59E0B' },
      { k: ['空调', 'ac', 'air'], c: '#0EA5E9' },
      { k: ['电视', 'tv'], c: '#8B5CF6' },
      { k: ['插座', '插排', '排插', 'socket'], c: '#10B981' },
      { k: ['风扇', '扇', 'fan', '换气', '排气'], c: '#06B6D4' },
      { k: ['加湿', '湿度'], c: '#14B8A6' },
      { k: ['加热', '暖气', '地暖'], c: '#EF4444' },
      { k: ['窗帘', '卷帘'], c: '#A855F7' },
      { k: ['摄像', '监控', 'camera'], c: '#EC4899' },
      { k: ['门锁', '门禁', 'lock'], c: '#F97316' },
      { k: ['路由', 'wifi', '网络'], c: '#3B82F6' },
      { k: ['音箱', '音响', 'speaker'], c: '#EC4899' },
      { k: ['充电', 'ev', '车桩'], c: '#10B981' },
    ];
    for (const item of nameColors) {
      if (item.k.some(kw => n.includes(kw))) return item.c;
    }
  }

  return '#007AFF'; // 默认 iOS 蓝
}

function getTypeLabel(type) {
  const labels = {
    light: '照明',
    air_conditioner: '空调',
    tv: '电视',
    socket: '插座',
    relay: '继电器',
    custom: '自定义',
    sensor_temp: '温度传感',
    sensor_humidity: '湿度传感',
  };
  return labels[type] || '开关';
}

// 图标配置选项（供前端图标/颜色选择面板使用）
const ICON_OPTIONS = [
  '🔌', '⚙️', '🔄', '🔅', '💡', '🕯️', '❄️', '🌬️',
  '📺', '📻', '🖥️', '⚡', '🔋', '🌀', '🌪️', '🔐',
  '🔓', '📷', '📹', '🪟', '💧', '🚿', '📡', '📶',
  '🔊', '🔈', '🧊', '🫧', '👕', '🔥', '📦', '🎛️'
];

// 主题色配置选项（与 getDeviceColor 调色板一致）
const COLOR_OPTIONS = [
  '#007AFF', '#F59E0B', '#0EA5E9', '#8B5CF6',
  '#10B981', '#6366F1', '#06B6D4', '#EF4444',
  '#EC4899', '#A855F7', '#F97316', '#14B8A6', '#64748B'
];

module.exports = {
  LocalStore,
  THEME_COLORS,
  ICON_OPTIONS,
  COLOR_OPTIONS,
  getTheme,
  getDeviceIcon,
  getIconByName,
  getDeviceColor,
  getTypeLabel,
  DEFAULT_SETTINGS,
};
