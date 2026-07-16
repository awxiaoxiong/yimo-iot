// ========== 测试模式开关 ==========
// true  = 使用模拟数据，不调用云函数（开发调试用）
// false = 正常模式，连接云端（上架时必须为 false）
const USE_MOCK_DATA = false;
// ==================================

// WebSocket 连接管理器（P2: 实时通信升级）
const wsManager = require('./utils/wsManager.js');

App({
  // 云开发初始化
  onLaunch() {
    if (!wx.cloud) {
      this.globalData.cloudReady = false;
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
    } else {
      // ⚠️ 上架前必须把 'your-env-id' 替换成你云开发控制台里的真实环境 ID
      //    获取方式：微信开发者工具 → 云开发 → 设置 → 环境名称/ID
      wx.cloud.init({
        env: 'cloud1-d8gs8styrd276e088',  // ✅ Yimo智控云环境
        traceUser: true
      });

      // 启动横幅日志：方便上架前一眼确认当前是 mock 模式还是真实模式
      const mode = USE_MOCK_DATA ? '🎮 演示模式（MOCK）' : '☁️ 真实模式（CLOUD）';
      const envId = (wx.cloud && wx.cloud.CloudID) || '未配置 env';
      console.log('%c========================================', 'color:#007AFF;font-weight:bold');
      console.log('%c  Yimo智控 启动', 'color:#007AFF;font-weight:bold;font-size:14px');
      console.log('%c  模式: ' + mode, 'color:#007AFF;font-weight:bold');
      console.log('%c  环境ID: ' + envId, 'color:#007AFF');
      console.log('%c  版本: v1.0.3', 'color:#007AFF');
      console.log('%c========================================', 'color:#007AFF;font-weight:bold');
    }

    this.clearLegacyDemoCache();

    // 测试模式：加载模拟数据（在清理旧缓存之后）
    // require 放在 if 内部，确保 USE_MOCK_DATA=false 时不会依赖 mockData.js
    if (USE_MOCK_DATA) {
      const { loadMockData } = require('./utils/mockData.js');
      loadMockData();
      this.globalData.isDemoMode = true;

      // 演示模式下，模拟一个默认超管账号（开发调试用）
      // 这样 settings 页可以显示"总管理员端"入口，admin 页能直接用超管身份操作
      this.globalData.userInfo = {
        openid: 'mock_user_001',
        nickName: '张三（超管）',
        nickname: '张三（超管）',
        avatarUrl: '',
        isSuperAdmin: true,
        role: 'super_admin'
      };

      console.log('[App] 测试模式已启动 - 使用模拟数据，跳过云函数调用');
      console.log('[App] 默认超管账号：mock_user_001 / 张三（超管）');
    }

    this.loadLocalConfig();

    this.silentLogin();
  },

  // 小程序切到前台 - 不自动恢复轮询，由具体页面在 onShow 里按需启动
  // 避免在登录页/设置页/管理端等非设备页误启动轮询造成无效请求
  onShow() {
    // 故意留空：startStatusPolling 应由 index/devices/deviceDetail/rules 页面调用
  },

  // 小程序切到后台 - 停止所有通信节省资源
  onHide() {
    this.stopStatusPolling();
  },

  // 静默登录 - 使用云函数自动登录/注册
  silentLogin() {
    if (this.globalData.isDemoMode || !this.globalData.cloudReady) {
      return;
    }

    wx.cloud.callFunction({
      name: 'login',
      data: {}
    }).then(res => {
      if (res.result.success) {
        // 安全校验：云端已有真实管理员时，自动清理本地「强制进入」标记
        // 防止开发期间的临时标记被带到生产环境
        try {
          var force = wx.getStorageSync('forceAdminEntry');
          if (force && force.openid) {
            // 用云端最新管理员列表判断：如果 openid 不在管理员列表里，清掉标记
            // 简化处理：登录成功后立即异步清理由 settings/admin 页面处理
            // 这里只清掉过期的（>7天）
            if (Date.now() - (force.ts || 0) > 7 * 24 * 60 * 60 * 1000) {
              wx.removeStorageSync('forceAdminEntry');
              console.log('[Auth] 清理过期的 forceAdminEntry 标记');
            }
          }
        } catch (e) {}
        this.globalData.userInfo = res.result.userInfo;
        this.globalData.isNewUser = res.result.isNewUser;

        console.log('[Auth] 登录成功', res.result);

        this.fetchUserConfig().then(configRes => {
          if (configRes.success && configRes.data) {
            if (configRes.data.devices && configRes.data.devices.length > 0) {
              this.globalData.devices = this.normalizeDevices(configRes.data.devices);
            }
            if (configRes.data.rules && configRes.data.rules.length > 0) {
              this.globalData.rules = configRes.data.rules;
            }
            if (configRes.data.scenes && configRes.data.scenes.length > 0) {
              this.globalData.scenes = configRes.data.scenes;
            }
            this.saveLocalConfig();
            console.log('[Auth] 用户配置已同步');
          }
        }).catch(err => {
          console.warn('[Auth] 同步配置失败:', err);
        });

        if (res.result.isNewUser) {
          wx.navigateTo({
            url: '/pages/guide/guide'
          });
        }
      } else {
        console.error('[Auth] 登录失败', res.result);
      }
    }).catch(err => {
      this.handleCloudError(err);
      console.error('[Auth] 云函数调用失败', err);
    });
  },

  // 内部状态（不持久化）
  _pollingTimer: null,
  _statusListeners: [],
  _togglingSet: new Set(),

  globalData: {
    // 用户信息（云开发）
    userInfo: null,
    isNewUser: false,
    cloudReady: true,

    // WebSocket配置
    wsUrl: 'wss://openapi.iot02.com/ws',  // 聚英 WebSocket 主机（文档 V1.0.3 1.1）
    wsConnected: false,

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

    // 演示模式标记
    isDemoMode: false,

    // 设备列表
    devices: [],

    // 规则列表
    rules: [],

    // 场景列表（手动一键联动）
    scenes: []
  },

  handleCloudError(err) {
    const message = String(err && (err.errMsg || err.message || err));
    if (message.indexOf('-601034') !== -1 || message.indexOf('没有权限') !== -1) {
      this.globalData.cloudReady = false;
      wx.showToast({ title: '请先开通云开发', icon: 'none' });
    }
  },

  clearLegacyDemoCache() {
    // 演示模式 → 真实模式切换时，需要把 mock 写入的所有数据都清掉
    // 必须清完所有相关 key（包括 __MOCK_DATA_STAMP__ 标签），
    // 否则 loadLocalConfig 仍然会判定 storage 是 mock 数据
    if (wx.getStorageSync('isDemoMode') || wx.getStorageSync('__MOCK_DATA_STAMP__')) {
      wx.removeStorageSync('isDemoMode');
      wx.removeStorageSync('devices');
      wx.removeStorageSync('rules');
      wx.removeStorageSync('appConfig');
      wx.removeStorageSync('__MOCK_DATA_STAMP__');
      console.log('[App] 检测到演示模式残留数据，已清理（演示模式 → 真实模式切换）');
    }
  },

  normalizeAppConfig(config = {}) {
    const defaultConfig = {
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
    };

    return Object.assign({}, defaultConfig, config, {
      theme: Object.assign({}, defaultConfig.theme, config.theme || {}),
      layout: Object.assign({}, defaultConfig.layout, config.layout || {})
    });
  },

  normalizeDevice(device = {}) {
    return Object.assign({}, device, {
      type: device.type || 'switch',
      channel: device.channel || 1,
      group: device.group || '默认分组',
      icon: device.icon || '🔌',
      state: !!device.state,
      online: device.online !== false,
      style: Object.assign({
        type: 'slider',
        color: '#007AFF'
      }, device.style || {})
    });
  },

  // 修复同一 UNID 下多个可控通道的 channel 重复问题（会导致聚英 io 映射错乱、开关联动）
  repairChannelNumbers(devices) {
    if (!Array.isArray(devices)) return devices;
    var byUnid = {};
    devices.forEach(function (d) {
      if (!d) return;
      var key = d.unid || d.deviceId || d.id;
      if (!byUnid[key]) byUnid[key] = [];
      byUnid[key].push(d);
    });
    Object.keys(byUnid).forEach(function (key) {
      var controllable = byUnid[key].filter(function (d) { return d.type !== 'sensor'; });
      var used = {};
      var needsRepair = false;
      controllable.forEach(function (d) {
        var ch = d.channel || 1;
        if (used[ch]) needsRepair = true;
        used[ch] = true;
      });
      if (needsRepair) {
        console.warn('[Repair] UNID ' + key + ' 存在重复 channel，已自动重新编号');
        controllable.forEach(function (d, idx) {
          d.channel = idx + 1;
          d.io = 'io_' + (idx + 1);
        });
      }
    });
    return devices;
  },

  normalizeDevices(devices) {
    if (!Array.isArray(devices)) return [];
    this.repairChannelNumbers(devices);
    return devices.map(device => this.normalizeDevice(device));
  },

  // 将扁平的通道记录聚合为「分组 → 设备(物理) → 通道」三层结构
  // 底层数据不变（仍是一通道一条 record），仅展示层按 unid/deviceId 聚合
  // 返回: [{ groupName, deviceCount, channelCount, onlineDeviceCount, onChannelCount,
  //          devices: [{ deviceId, unid, name, platform, online, onCount, totalChannels,
  //                     channels: [{ id, channel, name, icon, state, online, color, type }] }] }]
  groupDevicesByPhysical(devices) {
    const norm = this.normalizeDevices(devices);
    const sensors = norm.filter(d => d.type === 'sensor');
    const controllable = norm.filter(d => d.type !== 'sensor');

    // 第一级：按 group 分组
    var groupMap = {};
    controllable.forEach(function(d) {
      var g = d.group || '默认分组';
      if (!groupMap[g]) groupMap[g] = [];
      groupMap[g].push(d);
    });

    var result = [];
    Object.keys(groupMap).forEach(function(gName) {
      var records = groupMap[gName];

      // 第二级：在分组内按物理设备聚合（unid 或 deviceId 相同 = 同一台设备）
      var physMap = {};
      records.forEach(function(r) {
        var key = r.unid || r.deviceId || r.id;
        if (!physMap[key]) physMap[key] = [];
        physMap[key].push(r);
      });

      var devList = [];
      Object.keys(physMap).forEach(function(pKey) {
        var chs = physMap[pKey].slice().sort(function(a, b) {
          return (a.channel || 1) - (b.channel || 1);
        });
        if (!chs.length) return;

        var first = chs[0];
        var online = chs.some(function(c) { return c.online !== false; });
        var onCount = chs.filter(function(c) { return c.state === true; }).length;

        // 设备名称优先级：用户填的 deviceName > boxName（旧字段兼容）> 取第一条记录名(非默认) > "电箱 XXX"
        var devName = (first.deviceName && first.deviceName.trim()) ||
          (first.boxName && first.boxName.trim()) ||
          ((first.name || '').indexOf('\u901A\u9053') !== 0 ? first.name : '') ||
          ('\u7535\u7BB1 ' + pKey);

        devList.push({
          deviceId: pKey,
          unid: first.unid || first.deviceId || pKey,
          name: devName,
          platform: first.platform || 'juying',
          online: online,
          onCount: onCount,
          totalChannels: chs.length,
          channels: chs.map(function(c) {
            return {
              id: c.id,
              channel: c.channel || 1,
              name: c.name || ('通道' + (c.channel || 1)),
              icon: c.icon || '\uD83D\uDD0C',
              state: c.state === true,
              online: c.online !== false,
              color: (c.style && c.style.color) || '#007AFF',
              type: c.type || 'switch'
            };
          })
        });
      });

      var onlineDevs = devList.filter(function(d) { return d.online; }).length;
      var totalOnChs = devList.reduce(function(s, d) { return s + d.onCount; }, 0);

      result.push({
        groupName: gName,
        deviceCount: devList.length,
        channelCount: records.length,
        onlineDeviceCount: onlineDevs,
        onChannelCount: totalOnChs,
        devices: devList
      });
    });

    return {
      groups: result,
      sensors: sensors
    };
  },

  // 加载本地配置
  // 关键：判断 storage 数据是否来自 mock 模式。
  // 有 __MOCK_DATA_STAMP__ 标记 = mock 写入的，只有 mock 模式才能信任；
  // 没有标记 = 用户/云端真实数据，真实模式才能信任。
  loadLocalConfig() {
    try {
      const mockStamp = wx.getStorageSync('__MOCK_DATA_STAMP__');
      const isMockData = !!mockStamp;
      const isMockMode = this.globalData.isDemoMode === true;

      // 双向保护：真实模式下绝不使用 mock storage；mock 模式下不混入云端真实数据
      if (isMockData && !isMockMode) {
        console.warn('[App] 检测到 mock 数据残留，已忽略（当前为非演示模式）。如需使用，请把 USE_MOCK_DATA 设为 true');
        this._purgeMockStorage();
        // 防御性重置内存：避免残留
        this.globalData.devices = [];
        this.globalData.rules = [];
        return;
      }
      if (!isMockData && isMockMode) {
        console.warn('[App] 检测到非 mock 数据残留，已忽略（当前为演示模式）');
        this._purgeUserStorage();
        this.globalData.devices = [];
        this.globalData.rules = [];
        return;
      }

      const config = wx.getStorageSync('appConfig');
      if (config) {
        this.globalData.appConfig = this.normalizeAppConfig(config);
      }

      const devices = wx.getStorageSync('devices');
      if (devices) {
        this.globalData.devices = this.normalizeDevices(devices);
      }

      const rules = wx.getStorageSync('rules');
      if (rules) {
        this.globalData.rules = rules;
      }

      const scenes = wx.getStorageSync('scenes');
      if (scenes) {
        this.globalData.scenes = scenes;
      }
    } catch (e) {
      console.error('加载配置失败:', e);
    }
  },

  // 清掉 mock 写入的 storage
  _purgeMockStorage() {
    try {
      wx.removeStorageSync('appConfig');
      wx.removeStorageSync('devices');
      wx.removeStorageSync('rules');
      wx.removeStorageSync('__MOCK_DATA_STAMP__');
      wx.removeStorageSync('isDemoMode');
      console.log('[App] mock storage 已清除');
    } catch (e) {
      console.error('清除 mock storage 失败:', e);
    }
  },

  // 清掉用户/云端真实数据 storage
  _purgeUserStorage() {
    try {
      wx.removeStorageSync('appConfig');
      wx.removeStorageSync('devices');
      wx.removeStorageSync('rules');
      console.log('[App] 用户 storage 已清除');
    } catch (e) {
      console.error('清除用户 storage 失败:', e);
    }
  },

  // 保存配置到本地
  saveLocalConfig() {
    try {
      wx.setStorageSync('appConfig', this.normalizeAppConfig(this.globalData.appConfig));
      wx.setStorageSync('devices', this.normalizeDevices(this.globalData.devices));
      wx.setStorageSync('rules', this.globalData.rules);
      wx.setStorageSync('scenes', this.globalData.scenes);
    } catch (e) {
      console.error('保存配置失败:', e);
    }
  },

  // ========== 云函数调用方法 ==========

  // action → 云函数名映射（P0 拆分后路由到独立云函数）
  _actionToFunction(action) {
    // userApi: 纯数据库操作，用户数据 CRUD
    var userActions = [
      'getUserConfig', 'getUserInfo', 'getUserDevices',
      'saveUserDevices', 'getUserRules', 'saveUserRules', 'getUserScenes', 'saveUserScenes', 'saveUserProfile',
      'checkUnidAvailable'
    ];
    // deviceApi: 设备控制（通过适配器层对接聚英云）
    var deviceActions = [
      'getAllEquipState', 'getEquipState', 'equipOpen', 'equipClose',
      'getDeviceStates', 'refreshToken', 'getJyToken', 'reportJyState'
    ];
    // adminApi: 管理后台操作（含 P1 的 API Key / Webhook 管理）
    // 其余所有 action（getAdminStatus, admin*）都走 adminApi

    if (userActions.indexOf(action) !== -1) return 'userApi';
    if (deviceActions.indexOf(action) !== -1) return 'deviceApi';
    return 'adminApi'; // 默认走 adminApi（getAdminStatus + 所有 admin* 操作）
  },

  // 前端兜底：直接查 admin_config 数据库（云函数不可用/未部署时使用）
  // 用于 getAdminStatus 这种关键鉴权 action——不能因为云函数版本问题就让用户进不去管理端
  _directGetAdminStatus() {
    var self = this;
    return new Promise(function(resolve, reject) {
      if (!wx.cloud || !self.globalData.cloudReady) {
        reject({ success: false, message: '云未就绪' });
        return;
      }
      var db = wx.cloud.database();
      db.collection('admin_config').doc('jy_credentials').get()
        .then(function(res) {
          var doc = res.data || {};
          // 合并老文档 admin_config/global 的 openid 列表
          db.collection('admin_config').doc('global').get()
            .then(function(legacyRes) {
              var legacy = (legacyRes && legacyRes.data) || {};
              var admins = (doc.admins || []).slice();
              var seen = {};
              admins.forEach(function(a) { if (a && a.openid) seen[a.openid] = true; });
              (legacy.admins || []).forEach(function(a) {
                if (a && a.openid && !seen[a.openid]) { admins.push(a); seen[a.openid] = true; }
              });
              var openids = (doc.adminOpenids || []).slice();
              var seenOid = {};
              openids.forEach(function(id) { if (id) seenOid[id] = true; });
              (legacy.adminOpenids || []).forEach(function(id) {
                if (id && !seenOid[id]) { openids.push(id); seenOid[id] = true; }
              });
              resolve({
                success: true,
                data: {
                  _source: 'frontend_db',
                  admins: admins,
                  adminOpenids: openids,
                  hasAppKey: !!doc.appKey,
                  hasToken: !!doc.accessToken
                }
              });
            })
            .catch(function() {
              resolve({
                success: true,
                data: {
                  _source: 'frontend_db',
                  admins: doc.admins || [],
                  adminOpenids: doc.adminOpenids || [],
                  hasAppKey: !!doc.appKey,
                  hasToken: !!doc.accessToken
                }
              });
            });
        })
        .catch(function(err) {
          reject({ success: false, message: 'admin_config 读取失败', error: err });
        });
    });
  },

  // 前端兜底：紧急认领超管（直接写 admin_config/jy_credentials）
  _directEmergencyClaim(openid, nickname) {
    var self = this;
    return new Promise(function(resolve, reject) {
      if (!wx.cloud || !self.globalData.cloudReady) {
        reject({ success: false, message: '云未就绪' });
        return;
      }
      var db = wx.cloud.database();
      var newAdmin = {
        openid: openid,
        role: 'super_admin',
        addedBy: 'emergency_claim_frontend',
        addedAt: new Date(),
        nickname: nickname || ''
      };
      var saveData = {
        admins: [newAdmin],
        adminOpenids: [openid],
        updatedAt: new Date()
      };
      db.collection('admin_config').doc('jy_credentials').set({ data: saveData })
        .then(function() {
          resolve({ success: true, message: '已认领超级管理员权限' });
        })
        .catch(function(err) {
          reject({ success: false, message: '认领失败：' + (err.message || '权限不足'), error: err });
        });
    });
  },

  // 调用云函数（自动路由到 userApi / adminApi / deviceApi）
  callJyApi(action, params = {}) {
    // 演示模式：返回模拟数据
    if (this.globalData.isDemoMode) {
      return this._callMockApi(action, params);
    }

    var funcName = this._actionToFunction(action);
    var self = this;
    var isAuthAction = (action === 'getAdminStatus' || action === 'emergencyClaimSuperAdmin');

    // 关键鉴权 action 的兜底：返回前端数据库直接读到的格式
    function tryFrontendDb() {
      if (action === 'getAdminStatus') {
        return self._directGetAdminStatus();
      }
      if (action === 'emergencyClaimSuperAdmin') {
        var oid = (self.globalData.userInfo && self.globalData.userInfo.openid) || '';
        var nick = (self.globalData.userInfo && (self.globalData.userInfo.nickname || self.globalData.userInfo.nickName)) || '';
        return self._directEmergencyClaim(oid, nick);
      }
      return Promise.reject({ success: false, message: '云函数失败且无兜底' });
    }

    return new Promise((resolve, reject) => {
      if (!self.globalData.cloudReady) {
        reject({ success: false, message: '请先开通云开发' });
        return;
      }

      // 优先调用拆分后的新云函数
      wx.cloud.callFunction({
        name: funcName,
        data: { action, params }
      }).then(res => {
        if (res.result && res.result.success) {
          resolve(res.result);
        } else {
          reject(res.result || { success: false, message: '云函数返回空' });
        }
      }).catch(err => {
        // 关键鉴权 action 失败：走前端数据库兜底（jyApi 已废弃，不再作为回落）
        if (isAuthAction) {
          console.warn('[App] ' + funcName + ' 调用失败，走前端数据库兜底');
          tryFrontendDb().then(resolve, function() {
            self.handleCloudError(err);
            reject({ success: false, message: '云函数调用失败', error: err });
          });
        } else {
          self.handleCloudError(err);
          reject({ success: false, message: '云函数调用失败', error: err });
        }
      });
    });
  },

  // 演示模式：模拟 API 调用
  _callMockApi(action, params) {
    const { mockAdminData, mockAddAdmin, mockRemoveAdmin } = require('./utils/mockData.js');

    return new Promise((resolve, reject) => {
      setTimeout(() => {
        switch (action) {
          case 'getAdminStatus':
            resolve({ success: true, data: { isAdmin: true, isSuperAdmin: true, role: 'super_admin', openid: 'mock_user_001', totalAdmins: 2, totalSuperAdmins: 1 } });
            break;
          case 'adminGetStats':
            resolve({ success: true, data: mockAdminData.stats });
            break;
          case 'adminListUsers':
            resolve({ success: true, data: [
              { openid: 'mock_user_001', nickname: '张三', phone: '13800000001', remark: '管理员', location: '杭州市 西湖区', deviceCount: 3, ruleCount: 2, status: 'active', createdAt: '2025-06-15T08:00:00.000Z', lastLoginAt: '2025-07-03T04:00:00.000Z' },
              { openid: 'mock_user_002', nickname: '李四', phone: '13800000002', remark: '普通用户', location: '上海市 浦东新区', deviceCount: 2, ruleCount: 0, status: 'active', createdAt: '2025-06-20T10:00:00.000Z', lastLoginAt: '2025-07-02T15:00:00.000Z' },
              { openid: 'mock_user_003', nickname: '王五', phone: '13800000003', remark: '测试账号', location: '深圳市 南山区', deviceCount: 1, ruleCount: 3, status: 'active', createdAt: '2025-07-03T02:00:00.000Z', lastLoginAt: '2025-07-03T03:00:00.000Z' }
            ]});
            break;
          case 'adminGetUserConfig':
            resolve({ success: true, data: { openid: params.openid, userInfo: { nickname: '模拟用户', phone: '13800000000', remark: '模拟', location: '模拟地址' }, devices: [], rules: [] } });
            break;
          case 'adminSaveUserProfile':
          case 'adminSaveUserDevices':
          case 'adminSaveUserRules':
          case 'adminToggleUserStatus':
          case 'adminDeleteUser':
            resolve({ success: true, message: '操作成功（演示模式）' });
            break;
          case 'adminGetJyConfig':
            resolve({ success: true, data: mockAdminData.jyConfig });
            break;
          case 'adminSaveJyConfig':
            resolve({ success: true, message: '配置已保存（演示模式）' });
            break;
          case 'adminTestJyConfig':
            resolve({ success: true, message: '连接测试成功（演示模式）', data: { hasToken: true } });
            break;
          case 'adminGetAdminList':
            resolve({ success: true, data: mockAdminData.adminList });
            break;
          case 'adminAddAdmin':
            resolve(Object.assign({ data: null }, mockAddAdmin(params.openid, params.role)));
            break;
          case 'adminRemoveAdmin':
            resolve(Object.assign({ data: null }, mockRemoveAdmin(params.openid)));
            break;
          case 'adminResetUserPassword':
            // 演示模式：重置总是成功（admin.js mock 分支直接处理了，这里兜底）
            resolve({ success: true, data: null, message: '密码已重置' });
            break;
          // P1: API Key 管理
          case 'adminGetApiKeys':
            resolve({ success: true, data: [
              { _id: 'mock_key_1', keyId: 'a1b2c3d4', name: '测试Key', permissions: ['device:read', 'device:write'], status: 'active', createdAt: '2025-07-01T00:00:00.000Z', lastUsedAt: null, keyPreview: 'ym_1a2b3c****' }
            ]});
            break;
          case 'adminCreateApiKey':
            resolve({ success: true, message: 'API Key 已创建', data: { keyId: 'new_key_id', apiKey: 'ym_demo_key_00000000000000000000000000000000', name: params.name, permissions: params.permissions || ['device:read'] } });
            break;
          case 'adminRevokeApiKey':
            resolve({ success: true, message: 'API Key 已吊销' });
            break;
          // P1: Webhook 管理
          case 'adminGetWebhooks':
            resolve({ success: true, data: [] });
            break;
          case 'adminSaveWebhook':
            resolve({ success: true, message: 'Webhook 已保存' });
            break;
          case 'adminDeleteWebhook':
            resolve({ success: true, message: 'Webhook 已删除' });
            break;
          case 'checkUnidAvailable':
            // 演示模式：模拟跨用户 UNID 隔离
            // 其他模拟用户已绑定的 UNID（admin.js _mockUsers 中的设备）
            var claimedByOthers = ['UNID-C3003', 'UNID-D4004', 'UNID-E5005'];
            if (claimedByOthers.indexOf((params.unid || '').trim()) !== -1) {
              resolve({ success: false, available: false, message: '该设备已被其他账号绑定' });
            } else {
              resolve({ success: true, available: true, message: '设备ID可用' });
            }
            break;
          default:
            resolve({ success: true, data: null, message: '演示模式' });
        }
      }, 300);
    });
  },

  // 从云端获取完整用户配置
  fetchUserConfig() {
    return this.callJyApi('getUserConfig');
  },

  // 保存设备配置到云端
  saveDevicesToCloud(devices) {
    return this.callJyApi('saveUserDevices', { devices });
  },

  // 保存规则配置到云端
  saveRulesToCloud(rules) {
    return this.callJyApi('saveUserRules', { rules });
  },

  // 保存场景配置到云端
  saveScenesToCloud(scenes) {
    return this.callJyApi('saveUserScenes', { scenes });
  },

  // 获取云端设备状态
  fetchEquipStateViaCloud() {
    return this.callJyApi('getAllEquipState');
  },

  // 通过云函数控制设备
  toggleDeviceViaCloud(unid, io, action) {
    // 关键修正：聚英云 REST 的继电器 io 是 0-based（io:0=第1路），
    // 但前端所有调用方传的都是 1-based channel（channel:1=第1路）。
    // 在这里统一查设备表按平台做转换：
    //   juying → io - 1（0-based）
    //   ebyte  → io 不变（桥接层 1-based，bridge 已处理）
    //   未知   → io 不变（保守：宁可少开一路也不多开）
    var actualIo = io;
    if (typeof io === 'number' && io > 0) {
      var dev = (this.globalData.devices || []).find(function (d) {
        return d && (d.unid === unid || d.deviceId === unid);
      });
      var platform = dev && dev.platform;
      if (platform === 'juying') {
        actualIo = io - 1;
      }
      // ebyte: 不变；其他: 不变
    }
    return this.callJyApi(action === 'open' ? 'equipOpen' : 'equipClose', {
      unid,
      io: actualIo
    });
  },

  // ========== 前端调用的便捷方法（供页面直接调用） ==========

  // 获取所有设备状态（index.js / devices.js 调用）
  // platforms: 可选 ['ebyte','juying']；不传=全拉（页面首屏）；传了=只拉指定平台
  getAllEquipState(platforms) {
    return this.callJyApi('getAllEquipState', platforms ? { platforms: platforms } : {});
  },

  // 开启设备（rules.js 场景执行调用）
  equipOpen(unid, io) {
    return this.toggleDeviceViaCloud(unid, io, 'open');
  },

  // 关闭设备（rules.js 场景执行调用）
  equipClose(unid, io) {
    return this.toggleDeviceViaCloud(unid, io, 'close');
  },

  // 退出登录
  logout() {
    this.globalData.userInfo = null;
    this.globalData.isDemoMode = false;
    this.globalData.wsConnected = false;
    this.globalData.devices = [];
    this.globalData.rules = [];
    
    wx.removeStorageSync('isDemoMode');
    wx.removeStorageSync('devices');
    wx.removeStorageSync('rules');
    wx.removeStorageSync('scenes');
    
    this.stopStatusPolling();
  },

  // ========== 设备控制（本地模拟）==========

  // 统一设备控制方法（所有页面开关应通过此方法下发）
  // deviceId: 本地通道记录 id
  // desiredState: 可选，true/false 表示要切换到的目标状态（van-switch 的 e.detail.value）
  //               不传则自动取反当前状态（点击按钮场景）
  // callback: { onOptimisticUpdate, onSuccess, onFail, onError }
  toggleDevice(deviceId, desiredState, callback) {
    // 兼容旧调用：toggleDevice(id, callback)
    if (desiredState && typeof desiredState === 'object' && !Array.isArray(desiredState)) {
      callback = desiredState;
      desiredState = undefined;
    }

    const devices = this.normalizeDevices(this.globalData.devices);
    const index = devices.findIndex(d => d.id === deviceId);

    if (index === -1) {
      console.error('[Device] 设备不存在:', deviceId);
      return Promise.reject({ success: false, message: '设备不存在' });
    }

    const device = devices[index];

    // 传感器无法控制
    if (device.type === 'sensor') {
      wx.showToast({ title: '传感器无法手动控制', icon: 'none' });
      return Promise.reject({ success: false, message: '传感器无法手动控制' });
    }

    if (device.enabled === false) {
      wx.showToast({ title: '该通道已禁用', icon: 'none' });
      return Promise.reject({ success: false, message: '该通道已禁用' });
    }

    if (!this.globalData.isDemoMode && (!this.globalData.cloudReady || !this.globalData.userInfo)) {
      wx.showToast({ title: '请先开通云开发', icon: 'none' });
      return Promise.reject({ success: false, message: '请先开通云开发' });
    }

    // 防止并发：同一通道在请求返回前不允许再次操作
    if (this._togglingSet.has(deviceId)) {
      return Promise.reject({ success: false, message: '操作过于频繁' });
    }
    this._togglingSet.add(deviceId);

    const currentState = !!device.state;
    const newState = typeof desiredState === 'boolean' ? desiredState : !currentState;

    // 目标状态与当前状态相同，直接返回成功（避免无意义请求）
    if (newState === currentState) {
      this._togglingSet.delete(deviceId);
      return Promise.resolve({ success: true, state: newState });
    }

    // 乐观更新 - 先更新 UI，并标记控制时间，避免轮询/WS 立即覆盖
    devices[index].state = newState;
    devices[index]._controlledAt = new Date().toISOString();
    this.globalData.devices = this.normalizeDevices(devices);
    this.saveLocalConfig();

    this._notifyStatusChange(devices);

    if (callback && callback.onOptimisticUpdate) {
      callback.onOptimisticUpdate(device, newState);
    }

    // 演示模式：模拟成功响应，不真正调用云函数
    if (this.globalData.isDemoMode) {
      return new Promise((resolve) => {
        setTimeout(() => {
          this._togglingSet.delete(deviceId);
          console.log(`[Device] [Demo] ${device.name} 切换到 ${newState ? '开启' : '关闭'} 成功`);
          wx.showToast({
            title: newState ? '已开启' : '已关闭',
            icon: 'success',
            duration: 1000
          });
          if (callback && callback.onSuccess) {
            callback.onSuccess(device, newState);
          }
          resolve({ success: true, state: newState });
        }, 200);
      });
    }

    // 通过云函数控制设备
    // 注意：1-based → 0-based 的 io 转换在 toggleDeviceViaCloud 内部统一处理（按平台判断），
    // 这里只传原始 channel，避免重复转换导致错位
    const finish = (ok, errMsg) => {
      this._togglingSet.delete(deviceId);
      if (!ok) {
        // 失败回滚并通知所有页面
        devices[index].state = !newState;
        this.globalData.devices = this.normalizeDevices(devices);
        this.saveLocalConfig();
        this._notifyStatusChange(devices);
      }
    };

    return this.toggleDeviceViaCloud(device.unid, device.channel, newState ? 'open' : 'close')
      .then(res => {
        if (res.success) {
          console.log(`[Device] ${device.name} 切换到 ${newState ? '开启' : '关闭'} 成功`);

          wx.showToast({
            title: newState ? '已开启' : '已关闭',
            icon: 'success',
            duration: 1000
          });

          if (callback && callback.onSuccess) {
            callback.onSuccess(device, newState);
          }

          // 保存到云端
          this.saveDevicesToCloud(devices);
          finish(true);
          return { success: true, state: newState };
        } else {
          finish(false);
          console.warn(`[Device] ${device.name} 操作失败:`, res.message);

          if (callback && callback.onFail) {
            callback.onFail(device, !newState, res.message || '操作失败');
          }
          wx.showToast({ title: res.message || '操作失败', icon: 'none' });
          return { success: false, message: res.message || '操作失败' };
        }
      })
      .catch(err => {
        finish(false);
        console.error(`[Device] ${device.name} 网络错误:`, err);

        if (callback && callback.onError) {
          callback.onError(device, !newState, err.message || '网络错误');
        }
        wx.showToast({ title: '网络错误', icon: 'none' });
        return Promise.reject(err);
      });
  },

  findChannelName(channels, io) {
    if (!Array.isArray(channels)) return '';
    const channel = channels.find(item => item.io === io);
    return channel ? channel.name : '';
  },

  // 合并云端设备状态到本地设备配置
  // 在线判断逻辑：设备 unid 出现在云端响应数组中 = 在线，否则 = 离线
  mergeCloudDeviceState(localDevices, cloudDevices) {
    const normalizedLocalDevices = this.normalizeDevices(localDevices);

    if (!cloudDevices || !Array.isArray(cloudDevices)) {
      return normalizedLocalDevices;
    }

    const now = new Date().toISOString();

    return normalizedLocalDevices.map(local => {
      const cloud = cloudDevices.find(c => c.unid === local.unid);

      if (!cloud) {
        // 云端未返回该设备 → 标记为离线
        local.online = false;
        return local;
      }

      // 设备在线状态以云端为准（juying 默认在线；ebyte/tastek 由桥接服务上报）
      local.online = cloud.online !== false;
      local.lastOnlineTime = now;

      // 保护刚被控制的通道：3s 内轮询/WS 不覆盖本地乐观更新，避免开关回弹/联动
      if (local._controlledAt) {
        const ctrlAgeMs = Date.now() - new Date(local._controlledAt).getTime();
        if (ctrlAgeMs < 3000) {
          return local;
        }
      }

      // ---- 自建 MQTT (ebyte) / 塔石 DTU (tastek) 设备：channels 是 {路号: bool} ----
      // 每条通道在 users.devices 里是独立一条记录（unid=deviceId，channel=路号 1-based）
      // 状态由桥接服务从设备上行解析后回写到云数据库 device_states
      if ((cloud.platform === 'ebyte' || cloud.platform === 'tastek') && cloud.channels) {
        const ch = local.channel;
        if (ch != null && cloud.channels[ch] !== undefined) {
          local.state = !!cloud.channels[ch];
        }
        local.channels = cloud.channels;
        return local;
      }

      // 合并继电器状态 (do = digital output)：以本地通道定义为基础，叠加云端值（保留全部通道）
      if (cloud.do && Array.isArray(cloud.do)) {
        var myIo = local.channel;  // 本通道的路号（1-based），用于正确取对应值
        var baseDo = local.do || [];
        var mergedDo = baseDo.map(function (ch) {
          var hit = cloud.do.find(function (c) { return c.io === ch.io; });
          return hit ? Object.assign({}, ch, { value: hit.value, name: ch.name || hit.name }) : ch;
        });
        // 云端有而本地没有的通道也补上
        cloud.do.forEach(function (c) {
          if (!mergedDo.some(function (ch) { return ch.io === c.io; })) {
            mergedDo.push(Object.assign({}, c));
          }
        });
        local.do = mergedDo;
        // 🔍 诊断：打印匹配过程（上线前可删除此段）
        console.log('[Merge] name=' + local.name + ' channel=' + myIo + '(type=' + typeof myIo + ') cloud.do=' + JSON.stringify(cloud.do));
        // 用「本通道」对应的值，避免多通道全被刷成第 1 路状态
        // 关键修正：cloud.do 的 io 是 0-based（io:0=第1路），本地 channel 是 1-based（channel:1=第1路）
        // 所以查找时需要用 (myIo - 1)；同时兼容 io 为数字或字符串的情况
        var targetIo = (typeof myIo === 'number') ? myIo - 1 : String(parseInt(myIo, 10) - 1);
        var myEntry = mergedDo.find(function (c) { return String(c.io) === String(targetIo); });
        console.log('[Merge] targetIo=' + targetIo + ' myEntry=' + JSON.stringify(myEntry));
        if (myEntry && myEntry.value !== undefined) {
          local.state = myEntry.value;
          console.log('[Merge] ✅ state=' + local.state);
        } else {
          console.log('[Merge] ⚠️ 未命中，state 保持默认(' + local.state + ')');
        }
      } else {
        // 🔍 cloud.do 缺失诊断
        console.log('[Merge] ⚠️ name=' + local.name + ' cloud.do 缺失或非数组 cloud=', JSON.stringify(cloud).slice(0, 200));
      }

      // 合并传感器数据 (ai = analog input)
      if (cloud.ai && Array.isArray(cloud.ai)) {
        local.ai = cloud.ai.map(ch => Object.assign({}, ch, {
          name: this.findChannelName(local.ai, ch.io) || ch.name
        }));
        if (local.ai.length > 0) {
          local.value = local.ai[0].value;
          local.unit = local.ai[0].unit;
        }
      }

      // 合并数字输入 (di = digital input)
      if (cloud.di && Array.isArray(cloud.di)) {
        local.di = cloud.di.map(ch => Object.assign({}, ch, {
          name: this.findChannelName(local.di, ch.io) || ch.name
        }));
      }

      // 合并模拟输出 (ao = analog output)
      if (cloud.ao && Array.isArray(cloud.ao)) {
        local.ao = cloud.ao.map(ch => Object.assign({}, ch, {
          name: this.findChannelName(local.ao, ch.io) || ch.name
        }));
      }

      return local;
    });
  },

  // ========== 设备实时通信（P2: WebSocket 优先 + 轮询回退）==========

  // 启动实时通信（页面调用）
  // 策略：
  //   - 仅当存在「聚英云」设备时才连接 WebSocket（ebyte 自托管设备走轮询，不需要 WS）
  //   - 有 ebyte 设备：必须轮询（状态靠桥接回写 + 轮询读取）
  //   - 纯聚英云设备：WS 连上即停轮询，不一直轮询；WS 失败则回退轮询
  startStatusPolling(intervalMs) {
    this.stopStatusPolling(); // 防止重复

    var interval = intervalMs || this.globalData.appConfig.refreshInterval || 10000;

    // 演示模式直接轮询（mock 模式不走 WebSocket）
    if (this.globalData.isDemoMode) {
      this._startPollingTimer(interval);
      return;
    }

    var self = this;
    var hasJuying = this._hasPlatformDevices('juying');
    var hasEbyte = this._hasPlatformDevices('ebyte') || this._hasPlatformDevices('tastek');

    // 仅当有聚英云设备时连接 WebSocket（避免 ebyte 设备做无谓的 WS 尝试）
    if (hasJuying) {
      // 先拉聚英云 accessToken（聚英 WebSocket 协议要求连接后立即发 register 鉴权消息，必须带 token）
      this.fetchJyAccessToken().then(function(jyToken) {
        wsManager.init({
          url: self.globalData.wsUrl,
          token: jyToken || '',  // 传给 wsManager 在 onSocketOpen 阶段自动发送 register
          onMessage: function(msg) {
            self._handleWsMessage(msg);
          },
          onStatusChange: function(status) {
            self.globalData.wsConnected = (status === 'connected');
            if (status === 'connected') {
              console.log('[Realtime] WebSocket 已连接（聚英云设备实时推送，作为低延迟补充）');
              // ⚠️ 重要：WS 连上后【不再停轮询】。
              // 原因：定时触发/远程控制等服务端发起的变更，聚英云 WS 推送不保证送达用户 App，
              // 若停轮询，纯聚英用户定时触发后卡片会一直显示旧状态。
              // 轮询现已改为缓存优先（读云数据库 device_states，廉价且权威），与 WS 并存无压力。
            } else if (status === 'fallback_polling') {
              console.log('[Realtime] WebSocket 不可用，回退轮询');
              self._startPollingTimer(interval);
            }
          },
          onFallbackPolling: function() {
            self._startPollingTimer(interval);
          }
        });
        wsManager.connect();
      }).catch(function(err) {
        console.warn('[Realtime] 拉取聚英 Token 失败，仅用轮询:', err && err.message);
        self._startPollingTimer(interval);
      });
    } else {
      console.log('[Realtime] 无聚英云设备，跳过 WebSocket，仅轮询（ebyte 自托管链路）');
    }

    // 轮询策略（修订）：
    //  - 始终启动轮询。缓存优先从云数据库 device_states 读取（廉价且权威），
    //    能可靠反映"服务端发起"的状态变更（定时触发、远程控制等）—— 聚英云 WS 推送不保证送达用户 App。
    //  - 聚英云 WS 仅作为低延迟补充，连上后不再停轮询。
    //  - 缓存优先改造后轮询几乎不打聚英 REST 热路径，对云函数配额/小程序流畅度均无压力。
    this._startPollingTimer(interval);
  },

  // 判断当前账号下是否存在指定平台的设备
  _hasPlatformDevices(platform) {
    var devices = this.globalData.devices;
    if (!Array.isArray(devices)) return false;
    return devices.some(function(d) {
      return (d.platform || 'juying') === platform;
    });
  },

  // 停止所有通信
  stopStatusPolling() {
    this._stopPollingTimer();
    if (!this.globalData.isDemoMode) {
      wsManager.disconnect();
    }
  },

  /**
   * 从云函数拉取聚英云的 accessToken
   * 供 WebSocket 连接时做 register 鉴权使用（聚英 WebSocket 协议 V1.0.3 1.4.1）
   * 云函数会自动复用数据库里的 token；若不存在或失效则现场登录一次
   */
  fetchJyAccessToken() {
    var self = this;
    if (this.globalData.isDemoMode || !this.globalData.cloudReady) {
      return Promise.resolve('');
    }
    return this.callJyApi('getJyToken').then(function(res) {
      if (res && res.success && res.data && res.data.accessToken) {
        return res.data.accessToken;
      }
      console.warn('[Realtime] 获取聚英 Token 失败:', res && res.message);
      return '';
    }).catch(function(err) {
      console.error('[Realtime] 获取聚英 Token 异常:', err);
      return '';
    });
  },

  // 内部：启动轮询定时器
  _startPollingTimer(interval) {
    if (this._pollingTimer) return; // 已在运行

    this._pollingTimer = setInterval(() => {
      this.pollDeviceStatus();
    }, interval);

    // 立即执行一次
    this.pollDeviceStatus();
  },

  // 内部：停止轮询定时器
  _stopPollingTimer() {
    if (this._pollingTimer) {
      clearInterval(this._pollingTimer);
      this._pollingTimer = null;
    }
  },

  // 处理 WebSocket 推送消息
  _handleWsMessage(msg) {
    if (!msg || !msg.type) return;

    // 服务端错误/同步协议消息，忽略
    if (msg.type === 'error' || msg.code !== undefined || msg.errorCode !== undefined) {
      console.log('[Realtime] WS 服务端消息（已忽略）:', msg.type || 'unknown');
      return;
    }

    // 聚英云 WebSocket 推送格式（根据实际协议调整）：
    // { type: 'device_state', data: { unid, do: [...], ai: [...], di: [...], ao: [...] } }
    // 或 { type: 'state_change', data: { unid, channel, value } }
    // 或 register ACK（infotype: register）

    if (msg.type === 'device_state' || msg.type === 'state_change' || msg.type === 'equip_state'
        || (msg.infotype === 'register' && msg.data)) {
      var cloudDevices = null;
      var rawDevices = null;

      if (Array.isArray(msg.data)) {
        cloudDevices = msg.data;
        rawDevices = msg.data;
      } else if (msg.data && msg.data.unid) {
        // 单设备更新，包装成数组
        cloudDevices = [msg.data];
        rawDevices = [msg.data];
      } else if (msg.infotype === 'register' && Array.isArray(msg.data)) {
        // register ACK 可能携带当前设备列表
        cloudDevices = msg.data.map(function(d) {
          return { unid: d.unid || d, do: d.do || [], ai: d.ai || [], di: d.di || [], ao: d.ao || [] };
        });
        rawDevices = cloudDevices;
      }

      if (cloudDevices) {
        // 写回 device_states 缓存（供轮询读取，兼容个人版 REST 不可用）
        this._reportJyStatesToCache(rawDevices);

        var mergedDevices = this.mergeCloudDeviceState(
          this.globalData.devices,
          cloudDevices
        );
        this.globalData.devices = mergedDevices;
        this.saveLocalConfig();
        this._notifyStatusChange(mergedDevices);
        console.log('[Realtime] WebSocket 推送已更新设备状态');
      }
    }
  },

  /**
   * 将 WS 收到的聚英设备状态批量写回 device_states 云数据库缓存
   * 仅在非演示模式 + 云端就绪时执行；失败静默（不影响本地状态合并）
   */
  _reportJyStatesToCache(devices) {
    if (!devices || !Array.isArray(devices)) return;
    if (this.globalData.isDemoMode || !this.globalData.cloudReady) return;

    var self = this;
    devices.forEach(function(dev) {
      if (!dev || !dev.unid) return;
      self.callJyApi('reportJyState', {
        unid: dev.unid,
        do: dev.do || [],
        ai: dev.ai || [],
        di: dev.di || [],
        ao: dev.ao || []
      }).then(function(res) {
        if (!res || !res.success) {
          console.warn('[Realtime] 聚英缓存写入失败(' + dev.unid + '):', res && res.message);
        }
      }).catch(function() {
        // 静默：缓存写入失败不阻塞主流程
      });
    });
  },

  // 执行一次设备状态轮询
  pollDeviceStatus() {
    // 演示模式不轮询
    if (this.globalData.isDemoMode) {
      return Promise.resolve();
    }

    if (!this.globalData.cloudReady || !this.globalData.userInfo) {
      return Promise.resolve();
    }

    // 失败熔断：连续 N 次失败后停 30s 再试，避免控制台刷屏 + 吃配额
    if (this._pollFailUntil && Date.now() < this._pollFailUntil) {
      return Promise.resolve();
    }

    // 取消"WS 连上就跳过聚英轮询"的优化：
    // 定时触发走服务端 REST，聚英云 WS 推送不一定送达用户 App，
    // 若跳过轮询，首页卡片会一直显示旧状态。改为始终轮询所有平台；
    // 聚英 REST 失败时会自动回退到 device_states 缓存（控制成功时已写回最新状态）。
    var platforms;

    return this.getAllEquipState(platforms)
      .then(res => {
        if (res && res.success) {
          this._pollFailCount = 0; // 重置失败计数
          if (res.data) {
            const mergedDevices = this.mergeCloudDeviceState(
              this.globalData.devices,
              res.data
            );
            this.globalData.devices = mergedDevices;
            this.saveLocalConfig();

            // 通知所有注册的监听器
            if (this._statusListeners.length > 0) {
              this._statusListeners.forEach(cb => {
                try { cb(mergedDevices); } catch (e) {}
              });
            }
          }
        } else {
          // 业务失败（非网络异常）也计入失败
          this._onPollFail();
        }
        return res;
      })
      .catch(err => {
        this._onPollFail();
        // 仅在控制台显示简要信息，不刷整对象
        console.warn('[Poll] 设备状态轮询失败(' + (this._pollFailCount || 0) + '次):', err && err.message ? err.message : 'unknown');
      });
  },

  // 轮询失败计数 + 熔断
  _onPollFail() {
    this._pollFailCount = (this._pollFailCount || 0) + 1;
    // 连续 3 次失败 → 熔断 30 秒（避免无意义请求）
    if (this._pollFailCount >= 3) {
      this._pollFailUntil = Date.now() + 30000;
      console.warn('[Poll] 设备状态轮询连续失败，熔断 30s');
    }
  },

  // 注册状态变更监听器（页面在 onShow 中注册，onHide 中注销）
  onDeviceStatusChange(callback) {
    if (typeof callback === 'function' && !this._statusListeners.includes(callback)) {
      this._statusListeners.push(callback);
    }
  },

  // 注销监听器
  offDeviceStatusChange(callback) {
    const idx = this._statusListeners.indexOf(callback);
    if (idx > -1) {
      this._statusListeners.splice(idx, 1);
    }
  },

  _notifyStatusChange(devices) {
    if (this._statusListeners.length > 0) {
      this._statusListeners.forEach(cb => {
        try { cb(devices); } catch (e) {}
      });
    }
  }
})