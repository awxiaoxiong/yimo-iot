/**
 * aggregate.js - 将云端「扁平通道记录」聚合为「物理设备」结构
 *
 * 云端 users.devices 的真实数据结构：每条记录 = 一个通道（一通道一条 record）
 *   { id, unid, channel(1-based), name, type, group, icon, style, state, enabled, online, platform, deviceId, boxName, ... }
 *
 * 展示层需要的是「物理设备 → 通道列表」结构。aggregateByPhysical 在底层数据
 * 不变的前提下，按 unid / deviceId 聚合，并保留 enabled / type / id / channel / name，
 * 供设备页、规则页复用（与 app.js groupDevicesByPhysical 的区别是：本函数保留 enabled 字段）。
 */

function aggregateByPhysical(flat) {
  var map = {};
  (flat || []).forEach(function (d) {
    if (!d) return;
    var key = d.unid || d.deviceId || d.id;
    if (!map[key]) map[key] = [];
    map[key].push(d);
  });

  return Object.keys(map).map(function (key) {
    var chs = map[key].slice().sort(function (a, b) {
      return (a.channel || 1) - (b.channel || 1);
    });
    var first = chs[0];

    // 设备名称优先级：deviceName > boxName > 非默认通道名 > "电箱 XXX"（与 app.js 一致）
    var name =
      (first.deviceName && first.deviceName.trim()) ||
      (first.boxName && first.boxName.trim()) ||
      ((first.name || '').indexOf('通道') !== 0 ? first.name : '') ||
      ('电箱 ' + key);

    return {
      id: key,
      unid: first.unid || key,
      name: name,
      online: chs.some(function (c) { return c.online !== false; }),
      rssi: (first.rssi !== undefined ? first.rssi : -72),
      imei: first.imei || key,
      iccid: first.iccid || '',
      platform: first.platform || 'juying',
      channels: chs.map(function (c) {
        return {
          id: c.id,
          num: c.channel || 1,
          name: c.name || ('通道 ' + (c.channel || 1)),
          type: c.type || 'switch',
          status: c.state === true,
          enabled: c.enabled !== false,
          _unid: c.unid || key,
          _channel: c.channel || 1
        };
      })
    };
  });
}

module.exports = {
  aggregateByPhysical: aggregateByPhysical
};
