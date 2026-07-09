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
        // env: 'your-env-id',  // ← 取消注释并替换
        traceUser: true
      });

      // 启动横幅日志：方便上架前一眼确认当前是 mock 模式还是真实模式
      const mode = USE_MOCK_DATA ? '🎮 演示模式（MOCK）' : '☁️ 真实模式（CLOUD）';
      const envId = (wx.cloud && wx.cloud.CloudID) || '未配置 env';
      console.log('%c========================================', 'color:#6366f1;font-weight:bold');
      console.log('%c  Yimo智控 启动', 'color:#6366f1;font-weight:bold;font-size:14px');
      console.log('%c  模式: ' + mode, 'color:#6366f1;font-weight:bold');
      console.log('%c  环境ID: ' + envId, 'color:#6366f1');
      console.log('%c  版本: v1.0.3', 'color:#6366f1');
      console.log('%c========================================', 'color:#6366f1;font-weight:bold');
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

  // 小程序切到前台 - 恢复实时通信
  onShow() {
    if (this.globalData.devices.length > 0 && !this.globalData.isDemoMode) {
      this.startStatusPolling();
    }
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

  globalData: {
    // 用户信息（云开发）
    userInfo: null,
    isNewUser: false,
    cloudReady: true,

    // WebSocket配置
    wsUrl: 'wss://oauthapi.iot02.com/ws',
    wsConnected: false,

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

    // 演示模式标记
    isDemoMode: false,

    // 设备列表
    devices: [],

    // 规则列表
    rules: []
  },

  handleCloudError(err) {
    const message = String(err && (err.errMsg || err.message || err));
    if (message.indexOf('-601034') !== -1 || message.indexOf('没有权限') !== -1) {
      this.globalData.cloudReady = false;
      wx.showToast({ title: '请先开通云开发', icon: 'none' });
    }
  },

  clearLegacyDemoCache() {
    if (wx.getStorageSync('isDemoMode')) {
      wx.removeStorageSync('isDemoMode');
      wx.removeStorageSync('devices');
      wx.removeStorageSync('rules');
    }
  },

  normalizeAppConfig(config = {}) {
    const defaultConfig = {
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
        color: '#6366f1'
      }, device.style || {})
    });
  },

  normalizeDevices(devices) {
    return Array.isArray(devices) ? devices.map(device => this.normalizeDevice(device)) : [];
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
        return;
      }
      if (!isMockData && isMockMode) {
        console.warn('[App] 检测到非 mock 数据残留，已忽略（当前为演示模式）');
        this._purgeUserStorage();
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
      'saveUserDevices', 'getUserRules', 'saveUserRules', 'saveUserProfile'
    ];
    // deviceApi: 设备控制（通过适配器层对接聚英云）
    var deviceActions = [
      'getAllEquipState', 'getEquipState', 'equipOpen', 'equipClose', 'refreshToken'
    ];
    // adminApi: 管理后台操作（含 P1 的 API Key / Webhook 管理）
    // 其余所有 action（getAdminStatus, admin*）都走 adminApi

    if (userActions.indexOf(action) !== -1) return 'userApi';
    if (deviceActions.indexOf(action) !== -1) return 'deviceApi';
    return 'adminApi'; // 默认走 adminApi（getAdminStatus + 所有 admin* 操作）
  },

  // 调用云函数（自动路由到 userApi / adminApi / deviceApi，降级到 jyApi）
  callJyApi(action, params = {}) {
    // 演示模式：返回模拟数据
    if (this.globalData.isDemoMode) {
      return this._callMockApi(action, params);
    }

    var funcName = this._actionToFunction(action);
    var self = this;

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
        // 新云函数未部署时，自动降级到旧 jyApi（过渡期兼容）
        if (funcName !== 'jyApi') {
          console.warn('[App] ' + funcName + ' 不可用，降级到 jyApi');
          wx.cloud.callFunction({
            name: 'jyApi',
            data: { action, params }
          }).then(res => {
            if (res.result && res.result.success) {
              resolve(res.result);
            } else {
              reject(res.result || { success: false, message: '云函数返回空' });
            }
          }).catch(err2 => {
            self.handleCloudError(err2);
            reject({
              success: false,
              message: '云函数调用失败',
              error: err2
            });
          });
        } else {
          self.handleCloudError(err);
          reject({
            success: false,
            message: '云函数调用失败',
            error: err
          });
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

  // 获取云端设备状态
  fetchEquipStateViaCloud() {
    return this.callJyApi('getAllEquipState');
  },

  // 通过云函数控制设备
  toggleDeviceViaCloud(unid, io, action) {
    return this.callJyApi(action === 'open' ? 'equipOpen' : 'equipClose', {
      unid,
      io
    });
  },

  // ========== 前端调用的便捷方法（供页面直接调用） ==========

  // 获取所有设备状态（index.js / devices.js 调用）
  getAllEquipState() {
    return this.fetchEquipStateViaCloud();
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
    
    this.stopStatusPolling();
  },

  // ========== 设备控制（本地模拟）==========

  // 统一设备控制方法
  // 注意：此方法用于本地状态管理，实际设备控制由云函数处理
  toggleDevice(deviceId, callback) {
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

    if (!this.globalData.isDemoMode && (!this.globalData.cloudReady || !this.globalData.userInfo)) {
      wx.showToast({ title: '请先开通云开发', icon: 'none' });
      return Promise.reject({ success: false, message: '请先开通云开发' });
    }

    const newState = !device.state;

    // 乐观更新 - 先更新 UI
    devices[index].state = newState;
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
          console.log(`[Device] [Demo] ${device.name} 切换到 ${newState ? '开启' : '关闭'} 成功`);
          wx.showToast({
            title: newState ? '已开启' : '已关闭',
            icon: 'success',
            duration: 1000
          });
          if (callback && callback.onSuccess) {
            callback.onSuccess(device, newState);
          }
          resolve({ success: true });
        }, 200);
      });
    }

    // 通过云函数控制设备
    this.toggleDeviceViaCloud(device.unid, device.channel, newState ? 'open' : 'close')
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
        } else {
          // API 失败，回滚
          devices[index].state = !newState;
          this.globalData.devices = this.normalizeDevices(devices);
          this.saveLocalConfig();

          console.warn(`[Device] ${device.name} 操作失败:`, res.message);

          if (callback && callback.onFail) {
            callback.onFail(device, !newState, res.message || '操作失败');
          }
          wx.showToast({ title: res.message || '操作失败', icon: 'none' });
        }
      })
      .catch(err => {
        // 网络错误，回滚
        devices[index].state = !newState;
        this.globalData.devices = this.normalizeDevices(devices);
        this.saveLocalConfig();

        console.error(`[Device] ${device.name} 网络错误:`, err);

        if (callback && callback.onError) {
          callback.onError(device, !newState);
        }
        wx.showToast({ title: '网络错误', icon: 'none' });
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

      // 设备在线
      local.online = true;
      local.lastOnlineTime = now;

      // 合并继电器状态 (do = digital output)
      if (cloud.do && Array.isArray(cloud.do)) {
        local.do = cloud.do.map(ch => Object.assign({}, ch, {
          name: this.findChannelName(local.do, ch.io) || ch.name
        }));
        if (local.do.length > 0) {
          local.state = local.do[0].value;
        }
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
  // 策略：先尝试 WebSocket → 连上就用推送 → 断了自动回退轮询
  startStatusPolling(intervalMs) {
    this.stopStatusPolling(); // 防止重复

    var interval = intervalMs || this.globalData.appConfig.refreshInterval || 10000;

    // 演示模式直接轮询（mock 模式不走 WebSocket）
    if (this.globalData.isDemoMode) {
      this._startPollingTimer(interval);
      return;
    }

    // 初始化 WebSocket 管理器
    var self = this;
    wsManager.init({
      url: this.globalData.wsUrl,
      onMessage: function(msg) {
        self._handleWsMessage(msg);
      },
      onStatusChange: function(status) {
        self.globalData.wsConnected = (status === 'connected');
        if (status === 'connected') {
          console.log('[Realtime] WebSocket 已连接，停止轮询');
          self._stopPollingTimer();
        } else if (status === 'fallback_polling') {
          console.log('[Realtime] WebSocket 不可用，回退轮询');
          self._startPollingTimer(interval);
        }
      },
      onFallbackPolling: function() {
        self._startPollingTimer(interval);
      }
    });

    // 连接 WebSocket（连上了就不用轮询，连不上 wsManager 会触发 fallback）
    wsManager.connect();

    // 同时先跑一次轮询，保证数据立即可用（不等 WebSocket）
    this._startPollingTimer(interval);
  },

  // 停止所有通信
  stopStatusPolling() {
    this._stopPollingTimer();
    if (!this.globalData.isDemoMode) {
      wsManager.disconnect();
    }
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

    // 聚英云 WebSocket 推送格式（根据实际协议调整）：
    // { type: 'device_state', data: { unid, do: [...], ai: [...], di: [...], ao: [...] } }
    // 或 { type: 'state_change', data: { unid, channel, value } }

    if (msg.type === 'device_state' || msg.type === 'state_change' || msg.type === 'equip_state') {
      var cloudDevices = null;

      if (Array.isArray(msg.data)) {
        cloudDevices = msg.data;
      } else if (msg.data && msg.data.unid) {
        // 单设备更新，包装成数组
        cloudDevices = [msg.data];
      }

      if (cloudDevices) {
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

  // 执行一次设备状态轮询
  pollDeviceStatus() {
    // 演示模式不轮询
    if (this.globalData.isDemoMode) {
      return Promise.resolve();
    }

    if (!this.globalData.cloudReady || !this.globalData.userInfo) {
      return Promise.resolve();
    }

    return this.getAllEquipState()
      .then(res => {
        if (res.success && res.data) {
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
        return res;
      })
      .catch(err => {
        console.warn('[Poll] 设备状态轮询失败:', err);
        // 轮询失败时将所有设备标记为未知（不改变在线状态，保持上次结果）
      });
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