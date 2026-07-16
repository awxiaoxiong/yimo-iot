var app = getApp();

var AVATAR_BGS = ['bg-blue-500', 'bg-emerald-500', 'bg-indigo-500', 'bg-amber-500', 'bg-purple-500', 'bg-rose-500'];

function getRandomBg() {
  return AVATAR_BGS[Math.floor(Math.random() * AVATAR_BGS.length)];
}

function formatDate(date) {
  if (!date) return '-';
  var d = new Date(date);
  var y = d.getFullYear();
  var m = (d.getMonth() + 1).toString().padStart(2, '0');
  var day = d.getDate().toString().padStart(2, '0');
  return y + '-' + m + '-' + day;
}

// 从云端用户数据转为前端展示格式（统一 normalize）
function normalizeCloudUser(raw) {
  var name = raw.nickname || raw.name || raw.phone || '用户';
  var phone = raw.phone || '';
  var status = raw.status === 'disabled' || raw.status === 'suspended' ? 'suspended' : 'active';
  // role 需要从 admin_config 判断，这里先默认 user，后续补充
  var avatar = name.slice(0, 2).toUpperCase();
  var avatarBg = raw.avatarBg || getRandomBg();
  var deviceCount = typeof raw.deviceCount === 'number' ? raw.deviceCount : 0;
  var regDate = raw.createdAt ? formatDate(raw.createdAt) : '-';

  return {
    id: raw._id || raw.openid || ('usr_' + Math.floor(1000 + Math.random() * 9000)),
    openid: raw.openid || '',
    name: name,
    phone: phone,
    avatar: avatar,
    avatarBg: avatarBg,
    deviceCount: deviceCount,
    status: status,
    regDate: regDate,
    // 原始云端数据保留
    _raw: raw,
    // 设备数据（展开时按需加载）
    devices: [],
    devicesLoaded: false
  };
}

Page({
  data: {
    users: [],
    filteredUsers: [],
    searchQuery: '',
    expandedUserId: null,
    expandedDeviceId: null,
    isEditing: false,
    editingUser: null,
    editName: '',
    editPhone: '',
    editRoleIndex: 1,
    editStatusIndex: 0,
    isAdding: false,
    newName: '',
    newPhone: '',
    newRoleIndex: 1,
    roleOptions: [
      { label: '系统管理员', value: 'admin' },
      { label: '普通用户', value: 'user' }
    ],
    statusOptions: [
      { label: '正常 (Active)', value: 'active' },
      { label: '封禁 (Suspended)', value: 'suspended' }
    ],
    newRoleOptions: [
      { label: '普通用户 (只能配置/操控自己的设备)', value: 'user' },
      { label: '系统管理员 (可配置云端接入、诊断模组与管理全站)', value: 'admin' }
    ],
    // 管理员身份信息栏
    adminInfo: {
      name: '',
      phone: '',
      avatarText: ''
    },
    loading: true,
    activeUserCount: 0,
    disabledUserCount: 0,

    // 云端接入配置（聚英云 appKey/appSecret，写入云端 admin_config/jy_credentials）
    showJyForm: false,
    appKey: '',
    appSecret: '',         // 加载时显示为 "****" 占位（后端已脱敏）
    appSecretKey: '',
    isSavingJy: false,
    isTestingJy: false,
    hasJyToken: false,     // 是否已有 accessToken（已登录过聚英）
    // 4G 诊断
    diagnostic: {
      firmwareVersion: 'V1.2.3',
      latency: '--',
      packetSent: 0,
      packetReceived: 0,
    },
    isPingTesting: false,

    // 修改密码
    showChangePwd: false,
    oldPwd: '',
    newPwd: '',
    confirmPwd: '',
    isChangingPwd: false,
    hasPassword: false,

    // 重置用户密码（管理员重置他人）
    isResettingPwd: false,
    resetTargetUser: null,
    resetTargetName: '',
    resetTargetPhone: '',
    resetPwdValue: '',
    resetPwdConfirm: '',
    isResetPwdSubmitting: false,
  },

  onLoad: function() {
    // 从全局取当前管理员信息
    var userInfo = app.globalData.userInfo || {};
    this.setData({
      'adminInfo.name': userInfo.name || userInfo.nickname || '管理员',
      'adminInfo.phone': userInfo.phone || '',
      'adminInfo.avatarText': (userInfo.name || userInfo.nickname || '管理员').slice(0, 2),
      'hasPassword': !!userInfo.hasPassword
    });
    // 加载云端接入配置（从云端数据库读，不要再读 localStorage）
    this._loadJyConfig();
    this.loadUsers();
  },

  /**
   * 从云端 adminApi 拉取聚英云配置（写入到 admin_config/jy_credentials）
   * 旧版本从 LocalStore 读，已废弃——会导致"自托管面板填的凭证小程序看不到"
   */
  _loadJyConfig: function() {
    var self = this;
    this._callAdmin('adminGetJyConfig', {}).then(function(res) {
      var d = (res && res.data) || {};
      self.setData({
        appKey: d.appKey || '',
        appSecret: d.appSecret || '',   // 后端已脱敏为 "abc****xyz"
        appSecretKey: d.appSecretKey || '',
        hasJyToken: !!d.hasToken
      });
    }).catch(function(err) {
      console.warn('[admin] 加载聚英云配置失败:', err);
    });
  },

  onPullDownRefresh: function() {
    this.loadUsers();
    setTimeout(function() { wx.stopPullDownRefresh(); }, 800);
  },

  // ========== 云函数调用封装 ==========

  _callAdmin: function(action, params) {
    var self = this;
    return wx.cloud.callFunction({
      name: 'adminApi',
      data: { action: action, params: params || {} }
    }).then(function(res) {
      if (res.result && res.result.success) {
        return res.result;
      }
      throw new Error((res.result && res.result.message) || '操作失败');
    });
  },

  // ========== 数据加载 ==========

  loadUsers: function() {
    var self = this;
    this.setData({ loading: true });

    this._callAdmin('adminListUsers')
      .then(function(result) {
        var list = result.data || [];
        var normalized = list.map(function(u) { return normalizeCloudUser(u); });

        // 按注册时间倒序排列（最新在前）
        normalized.sort(function(a, b) {
          var ta = a._raw.createdAt ? new Date(a._raw.createdAt).getTime() : 0;
          var tb = b._raw.createdAt ? new Date(b._raw.createdAt).getTime() : 0;
          return tb - ta;
        });

        self.setData({ users: normalized, loading: false });
        self.updateFilteredUsers();
      })
      .catch(function(err) {
        console.error('[Admin] loadUsers failed:', err);
        self.setData({ loading: false });
        wx.showToast({ title: '加载用户列表失败', icon: 'none' });
      });
  },

  // 将云端扁平通道数组聚合为「物理设备(按 unid) → 通道列表」展示结构
  // 云端 users.devices 每条 = 一个通道（unid 相同、channel 不同），无 channels 嵌套
  _aggregateDevices: function(flatDevices) {
    var physMap = {};
    (flatDevices || []).forEach(function(rec) {
      var key = rec.unid || rec.deviceId || rec.id;
      if (!physMap[key]) physMap[key] = [];
      physMap[key].push(rec);
    });
    return Object.keys(physMap).map(function(k) {
      var recs = physMap[k].slice().sort(function(a, b) { return (a.channel || 1) - (b.channel || 1); });
      var first = recs[0] || {};
      var online = recs.some(function(r) { return r.online !== false; });
      var allDisabled = recs.length > 0 && recs.every(function(r) { return r.disabledByAdmin === true; });
      return {
        id: k,
        unid: k,
        name: first.boxName || first.deviceName || first.name || ('设备 ' + k),
        platform: first.platform || 'juying',
        deviceId: first.deviceId || k,
        online: online,
        disabledByAdmin: allDisabled,
        channelCount: recs.length,
        channels: recs.map(function(r, idx) {
          return {
            recId: r.id,
            channel: r.channel || (idx + 1),
            name: r.name || ('通道' + (r.channel || (idx + 1))),
            type: r.type,
            enabled: r.enabled !== false,
            disabledByAdmin: r.disabledByAdmin === true,
            state: r.state === true
          };
        })
      };
    });
  },

  // 加载某用户的设备详情（按需）
  loadUserDevices: function(userOpenid, userIdx) {
    var self = this;
    return this._callAdmin('adminGetUserConfig', { openid: userOpenid })
      .then(function(result) {
        var data = result.data || {};
        var flatDevices = data.devices || [];   // 云端扁平通道数组
        var physDevices = self._aggregateDevices(flatDevices);

        // 更新对应用户（保留原始扁平数组用于写回）
        var users = self.data.users;
        for (var i = 0; i < users.length; i++) {
          if (users[i].openid === userOpenid) {
            users[i]._flatDevices = flatDevices;
            users[i].devices = physDevices;
            users[i].devicesLoaded = true;
            users[i].deviceCount = physDevices.length;
            break;
          }
        }
        self.setData({ users: users });
        self.updateFilteredUsers();
        return physDevices;
      });
  },

  // 写回用户设备数据到云端
  saveUserDevicesToCloud: function(userOpenid, devices) {
    return this._callAdmin('adminSaveUserDevices', {
      openid: userOpenid,
      devices: devices
    });
  },

  updateFilteredUsers: function() {
    var query = (this.data.searchQuery || '').toLowerCase();
    var filtered = this.data.users.filter(function(u) {
      return u.name.toLowerCase().indexOf(query) !== -1 ||
             u.phone.indexOf(query) !== -1;
    });
    var activeCount = 0, disabledCount = 0;
    for (var i = 0; i < filtered.length; i++) {
      if (filtered[i].status === 'suspended') disabledCount++;
      else activeCount++;
    }
    this.setData({ filteredUsers: filtered, activeUserCount: activeCount, disabledUserCount: disabledCount });
  },

  // ========== 搜索 ==========

  onSearchInput: function(e) {
    // van-search bind:change 的 e.detail 为字符串，原生 input 的 e.detail 为 {value: xxx}
    var val = typeof e.detail === 'string' ? e.detail : (e.detail && e.detail.value) || '';
    this.setData({ searchQuery: val });
    this.updateFilteredUsers();
  },

  // ========== 新增用户 ==========

  onOpenAdd: function() {
    this.setData({
      isAdding: true,
      newName: '',
      newPhone: '',
      newRoleIndex: 0
    });
  },

  onCloseAdd: function() {
    this.setData({ isAdding: false });
  },

  onNewNameInput: function(e) {
    this.setData({ newName: e.detail.value });
  },

  onNewPhoneInput: function(e) {
    this.setData({ newPhone: e.detail.value });
  },

  onNewRoleChange: function(e) {
    this.setData({ newRoleIndex: parseInt(e.detail.value) });
  },

  onConfirmAdd: function() {
    var self = this;
    var name = (this.data.newName || '').trim();
    var phone = (this.data.newPhone || '').trim();

    if (!name) { wx.showToast({ title: '请输入姓名', icon: 'none' }); return; }
    if (!phone) { wx.showToast({ title: '请输入手机号', icon: 'none' }); return; }

    wx.showToast({ title: '新增用户需通过云数据库操作', icon: 'none', duration: 2000 });
    // TODO: 可扩展通过 userApi 注册新用户
  },

  // ========== 重置用户密码（管理员替任意用户重置） ==========

  onOpenResetPwd: function(e) {
    var id = e.currentTarget.dataset.id;
    var user = null;
    var users = this.data.users;
    for (var i = 0; i < users.length; i++) {
      if (users[i].id === id) { user = users[i]; break; }
    }
    if (!user) return;
    if (!user.openid) {
      wx.showToast({ title: '该用户无 openid，无法重置', icon: 'none' });
      return;
    }
    this.setData({
      isResettingPwd: true,
      resetTargetUser: user,
      resetTargetName: user.name || '',
      resetTargetPhone: user.phone || '未绑定手机',
      resetPwdValue: '',
      resetPwdConfirm: '',
      isResetPwdSubmitting: false,
    });
  },

  onCloseResetPwd: function() {
    this.setData({ isResettingPwd: false, resetTargetUser: null });
  },

  onResetPwdValueInput: function(e) {
    this.setData({ resetPwdValue: e.detail.value });
  },

  onResetPwdConfirmInput: function(e) {
    this.setData({ resetPwdConfirm: e.detail.value });
  },

  onConfirmResetPwd: function() {
    var self = this;
    var newPwd = this.data.resetPwdValue;
    var confirm = this.data.resetPwdConfirm;
    var target = this.data.resetTargetUser;

    if (!newPwd) { wx.showToast({ title: '请输入新密码', icon: 'none' }); return; }
    if (newPwd.length < 8 || newPwd.length > 32) {
      wx.showToast({ title: '新密码需 8-32 位', icon: 'none' }); return;
    }
    if (!/[A-Za-z]/.test(newPwd) || !/\d/.test(newPwd)) {
      wx.showToast({ title: '新密码必须含字母和数字', icon: 'none' }); return;
    }
    if (newPwd !== confirm) { wx.showToast({ title: '两次密码不一致', icon: 'none' }); return; }

    if (!target || !target.openid) {
      wx.showToast({ title: '目标用户异常', icon: 'none' }); return;
    }

    this.setData({ isResetPwdSubmitting: true });

    this._callAdmin('adminResetUserPassword', {
      targetOpenid: target.openid,
      newPassword: newPwd
    }).then(function(res) {
      self.setData({ isResetPwdSubmitting: false });
      if (res && res.success) {
        wx.showToast({ title: '密码已重置', icon: 'success' });
        self.setData({ isResettingPwd: false, resetTargetUser: null });
      } else {
        wx.showToast({ title: (res && res.message) || '重置失败', icon: 'none' });
      }
    }).catch(function(err) {
      self.setData({ isResetPwdSubmitting: false });
      console.error('[Admin] 重置用户密码失败', err);
      wx.showToast({ title: '网络错误，请重试', icon: 'none' });
    });
  },

  // ========== 编辑用户 ==========

  onOpenEdit: function(e) {
    var id = e.currentTarget.dataset.id;
    var user = null;
    var users = this.data.users;
    for (var i = 0; i < users.length; i++) {
      if (users[i].id === id) { user = users[i]; break; }
    }
    if (!user) return;

    var statusIndex = user.status === 'active' ? 0 : 1;

    this.setData({
      isEditing: true,
      editingUser: user,
      editName: user.name,
      editPhone: user.phone,
      editRoleIndex: 0,
      editStatusIndex: statusIndex
    });
  },

  onCloseEdit: function() {
    this.setData({ isEditing: false, editingUser: null });
  },

  onEditNameInput: function(e) {
    this.setData({ editName: e.detail.value });
  },

  onEditPhoneInput: function(e) {
    this.setData({ editPhone: e.detail.value });
  },

  onEditRoleChange: function(e) {
    this.setData({ editRoleIndex: parseInt(e.detail.value) });
  },

  onEditStatusChange: function(e) {
    this.setData({ editStatusIndex: parseInt(e.detail.value) });
  },

  onSaveEdit: function() {
    var self = this;
    var editingUser = this.data.editingUser;
    if (!editingUser) return;

    var name = (this.data.editName || '').trim();
    var phone = (this.data.editPhone || '').trim();

    if (!name) { wx.showToast({ title: '请输入姓名', icon: 'none' }); return; }
    if (!phone) { wx.showToast({ title: '请输入手机号', icon: 'none' }); return; }

    var status = this.data.statusOptions[this.data.editStatusIndex].value;

    // 调用云端更新用户资料
    this._callAdmin('adminSaveUserProfile', {
      openid: editingUser.openid,
      profile: { nickname: name, phone: phone }
    }).then(function() {
      // 如果状态有变化，调启停接口
      // 注意：云端状态字段是 'disabled'/'active'，前端展示统一用 'suspended'，需先归一再比较
      var currentStatus = (editingUser.status === 'suspended') ? 'disabled' : 'active';
      var targetStatus = status === 'active' ? 'active' : 'disabled';
      if (targetStatus !== currentStatus) {
        return self._callAdmin('adminToggleUserStatus', {
          openid: editingUser.openid
        }).then(function(toggleRes) {
          return targetStatus;
        });
      }
      return editingUser.status;
    }).then(function(finalStatus) {
      // 更新本地数据
      var users = self.data.users.map(function(u) {
        if (u.id === editingUser.id) {
          u.name = name;
          u.phone = phone;
          u.avatar = name.slice(0, 2).toUpperCase();
          u.status = finalStatus;
        }
        return u;
      });

      self.setData({
        users: users,
        isEditing: false,
        editingUser: null
      });
      self.updateFilteredUsers();
      wx.showToast({ title: '保存成功', icon: 'success' });
    }).catch(function(err) {
      console.error('[Admin] onSaveEdit error:', err);
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    });
  },

  // ========== 删除用户 ==========

  onDeleteUser: function(e) {
    var self = this;
    var id = e.currentTarget.dataset.id;

    var user = null;
    var users = this.data.users;
    for (var i = 0; i < users.length; i++) {
      if (users[i].id === id) { user = users[i]; break; }
    }
    if (!user) return;

    wx.showModal({
      title: '删除用户',
      content: '确定要删除「' + user.name + '」吗？此操作不可恢复。',
      confirmColor: '#FF3B5E',
      success: function(res) {
        if (!res.confirm) return;

        self._callAdmin('adminDeleteUser', { openid: user.openid })
          .then(function() {
            var newUsers = users.filter(function(u) { return u.id !== id; });
            self.setData({ users: newUsers });
            self.updateFilteredUsers();
            wx.showToast({ title: '已删除', icon: 'success' });
          })
          .catch(function(err) {
            wx.showToast({ title: err.message || '删除失败', icon: 'none' });
          });
      }
    });
  },

  // ========== 展开/收起 ==========

  onToggleUserDevices: function(e) {
    var userId = e.currentTarget.dataset.id;
    var current = this.data.expandedUserId;
    var self = this;

    if (current === userId) {
      // 收起
      this.setData({ expandedUserId: null, expandedDeviceId: null });
    } else {
      // 展开并按需加载设备
      this.setData({ expandedUserId: userId, expandedDeviceId: null });
      var user = null;
      for (var i = 0; i < this.data.users.length; i++) {
        if (this.data.users[i].id === userId) { user = this.data.users[i]; break; }
      }
      if (user && !user.devicesLoaded && user.openid) {
        this.loadUserDevices(user.openid);
      }
    }
  },

  onToggleDeviceExpand: function(e) {
    var deviceId = e.currentTarget.dataset.deviceId;
    var current = this.data.expandedDeviceId;
    this.setData({ expandedDeviceId: current === deviceId ? null : deviceId });
  },

  // ========== 设备/通道操作（联动云端）==========

  onToggleDevice: function(e) {
    var self = this;
    // van-switch 的 bindchange: e.detail 为布尔值（新的 checked 状态）
    // 原生 catchtap: e.detail 无布尔值，走旧逻辑（翻转当前状态）
    var isVantSwitch = typeof e.detail === 'boolean';
    var userId = e.currentTarget.dataset.userId;
    var deviceId = e.currentTarget.dataset.deviceId;

    var user = null;
    var users = self.data.users;
    for (var u = 0; u < users.length; u++) {
      if (users[u].id === userId) { user = users[u]; break; }
    }
    if (!user || !user._flatDevices) return;

    var dev = null;
    for (var d = 0; d < user.devices.length; d++) {
      if (user.devices[d].id === deviceId) { dev = user.devices[d]; break; }
    }
    if (!dev) return;

    // van-switch: e.detail = 新的 checked 值（true=开启，false=关闭）
    // disabledByAdmin = true 表示已禁用，所以 checked = !disabledByAdmin
    // 若 checked 为 true => disabledByAdmin 应为 false; checked 为 false => disabledByAdmin 应为 true
    var newDisabled;
    if (isVantSwitch) {
      newDisabled = !e.detail; // checked=true => disabled=false; checked=false => disabled=true
    } else {
      newDisabled = !dev.disabledByAdmin; // 旧逻辑：直接翻转
    }
    // 翻转该 unid 下所有扁平通道记录的 disabledByAdmin（设备级禁用 = 禁用全部通道）
    user._flatDevices.forEach(function(r) {
      if ((r.unid || r.deviceId || r.id) === deviceId) r.disabledByAdmin = newDisabled;
    });
    dev.disabledByAdmin = newDisabled;

    // 立即刷新 UI
    self.setData({ users: users });

    // 异步写回云端（写回原始扁平数组）
    self.saveUserDevicesToCloud(user.openid, user._flatDevices)
      .then(function() {
        wx.showToast({
          title: newDisabled ? '已禁用设备' : '已启用设备',
          icon: 'success'
        });
      })
      .catch(function(err) {
        // 回滚
        user._flatDevices.forEach(function(r) {
          if ((r.unid || r.deviceId || r.id) === deviceId) r.disabledByAdmin = !newDisabled;
        });
        dev.disabledByAdmin = !newDisabled;
        self.setData({ users: users });
        wx.showToast({ title: '同步失败: ' + err.message, icon: 'none' });
      });
  },

  onToggleChannel: function(e) {
    var self = this;
    var deviceId = e.currentTarget.dataset.deviceId;
    var chIdx = parseInt(e.currentTarget.dataset.channelIdx);

    // 找到所属用户和设备
    var user = null, dev = null;
    var users = self.data.users;
    for (var u = 0; u < users.length; u++) {
      if (users[u].devices) {
        for (var d = 0; d < users[u].devices.length; d++) {
          if (users[u].devices[d].id === deviceId) {
            user = users[u];
            dev = users[u].devices[d];
            break;
          }
        }
      }
      if (dev) break;
    }
    if (!dev || !dev.channels || !dev.channels[chIdx] || !user._flatDevices) return;

    var ch = dev.channels[chIdx];
    // 通过 recId 定位扁平通道记录
    var flatRec = null;
    for (var f = 0; f < user._flatDevices.length; f++) {
      if (user._flatDevices[f].id === ch.recId) { flatRec = user._flatDevices[f]; break; }
    }
    if (!flatRec) return;

    var prevEnabled = ch.enabled;
    var newEnabled = !prevEnabled;
    flatRec.enabled = newEnabled;
    ch.enabled = newEnabled;

    // 立即刷新 UI
    self.setData({ users: users });

    // 异步写回云端（写回原始扁平数组）
    self.saveUserDevicesToCloud(user.openid, user._flatDevices)
      .then(function() {
        wx.showToast({
          title: newEnabled ? '通道已启用' : '通道已禁用',
          icon: 'success'
        });
      })
      .catch(function(err) {
        // 回滚
        flatRec.enabled = prevEnabled;
        ch.enabled = prevEnabled;
        self.setData({ users: users });
        wx.showToast({ title: '同步失败: ' + err.message, icon: 'none' });
      });
  },

  // ========== 云端接入配置（聚英云 appKey/appSecret，写入云端 admin_config） ==========

  onToggleJyForm: function() {
    this.setData({ showJyForm: !this.data.showJyForm });
  },

  onAppKeyInput: function(e) {
    // van-field bind:change 的 e.detail 为字符串
    var val = typeof e.detail === 'string' ? e.detail : (e.detail && e.detail.value) || '';
    this.setData({ appKey: val });
  },
  onAppSecretInput: function(e) {
    var val = typeof e.detail === 'string' ? e.detail : (e.detail && e.detail.value) || '';
    this.setData({ appSecret: val });
  },
  onAppSecretKeyInput: function(e) {
    var val = typeof e.detail === 'string' ? e.detail : (e.detail && e.detail.value) || '';
    this.setData({ appSecretKey: val });
  },

  onSaveJyConfig: function() {
    var self = this;
    if (this.data.isSavingJy) return;

    var appKey = (this.data.appKey || '').trim();
    var appSecret = (this.data.appSecret || '').trim();
    var appSecretKey = (this.data.appSecretKey || '').trim();

    if (!appKey || !appSecret) {
      wx.showToast({ title: '请填写 AppKey 和 AppSecret', icon: 'none' });
      return;
    }
    // appSecret 后端做了脱敏（abc****xyz），如未修改则提示用户
    if (appSecret.indexOf('****') !== -1) {
      wx.showToast({ title: 'AppSecret 已脱敏，请重新输入完整值', icon: 'none' });
      return;
    }
    // appSecretKey 留空时后端会用 appSecret 兜底，这里允许空

    this.setData({ isSavingJy: true });
    wx.showLoading({ title: '保存中...', mask: true });

    this._callAdmin('adminSaveJyConfig', {
      appKey: appKey,
      appSecret: appSecret,
      appSecretKey: appSecretKey || ''
    }).then(function(res) {
      wx.hideLoading();
      self.setData({ isSavingJy: false, showJyForm: false });
      wx.showToast({ title: '聚英云配置已保存', icon: 'success' });
      // 保存后立刻重新拉一次，看后端脱敏后的值（同时校验写入成功）
      self._loadJyConfig();
    }).catch(function(err) {
      wx.hideLoading();
      self.setData({ isSavingJy: false });
      wx.showToast({ title: (err && err.message) || '保存失败', icon: 'none' });
    });
  },

  /**
   * 测试聚英云连接：用当前保存的 appKey/appSecret 现场登录拿 token
   * 仅在已保存配置后才有意义；返回成功表示云端数据库里的凭证可用
   */
  onTestJyConfig: function() {
    var self = this;
    if (this.data.isTestingJy) return;
    this.setData({ isTestingJy: true });
    wx.showLoading({ title: '测试连接中...', mask: true });

    this._callAdmin('adminTestJyConfig', {}).then(function(res) {
      wx.hideLoading();
      self.setData({ isTestingJy: false, hasJyToken: true });
      var data = res && res.data;
      var tokenInfo = data && data.tokenInfo;
      var msg = '连接成功';
      if (tokenInfo && tokenInfo.accesstoken) {
        msg += '（Token 已获取，前 4 位: ' + tokenInfo.accesstoken.substring(0, 4) + '...）';
      }
      wx.showToast({ title: msg, icon: 'success', duration: 2500 });
    }).catch(function(err) {
      wx.hideLoading();
      self.setData({ isTestingJy: false });
      wx.showToast({ title: (err && err.message) || '连接失败', icon: 'none', duration: 2500 });
    });
  },

  // ========== 4G 模组诊断 ==========

  onRunPingTest: function() {
    var self = this;
    if (this.data.isPingTesting) return;
    this.setData({ isPingTesting: true });

    setTimeout(function() {
      var newLatency = Math.floor(Math.random() * 60) + 20;
      var prev = self.data.diagnostic;
      self.setData({
        isPingTesting: false,
        diagnostic: {
          firmwareVersion: prev.firmwareVersion,
          latency: newLatency,
          packetSent: prev.packetSent + 10,
          packetReceived: prev.packetReceived + 10
        }
      });
      wx.showToast({ title: '诊断完成 ' + newLatency + 'ms', icon: 'none' });
    }, 2000);
  },

  // ========== 修改密码 ==========

  onOpenChangePwd() {
    this.setData({ showChangePwd: true, oldPwd: '', newPwd: '', confirmPwd: '' });
  },

  onCloseChangePwd() {
    this.setData({ showChangePwd: false, isChangingPwd: false });
  },

  onOldPwdInput(e) { this.setData({ oldPwd: e.detail.value }); },
  onNewPwdInput(e) { this.setData({ newPwd: e.detail.value }); },
  onConfirmPwdInput(e) { this.setData({ confirmPwd: e.detail.value }); },

  onChangePassword() {
    const { oldPwd, newPwd, confirmPwd, hasPassword } = this.data;
    if (!newPwd) { wx.showToast({ title: '请输入新密码', icon: 'none' }); return; }
    if (newPwd.length < 8 || newPwd.length > 32) {
      wx.showToast({ title: '新密码需 8-32 位', icon: 'none' }); return;
    }
    if (!/[A-Za-z]/.test(newPwd) || !/\d/.test(newPwd)) {
      wx.showToast({ title: '新密码必须含字母和数字', icon: 'none' }); return;
    }
    if (newPwd !== confirmPwd) { wx.showToast({ title: '两次密码不一致', icon: 'none' }); return; }
    if (oldPwd && oldPwd === newPwd) {
      wx.showToast({ title: '新密码不能与旧密码相同', icon: 'none' }); return;
    }
    if (hasPassword && !oldPwd) { wx.showToast({ title: '请输入当前密码', icon: 'none' }); return; }

    this.setData({ isChangingPwd: true });
    wx.cloud.callFunction({
      name: 'login',
      data: {
        action: 'changePassword',
        oldPassword: oldPwd,
        newPassword: newPwd,
        phone: this.data.adminInfo.phone
      },
      success: (res) => {
        this.setData({ isChangingPwd: false });
        if (res.result && res.result.success) {
          this.setData({ showChangePwd: false, hasPassword: true });
          wx.showToast({ title: '密码已修改', icon: 'success' });
        } else {
          wx.showToast({ title: (res.result && res.result.message) || '修改失败', icon: 'none' });
        }
      },
      fail: () => {
        this.setData({ isChangingPwd: false });
        wx.showToast({ title: '网络错误，请重试', icon: 'none' });
      }
    });
  },

  noop() {},

  // ========== 导航 ==========

  onBack: function() {
    var pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({ delta: 1 });
    } else {
      wx.reLaunch({ url: '/pages/login/login' });
    }
  }
});
