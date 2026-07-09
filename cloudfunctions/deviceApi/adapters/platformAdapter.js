/**
 * PlatformAdapter - 平台适配器基类（接口定义）
 *
 * 所有智能平台（聚英云、涂鸦、米家等）的适配器都需要实现此接口。
 * 上层代码只调用这些方法，不关心具体是哪个平台。
 *
 * 标准化设备模型 DeviceSchema：
 * {
 *   id: string,            // 本地唯一 ID
 *   unid: string,          // 平台设备唯一标识
 *   name: string,          // 显示名称
 *   type: string,          // switch | sensor | dimmer | gateway
 *   platform: string,      // juying | tuya | mihome | ...
 *   state: boolean,        // 开关状态
 *   online: boolean,       // 在线状态
 *   group: string,         // 分组
 *   icon: string,          // 图标
 *   channels: [{           // 标准化通道列表
 *     io: number,
 *     name: string,
 *     type: 'do'|'di'|'ai'|'ao',
 *     value: any,
 *     unit: string
 *   }],
 *   platformMeta: object,  // 平台私有数据（原始响应）
 *   style: { type, color },
 *   lastOnlineTime: string
 * }
 */
class PlatformAdapter {
  constructor(config) {
    this.config = config || {};
    this.platformName = 'base';
    this.accessToken = config.accessToken || '';
    this.refreshToken = config.refreshToken || '';
  }

  /**
   * 登录平台获取 accessToken
   * @returns {Promise<{success, accessToken?, refreshToken?, message?}>}
   */
  async login() {
    throw new Error('PlatformAdapter.login() not implemented');
  }

  /**
   * 刷新 accessToken
   * @returns {Promise<{success, accessToken?, refreshToken?, message?}>}
   */
  async refreshAccessToken() {
    throw new Error('PlatformAdapter.refreshAccessToken() not implemented');
  }

  /**
   * 获取所有设备状态
   * @returns {Promise<{success, data?: DeviceSchema[], message?}>}
   */
  async getAllDevices() {
    throw new Error('PlatformAdapter.getAllDevices() not implemented');
  }

  /**
   * 获取单个设备状态
   * @param {string} unid - 设备唯一标识
   * @returns {Promise<{success, data?: DeviceSchema, message?}>}
   */
  async getDeviceState(unid) {
    throw new Error('PlatformAdapter.getDeviceState() not implemented');
  }

  /**
   * 开启设备
   * @param {string} unid - 设备唯一标识
   * @param {number} io - 通道号
   * @returns {Promise<{success, message?}>}
   */
  async openDevice(unid, io) {
    throw new Error('PlatformAdapter.openDevice() not implemented');
  }

  /**
   * 关闭设备
   * @param {string} unid - 设备唯一标识
   * @param {number} io - 通道号
   * @returns {Promise<{success, message?}>}
   */
  async closeDevice(unid, io) {
    throw new Error('PlatformAdapter.closeDevice() not implemented');
  }

  /**
   * 将平台原始设备数据转换为标准 DeviceSchema
   * @param {*} rawDevice - 平台返回的原始设备数据
   * @returns {DeviceSchema}
   */
  normalizeDevice(rawDevice) {
    throw new Error('PlatformAdapter.normalizeDevice() not implemented');
  }

  /**
   * 带 401 自动刷新 token 重试的请求封装
   * @param {Function} requestFn - 返回 Promise 的请求函数
   * @param {Function} onTokenRefreshed - token 刷新后的回调（保存新 token）
   * @returns {Promise<*>}
   */
  async withTokenRetry(requestFn, onTokenRefreshed) {
    let result = await requestFn(this.accessToken);
    if (result.statusCode === 401) {
      const refreshResult = await this.refreshAccessToken();
      if (refreshResult.success) {
        this.accessToken = refreshResult.accessToken;
        this.refreshToken = refreshResult.refreshToken;
        if (onTokenRefreshed) {
          await onTokenRefreshed(refreshResult.accessToken, refreshResult.refreshToken);
        }
        result = await requestFn(this.accessToken);
      }
    }
    return result;
  }
}

module.exports = PlatformAdapter;
