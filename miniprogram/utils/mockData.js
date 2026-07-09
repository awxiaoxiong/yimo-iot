// 模拟测试数据初始化脚本
// 使用方法：在微信开发者工具控制台执行以下代码，或在小程序启动时自动加载

const mockData = {
  // 用户配置
  appConfig: {
    name: 'Yimo智控',
    theme: {
      primaryColor: '#6366f1',
      mode: 'light'
    },
    layout: {
      switchStyle: 'slider',
      mode: 'grid',
      columns: 2
    },
    refreshInterval: 5000
  },

  // 设备列表
  devices: [
    // 客厅设备
    {
      id: 'device_livingroom_light_01',
      name: '客厅主灯',
      unid: 'SIM_LIGHT_001',
      channel: 1,
      type: 'switch',
      group: '客厅',
      icon: '💡',
      state: false,
      online: true,
      style: { type: 'slider', color: '#faad14' }
    },
    {
      id: 'device_livingroom_ac_01',
      name: '客厅空调',
      unid: 'SIM_AC_001',
      channel: 1,
      type: 'relay',
      group: '客厅',
      icon: '🌀',
      state: true,
      online: true,
      style: { type: 'slider', color: '#1890ff' }
    },
    {
      id: 'device_livingroom_tv_01',
      name: '客厅电视',
      unid: 'SIM_TV_001',
      channel: 2,
      type: 'relay',
      group: '客厅',
      icon: '📺',
      state: false,
      online: true,
      style: { type: 'slider', color: '#722ed1' }
    },
    {
      id: 'device_livingroom_temp_01',
      name: '客厅温度传感器',
      unid: 'SIM_TEMP_001',
      channel: 1,
      type: 'sensor',
      group: '客厅',
      icon: '🌡️',
      value: 24.5,
      unit: '°C',
      state: false,
      online: true,
      style: { type: 'slider', color: '#13c2c2' }
    },

    // 卧室设备
    {
      id: 'device_bedroom_light_01',
      name: '卧室吸顶灯',
      unid: 'SIM_LIGHT_002',
      channel: 1,
      type: 'switch',
      group: '卧室',
      icon: '💡',
      state: true,
      online: true,
      style: { type: 'slider', color: '#faad14' }
    },
    {
      id: 'device_bedroom_fan_01',
      name: '卧室风扇',
      unid: 'SIM_FAN_001',
      channel: 1,
      type: 'relay',
      group: '卧室',
      icon: '🌬️',
      state: false,
      online: false,
      style: { type: 'slider', color: '#52c41a' }
    },
    {
      id: 'device_bedroom_humid_01',
      name: '卧室湿度传感器',
      unid: 'SIM_HUMID_001',
      channel: 1,
      type: 'sensor',
      group: '卧室',
      icon: '💧',
      value: 58,
      unit: '%',
      state: false,
      online: true,
      style: { type: 'slider', color: '#13c2c2' }
    },

    // 厨房设备
    {
      id: 'device_kitchen_light_01',
      name: '厨房灯',
      unid: 'SIM_LIGHT_003',
      channel: 1,
      type: 'switch',
      group: '厨房',
      icon: '💡',
      state: false,
      online: true,
      style: { type: 'slider', color: '#faad14' }
    },
    {
      id: 'device_kitchen_fridge_01',
      name: '厨房冰箱',
      unid: 'SIM_FRIDGE_001',
      channel: 1,
      type: 'relay',
      group: '厨房',
      icon: '🧊',
      state: true,
      online: true,
      style: { type: 'slider', color: '#1890ff' }
    },

    // 书房设备
    {
      id: 'device_study_light_01',
      name: '书房台灯',
      unid: 'SIM_LIGHT_004',
      channel: 1,
      type: 'switch',
      group: '书房',
      icon: '💡',
      state: true,
      online: true,
      style: { type: 'slider', color: '#faad14' }
    },
    {
      id: 'device_study_pc_01',
      name: '书房电脑',
      unid: 'SIM_PC_001',
      channel: 1,
      type: 'relay',
      group: '书房',
      icon: '💻',
      state: false,
      online: false,
      style: { type: 'slider', color: '#722ed1' }
    }
  ],

  // 规则列表
  rules: [
    {
      id: 'rule_morning_01',
      name: '早安模式',
      icon: '☀️',
      type: 'timer',
      enabled: true,
      config: {
        triggerTime: '08:00',
        repeat: 'daily',
        weekdays: [1, 2, 3, 4, 5],
        actions: [
          {
            deviceId: 'device_bedroom_light_01',
            deviceName: '卧室吸顶灯',
            unid: 'SIM_LIGHT_002',
            channel: 1,
            action: 'open'
          },
          {
            deviceId: 'device_livingroom_curtain_01',
            deviceName: '客厅窗帘',
            unid: 'SIM_CURTAIN_001',
            channel: 1,
            action: 'open'
          }
        ]
      }
    },
    {
      id: 'rule_night_01',
      name: '晚安模式',
      icon: '🌙',
      type: 'timer',
      enabled: true,
      config: {
        triggerTime: '23:00',
        repeat: 'daily',
        weekdays: [],
        actions: [
          {
            deviceId: 'device_livingroom_light_01',
            deviceName: '客厅主灯',
            unid: 'SIM_LIGHT_001',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_bedroom_fan_01',
            deviceName: '卧室风扇',
            unid: 'SIM_FAN_001',
            channel: 1,
            action: 'close'
          }
        ]
      }
    },
    {
      id: 'rule_home_01',
      name: '回家场景',
      icon: '🏠',
      type: 'scene',
      enabled: true,
      config: {
        triggerTime: '',
        repeat: 'manual',
        weekdays: [],
        actions: [
          {
            deviceId: 'device_livingroom_light_01',
            deviceName: '客厅主灯',
            unid: 'SIM_LIGHT_001',
            channel: 1,
            action: 'open'
          },
          {
            deviceId: 'device_livingroom_ac_01',
            deviceName: '客厅空调',
            unid: 'SIM_AC_001',
            channel: 1,
            action: 'open'
          }
        ]
      }
    },
    {
      id: 'rule_leave_01',
      name: '离家场景',
      icon: '🚪',
      type: 'scene',
      enabled: true,
      config: {
        triggerTime: '',
        repeat: 'manual',
        weekdays: [],
        actions: [
          {
            deviceId: 'device_livingroom_light_01',
            deviceName: '客厅主灯',
            unid: 'SIM_LIGHT_001',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_livingroom_ac_01',
            deviceName: '客厅空调',
            unid: 'SIM_AC_001',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_kitchen_light_01',
            deviceName: '厨房灯',
            unid: 'SIM_LIGHT_003',
            channel: 1,
            action: 'close'
          }
        ]
      }
    },
    {
      id: 'rule_temp_01',
      name: '高温自动开空调',
      icon: '🌡️',
      type: 'signal',
      enabled: true,
      config: {
        triggerTime: '',
        repeat: 'always',
        sensorId: 'device_livingroom_temp_01',
        sensorName: '客厅温度传感器',
        operator: '>',
        value: '28',
        logic: 'AND',
        delay: 0,
        actions: [
          {
            deviceId: 'device_livingroom_ac_01',
            deviceName: '客厅空调',
            unid: 'SIM_AC_001',
            channel: 1,
            action: 'open'
          }
        ]
      }
    }
  ]
};

// ========== 管理端模拟数据 ==========

// 可变的演示数据（让添加/移除管理员能即时反映）
const _mockAdminState = {
  // 初始有 1 个超管（mock_user_001），1 个普通管理员（mock_user_002）
  admins: [
    { openid: 'mock_user_001', nickname: '张三', phone: '13800000001', role: 'super_admin', isSelf: true },
    { openid: 'mock_user_002', nickname: '李四', phone: '13800000002', role: 'admin', isSelf: false }
  ]
};

const mockAdminData = {
  // 仪表盘统计
  stats: {
    totalUsers: 3,
    activeUsers: 3,
    disabledUsers: 0,
    newToday: 1,
    totalDevices: 6,
    totalRules: 5,
    jyStatus: 'connected',
    adminCount: 2,
    superAdminCount: 1
  },

  // 聚英云配置（脱敏）
  jyConfig: {
    appKey: 'JY20240101DEMO001',
    appSecret: 'a1b2****e3f4',
    appSecretKey: 'k9m8****n7l6',
    hasToken: true,
    tokenExpiry: null,
    admins: [
      { openid: 'mock_user_001', role: 'super_admin', nickname: '张三' },
      { openid: 'mock_user_002', role: 'admin', nickname: '李四' }
    ],
    updatedAt: '2025-07-03T12:00:00.000Z'
  },

  // 管理员列表（动态从 _mockAdminState 拼）
  get adminList() {
    return {
      admins: _mockAdminState.admins.map(function(a) {
        return Object.assign({}, a, { isSelf: a.openid === 'mock_user_001' });
      }),
      currentOpenid: 'mock_user_001',
      currentRole: 'super_admin',
      totalAdmins: _mockAdminState.admins.length,
      totalSuperAdmins: _mockAdminState.admins.filter(function(a) { return a.role === 'super_admin'; }).length
    };
  }
};

// 暴露给 mock API 操作内部状态
function mockAddAdmin(openid, role) {
  if (!openid) return { success: false, message: '缺少 openid' };
  const exist = _mockAdminState.admins.find(function(a) { return a.openid === openid; });
  if (exist) {
    exist.role = role || exist.role;
    return { success: true, message: '已更新角色' };
  }
  _mockAdminState.admins.push({ openid: openid, nickname: openid, role: role || 'admin' });
  return { success: true, message: '已添加' };
}

function mockRemoveAdmin(openid) {
  const before = _mockAdminState.admins.length;
  _mockAdminState.admins = _mockAdminState.admins.filter(function(a) { return a.openid !== openid; });
  if (_mockAdminState.admins.length === before) return { success: false, message: '该用户不是管理员' };
  return { success: true, message: '已移除' };
}

// 写入到本地存储
// 写入时同时打 mock 标签（时间戳），让 app.js 知道这是 mock 写入的数据
function loadMockData() {
  try {
    wx.setStorageSync('appConfig', mockData.appConfig);
    wx.setStorageSync('devices', mockData.devices);
    wx.setStorageSync('rules', mockData.rules);
    wx.setStorageSync('__MOCK_DATA_STAMP__', Date.now());
    wx.setStorageSync('isDemoMode', true);

    console.log('[Mock] 模拟数据加载完成');
    console.log('[Mock] 设备数量:', mockData.devices.length);
    console.log('[Mock] 规则数量:', mockData.rules.length);
    console.log('[Mock] 设备分组:', Array.from(new Set(mockData.devices.map(d => d.group))));

    return {
      success: true,
      deviceCount: mockData.devices.length,
      ruleCount: mockData.rules.length
    };
  } catch (e) {
    console.error('[Mock] 数据加载失败:', e);
    return { success: false, error: e };
  }
}

module.exports = {
  loadMockData,
  mockData,
  mockAdminData,
  mockAddAdmin,
  mockRemoveAdmin
};
