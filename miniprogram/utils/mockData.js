// 模拟测试数据初始化脚本
// 使用方法：在微信开发者工具控制台执行以下代码，或在小程序启动时自动加载

const mockData = {
  // 用户配置
  appConfig: {
    name: 'Yimo智控',
    theme: {
      primaryColor: '#007AFF',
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
    // ==================== 客厅 ====================
    {
      id: 'device_livingroom_light_01',
      name: '客厅主灯',
      unid: 'JY_DEV_001',
      channel: 1,
      type: 'switch',
      group: '客厅',
      icon: '💡',
      state: false,
      online: true,
      style: { type: 'slider', color: '#faad14' }
    },
    {
      id: 'device_livingroom_light_02',
      name: '客厅射灯',
      unid: 'JY_DEV_001',
      channel: 2,
      type: 'switch',
      group: '客厅',
      icon: '🔆',
      state: true,
      online: true,
      style: { type: 'slider', color: '#faad14' }
    },
    {
      id: 'device_livingroom_ac_01',
      name: '客厅空调',
      unid: 'JY_DEV_002',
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
      unid: 'JY_DEV_003',
      channel: 1,
      type: 'relay',
      group: '客厅',
      icon: '📺',
      state: false,
      online: true,
      style: { type: 'button', color: '#722ed1' }
    },
    {
      id: 'device_livingroom_curtain_01',
      name: '客厅窗帘',
      unid: 'JY_DEV_004',
      channel: 1,
      type: 'relay',
      group: '客厅',
      icon: '🪟',
      state: false,
      online: true,
      style: { type: 'slider', color: '#13c2c2' }
    },
    {
      id: 'device_livingroom_temp_01',
      name: '客厅温度',
      unid: 'JY_DEV_005',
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
    {
      id: 'device_livingroom_humid_01',
      name: '客厅湿度',
      unid: 'JY_DEV_005',
      channel: 2,
      type: 'sensor',
      group: '客厅',
      icon: '💧',
      value: 52,
      unit: '%',
      state: false,
      online: true,
      style: { type: 'slider', color: '#1890ff' }
    },

    // ==================== 卧室 ====================
    {
      id: 'device_bedroom_light_01',
      name: '卧室吸顶灯',
      unid: 'JY_DEV_006',
      channel: 1,
      type: 'switch',
      group: '卧室',
      icon: '💡',
      state: true,
      online: true,
      style: { type: 'slider', color: '#faad14' }
    },
    {
      id: 'device_bedroom_light_02',
      name: '床头台灯',
      unid: 'JY_DEV_006',
      channel: 2,
      type: 'switch',
      group: '卧室',
      icon: '🛏️',
      state: false,
      online: true,
      style: { type: 'button', color: '#faad14' }
    },
    {
      id: 'device_bedroom_fan_01',
      name: '卧室风扇',
      unid: 'JY_DEV_007',
      channel: 1,
      type: 'relay',
      group: '卧室',
      icon: '🌬️',
      state: false,
      online: false,
      style: { type: 'slider', color: '#52c41a' }
    },
    {
      id: 'device_bedroom_ac_01',
      name: '卧室空调',
      unid: 'JY_DEV_008',
      channel: 1,
      type: 'relay',
      group: '卧室',
      icon: '❄️',
      state: false,
      online: true,
      style: { type: 'slider', color: '#1890ff' }
    },
    {
      id: 'device_bedroom_temp_01',
      name: '卧室温度',
      unid: 'JY_DEV_009',
      channel: 1,
      type: 'sensor',
      group: '卧室',
      icon: '🌡️',
      value: 22.8,
      unit: '°C',
      state: false,
      online: true,
      style: { type: 'slider', color: '#13c2c2' }
    },

    // ==================== 厨房 ====================
    {
      id: 'device_kitchen_light_01',
      name: '厨房灯',
      unid: 'JY_DEV_010',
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
      name: '冰箱',
      unid: 'JY_DEV_011',
      channel: 1,
      type: 'relay',
      group: '厨房',
      icon: '🧊',
      state: true,
      online: true,
      style: { type: 'button', color: '#1890ff' }
    },
    {
      id: 'device_kitchen_hood_01',
      name: '抽油烟机',
      unid: 'JY_DEV_012',
      channel: 1,
      type: 'relay',
      group: '厨房',
      icon: '💨',
      state: false,
      online: true,
      style: { type: 'slider', color: '#595959' }
    },
    {
      id: 'device_kitchen_gas_01',
      name: '燃气报警器',
      unid: 'JY_DEV_013',
      channel: 1,
      type: 'sensor',
      group: '厨房',
      icon: '🔥',
      value: 0,
      unit: 'ppm',
      state: false,
      online: true,
      style: { type: 'slider', color: '#f5222d' }
    },

    // ==================== 书房 ====================
    {
      id: 'device_study_light_01',
      name: '书房台灯',
      unid: 'JY_DEV_014',
      channel: 1,
      type: 'switch',
      group: '书房',
      icon: '💡',
      state: true,
      online: true,
      style: { type: 'button', color: '#faad14' }
    },
    {
      id: 'device_study_pc_01',
      name: '电脑主机',
      unid: 'JY_DEV_015',
      channel: 1,
      type: 'relay',
      group: '书房',
      icon: '💻',
      state: false,
      online: false,
      style: { type: 'button', color: '#722ed1' }
    },
    {
      id: 'device_study_monitor_01',
      name: '显示器',
      unid: 'JY_DEV_015',
      channel: 2,
      type: 'relay',
      group: '书房',
      icon: '🖥️',
      state: false,
      online: false,
      style: { type: 'button', color: '#722ed1' }
    },

    // ==================== 卫生间 ====================
    {
      id: 'device_bathroom_light_01',
      name: '卫生间灯',
      unid: 'JY_DEV_016',
      channel: 1,
      type: 'switch',
      group: '卫生间',
      icon: '💡',
      state: false,
      online: true,
      style: { type: 'slider', color: '#faad14' }
    },
    {
      id: 'device_bathroom_heater_01',
      name: '浴霸',
      unid: 'JY_DEV_017',
      channel: 1,
      type: 'relay',
      group: '卫生间',
      icon: '♨️',
      state: false,
      online: true,
      style: { type: 'button', color: '#f5222d' }
    },
    {
      id: 'device_bathroom_fan_01',
      name: '排气扇',
      unid: 'JY_DEV_017',
      channel: 2,
      type: 'relay',
      group: '卫生间',
      icon: '💨',
      state: false,
      online: true,
      style: { type: 'slider', color: '#13c2c2' }
    },

    // ==================== 阳台 ====================
    {
      id: 'device_balcony_light_01',
      name: '阳台灯',
      unid: 'JY_DEV_018',
      channel: 1,
      type: 'switch',
      group: '阳台',
      icon: '💡',
      state: false,
      online: true,
      style: { type: 'slider', color: '#faad14' }
    },
    {
      id: 'device_balcony_curtain_01',
      name: '阳台窗帘',
      unid: 'JY_DEV_019',
      channel: 1,
      type: 'relay',
      group: '阳台',
      icon: '🪟',
      state: true,
      online: true,
      style: { type: 'slider', color: '#13c2c2' }
    },

    // ==================== 大门/门禁 ====================
    {
      id: 'device_door_lock_01',
      name: '智能门锁',
      unid: 'JY_DEV_020',
      channel: 1,
      type: 'relay',
      group: '门禁',
      icon: '🔒',
      state: false,
      online: true,
      style: { type: 'button', color: '#595959' }
    },
    {
      id: 'device_door_sensor_01',
      name: '门磁感应器',
      unid: 'JY_DEV_021',
      channel: 1,
      type: 'sensor',
      group: '门禁',
      icon: '🚪',
      value: 0,
      unit: '',
      state: false,
      online: true,
      style: { type: 'slider', color: '#fa541c' }
    }
  ],

  // 规则列表
  rules: [
    // ===== 定时规则 =====
    {
      id: 'rule_morning_01',
      name: '早安模式',
      icon: '☀️',
      type: 'timer',
      enabled: true,
      config: {
        triggerTime: '07:30',
        repeat: 'daily',
        repeatText: '工作日',
        weekdays: [1, 2, 3, 4, 5],
        actions: [
          {
            deviceId: 'device_bedroom_light_01',
            deviceName: '卧室吸顶灯',
            unid: 'JY_DEV_006',
            channel: 1,
            action: 'open'
          },
          {
            deviceId: 'device_livingroom_curtain_01',
            deviceName: '客厅窗帘',
            unid: 'JY_DEV_004',
            channel: 1,
            action: 'open'
          },
          {
            deviceId: 'device_balcony_curtain_01',
            deviceName: '阳台窗帘',
            unid: 'JY_DEV_019',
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
        repeatText: '每天',
        weekdays: [],
        actions: [
          {
            deviceId: 'device_livingroom_light_01',
            deviceName: '客厅主灯',
            unid: 'JY_DEV_001',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_livingroom_light_02',
            deviceName: '客厅射灯',
            unid: 'JY_DEV_001',
            channel: 2,
            action: 'close'
          },
          {
            deviceId: 'device_livingroom_tv_01',
            deviceName: '客厅电视',
            unid: 'JY_DEV_003',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_livingroom_ac_01',
            deviceName: '客厅空调',
            unid: 'JY_DEV_002',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_study_light_01',
            deviceName: '书房台灯',
            unid: 'JY_DEV_014',
            channel: 1,
            action: 'close'
          }
        ]
      }
    },
    {
      id: 'rule_noon_01',
      name: '午休模式',
      icon: '😴',
      type: 'timer',
      enabled: false,
      config: {
        triggerTime: '13:00',
        repeat: 'daily',
        repeatText: '工作日',
        weekdays: [1, 2, 3, 4, 5],
        actions: [
          {
            deviceId: 'device_livingroom_curtain_01',
            deviceName: '客厅窗帘',
            unid: 'JY_DEV_004',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_bedroom_ac_01',
            deviceName: '卧室空调',
            unid: 'JY_DEV_008',
            channel: 1,
            action: 'open'
          }
        ]
      }
    },
    {
      id: 'rule_evening_01',
      name: '傍晚自动开灯',
      icon: '🌆',
      type: 'timer',
      enabled: true,
      config: {
        triggerTime: '18:30',
        repeat: 'daily',
        repeatText: '每天',
        weekdays: [],
        actions: [
          {
            deviceId: 'device_livingroom_light_01',
            deviceName: '客厅主灯',
            unid: 'JY_DEV_001',
            channel: 1,
            action: 'open'
          },
          {
            deviceId: 'device_kitchen_light_01',
            deviceName: '厨房灯',
            unid: 'JY_DEV_010',
            channel: 1,
            action: 'open'
          }
        ]
      }
    },

    // ===== 信号规则 =====
    {
      id: 'rule_temp_01',
      name: '高温自动开空调',
      icon: '🌡️',
      type: 'signal',
      enabled: true,
      config: {
        triggerTime: '',
        repeat: 'always',
        conditionText: '客厅温度 > 28°C',
        sensorId: 'device_livingroom_temp_01',
        sensorName: '客厅温度传感器',
        operator: '>',
        value: '28',
        unit: '°C',
        logic: 'AND',
        delay: 0,
        actions: [
          {
            deviceId: 'device_livingroom_ac_01',
            deviceName: '客厅空调',
            unid: 'JY_DEV_002',
            channel: 1,
            action: 'open'
          }
        ]
      }
    },
    {
      id: 'rule_temp_02',
      name: '低温自动关空调',
      icon: '❄️',
      type: 'signal',
      enabled: true,
      config: {
        triggerTime: '',
        repeat: 'always',
        conditionText: '客厅温度 < 22°C',
        sensorId: 'device_livingroom_temp_01',
        sensorName: '客厅温度传感器',
        operator: '<',
        value: '22',
        unit: '°C',
        logic: 'AND',
        delay: 5,
        actions: [
          {
            deviceId: 'device_livingroom_ac_01',
            deviceName: '客厅空调',
            unid: 'JY_DEV_002',
            channel: 1,
            action: 'close'
          }
        ]
      }
    },
    {
      id: 'rule_gas_01',
      name: '燃气泄漏报警',
      icon: '🚨',
      type: 'signal',
      enabled: true,
      config: {
        triggerTime: '',
        repeat: 'always',
        conditionText: '燃气浓度 > 50 ppm',
        sensorId: 'device_kitchen_gas_01',
        sensorName: '燃气报警器',
        operator: '>',
        value: '50',
        unit: 'ppm',
        logic: 'AND',
        delay: 0,
        actions: [
          {
            deviceId: 'device_kitchen_hood_01',
            deviceName: '抽油烟机',
            unid: 'JY_DEV_012',
            channel: 1,
            action: 'open'
          },
          {
            deviceId: 'device_kitchen_fridge_01',
            deviceName: '冰箱',
            unid: 'JY_DEV_011',
            channel: 1,
            action: 'close'
          }
        ]
      }
    },
    {
      id: 'rule_door_01',
      name: '门磁异常报警',
      icon: '🚪',
      type: 'signal',
      enabled: false,
      config: {
        triggerTime: '',
        repeat: 'always',
        conditionText: '门磁感应 = 1 (被打开)',
        sensorId: 'device_door_sensor_01',
        sensorName: '门磁感应器',
        operator: '=',
        value: '1',
        unit: '',
        logic: 'AND',
        delay: 10,
        actions: [
          {
            deviceId: 'device_bathroom_light_01',
            deviceName: '卫生间灯',
            unid: 'JY_DEV_016',
            channel: 1,
            action: 'open'
          }
        ]
      }
    },

    // ===== 场景规则 =====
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
            unid: 'JY_DEV_001',
            channel: 1,
            action: 'open'
          },
          {
            deviceId: 'device_livingroom_light_02',
            deviceName: '客厅射灯',
            unid: 'JY_DEV_001',
            channel: 2,
            action: 'open'
          },
          {
            deviceId: 'device_livingroom_ac_01',
            deviceName: '客厅空调',
            unid: 'JY_DEV_002',
            channel: 1,
            action: 'open'
          },
          {
            deviceId: 'device_livingroom_curtain_01',
            deviceName: '客厅窗帘',
            unid: 'JY_DEV_004',
            channel: 1,
            action: 'close'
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
            unid: 'JY_DEV_001',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_livingroom_light_02',
            deviceName: '客厅射灯',
            unid: 'JY_DEV_001',
            channel: 2,
            action: 'close'
          },
          {
            deviceId: 'device_livingroom_ac_01',
            deviceName: '客厅空调',
            unid: 'JY_DEV_002',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_livingroom_tv_01',
            deviceName: '客厅电视',
            unid: 'JY_DEV_003',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_kitchen_light_01',
            deviceName: '厨房灯',
            unid: 'JY_DEV_010',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_study_light_01',
            deviceName: '书房台灯',
            unid: 'JY_DEV_014',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_bedroom_light_01',
            deviceName: '卧室吸顶灯',
            unid: 'JY_DEV_006',
            channel: 1,
            action: 'close'
          }
        ]
      }
    },
    {
      id: 'rule_movie_01',
      name: '观影模式',
      icon: '🎬',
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
            unid: 'JY_DEV_001',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_livingroom_light_02',
            deviceName: '客厅射灯',
            unid: 'JY_DEV_001',
            channel: 2,
            action: 'close'
          },
          {
            deviceId: 'device_livingroom_curtain_01',
            deviceName: '客厅窗帘',
            unid: 'JY_DEV_004',
            channel: 1,
            action: 'close'
          },
          {
            deviceId: 'device_livingroom_tv_01',
            deviceName: '客厅电视',
            unid: 'JY_DEV_003',
            channel: 1,
            action: 'open'
          }
        ]
      }
    },
    {
      id: 'rule_dinner_01',
      name: '用餐模式',
      icon: '🍽️',
      type: 'scene',
      enabled: false,
      config: {
        triggerTime: '',
        repeat: 'manual',
        weekdays: [],
        actions: [
          {
            deviceId: 'device_kitchen_light_01',
            deviceName: '厨房灯',
            unid: 'JY_DEV_010',
            channel: 1,
            action: 'open'
          },
          {
            deviceId: 'device_kitchen_hood_01',
            deviceName: '抽油烟机',
            unid: 'JY_DEV_012',
            channel: 1,
            action: 'close'
          }
        ]
      }
    },
    {
      id: 'rule_reading_01',
      name: '阅读模式',
      icon: '📖',
      type: 'scene',
      enabled: true,
      config: {
        triggerTime: '',
        repeat: 'manual',
        weekdays: [],
        actions: [
          {
            deviceId: 'device_study_light_01',
            deviceName: '书房台灯',
            unid: 'JY_DEV_014',
            channel: 1,
            action: 'open'
          },
          {
            deviceId: 'device_livingroom_light_01',
            deviceName: '客厅主灯',
            unid: 'JY_DEV_001',
            channel: 1,
            action: 'close'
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

// 统计设备总数（含每路单独计）
var _totalDeviceCount = mockData.devices.length;

const mockAdminData = {
  // 仪表盘统计
  stats: {
    totalUsers: 3,
    activeUsers: 3,
    disabledUsers: 0,
    newToday: 1,
    totalDevices: _totalDeviceCount,
    totalRules: mockData.rules.length,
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
    console.log('[Mock] 离线设备:', mockData.devices.filter(d => !d.online).map(d => d.name));
    console.log('[Mock] 传感器设备:', mockData.devices.filter(d => d.type === 'sensor').map(d => d.name + '(' + d.value + d.unit + ')'));
    console.log('[Mock] 多路设备(共享UNID):', Array.from(new Set(mockData.devices.map(d => d.unid))).map(u => {
      var channels = mockData.devices.filter(d => d.unid === u);
      return u + ' (' + channels.length + '路: ' + channels.map(c => c.name).join('/') + ')';
    }));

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
