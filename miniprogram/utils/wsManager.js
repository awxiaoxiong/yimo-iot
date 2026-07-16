/**
 * WebSocket 连接管理器
 *
 * 优先使用 WebSocket 实时推送设备状态，断线时自动回退到轮询。
 * 支持自动重连（指数退避）、心跳保活、消息订阅。
 *
 * 用法：
 *   var wsManager = require('../../utils/wsManager.js');
 *   wsManager.init({
 *     url: 'wss://openapi.iot02.com/ws',
 *     token: '<聚英云 accessToken>',  // 必填：用于连接后发送 register 鉴权消息
 *     onMessage: function(msg) { ... },
 *     onStatusChange: function(status) { ... }, // 'connected' | 'disconnected' | 'reconnecting' | 'fallback_polling'
 *     onFallbackPolling: function() { ... }     // WebSocket 不可用时触发轮询
 *   });
 *   wsManager.connect();
 *   wsManager.disconnect();
 */

var ConnectionState = {
  IDLE: 'idle',
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
  DISCONNECTED: 'disconnected',
  RECONNECTING: 'reconnecting',
  FALLBACK: 'fallback_polling'
};

var wsManager = {
  _url: '',
  _token: '',
  _socket: null,
  _state: ConnectionState.IDLE,
  _reconnectAttempts: 0,
  _maxReconnectAttempts: 5,
  _reconnectTimer: null,
  _heartbeatTimer: null,
  _heartbeatInterval: 30000, // 30秒心跳
  _registered: false,        // 是否已发送过 register 消息
  _callbacks: {
    onMessage: null,
    onStatusChange: null,
    onFallbackPolling: null
  },
  _isManualClose: false,
  _fallbackPollingStarted: false,

  /**
   * 初始化配置
   */
  init(options) {
    this._url = (options && options.url) || '';
    this._token = (options && options.token) || '';
    this._callbacks.onMessage = (options && options.onMessage) || null;
    this._callbacks.onStatusChange = (options && options.onStatusChange) || null;
    this._callbacks.onFallbackPolling = (options && options.onFallbackPolling) || null;
    this._maxReconnectAttempts = (options && options.maxReconnect) || 5;
    return this;
  },

  /**
   * 更新 token（用于 token 刷新后重新注册）
   */
  setToken(token) {
    this._token = token || '';
    this._registered = false; // token 变更后需重新 register
  },

  /**
   * 获取当前连接状态
   */
  getState() {
    return this._state;
  },

  /**
   * 是否已连接
   */
  isConnected() {
    return this._state === ConnectionState.CONNECTED;
  },

  /**
   * 连接 WebSocket
   */
  connect() {
    if (!this._url) {
      console.warn('[WS] 未配置 WebSocket URL，直接回退轮询');
      this._startFallback();
      return;
    }

    if (this._state === ConnectionState.CONNECTING || this._state === ConnectionState.CONNECTED) {
      return;
    }

    this._isManualClose = false;
    this._setState(ConnectionState.CONNECTING);

    try {
      this._socket = wx.connectSocket({
        url: this._url,
        success: function() {
          console.log('[WS] 连接请求已发送');
        },
        fail: function(err) {
          console.warn('[WS] 连接请求失败:', err);
        }
      });

      this._bindEvents();
    } catch (err) {
      console.error('[WS] connectSocket 异常:', err);
      this._handleDisconnect();
    }
  },

  /**
   * 手动断开连接
   */
  disconnect() {
    this._isManualClose = true;
    this._clearTimers();

    if (this._socket) {
      // closeSocket 是异步的，失败通过 fail 回调返回（不会抛同步异常）
      // 连接尚未建立时底层 task 不存在，静默忽略
      wx.closeSocket({
        fail: function() {}
      });
      this._socket = null;
    }

    this._setState(ConnectionState.IDLE);
    console.log('[WS] 已手动断开');
  },

  /**
   * 发送消息
   */
  send(data) {
    if (!this.isConnected() || !this._socket) {
      console.warn('[WS] 未连接，无法发送消息');
      return false;
    }

    try {
      var msg = typeof data === 'string' ? data : JSON.stringify(data);
      wx.sendSocketMessage({ data: msg });
      return true;
    } catch (err) {
      console.error('[WS] 发送消息失败:', err);
      return false;
    }
  },

  /**
   * 注册消息回调
   */
  onMessage(callback) {
    this._callbacks.onMessage = callback;
  },

  /**
   * 注册状态变更回调
   */
  onStatusChange(callback) {
    this._callbacks.onStatusChange = callback;
  },

  // ========== 内部方法 ==========

  _bindEvents() {
    var self = this;

    // 连接打开
    wx.onSocketOpen(function(res) {
      console.log('[WS] 连接已建立');
      self._reconnectAttempts = 0;
      self._setState(ConnectionState.CONNECTED);
      self._stopFallback();

      // 聚英云 WebSocket 协议要求：连接成功后**必须**立即发送 register 消息
      // 否则 server 不知道客户端身份，不会推送任何 DO/DI/AI/AO 状态变化
      // 协议：WebSocket V1.0.3 第 1.4.1 节
      if (self._token) {
        self._registered = self.send({
          token: self._token,
          infotype: 'register',
          info: ''
        });
        if (self._registered) {
          console.log('[WS] register 消息已发送，等待服务端正向响应');
        }
      } else {
        console.warn('[WS] 未配置 token，跳过 register（聚英云将不会推送状态）');
      }

      self._startHeartbeat();
    });

    // 收到消息
    wx.onSocketMessage(function(res) {
      var data = res.data;
      // 尝试解析 JSON
      var parsed = null;
      try {
        parsed = JSON.parse(data);
      } catch (e) {
        parsed = { raw: data };
      }

      // 心跳响应忽略
      if (parsed && (parsed.type === 'pong' || parsed.type === 'heartbeat')) {
        return;
      }

      // 聚英云 register 鉴权响应 / untoken 通知
      if (parsed && (parsed.infotype === 'register' || parsed.infotype === 'untoken')) {
        if (parsed.infotype === 'untoken') {
          console.warn('[WS] 收到 untoken：token 失效或未注册，需要重新登录获取 token');
          return; // untoken 是错误通知，不上报给业务层
        }
        // register ACK：鉴权成功，可能携带初始设备列表（data 字段）
        // 打日志但不吞掉，继续往下走到 onMessage 回调让业务层处理
        console.log('[WS] register 鉴权成功（infotype: register ACK）');
      }

      // 服务端同步协议错误（如 "received error code 1 on sync-0"）
      // 这是聚英云 WS 协议层面的已知问题，不影响功能，静默忽略
      if (parsed && (parsed.type === 'error' || parsed.code || parsed.errorCode ||
          (parsed.raw && /error code.*on sync/i.test(parsed.raw)))) {
        console.warn('[WS] 服务端同步协议消息（已忽略）:', parsed.raw || JSON.stringify(parsed));
        return;
      }

      console.log('[WS] 收到消息:', parsed);
      if (self._callbacks.onMessage) {
        try {
          self._callbacks.onMessage(parsed);
        } catch (e) {
          console.error('[WS] 消息回调异常:', e);
        }
      }
    });

    // 连接关闭
    wx.onSocketClose(function(res) {
      console.log('[WS] 连接已关闭:', res);
      self._clearTimers();
      if (!self._isManualClose) {
        self._handleDisconnect();
      }
    });

    // 连接错误
    wx.onSocketError(function(err) {
      // 聚英云 WS 端点对个人版可能不支持或需 token 鉴权，连接失败属预期降级路径，不刷红字
      console.warn('[WS] 连接错误（将自动重连/回退轮询）:', err);
      self._clearTimers();
      if (!self._isManualClose) {
        self._handleDisconnect();
      }
    });
  },

  /**
   * 处理断线（自动重连 → 回退轮询）
   */
  _handleDisconnect() {
    if (this._reconnectAttempts >= this._maxReconnectAttempts) {
      console.warn('[WS] 已达到最大重连次数（' + this._maxReconnectAttempts + '），回退轮询');
      this._setState(ConnectionState.FALLBACK);
      this._startFallback();
      return;
    }

    this._reconnectAttempts++;
    this._setState(ConnectionState.RECONNECTING);

    // 指数退避：1s, 2s, 4s, 8s, 16s
    var delay = Math.pow(2, this._reconnectAttempts - 1) * 1000;
    console.log('[WS] ' + delay + 'ms 后第 ' + this._reconnectAttempts + ' 次重连...');

    var self = this;
    this._reconnectTimer = setTimeout(function() {
      self.connect();
    }, delay);
  },

  /**
   * 启动心跳
   */
  _startHeartbeat() {
    var self = this;
    this._heartbeatTimer = setInterval(function() {
      if (self.isConnected()) {
        self.send({ type: 'ping', timestamp: Date.now() });
      }
    }, this._heartbeatInterval);
  },

  /**
   * 启动轮询回退
   */
  _startFallback() {
    if (this._fallbackPollingStarted) return;
    this._fallbackPollingStarted = true;
    if (this._callbacks.onFallbackPolling) {
      this._callbacks.onFallbackPolling();
    }
  },

  /**
   * 停止轮询回退（WebSocket 恢复后调用）
   */
  _stopFallback() {
    this._fallbackPollingStarted = false;
  },

  /**
   * 清理定时器
   */
  _clearTimers() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
  },

  /**
   * 更新状态并通知
   */
  _setState(newState) {
    if (this._state === newState) return;
    this._state = newState;
    console.log('[WS] 状态变更:', newState);
    if (this._callbacks.onStatusChange) {
      try {
        this._callbacks.onStatusChange(newState);
      } catch (e) {
        console.error('[WS] 状态回调异常:', e);
      }
    }
  }
};

module.exports = wsManager;
