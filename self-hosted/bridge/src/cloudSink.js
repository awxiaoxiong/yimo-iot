/**
 * 微信云状态回写（可选）
 * 把设备状态 upsert 到云数据库集合 device_states（doc id = deviceId）
 * 需要 WX_ENV / WX_SECRET_ID / WX_SECRET_KEY 三个环境变量
 *
 * 小程序侧：deviceApi 新增 getDeviceStates action 读此集合即可拿到实时状态。
 */
'use strict';

const cloud = require('wx-server-sdk');
const COLLECTION = 'device_states';

function init(cfg) {
  cloud.init({
    env: cfg.env,
    secretId: cfg.secretId,
    secretKey: cfg.secretKey,
  });
}

async function upsertState(deviceId, state) {
  const db = cloud.database();
  const _ = db.command;
  // 用 set 覆盖整个设备状态文档（channels / online / updatedAt）
  await db.collection(COLLECTION).doc(deviceId).set({
    data: {
      deviceId: deviceId,
      channels: state.channels || {},
      online: state.online !== false,
      updatedAt: new Date(),
    },
  });
  return true;
}

module.exports = { init, upsertState, COLLECTION };
