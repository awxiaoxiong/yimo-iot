var app = getApp();

// ========== 模拟用户数据（演示模式） ==========

var _mockUsers = [
  {
    openid: 'mock_user_001',
    nickname: '张三',
    phone: '13800000001',
    hasPassword: true,
    remark: '管理员',
    location: '杭州市 西湖区',
    status: 'active',
    deviceCount: 3,
    ruleCount: 2,
    devices: [
      { id: 'dev_001', unid: 'UNID-A1001', channel: 1, io: 'io_1', name: '客厅空调', type: 'relay', state: false, enabled: true, style: { color: '#6366f1' } },
      { id: 'dev_002', unid: 'UNID-A1001', channel: 2, io: 'io_2', name: '卧室灯', type: 'switch', state: true, enabled: true, style: { color: '#f59e0b' } },
      { id: 'dev_003', unid: 'UNID-B2002', channel: 1, io: 'io_1', name: '厨房插座', type: 'switch', state: false, enabled: false, style: { color: '#10b981' } }
    ],
    rules: [
      { id: 'rule_001', name: '离家模式', enabled: true, conditions: [{ deviceId: 'dev_001', targetState: false }] },
      { id: 'rule_002', name: '回家模式', enabled: true, conditions: [{ deviceId: 'dev_001', targetState: true }] }
    ]
  },
  {
    openid: 'mock_user_002',
    nickname: '李四',
    phone: '13800000002',
    hasPassword: true,
    remark: '普通用户',
    location: '上海市 浦东新区',
    status: 'active',
    deviceCount: 2,
    ruleCount: 0,
    devices: [
      { id: 'dev_004', unid: 'UNID-C3003', channel: 1, io: 'io_1', name: '门锁', type: 'relay', state: true, enabled: true, style: { color: '#1890ff' } },
      { id: 'dev_005', unid: 'UNID-D4004', channel: 1, io: 'io_2', name: '窗帘', type: 'switch', state: false, enabled: true, style: { color: '#722ed1' } }
    ],
    rules: []
  },
  {
    openid: 'mock_user_003',
    nickname: '王五',
    phone: '13800000003',
    hasPassword: false,
    remark: '测试账号',
    location: '深圳市 南山区',
    status: 'active',
    deviceCount: 1,
    ruleCount: 3,
    devices: [
      { id: 'dev_006', unid: 'UNID-E5005', channel: 1, io: 'io_1', name: '热水器', type: 'switch', state: false, enabled: true, style: { color: '#f5222d' } }
    ],
    rules: [
      { id: 'rule_003', name: '早起模式', enabled: true, conditions: [{ deviceId: 'dev_006', targetState: true, time: '06:30' }] },
      { id: 'rule_004', name: '睡眠模式', enabled: false, conditions: [{ deviceId: 'dev_006', targetState: false, time: '22:00' }] },
      { id: 'rule_005', name: '度假模式', enabled: false, conditions: [{ deviceId: 'dev_006', targetState: false }] }
    ]
  }
];

function toUserItem(u) {
  return {
    openid: u.openid,
    nickname: u.nickname || '',
    phone: u.phone || '',
    hasPhone: !!u.phone,
    hasPassword: !!u.hasPassword,
    passwordResetAt: u.passwordResetAt || null,
    remark: u.remark || '',
    location: u.location || '',
    status: u.status || 'active',
    deviceCount: u.deviceCount || (Array.isArray(u.devices) ? u.devices.length : 0),
    ruleCount: u.ruleCount || (Array.isArray(u.rules) ? u.rules.length : 0)
  };
}

function getMockUser(openid) {
  for (var i = 0; i < _mockUsers.length; i += 1) {
    if (_mockUsers[i].openid === openid) {
      return _mockUsers[i];
    }
  }
  return null;
}

function getUserList() {
  return _mockUsers.map(function(u) { return toUserItem(u); });
}

Page({
  data: {
    // 当前标签页
    activeTab: 'dashboard',

    // 仪表盘
    stats: null,
    statsLoading: false,

    // 用户列表
    users: [],
    usersLoading: false,
    searchKeyword: '',

    // 用户详情
    selectedUser: null,
    selectedConfig: null,
    editText: '',
    editType: '',
    showProfileEditor: false,
    showResetPassword: false,
    resetPasswordValue: '',
    profileForm: {
      nickname: '',
      phone: '',
      remark: '',
      location: ''
    },

    // 聚英云配置
    jyConfig: null,
    jyConfigLoading: false,
    jyForm: {
      appKey: '',
      appSecret: '',
      appSecretKey: ''
    },
    jyTesting: false,

    // 管理员设置
    adminList: null,
    adminLoading: false,
    newAdminOpenid: '',

    // 权限信息
    currentOpenid: '',
    currentRole: '',

    // 通用
    _isMock: false
  },

  onLoad: function() {
    this.loadAll();
    this.loadCurrentRole();
  },

  onPullDownRefresh: function() {
    this.loadAll().finally(function() { wx.stopPullDownRefresh(); });
  },

  loadAll: function() {
    this.loadStats();
    this.loadUsers();
    this.loadJyConfig();
    this.loadAdminList();
    return Promise.resolve();
  },

  // 加载当前用户的角色信息
  loadCurrentRole: function() {
    var self = this;
    app.callJyApi('getAdminStatus')
      .then(function(res) {
        if (res.success) {
          self.setData({
            currentOpenid: res.data.openid || '',
            currentRole: res.data.role || (res.data.isSuperAdmin ? 'super_admin' : (res.data.isAdmin ? 'admin' : ''))
          });
          // 重新加载用户列表（带上角色信息）
          if (self.data.users && self.data.users.length > 0) {
            self._attachRolesToUsers();
          }
        }
      })
      .catch(function() {});
  },

  // 给 users 列表附加角色信息
  _attachRolesToUsers: function() {
    var self = this;
    var adminList = (self.data.adminList && self.data.adminList.admins) || [];
    var adminMap = {};
    adminList.forEach(function(a) { adminMap[a.openid] = a.role; });

    var users = (self.data.users || []).map(function(u) {
      return Object.assign({}, u, { userRole: adminMap[u.openid] || '' });
    });
    self.setData({ users: users });
  },

  // ========== 标签切换 ==========

  onTabChange: function(e) {
    var tab = e.currentTarget.dataset.tab;
    this.setData({ activeTab: tab });

    if (tab === 'dashboard' && !this.data.stats) {
      this.loadStats();
    } else if (tab === 'users' && this.data.users.length === 0) {
      this.loadUsers();
    } else if (tab === 'jyconfig' && !this.data.jyConfig) {
      this.loadJyConfig();
    } else if (tab === 'settings' && !this.data.adminList) {
      this.loadAdminList();
    }
  },

  // ========== 仪表盘 ==========

  loadStats: function() {
    this.setData({ statsLoading: true });
    var self = this;

    app.callJyApi('adminGetStats')
      .then(function(res) {
        if (res.success) {
          self.setData({ stats: res.data });
        }
      })
      .catch(function() {})
      .then(function() {
        self.setData({ statsLoading: false });
      });
  },

  // ========== 用户管理 ==========

  loadUsers: function() {
    this.setData({ usersLoading: true });
    var self = this;

    if (app.globalData.isDemoMode || !app.globalData.cloudReady) {
      setTimeout(function() {
        self.setData({ users: getUserList(), _isMock: true, usersLoading: false });
        self._attachRolesToUsers();
      }, 300);
      return;
    }

    app.callJyApi('adminListUsers')
      .then(function(res) {
        self.setData({ users: res.data || [], _isMock: false });
        self._attachRolesToUsers();
      })
      .catch(function(err) {
        wx.showToast({ title: err.message || '无管理员权限', icon: 'none' });
      })
      .then(function() {
        self.setData({ usersLoading: false });
      });
  },

  onSearchInput: function(e) {
    this.setData({ searchKeyword: e.detail.value });
  },

  // 用户详情
  onSelectUser: function(e) {
    var openid = e.currentTarget.dataset.openid;
    var self = this;
    var selectedUser = self.data.users.find(function(u) { return u.openid === openid; });
    if (!selectedUser) return;

    if (self.data._isMock || app.globalData.isDemoMode) {
      var mockUser = getMockUser(openid);
      if (mockUser) {
        self.setData({
          selectedUser: toUserItem(mockUser),
          selectedConfig: {
            devices: (app.normalizeDevices || function(d) { return d; })(mockUser.devices || []),
            rules: mockUser.rules || []
          },
          editText: '',
          editType: ''
        });
      }
      return;
    }

    wx.showLoading({ title: '加载中...' });
    app.callJyApi('adminGetUserConfig', { openid: openid })
      .then(function(res) {
        var info = res.data.userInfo || {};
        self.setData({
          selectedUser: {
            openid: openid,
            nickname: info.nickname || selectedUser.nickname || '',
            phone: info.phone || selectedUser.phone || '',
            remark: info.remark || selectedUser.remark || '',
            location: info.location || selectedUser.location || '',
            status: selectedUser.status || 'active',
            deviceCount: Array.isArray(res.data.devices) ? res.data.devices.length : 0,
            ruleCount: Array.isArray(res.data.rules) ? res.data.rules.length : 0
          },
          selectedConfig: {
            devices: (app.normalizeDevices || function(d) { return d; })(res.data.devices || []),
            rules: res.data.rules || []
          },
          editText: '',
          editType: ''
        });
      })
      .catch(function(err) {
        wx.showToast({ title: err.message || '加载失败', icon: 'none' });
      })
      .then(function() { wx.hideLoading(); });
  },

  onToggleUserStatus: function() {
    var self = this;
    if (!self.data.selectedUser) return;
    var openid = self.data.selectedUser.openid;
    var currentStatus = self.data.selectedUser.status || 'active';
    var action = currentStatus === 'active' ? '禁用' : '启用';

    wx.showModal({
      title: '确认' + action,
      content: '确定要' + action + '用户 ' + (self.data.selectedUser.nickname || openid) + ' 吗？',
      confirmColor: currentStatus === 'active' ? '#ef4444' : '#6366f1',
      success: function(res) {
        if (!res.confirm) return;

        if (self.data._isMock || app.globalData.isDemoMode) {
          var mockUser = getMockUser(openid);
          if (mockUser) {
            mockUser.status = currentStatus === 'active' ? 'disabled' : 'active';
          }
          self.setData({
            'selectedUser.status': mockUser ? mockUser.status : 'active',
            users: getUserList()
          });
          wx.showToast({ title: '已' + action, icon: 'success' });
          return;
        }

        wx.showLoading({ title: '处理中...' });
        app.callJyApi('adminToggleUserStatus', { openid: openid })
          .then(function(res) {
            wx.showToast({ title: res.message || '操作成功', icon: 'success' });
            self.setData({
              'selectedUser.status': res.data.status
            });
            self.loadUsers();
          })
          .catch(function(err) {
            wx.showToast({ title: err.message || '操作失败', icon: 'none' });
          })
          .then(function() { wx.hideLoading(); });
      }
    });
  },

  // 编辑用户资料
  onEditProfile: function() {
    var user = this.data.selectedUser || {};
    this.setData({
      showProfileEditor: true,
      profileForm: {
        nickname: user.nickname || '',
        phone: user.phone || '',
        remark: user.remark || '',
        location: user.location || ''
      }
    });
  },

  onProfileInput: function(e) {
    var field = e.currentTarget.dataset.field;
    var value = e.detail.value;
    var key = 'profileForm.' + field;
    var data = {};
    data[key] = value;
    this.setData(data);
  },

  onCancelProfile: function() {
    this.setData({ showProfileEditor: false });
  },

  // 重置用户密码
  onResetPassword: function() {
    var user = this.data.selectedUser;
    if (!user) return;
    if (user.openid === this.data.currentOpenid) {
      wx.showToast({ title: '请使用修改密码功能修改自己的密码', icon: 'none' });
      return;
    }
    this.setData({
      showResetPassword: true,
      resetPasswordValue: ''
    });
  },

  onResetPasswordInput: function(e) {
    this.setData({ resetPasswordValue: e.detail.value });
  },

  onCancelResetPassword: function() {
    this.setData({ showResetPassword: false, resetPasswordValue: '' });
  },

  onConfirmResetPassword: function() {
    var self = this;
    var openid = self.data.selectedUser.openid;
    var newPassword = self.data.resetPasswordValue || '';
    if (newPassword.length < 6) {
      wx.showToast({ title: '密码至少 6 位', icon: 'none' });
      return;
    }
    wx.showModal({
      title: '确认重置密码',
      content: '确定要将 ' + (self.data.selectedUser.nickname || openid) + ' 的密码重置为新值吗？',
      confirmColor: '#ef4444',
      success: function(modalRes) {
        if (!modalRes.confirm) return;
        self._doResetPassword(openid, newPassword);
      }
    });
  },

  _doResetPassword: function(openid, newPassword) {
    var self = this;
    wx.showLoading({ title: '重置中...' });

    if (self.data._isMock || app.globalData.isDemoMode) {
      // 演示模式：直接改 mock 标记 + 关闭弹窗
      var mockUser = getMockUser(openid);
      if (mockUser) {
        mockUser.hasPassword = true;
        mockUser.passwordResetAt = new Date().toISOString();
      }
      setTimeout(function() {
        wx.hideLoading();
        wx.showToast({ title: '密码已重置', icon: 'success' });
        self.setData({
          showResetPassword: false,
          resetPasswordValue: '',
          'selectedUser.hasPassword': true,
          'selectedUser.passwordResetAt': new Date().toISOString()
        });
        self.setData({ users: getUserList() });
      }, 400);
      return;
    }

    app.callJyApi('adminResetUserPassword', { targetOpenid: openid, newPassword: newPassword })
      .then(function(res) {
        wx.showToast({ title: res.message || '重置成功', icon: 'success' });
        self.setData({
          showResetPassword: false,
          resetPasswordValue: '',
          'selectedUser.hasPassword': true
        });
        self.loadUsers();
      })
      .catch(function(err) {
        wx.showToast({ title: err.message || '重置失败', icon: 'none' });
      })
      .then(function() { wx.hideLoading(); });
  },

  onSaveProfile: function() {
    var self = this;
    var openid = self.data.selectedUser.openid;
    var form = self.data.profileForm;
    if (!form.nickname) {
      wx.showToast({ title: '姓名不能为空', icon: 'none' });
      return;
    }

    if (self.data._isMock || app.globalData.isDemoMode) {
      var mockUser = getMockUser(openid);
      if (mockUser) {
        mockUser.nickname = form.nickname;
        mockUser.phone = form.phone;
        mockUser.remark = form.remark;
        mockUser.location = form.location;
        self.setData({
          users: getUserList(),
          selectedUser: Object.assign({}, self.data.selectedUser, form),
          showProfileEditor: false
        });
        wx.showToast({ title: '已保存', icon: 'success' });
      }
      return;
    }

    wx.showLoading({ title: '保存中...' });
    app.callJyApi('adminSaveUserProfile', {
      openid: openid,
      profile: {
        nickname: form.nickname,
        phone: form.phone,
        remark: form.remark,
        location: form.location
      }
    }).then(function() {
      wx.showToast({ title: '已保存', icon: 'success' });
      self.setData({
        selectedUser: Object.assign({}, self.data.selectedUser, form),
        showProfileEditor: false
      });
      self.loadUsers();
    }).catch(function(err) {
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    }).then(function() { wx.hideLoading(); });
  },

  // 编辑设备/规则 JSON
  onEditDevices: function() {
    this.setData({
      editType: 'devices',
      editText: JSON.stringify(this.data.selectedConfig.devices || [], null, 2)
    });
  },

  onEditRules: function() {
    this.setData({
      editType: 'rules',
      editText: JSON.stringify(this.data.selectedConfig.rules || [], null, 2)
    });
  },

  onEditInput: function(e) {
    this.setData({ editText: e.detail.value });
  },

  onCancelEdit: function() {
    this.setData({ editType: '', editText: '' });
  },

  saveDeviceList: function(devices, showLoading) {
    var self = this;
    var openid = self.data.selectedUser.openid;
    var normalize = app.normalizeDevices || function(d) { return d; };
    var normalized = normalize(devices);

    if (self.data._isMock || app.globalData.isDemoMode) {
      var mockUser = getMockUser(openid);
      if (mockUser) {
        mockUser.devices = normalized;
        mockUser.deviceCount = normalized.length;
      }
      self.setData({
        users: getUserList(),
        selectedConfig: Object.assign({}, self.data.selectedConfig, { devices: normalized }),
        selectedUser: Object.assign({}, self.data.selectedUser, { deviceCount: normalized.length })
      });
      wx.showToast({ title: '已保存', icon: 'success' });
      return Promise.resolve();
    }

    if (showLoading) {
      wx.showLoading({ title: '保存中...' });
    }
    return app.callJyApi('adminSaveUserDevices', { openid: openid, devices: normalized })
      .then(function() {
        wx.showToast({ title: '已保存', icon: 'success' });
        self.setData({
          selectedConfig: Object.assign({}, self.data.selectedConfig, { devices: normalized }),
          selectedUser: Object.assign({}, self.data.selectedUser, { deviceCount: normalized.length })
        });
        self.loadUsers();
      })
      .catch(function(err) {
        wx.showToast({ title: err.message || '保存失败', icon: 'none' });
      })
      .then(function() {
        if (showLoading) {
          wx.hideLoading();
        }
      });
  },

  onDeviceEnabledChange: function(e) {
    var id = e.currentTarget.dataset.id;
    var checked = e.detail.value;
    var devices = (this.data.selectedConfig.devices || []).map(function(device) {
      if (device.id === id) {
        return Object.assign({}, device, { enabled: checked });
      }
      return device;
    });
    this.saveDeviceList(devices, false);
  },

  onSaveEdit: function() {
    var self = this;
    var parsed;
    try {
      parsed = JSON.parse(self.data.editText || '[]');
      if (!Array.isArray(parsed)) {
        throw new Error('not array');
      }
    } catch (err) {
      wx.showToast({ title: 'JSON 格式错误', icon: 'none' });
      return;
    }

    var openid = self.data.selectedUser.openid;
    if (self.data.editType === 'devices') {
      self.saveDeviceList(parsed, true).then(function() {
        self.setData({ editType: '', editText: '' });
      });
      return;
    }

    // rules
    if (self.data._isMock || app.globalData.isDemoMode) {
      var mockUser = getMockUser(openid);
      if (mockUser) {
        mockUser.rules = parsed;
        mockUser.ruleCount = parsed.length;
        wx.showToast({ title: '已保存', icon: 'success' });
        self.setData({
          editType: '',
          editText: '',
          users: getUserList(),
          selectedConfig: Object.assign({}, self.data.selectedConfig, { rules: parsed }),
          selectedUser: Object.assign({}, self.data.selectedUser, { ruleCount: parsed.length })
        });
      }
      return;
    }

    wx.showLoading({ title: '保存中...' });
    app.callJyApi('adminSaveUserRules', { openid: openid, rules: parsed })
      .then(function() {
        wx.showToast({ title: '已保存', icon: 'success' });
        self.setData({
          editType: '',
          editText: '',
          selectedConfig: Object.assign({}, self.data.selectedConfig, { rules: parsed }),
          selectedUser: Object.assign({}, self.data.selectedUser, { ruleCount: parsed.length })
        });
        self.loadUsers();
      })
      .catch(function(err) {
        wx.showToast({ title: err.message || '保存失败', icon: 'none' });
      })
      .then(function() { wx.hideLoading(); });
  },

  onDeleteUser: function() {
    var self = this;
    if (!self.data.selectedUser) return;

    var openid = self.data.selectedUser.openid;
    wx.showModal({
      title: '删除用户',
      content: '确定删除用户 ' + (self.data.selectedUser.nickname || openid) + ' 吗？此操作不可恢复！',
      confirmColor: '#ef4444',
      success: function(res) {
        if (!res.confirm) return;

        if (self.data._isMock || app.globalData.isDemoMode) {
          for (var i = 0; i < _mockUsers.length; i += 1) {
            if (_mockUsers[i].openid === openid) {
              _mockUsers.splice(i, 1);
              break;
            }
          }
          wx.showToast({ title: '已删除', icon: 'success' });
          self.setData({ selectedUser: null, selectedConfig: null, editText: '', editType: '', users: getUserList() });
          self.loadStats();
          return;
        }

        wx.showLoading({ title: '删除中...' });
        app.callJyApi('adminDeleteUser', { openid: openid })
          .then(function() {
            wx.showToast({ title: '已删除', icon: 'success' });
            self.setData({ selectedUser: null, selectedConfig: null, editText: '', editType: '' });
            self.loadUsers();
            self.loadStats();
          })
          .catch(function(err) {
            wx.showToast({ title: err.message || '删除失败', icon: 'none' });
          })
          .then(function() { wx.hideLoading(); });
      }
    });
  },

  onBackToList: function() {
    this.setData({ selectedUser: null, selectedConfig: null, editText: '', editType: '', showProfileEditor: false });
  },

  // ========== 聚英云配置 ==========

  loadJyConfig: function() {
    this.setData({ jyConfigLoading: true });
    var self = this;

    app.callJyApi('adminGetJyConfig')
      .then(function(res) {
        if (res.success) {
          self.setData({
            jyConfig: res.data,
            jyForm: {
              appKey: res.data.appKey || '',
              appSecret: res.data.appSecret || '',
              appSecretKey: res.data.appSecretKey || ''
            }
          });
        }
      })
      .catch(function() {})
      .then(function() {
        self.setData({ jyConfigLoading: false });
      });
  },

  onJyInput: function(e) {
    var field = e.currentTarget.dataset.field;
    var value = e.detail.value;
    var key = 'jyForm.' + field;
    var data = {};
    data[key] = value;
    this.setData(data);
  },

  onSaveJyConfig: function() {
    var self = this;
    var form = self.data.jyForm;

    if (!form.appKey || !form.appSecret || !form.appSecretKey) {
      wx.showToast({ title: '请填写完整配置', icon: 'none' });
      return;
    }

    if (self.data._isMock || app.globalData.isDemoMode) {
      wx.showToast({ title: '配置已保存（演示）', icon: 'success' });
      self.loadJyConfig();
      return;
    }

    wx.showLoading({ title: '保存中...' });
    app.callJyApi('adminSaveJyConfig', {
      appKey: form.appKey,
      appSecret: form.appSecret,
      appSecretKey: form.appSecretKey
    }).then(function(res) {
      wx.showToast({ title: res.message || '保存成功', icon: 'success' });
      self.loadJyConfig();
      self.loadStats();
    }).catch(function(err) {
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    }).then(function() { wx.hideLoading(); });
  },

  onTestJyConfig: function() {
    var self = this;

    if (self.data._isMock || app.globalData.isDemoMode) {
      self.setData({ jyTesting: true });
      setTimeout(function() {
        self.setData({ jyTesting: false });
        wx.showToast({ title: '连接成功（演示）', icon: 'success' });
      }, 1000);
      return;
    }

    self.setData({ jyTesting: true });
    app.callJyApi('adminTestJyConfig')
      .then(function(res) {
        if (res.success) {
          wx.showToast({ title: res.message || '连接成功', icon: 'success' });
          self.loadJyConfig();
          self.loadStats();
        } else {
          wx.showToast({ title: res.message || '连接失败', icon: 'none' });
        }
      })
      .catch(function(err) {
        wx.showToast({ title: err.message || '测试失败', icon: 'none' });
      })
      .then(function() {
        self.setData({ jyTesting: false });
      });
  },

  // ========== 管理员设置 ==========

  loadAdminList: function() {
    this.setData({ adminLoading: true });
    var self = this;

    app.callJyApi('adminGetAdminList')
      .then(function(res) {
        if (res.success) {
          self.setData({ adminList: res.data });
          // 同步用户列表的角色
          self._attachRolesToUsers();
        }
      })
      .catch(function() {})
      .then(function() {
        self.setData({ adminLoading: false });
      });
  },

  // 用户卡片上的快捷角色管理
  onSetUserAdmin: function(e) {
    var self = this;
    var openid = e.currentTarget.dataset.openid;
    var role = e.currentTarget.dataset.role;  // 'admin' | 'super_admin' | ''

    if (self.data.currentRole !== 'super_admin') {
      wx.showToast({ title: '仅超管可调整角色', icon: 'none' });
      return;
    }

    if (openid === self.data.currentOpenid) {
      wx.showToast({ title: '不能调整自己的角色', icon: 'none' });
      return;
    }

    var roleText = role === 'super_admin' ? '超级管理员' : (role === 'admin' ? '普通管理员' : '管理员');
    var action = role ? '设为' + roleText : '取消管理员身份';
    var user = (self.data.users || []).find(function(u) { return u.openid === openid; });
    var name = user ? (user.nickname || openid) : openid;

    wx.showModal({
      title: '确认操作',
      content: '确定要将「' + name + '」' + action + '吗？',
      confirmColor: role === '' ? '#ef4444' : '#6366f1',
      success: function(res) {
        if (!res.confirm) return;

        wx.showLoading({ title: '处理中...' });
        var apiName = role ? 'adminAddAdmin' : 'adminRemoveAdmin';
        var apiParams = role ? { openid: openid, role: role } : { openid: openid };
        app.callJyApi(apiName, apiParams)
          .then(function() {
            wx.showToast({ title: '已' + action, icon: 'success' });
            self.loadAdminList();
            self.loadUsers();
            self.loadStats();
          })
          .catch(function(err) {
            wx.showToast({ title: err.message || '操作失败', icon: 'none' });
          })
          .then(function() { wx.hideLoading(); });
      }
    });
  },

  onAdminOpenidInput: function(e) {
    this.setData({ newAdminOpenid: e.detail.value });
  },

  // 弹窗选择添加为超管还是普通管理员（仅超管可用）
  onAddAdmin: function() {
    var self = this;
    var openid = self.data.newAdminOpenid.trim();

    if (!openid) {
      wx.showToast({ title: '请输入 openid', icon: 'none' });
      return;
    }

    var isSuper = self.data.currentRole === 'super_admin';
    var buttons = isSuper
      ? ['设为超级管理员', '设为普通管理员', '取消']
      : ['设为普通管理员', '取消'];

    wx.showActionSheet({
      itemList: buttons,
      success: function(res) {
        var label = buttons[res.tapIndex];
        if (label === '取消') return;
        var role = label === '设为超级管理员' ? 'super_admin' : 'admin';

        wx.showLoading({ title: '添加中...' });
        app.callJyApi('adminAddAdmin', { openid: openid, role: role })
          .then(function(res) {
            wx.showToast({ title: res.message || '添加成功', icon: 'success' });
            self.setData({ newAdminOpenid: '' });
            self.loadAdminList();
            self.loadUsers();
            self.loadStats();
          })
          .catch(function(err) {
            wx.showToast({ title: err.message || '添加失败', icon: 'none' });
          })
          .then(function() { wx.hideLoading(); });
      }
    });
  },

  onRemoveAdmin: function(e) {
    var self = this;
    var openid = e.currentTarget.dataset.openid;

    wx.showModal({
      title: '移除管理员',
      content: '确定要移除该管理员权限吗？',
      confirmColor: '#ef4444',
      success: function(res) {
        if (!res.confirm) return;

        wx.showLoading({ title: '处理中...' });
        app.callJyApi('adminRemoveAdmin', { openid: openid })
          .then(function(res) {
            wx.showToast({ title: res.message || '移除成功', icon: 'success' });
            self.loadAdminList();
            self.loadUsers();
            self.loadStats();
          })
          .catch(function(err) {
            wx.showToast({ title: err.message || '移除失败', icon: 'none' });
          })
          .then(function() { wx.hideLoading(); });
      }
    });
  },

  // ========== 通用 ==========

  onBack: function() {
    wx.switchTab({ url: '/pages/settings/settings' });
  }
});
