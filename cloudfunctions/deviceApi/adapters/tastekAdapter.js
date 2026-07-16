/**
 * TastekAdapter - 塔石 DTU 平台适配器
 *
 * 封装塔石 4G DTU (TAS-KS-301) 的 Modbus RTU 透传协议调用
 * 上层代码通过 PlatformAdapter 接口调用
 */
const PlatformAdapter = require('./platformAdapter');

class TastekAdapter extends PlatformAdapter {
  constructor(config) {
    super(config);
    this.platformName = 'tastek';
  }

  async login() {
    return { success: true, message: '塔石 DTU 无需登录' };
  }

  async refreshAccessToken() {
    return { success: true, message: '塔石 DTU 无需 token' };
  }

  async getAllDevices() {
    return { success: true, data: [] };
  }

  async getDeviceState(deviceId) {
    return { success: true, data: {} };
  }

  async openDevice(deviceId, ch) {
    return { success: true, message: '塔石设备控制由桥接服务处理' };
  }

  async closeDevice(deviceId, ch) {
    return { success: true, message: '塔石设备控制由桥接服务处理' };
  }

  normalizeDevice(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const deviceId = raw.deviceId || raw.unid || '';
    const channels = [];
    const channelCount = raw.channelCount || 8;
    for (let i = 1; i <= channelCount; i++) {
      channels.push({
        io: 'io_' + i,
        name: ('通道' + i),
        type: 'do',
        value: raw.channels && raw.channels[i] ? 1 : 0,
        unit: ''
      });
    }
    return {
      unid: deviceId,
      deviceId: deviceId,
      name: raw.name || '塔石 DTU',
      type: 'switch',
      platform: 'tastek',
      state: raw.channels && raw.channels[1] ? true : false,
      online: raw.online !== false,
      channels: channels,
      platformMeta: raw,
      channels: raw.channels || {},
      channelCount: channelCount
    };
  }

  normalizeDevices(rawList) {
    if (!Array.isArray(rawList)) return [];
    return rawList.map((raw) => this.normalizeDevice(raw)).filter(Boolean);
  }
}

module.exports = TastekAdapter;