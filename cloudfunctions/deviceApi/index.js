/**
 * deviceApi - 设备控制云函数
 *
 * 通过 PlatformAdapter 适配器层对接各智能平台（当前仅聚英云，后续可扩展涂鸦/米家）。
 * 所有聚英云 URL 只存在于 JuyingAdapter 内部，本文件不直接调用聚英云 API。
 *
 * Action 列表：
 *   - getAllEquipState: 获取所有设备状态
 *   - getEquipState:    获取单个设备状态
 *   - equipOpen:        开启设备
 *   - equipClose:       关闭设备
 *   - refreshToken:     刷新平台 token
 */
const cloud = require('wx-server-sdk');
const JuyingAdapter = require('./adapters/juyingAdapter');
const bridgeClient = require('./bridgeClient'); // 自建桥接（方案三 MQTT）

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const ADMIN_CONFIG_COLLECTION = 'admin_config';
const ADMIN_CONFIG_DOC_ID = 'jy_credentials';
const USERS_COLLECTION = 'users';

const DEFAULT_BRIDGE_TOKEN = 'yimo_bridge_2026_t0k3n_s3cur3';

// 受信任内部服务密钥（与 ruleEngine 中定义保持一致）。规则引擎作为服务端调用 deviceApi
// 时携带此密钥 + 显式 openid，用于放行定时自动执行，外部无法伪造。
const INTERNAL_SVC_SECRET = 'YIMO_RULEENGINE_SVC_7f3a9c2e';

// ========== 用户设备归属校验 ==========

/**
 * 校验某 UNID 是否属于指定用户
 * @param {string} openid - 调用者 openid
 * @param {string} unid - 设备 UNID
 * @returns {Promise<{allowed: boolean, message?: string}>}
 */
async function verifyDeviceOwnership(openid, unid) {
  if (!openid) {
    return { allowed: false, message: '未登录' };
  }
  if (!unid) {
    return { allowed: false, message: '缺少设备 UNID' };
  }
  try {
    var res = await db.collection(USERS_COLLECTION)
      .where({ openid: openid })
      .field({ devices: true })
      .get();
    if (!res.data || res.data.length === 0) {
      return { allowed: false, message: '用户不存在' };
    }
    var userDevices = res.data[0].devices || [];
    var owned = userDevices.some(function(d) {
      return d.unid === unid && d.enabled !== false;
    });
    if (!owned) {
      console.warn('[deviceApi] 越权操作拒绝: openid=' + openid + ' unid=' + unid);
      return { allowed: false, message: '无权操作此设备' };
    }
    return { allowed: true };
  } catch (err) {
    console.error('[deviceApi] 设备归属校验失败:', err);
    return { allowed: false, message: '设备校验失败' };
  }
}

/**
 * 获取用户已绑定的 UNID 列表（用于过滤 getAllEquipState 结果）
 * @param {string} openid
 * @returns {Promise<string[]>}
 */
async function getUserOwnedUnids(openid) {
  if (!openid) return [];
  try {
    var res = await db.collection(USERS_COLLECTION)
      .where({ openid: openid })
      .field({ devices: true })
      .get();
    if (!res.data || res.data.length === 0) return [];
    return (res.data[0].devices || [])
      .filter(function(d) { return d.enabled !== false; })
      .map(function(d) { return d.unid; });
  } catch (err) {
    console.error('[deviceApi] 获取用户设备列表失败:', err);
    return [];
  }
}

/**
 * 取当前用户完整的设备记录数组（含 platform / deviceId 字段）
 */
async function getUserDeviceRecords(openid) {
  if (!openid) return [];
  try {
    var res = await db.collection(USERS_COLLECTION).where({ openid: openid }).field({ devices: true }).get();
    if (!res.data || res.data.length === 0) return [];
    return res.data[0].devices || [];
  } catch (err) {
    console.error('[deviceApi] 获取用户设备记录失败:', err);
    return [];
  }
}

/**
 * 取某个 UNID 对应的设备记录（用于判断 platform / deviceId）
 */
async function getDeviceRecord(openid, unid) {
  if (!openid || !unid) return null;
  var list = await getUserDeviceRecords(openid);
  for (var i = 0; i < list.length; i++) {
    if (list[i].unid === unid) return list[i];
  }
  return null;
}

/**
 * 从云数据库 device_states 批量读取设备状态（由桥接服务回写）
 */
async function readDeviceStates(deviceIds) {
  if (!deviceIds || deviceIds.length === 0) return {};
  try {
    var res = await db.collection('device_states').where({ deviceId: db.command.in(deviceIds) }).get();
    var map = {};
    (res.data || []).forEach(function (d) { map[d.deviceId] = d; });
    return map;
  } catch (err) {
    console.error('[deviceApi] 读取设备状态失败:', err);
    return {};
  }
}

// ========== 数据库辅助 ==========

async function getAdminJyConfig() {
  try {
    var config = await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).get();
    if (!config.data || !config.data.appKey) return null;
    return {
      appKey: config.data.appKey,
      appSecret: config.data.appSecret,
      appSecretKey: config.data.appSecretKey,
      accessToken: config.data.accessToken || '',
      refreshToken: config.data.refreshToken || ''
    };
  } catch (err) {
    console.error('[deviceApi] 获取管理员配置失败:', err);
    return null;
  }
}

async function saveAdminTokens(accessToken, refreshToken) {
  try {
    await db.collection(ADMIN_CONFIG_COLLECTION).doc(ADMIN_CONFIG_DOC_ID).update({
      data: {
        accessToken: accessToken,
        refreshToken: refreshToken,
        updatedAt: new Date()
      }
    });
    return true;
  } catch (err) {
    console.error('[deviceApi] 保存 Token 失败:', err);
    return false;
  }
}

/**
 * 获取已初始化的适配器实例（聚英云）
 * 如果没有 accessToken，自动登录获取
 */
async function getAdapter() {
  var jyConfig = await getAdminJyConfig();
  if (!jyConfig) {
    return {
      error: {
        success: false,
        message: '管理员未配置聚英云平台，请联系管理员',
        code: 'JY_NOT_CONFIGURED'
      }
    };
  }

  var adapter = new JuyingAdapter(jyConfig);

  // 没有 accessToken，自动登录
  if (!adapter.accessToken) {
    var loginResult = await adapter.login();
    if (loginResult.success) {
      await saveAdminTokens(loginResult.accessToken, loginResult.refreshToken);
    } else {
      return {
        error: {
          success: false,
          message: '聚英云平台授权失败',
          code: 'JY_AUTH_FAILED'
        }
      };
    }
  }

  return { adapter: adapter, config: jyConfig };
}

// 从 device_states 缓存构建聚英设备状态对象（与 REST 成功路径同构，供轮询缓存优先读取）
function buildJuyingStateFromCache(unid, cached) {
  if (!cached) return null;
  var isOnline = !!(cached.online && cached.updatedAt);
  if (isOnline) {
    try {
      var ageMs = Date.now() - new Date(cached.updatedAt).getTime();
      isOnline = (ageMs < 5 * 60 * 1000); // 5 分钟内视为在线
    } catch (e) { isOnline = false; }
  }
  var chMap = cached.channels || {};
  var doList = [], aiList = [], diList = [], aoList = [];
  Object.keys(chMap).forEach(function (key) {
    var parts = key.split('_');
    if (parts.length !== 2) return;
    var type = parts[0]; // do/ai/di/ao
    var io = parseInt(parts[1], 10);
    if (isNaN(io)) return;
    var entry = { io: io, value: chMap[key], name: (type.toUpperCase() + '-' + io) };
    if (type === 'do') doList.push(entry);
    else if (type === 'ai') aiList.push(entry);
    else if (type === 'di') diList.push(entry);
    else if (type === 'ao') aoList.push(entry);
  });
  doList.sort(function (a, b) { return a.io - b.io; });
  aiList.sort(function (a, b) { return a.io - b.io; });
  return {
    unid: unid,
    platform: 'juying',
    online: isOnline,
    channels: chMap,
    do: doList,
    ai: aiList,
    di: diList,
    ao: aoList
  };
}

// ========== Action 处理 ==========

// 获取所有设备状态（只返回当前用户拥有的设备，按 platform 分流）
// params.platforms: 可选数组 ['ebyte','juying']；不传=全拉，传了=只拉指定平台
//   用于"WS 已连上 juying 时，前端轮询只拉 ebyte 避免冗余 REST"
async function actionGetAllEquipState(openid, params) {
  var ownedUnids = await getUserOwnedUnids(openid);
  if (ownedUnids.length === 0) {
    return { success: true, data: [], message: '无已绑定设备' };
  }

  var records = await getUserDeviceRecords(openid);
  var wantEbyte = !params || !params.platforms || params.platforms.indexOf('ebyte') !== -1;
    var wantJuying = !params || !params.platforms || params.platforms.indexOf('juying') !== -1;
    var wantTastek = !params || !params.platforms || params.platforms.indexOf('tastek') !== -1;
    var ebyteRecs = wantEbyte ? records.filter(function (r) { return r.platform === 'ebyte'; }) : [];
    var tastekRecs = wantTastek ? records.filter(function (r) { return r.platform === 'tastek'; }) : [];
    var juyingUnids = (wantJuying
      ? records.filter(function (r) { return r.platform !== 'ebyte' && r.platform !== 'tastek'; })
      : []
    ).map(function (r) { return r.unid; });

  var result = [];

  // ---- 自建 MQTT 设备（方案三）：状态来自云数据库 device_states ----
  if (ebyteRecs.length > 0) {
    var ids = ebyteRecs.map(function (r) { return r.deviceId || r.unid; });
    var states = await readDeviceStates(ids);
    ebyteRecs.forEach(function (r) {
      var id = r.deviceId || r.unid;
      var st = states[id] || { online: false, channels: {} };
      result.push({ unid: r.unid, platform: 'ebyte', online: st.online, channels: st.channels });
    });
  }

  // ---- 塔石 DTU 设备（Modbus RTU）：状态来自云数据库 device_states ----
  if (tastekRecs.length > 0) {
    var tastekIds = tastekRecs.map(function (r) { return r.deviceId || r.unid; });
    var tastekStates = await readDeviceStates(tastekIds);
    tastekRecs.forEach(function (r) {
      var id = r.deviceId || r.unid;
      var st = tastekStates[id] || { online: false, channels: {} };
      result.push({ unid: r.unid, platform: 'tastek', online: st.online, channels: st.channels });
    });
  }

  // ---- 聚英云设备：TTL 智能缓存策略 ----
  //
  // 策略（解决两个矛盾需求）：
  //   ① 定时触发后需立即看到正确状态 → 控制写回的缓存在短时间内权威
  //   ② 长期运行必须反映真实设备状态 → 不能永远读缓存（会陈旧）
  //   ③ 聚英 openapi 个人版 REST 慢/偶失败 → 不能每次都打
  //
  // 方案：
  //   - 有缓存且 _controlledAt 在 CACHE_TTL(90) 秒内 → 直接用缓存（覆盖 REST 延迟）
  //   - 缓存过期 / 无缓存 → 走 REST；REST 成功则刷新缓存并返回 REST 数据
  //   - REST 失败 → 回退缓存（不管多旧，有总比没有好）
  //
  var CACHE_TTL = 90; // 秒：控制后缓存权威窗口
  if (juyingUnids.length > 0) {
    // 第一轮：读全部设备的缓存状态 + 判断新鲜度
    var jyCacheStates = await readDeviceStates(juyingUnids);
    var freshUnids = [];   // 缓存新鲜的 unid（90s 内被控制过）
    var staleUnids = [];   // 缓存陈旧或缺失的 unid
    console.log('[deviceApi] TTL检查: unids=' + JSON.stringify(juyingUnids));
    juyingUnids.forEach(function (unid) {
      var cached = jyCacheStates[unid];
      if (!cached) { staleUnids.push(unid); return; }
      // 检查 _controlledAt 新鲜度
      var isFresh = false;
      if (cached._controlledAt && cached.updatedAt) {
        try {
          var ctrlAgeMs = Date.now() - new Date(cached._controlledAt).getTime();
          isFresh = (ctrlAgeMs < CACHE_TTL * 1000);
        } catch (e) { isFresh = false; }
      }
      if (isFresh) {
        freshUnids.push(unid);
        var st = buildJuyingStateFromCache(unid, cached);
        if (st) { st._source = 'cache_fresh'; result.push(st); }
      } else {
        staleUnids.push(unid);
      }
    });
    console.log('[deviceApi] TTL结果: fresh=' + JSON.stringify(freshUnids) + ' stale=' + JSON.stringify(staleUnids));

    // 第二轮：对陈旧/缺失缓存的设备走 REST 补全（REST 是真实状态源）
    if (staleUnids.length > 0) {
      try {
        var ad = await getAdapter();
        if (!ad.error) {
          var jr = await ad.adapter.getAllDevices();
          if (jr.statusCode === 401 || (!jr.success && jr.statusCode === 401)) {
            var loginResult = await ad.adapter.login();
            if (loginResult.success) {
              await saveAdminTokens(loginResult.accessToken, loginResult.refreshToken);
              jr = await ad.adapter.getAllDevices();
            }
          }
          if (jr.success && Array.isArray(jr.data)) {
            var normalized = ad.adapter.normalizeDevices(jr.data);
            var owned = normalized.filter(function (d) { return staleUnids.indexOf(d.unid) !== -1; });
            // 🔍 诊断：打印 REST 返回的实际数据
            owned.forEach(function (d) {
              console.log('[deviceApi] REST返回 unid=' + d.unid + ' do=' + JSON.stringify(d.do));
            });
            owned.forEach(function (d) {
              // REST 成功：用 REST 数据作为返回值（真实状态源），同时回写刷新缓存
              d._source = 'rest';
              result.push(d);
              try {
                var chMap = {};
                (d.do || []).forEach(function (c) { chMap['do_' + c.io] = !!c.value; });
                (d.ai || []).forEach(function (c) { chMap['ai_' + c.io] = c.value; });
                (d.di || []).forEach(function (c) { chMap['di_' + c.io] = !!c.value; });
                (d.ao || []).forEach(function (c) { chMap['ao_' + c.io] = c.value; });
                // 回写时清除 _controlledAt（这是 REST 数据，不是刚控制的快照）
                db.collection('device_states').doc(d.unid).set({
                  data: { deviceId: d.unid, channels: chMap, online: true, platform: 'juying', updatedAt: new Date() }
                  // 不设 _controlledAt → 下次轮询仍走 REST，保持数据新鲜
                }).catch(function () {});
              } catch (e) { console.error('[deviceApi] 聚英 REST 状态回写失败:', e.message); }
            });
          } else {
            // REST 失败：对 staleUnids 回退读取旧缓存（不管多旧，有总比没有好）
            console.log('[deviceApi] 聚英 REST 拉取失败(code=' + (jr.code || '?') + ')，回退陈旧缓存');
            staleUnids.forEach(function (unid) {
              var cached = jyCacheStates[unid];
              var st = buildJuyingStateFromCache(unid, cached);
              if (st) { st._source = 'cache_stale_fallback'; result.push(st); }
            });
          }
        } else {
          // 适配器不可用：回退缓存
          console.log('[deviceApi] 聚英适配器不可用，回退陈旧缓存');
          staleUnids.forEach(function (unid) {
            var cached = jyCacheStates[unid];
            var st = buildJuyingStateFromCache(unid, cached);
            if (st) { st._source = 'cache_adapter_fail'; result.push(st); }
          });
        }
      } catch (e) {
        console.error('[deviceApi] 聚英 REST 补全异常:', e.message);
        // 异常时回退所有陈旧缓存
        staleUnids.forEach(function (unid) {
          var cached = jyCacheStates[unid];
          var st = buildJuyingStateFromCache(unid, cached);
          if (st) { st._source = 'cache_exception_fallback'; result.push(st); }
        });
      }
    }
  }

  // 🔍 最终诊断：打印聚英设备的返回数据
  result.filter(function (r) { return r.platform === 'juying'; }).forEach(function (d) {
    console.log('[deviceApi] 最终返回 unid=' + d.unid + ' do=' + JSON.stringify(d.do) + ' source=' + (d._source || 'unknown'));
  });

  return { success: true, data: result };
}

/**
 * 拉取聚英云的 accessToken（供 WebSocket 连接时做 register 鉴权）
 * 如果数据库里的 token 不存在或失效，自动调 login-app 重新登录
 */
async function actionGetJyToken() {
  try {
    var jyConfig = await getAdminJyConfig();
    if (!jyConfig || !jyConfig.appKey) {
      return { success: false, message: '管理员未配置聚英云平台', code: 'JY_NOT_CONFIGURED' };
    }
    if (jyConfig.accessToken) {
      return { success: true, data: { accessToken: jyConfig.accessToken, refreshToken: jyConfig.refreshToken } };
    }
    // 无 token → 现场登录一次
    var adapter = new JuyingAdapter(jyConfig);
    var loginResult = await adapter.login();
    if (!loginResult.success) {
      return { success: false, message: '聚英云登录失败: ' + loginResult.message, code: 'JY_AUTH_FAILED' };
    }
    await saveAdminTokens(loginResult.accessToken, loginResult.refreshToken);
    return { success: true, data: { accessToken: loginResult.accessToken, refreshToken: loginResult.refreshToken } };
  } catch (err) {
    return { success: false, message: '获取聚英 Token 失败: ' + err.message };
  }
}

// 获取单个设备状态（按 platform 分流）
async function actionGetEquipState(params, openid) {
  var check = await verifyDeviceOwnership(openid, params.unid);
  if (!check.allowed) {
    return { success: false, message: check.message, code: 'FORBIDDEN' };
  }
  var dev = await getDeviceRecord(openid, params.unid);

  // 自建 MQTT 设备
  if (dev && dev.platform === 'ebyte') {
    var states = await readDeviceStates([dev.deviceId || dev.unid]);
    var st = states[dev.deviceId || dev.unid] || { online: false, channels: {} };
    return { success: true, data: st };
  }

  // 聚英云设备
  var { adapter, error } = await getAdapter();
  if (error) return error;
  var result = await adapter.getDeviceState(params.unid);
  if (result.statusCode === 401) {
    var loginResult = await adapter.login();
    if (loginResult.success) {
      await saveAdminTokens(loginResult.accessToken, loginResult.refreshToken);
      result = await adapter.getDeviceState(params.unid);
    }
  }
  return result;
}

// 开启设备（按 platform 分流）
async function actionEquipOpen(params, openid) {
  var check = await verifyDeviceOwnership(openid, params.unid);
  if (!check.allowed) {
    return { success: false, message: check.message, code: 'FORBIDDEN' };
  }
  var dev = await getDeviceRecord(openid, params.unid);

  // 自建 MQTT 设备：下发到 NAS 桥接
  if (dev && dev.platform === 'ebyte') {
    try {
      var r = await bridgeClient.controlDevice(dev.deviceId || dev.unid, params.io || params.ch, true);
      // 立即写回 device_states 缓存，让前端轮询在 3s 保护期内读到最新状态
      try {
        var chNum = params.io || params.ch;
        var exDoc = await db.collection('device_states').doc(params.unid).get().catch(function () { return {}; });
        var exCh = (exDoc && exDoc.data && exDoc.data.channels) || {};
        var chMap = Object.assign({}, exCh);
        chMap[chNum] = true;
        await db.collection('device_states').doc(params.unid).set({
          data: { deviceId: params.unid, channels: chMap, online: true, platform: 'ebyte', updatedAt: new Date(), _controlledAt: new Date() }
        });
      } catch (e) { console.error('[deviceApi] ebyte 开启后状态回写失败:', e.message); }
      return { success: true, data: r, message: '指令已下发' };
    } catch (e) {
      return { success: false, message: e.message, code: 'BRIDGE_ERROR' };
    }
  }

  // 塔石 DTU 设备：Modbus RTU 控制
  if (dev && dev.platform === 'tastek') {
    try {
      var r = await bridgeClient.controlModbusDevice(
        dev.deviceId || dev.unid,
        params.io || params.ch,
        true,
        dev.slaveId
      );
      // 立即写回 device_states 缓存
      try {
        var chNum = params.io || params.ch;
        var exDoc = await db.collection('device_states').doc(params.unid).get().catch(function () { return {}; });
        var exCh = (exDoc && exDoc.data && exDoc.data.channels) || {};
        var chMap = Object.assign({}, exCh);
        chMap[chNum] = true;
        await db.collection('device_states').doc(params.unid).set({
          data: { deviceId: params.unid, channels: chMap, online: true, platform: 'tastek', updatedAt: new Date(), _controlledAt: new Date() }
        });
      } catch (e) { console.error('[deviceApi] tastek 开启后状态回写失败:', e.message); }
      return { success: true, data: r, message: 'Modbus 指令已下发' };
    } catch (e) {
      return { success: false, message: e.message, code: 'BRIDGE_ERROR' };
    }
  }

  var { adapter, error } = await getAdapter();
  if (error) return error;
  var result = await adapter.openDevice(params.unid, params.io);
  if (result.statusCode === 401) {
    var loginResult = await adapter.login();
    if (loginResult.success) {
      await saveAdminTokens(loginResult.accessToken, loginResult.refreshToken);
      result = await adapter.openDevice(params.unid, params.io);
    }
  }
  // 控制成功后立即把新状态写回 device_states 缓存：
  // 定时触发走服务端 REST，聚英云 WS 推送不一定送达用户 App，
  // 写回缓存后前端下次轮询即可读到最新开/关状态（TTL 窗口内优先走缓存）。
  // _controlledAt 标记让 getAllEquipState 知道这是"刚控制过"的权威快照。
  if (result.success) {
    try {
      var ioNum = params.io || params.ch;
      // 读已有缓存并合并单路状态后写回，保留其他通道（避免轮询时通道结构丢失）
      var exDoc = await db.collection('device_states').doc(params.unid).get().catch(function () { return {}; });
      var exCh = (exDoc && exDoc.data && exDoc.data.channels) || {};
      var chMap = Object.assign({}, exCh);
      chMap['do_' + ioNum] = true;
      await db.collection('device_states').doc(params.unid).set({
        data: {
          deviceId: params.unid,
          channels: chMap,
          online: true,
          platform: 'juying',
          updatedAt: new Date(),
          _controlledAt: new Date()   // 标记"刚刚被服务端控制过"
        }
      });
    } catch (e) { console.error('[deviceApi] 聚英开启后状态回写失败:', e.message); }
  }
  return result;
}

// 关闭设备（按 platform 分流）
async function actionEquipClose(params, openid) {
  var check = await verifyDeviceOwnership(openid, params.unid);
  if (!check.allowed) {
    return { success: false, message: check.message, code: 'FORBIDDEN' };
  }
  var dev = await getDeviceRecord(openid, params.unid);

  // 自建 MQTT 设备：下发到 NAS 桥接
  if (dev && dev.platform === 'ebyte') {
    try {
      var r = await bridgeClient.controlDevice(dev.deviceId || dev.unid, params.io || params.ch, false);
      // 立即写回 device_states 缓存
      try {
        var chNum = params.io || params.ch;
        var exDoc = await db.collection('device_states').doc(params.unid).get().catch(function () { return {}; });
        var exCh = (exDoc && exDoc.data && exDoc.data.channels) || {};
        var chMap = Object.assign({}, exCh);
        chMap[chNum] = false;
        await db.collection('device_states').doc(params.unid).set({
          data: { deviceId: params.unid, channels: chMap, online: true, platform: 'ebyte', updatedAt: new Date(), _controlledAt: new Date() }
        });
      } catch (e) { console.error('[deviceApi] ebyte 关闭后状态回写失败:', e.message); }
      return { success: true, data: r, message: '指令已下发' };
    } catch (e) {
      return { success: false, message: e.message, code: 'BRIDGE_ERROR' };
    }
  }

  // 塔石 DTU 设备：Modbus RTU 控制
  if (dev && dev.platform === 'tastek') {
    try {
      var r = await bridgeClient.controlModbusDevice(
        dev.deviceId || dev.unid,
        params.io || params.ch,
        false,
        dev.slaveId
      );
      // 立即写回 device_states 缓存
      try {
        var chNum = params.io || params.ch;
        var exDoc = await db.collection('device_states').doc(params.unid).get().catch(function () { return {}; });
        var exCh = (exDoc && exDoc.data && exDoc.data.channels) || {};
        var chMap = Object.assign({}, exCh);
        chMap[chNum] = false;
        await db.collection('device_states').doc(params.unid).set({
          data: { deviceId: params.unid, channels: chMap, online: true, platform: 'tastek', updatedAt: new Date(), _controlledAt: new Date() }
        });
      } catch (e) { console.error('[deviceApi] tastek 关闭后状态回写失败:', e.message); }
      return { success: true, data: r, message: 'Modbus 指令已下发' };
    } catch (e) {
      return { success: false, message: e.message, code: 'BRIDGE_ERROR' };
    }
  }

  var { adapter, error } = await getAdapter();
  if (error) return error;
  var result = await adapter.closeDevice(params.unid, params.io);
  if (result.statusCode === 401) {
    var loginResult = await adapter.login();
    if (loginResult.success) {
      await saveAdminTokens(loginResult.accessToken, loginResult.refreshToken);
      result = await adapter.closeDevice(params.unid, params.io);
    }
  }
  // 控制成功后立即写回 device_states 缓存（同 equipOpen，累积所有通道 + _controlledAt）
  if (result.success) {
    try {
      var ioNum = params.io || params.ch;
      var exDoc = await db.collection('device_states').doc(params.unid).get().catch(function () { return {}; });
      var exCh = (exDoc && exDoc.data && exDoc.data.channels) || {};
      var chMap = Object.assign({}, exCh);
      chMap['do_' + ioNum] = false;
      await db.collection('device_states').doc(params.unid).set({
        data: { deviceId: params.unid, channels: chMap, online: true, platform: 'juying', updatedAt: new Date(), _controlledAt: new Date() }
      });
    } catch (e) { console.error('[deviceApi] 聚英关闭后状态回写失败:', e.message); }
  }
  return result;
}

// 读取自建 MQTT 设备实时状态（小程序轮询用）
async function actionGetDeviceStates(params, openid) {
  var records = await getUserDeviceRecords(openid);
  var ids = records
    .filter(function (r) { return r.platform === 'ebyte'; })
    .map(function (r) { return r.deviceId || r.unid; });
  var states = await readDeviceStates(ids);
  return { success: true, data: states };
}

// 刷新 token
async function actionRefreshToken() {
  var { adapter, error } = await getAdapter();
  if (error) return error;

  var result = await adapter.refreshAccessToken();
  if (result.success) {
    await saveAdminTokens(result.accessToken, result.refreshToken);
  }
  return result;
}

/**
 * 网关上报设备状态（桥接服务 → 云函数 → device_states 集合）
 * 用 BRIDGE_TOKEN 鉴权（非用户 openid），因为调用方是 NAS 网关而非小程序端。
 */
async function actionReportState(params) {
  var token = params.token || params.bridgeToken || '';
  if (token !== (process.env.BRIDGE_TOKEN || DEFAULT_BRIDGE_TOKEN)) {
    return { success: false, message: 'Bridge token 无效', code: 'UNAUTHORIZED' };
  }
  var deviceId = params.deviceId;
  if (!deviceId) {
    return { success: false, message: '缺少 deviceId', code: 'BAD_REQUEST' };
  }
  var state = params.state || {};
  try {
    // upsert：有则更新，无则创建
    await db.collection('device_states').doc(deviceId).set({
      data: {
        deviceId: deviceId,
        channels: state.channels || {},
        online: state.online !== false,
        updatedAt: new Date()
      }
    });
    console.log('[deviceApi] reportState OK:', deviceId);
    return { success: true };
  } catch (err) {
    console.error('[deviceApi] reportState FAIL:', err);
    return { success: false, message: '状态写入失败: ' + err.message, code: 'DB_ERROR' };
  }
}

/**
 * 桥接服务(ebyte 上行)触发联动评估
 * 用 BRIDGE_TOKEN 鉴权（调用方是 NAS 网关而非小程序端）。内部 callFunction ruleEngine.evaluateLinkage。
 */
async function actionTriggerLinkage(params) {
  var token = params.token || params.bridgeToken || '';
  if (token !== (process.env.BRIDGE_TOKEN || DEFAULT_BRIDGE_TOKEN)) {
    return { success: false, message: 'Bridge token 无效', code: 'UNAUTHORIZED' };
  }
  var deviceId = params.deviceId;
  if (!deviceId) {
    return { success: false, message: '缺少 deviceId', code: 'BAD_REQUEST' };
  }
  try {
    var resp = await cloud.callFunction({
      name: 'ruleEngine',
      data: {
        action: 'evaluateLinkage',
        deviceId: deviceId,
        channels: params.channels || {},
        online: params.online !== false,
        openid: params.openid || null
      }
    });
    return resp.result || { success: true };
  } catch (err) {
    console.error('[deviceApi] triggerLinkage FAIL:', err);
    return { success: false, message: '联动触发失败: ' + err.message, code: 'INTERNAL_ERROR' };
  }
}

/**
 * 前端上报聚英 WS 推送的设备状态到 device_states 缓存
 * 用于个人版（REST equip-read 不可用）时，通过 WS 推送 + 本接口维持状态缓存
 *
 * params: { unid, do, ai, di, ao } （聚英 WS 推送的原始格式）
 */
async function actionReportJyState(params) {
  var unid = params.unid;
  if (!unid) {
    return { success: false, message: '缺少 unid', code: 'BAD_REQUEST' };
  }
  try {
    var chMap = {};
    (params.do || []).forEach(function (c) { chMap['do_' + c.io] = !!c.value; });
    (params.ai || []).forEach(function (c) { chMap['ai_' + c.io] = c.value; });
    (params.di || []).forEach(function (c) { chMap['di_' + c.io] = !!c.value; });
    (params.ao || []).forEach(function (c) { chMap['ao_' + c.io] = c.value; });

    await db.collection('device_states').doc(unid).set({
      data: {
        deviceId: unid,
        channels: chMap,
        online: true,
        platform: 'juying',
        updatedAt: new Date()
      }
    });
    console.log('[deviceApi] reportJyState OK:', unid);

    // 联动评估：聚英 WS 推送 → 状态变更 → 触发 linkage/sensor/event 规则
    // 归一化通道状态为数字键（do/di 布尔、ai/ao 数值），与 ebyte 格式统一
    var norm = {};
    (params.do || []).forEach(function (c) { norm[c.io] = c.value; });
    (params.di || []).forEach(function (c) { norm[c.io] = c.value; });
    (params.ai || []).forEach(function (c) { norm[c.io] = c.value; });
    (params.ao || []).forEach(function (c) { norm[c.io] = c.value; });
    try {
      cloud.callFunction({
        name: 'ruleEngine',
        data: { action: 'evaluateLinkage', deviceId: unid, channels: norm, online: true }
      }).catch(function (e) { console.error('[deviceApi] 联动触发失败:', e.message); });
    } catch (e) { console.error('[deviceApi] 联动触发异常:', e.message); }

    return { success: true };
  } catch (err) {
    console.error('[deviceApi] reportJyState FAIL:', err);
    return { success: false, message: '聚英状态写入失败: ' + err.message, code: 'DB_ERROR' };
  }
}

// ========== 入口 ==========

exports.main = async (event, context) => {
  // 兼容 HTTP 网关调用（body 为 JSON 字符串）和 SDK 调用（action/params 直接在 event 上）
  var action = event.action;
  var params = event.params || {};
  if (!action && event.body) {
    try {
      var httpBody = (typeof event.body === 'string') ? JSON.parse(event.body) : event.body;
      action = httpBody.action;
      params = httpBody.params || {};
    } catch (e) { /* body 非JSON，忽略 */ }
  }

  // 防御性兼容：部分调用方（旧版 ruleEngine / 内部 callFunction）直接把 unid/io/deviceId
  // 放在 event 顶层而非 params 内。deviceApi 各 action 统一从 params 读取，故在此兜底合并，
  // 避免"缺少设备 UNID"这类参数丢失问题。
  if (event.unid !== undefined && params.unid === undefined) params.unid = event.unid;
  if (event.io !== undefined && params.io === undefined) params.io = event.io;
  if (event.ch !== undefined && params.ch === undefined) params.ch = event.ch;
  if (event.deviceId !== undefined && params.deviceId === undefined) params.deviceId = event.deviceId;

  // reportState 由网关调用（BRIDGE_TOKEN 鉴权），不需要 openid
  if (action === 'reportState') {
    try { return await actionReportState(params); }
    catch (err) {
      console.error('[deviceApi] reportState error:', err);
      return { success: false, message: err.message || '状态上报失败', code: 'INTERNAL_ERROR' };
    }
  }

  // triggerLinkage 由网关调用（BRIDGE_TOKEN 鉴权），不需要 openid
  if (action === 'triggerLinkage') {
    try { return await actionTriggerLinkage(params); }
    catch (err) {
      console.error('[deviceApi] triggerLinkage error:', err);
      return { success: false, message: err.message || '联动触发失败', code: 'INTERNAL_ERROR' };
    }
  }

  // 安全：从云函数上下文获取 openid，不可伪造
  var wxContext = cloud.getWXContext();
  var openid = wxContext.OPENID;

  // 受信任内部调用（如 ruleEngine 定时引擎）放行：必须以内部密钥 _svc 携带，
  // 且显式传入 openid（来自规则引擎从 users 集合读取的合法 openid，非用户外部输入）。
  // 外部无法直接伪造 _svc，因此不会越权。
  if (!openid && event._svc === INTERNAL_SVC_SECRET && event.openid) {
    openid = event.openid;
  }

  if (!openid) {
    return {
      success: false,
      message: '未登录，无法操作设备',
      code: 'NOT_AUTHENTICATED'
    };
  }

  try {
    switch (action) {
      case 'getAllEquipState':
        return await actionGetAllEquipState(openid, params);
      case 'getEquipState':
        return await actionGetEquipState(params, openid);
      case 'equipOpen':
        return await actionEquipOpen(params, openid);
      case 'equipClose':
        return await actionEquipClose(params, openid);
      case 'getDeviceStates':
        return await actionGetDeviceStates(params, openid);
      case 'getJyToken':
        return await actionGetJyToken();
      case 'refreshToken':
        return await actionRefreshToken();
      case 'reportJyState':
        // 前端 WS 收到聚英设备状态后写回 device_states 缓存（供轮询读取）
        // 不需要 openid（WS 推送数据本身带 unid 鉴权语义）
        try { return await actionReportJyState(params); }
        catch (err) {
          console.error('[deviceApi] reportJyState error:', err);
          return { success: false, message: err.message || '聚英状态上报失败', code: 'INTERNAL_ERROR' };
        }
      default:
        return {
          success: false,
          message: '未知操作类型: ' + action,
          code: 'UNKNOWN_ACTION'
        };
    }
  } catch (err) {
    console.error('[deviceApi] Error action=' + action + ' openid=' + openid, err);
    return {
      success: false,
      message: '设备操作失败: ' + (err.message || '未知错误'),
      code: 'INTERNAL_ERROR'
    };
  }
};
