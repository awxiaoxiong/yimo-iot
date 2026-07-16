/**
 * ruleEngine - 规则自动执行引擎（定时触发器驱动 + 状态变更联动驱动）
 *
 * 由两部分组成：
 *   1) runTimeRules()  —— 定时触发器每分钟调用一次，扫描「定时(time)」规则。
 *   2) evaluateLinkage() —— 设备状态变更时（ebyte 上行 / 聚英 WS 推送）被调用，
 *        评估「联动(linkage) / 传感器(temp/humidity) / 事件(event)」规则并下发动作。
 *
 * 规则统一存放在用户 users 文档的 rules 数组里，天然按 openid 隔离，无越权风险。
 *
 * 定时(time)规则字段（向后兼容旧版单点规则）：
 *   - timeMode: 'single'(默认) | 'pair'
 *       single: triggerValue="HH:MM" + actionValue(开/关)  —— 原行为
 *       pair  : onTime="HH:MM"(开) + offTime="HH:MM"(关)   —— 组合开关联动
 *   - repeat: 'daily'(默认) | 'weekdays' | 'weekends' | 'custom'
 *       custom 时配合 repeatDays: ['1'..'7']（1=周一 … 7=周日）
 *   - once: true 时配合 onceAt="YYYY-MM-DD HH:MM"，到点执行一次后标记 consumed，不再触发
 *
 * 联动(linkage)规则字段：
 *   - sourceChannelId: 触发源通道记录 id；sourceState: 'on' | 'off'（源变为该态时触发）
 *   - actionChannelId: 动作目标通道；actionValue: 目标要设成的开/关
 *   - mode: 'normal' | 'interlock'（互锁：目标取源相反态，即源开→目标关）
 *   - 边沿触发：仅当源通道「状态发生变化」的瞬间触发，避免持续态每帧重复执行
 *
 * 传感器(temp/humidity)规则字段：
 *   - sourceChannelId: 传感器通道 id；triggerCondition: 'gt'|'lt'|'eq'；triggerValue: 阈值
 *   - 连续量用 5 分钟冷却防刷屏（阈值回差由冷却兜底）
 *
 * 事件(event)规则字段：
 *   - eventType: 'online' | 'offline'；边沿触发（仅状态翻转瞬间）
 *
 * 防循环：全靠「边沿触发 + 每规则冷却」。互锁 A↔B 场景：A 开→关 B；B 下行→再评估时 A 未变(边沿未触发)→不会反向，自然断开。
 *
 * 受信任调用：deviceApi 经内部共享密钥 INTERNAL_SVC_SECRET 放行 openid 显式传入，外部无法伪造。
 */
const cloud = require('wx-server-sdk');
const bridgeClient = require('./bridgeClient');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const USERS_COLLECTION = 'users';
const FIRE_LOGS_COLLECTION = 'rule_fire_logs';
const HEARTBEAT_DOC_ID = 'ruleEngine'; // 引擎心跳单文档（_id 固定）
// 引擎版本号——前端用来识别"云函数未重传"（旧代码没这个字段就会不匹配）
const ENGINE_VERSION = '2.0.0';

// 规则引擎 → deviceApi 受信任内部调用的共享密钥（仅 ruleEngine 与 deviceApi 两处硬编码）。
const INTERNAL_SVC_SECRET = 'YIMO_RULEENGINE_SVC_7f3a9c2e';

function pad(n) { return ('0' + n).slice(-2); }

// 云函数运行环境默认 UTC+0（与北京时间差 8 小时）。本项目面向中国用户，
// 规则 triggerValue 存的是北京时间，故统一在代码层显式 +8h 按东八区计算。
function beijingNow() {
  return new Date(new Date().getTime() + 8 * 60 * 60 * 1000);
}

function nowHHMM() {
  const d = beijingNow();
  return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
}

function todayStamp() {
  const d = beijingNow();
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) +
    ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
}

// 通道记录 id → 通道号（兼容 channel / num 两种字段名）
function channelNumById(devices, id) {
  if (!id) return null;
  const rec = (devices || []).find(d => d.id === id);
  if (!rec) return null;
  return rec.channel != null ? rec.channel : rec.num;
}

// 归一化读取某通道状态（兼容 ebyte 数字键 与 聚英 do_/ai_/di_/ao_ 前缀键）
function readChannel(channels, ch) {
  if (!channels) return undefined;
  if (channels[ch] !== undefined) return channels[ch];
  if (channels['do_' + ch] !== undefined) return channels['do_' + ch];
  if (channels['di_' + ch] !== undefined) return channels['di_' + ch];
  if (channels['ai_' + ch] !== undefined) return channels['ai_' + ch];
  if (channels['ao_' + ch] !== undefined) return channels['ao_' + ch];
  return undefined;
}

// 获取所有用户（分页，仅取 openid/_id/rules/devices 字段）
async function getAllUsers() {
  const users = [];
  let skip = 0;
  const limit = 100;
  while (true) {
    const res = await db.collection(USERS_COLLECTION)
      .field({ openid: true, _id: true, rules: true, devices: true })
      .skip(skip).limit(limit).get();
    if (!res.data || res.data.length === 0) break;
    users.push.apply(users, res.data);
    if (res.data.length < limit) break;
    skip += limit;
  }
  return users;
}

// 由物理设备 id（unid 或通道记录的 id）反查属主 openid
async function findOwnerOpenid(deviceId) {
  const _ = db.command;
  try {
    const res = await db.collection(USERS_COLLECTION)
      .where(_.or([
        { 'devices.unid': deviceId },
        { 'devices.id': deviceId }
      ]))
      .field({ openid: true })
      .limit(1).get();
    if (res.data && res.data[0]) return res.data[0].openid;
  } catch (e) {
    console.error('[ruleEngine] findOwnerOpenid fail:', e.message);
  }
  return null;
}

// 执行单条规则的 action：定位通道记录 → 按平台分流下发
async function executeRule(rule, devices, userOpenid) {
  const rec = devices.find(d => d.id === rule.actionChannelId);
  if (!rec) {
    return { rule: rule.name, ok: false, reason: '找不到目标通道(actionChannelId=' + rule.actionChannelId + ')' };
  }

  const platform = rec.platform || 'ebyte';
  const deviceId = rec.deviceId || rec.unid;
  const unid = rec.unid;
  const ch = rec.channel;
  const on = rule.actionValue !== false;

  // 聚英云设备：经 deviceApi 的 equipOpen/equipClose（走 openapi REST 控制）
  if (platform === 'juying') {
    if (!unid) {
      return { rule: rule.name, ok: false, reason: '聚英设备缺少 unid' };
    }
    try {
      // ⚠️ 必须与前端 callJyApi 的传参格式一致：参数包在 params 里
      //    deviceApi 入口: params = event.params || {}，再读 params.unid / params.io
      //    若直接传顶层 unid/io，deviceApi 读不到 → verifyDeviceOwnership 报"缺少设备 UNID"
      const resp = await cloud.callFunction({
        name: 'deviceApi',
        data: {
          action: on ? 'equipOpen' : 'equipClose',
          // 聚英云 REST 的继电器 io 是 0-based（io:0=第1路），
          // 但规则存储的 channel 是 1-based（channel:1=第1路），下发时需 -1
          params: { unid: unid, io: (typeof ch === 'number') ? ch - 1 : String(parseInt(ch, 10) - 1) },
          openid: userOpenid,           // 受信任调用方显式传入（由 deviceApi 用密钥放行）
          _svc: INTERNAL_SVC_SECRET     // 内部服务密钥，外部未知
        }
      });
      const r = (resp && resp.result) || {};
      if (r.success) {
        return { rule: rule.name, ok: true, platform: 'juying', unid: unid, ch: ch, on: on };
      }
      return { rule: rule.name, ok: false, reason: 'deviceApi:' + (r.message || r.code || '未知错误') };
    } catch (e) {
      return { rule: rule.name, ok: false, reason: '调用 deviceApi 失败:' + e.message };
    }
  }

  // 仅 ebyte 走自建 MQTT 桥接
  if (platform !== 'ebyte') {
    return {
      rule: rule.name,
      ok: false,
      skipped: true,
      reason: '平台[' + platform + ']暂不支持自动执行'
    };
  }
  try {
    await bridgeClient.controlDevice(deviceId, ch, on);
    return { rule: rule.name, ok: true, deviceId, ch, on };
  } catch (e) {
    return { rule: rule.name, ok: false, reason: e.message };
  }
}

// ========== 触发日志落库 ==========
// 每次规则尝试执行后都写一条（成功/失败/skipped 都记），供前端展示触发历史与失败原因
async function logRuleFire(openid, rule, result, triggerType, triggerReason) {
  try {
    await db.collection(FIRE_LOGS_COLLECTION).add({
      data: {
        openid: openid,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerType: triggerType,          // 'time' | 'linkage' | 'temp' | 'humidity' | 'event'
        triggerReason: triggerReason,       // 人可读原因
        actionDeviceId: result.unid || result.deviceId || '',
        actionChannel: result.ch != null ? String(result.ch) : '',
        actionValue: result.on != null ? (result.on ? '开' : '关') : '',
        platform: result.platform || 'ebyte',
        success: result.ok === true,
        skipped: result.skipped === true,
        error: result.reason || '',         // 失败原因（用户能看到的"为什么没启动"）
        createdAt: new Date()
      }
    });
  } catch (e) {
    console.error('[ruleEngine] logRuleFire 失败:', e.message);
    // 日志写入失败不影响主流程
  }
}

// 查询某规则的最近触发历史（前端调用）
async function queryFireLogs(openid, options) {
  const _ = db.command;
  const where = { openid };
  if (options.ruleId) where.ruleId = options.ruleId;
  if (options.ruleName) where.ruleName = options.ruleName;
  if (options.triggerType) where.triggerType = options.triggerType;
  try {
    const res = await db.collection(FIRE_LOGS_COLLECTION)
      .where(where)
      .orderBy('createdAt', 'desc')
      .limit(options.limit || 50)
      .get();
    return { logs: res.data || [] };
  } catch (e) {
    return { logs: [], error: e.message };
  }
}

// ========== 定时规则辅助 ==========

// 重复周期是否命中今天
function repeatMatches(rule, now) {
  const rep = rule.repeat || 'daily';
  if (rep === 'daily') return true;
  const day = now.getUTCDay(); // 0=周日 … 6=周六（已 +8h，即北京时间）
  if (rep === 'weekdays') return day >= 1 && day <= 5;
  if (rep === 'weekends') return day === 0 || day === 6;
  if (rep === 'custom') {
    const days = rule.repeatDays || [];
    // 我们存的编号：1=周一 … 7=周日；JS getDay：0=周日 … 6=周六
    const map = { '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 0 };
    return days.some(d => map[String(d)] === day);
  }
  return true;
}

// 解析单次定时 onceAt（"YYYY-MM-DD HH:MM" 或 ISO）
function parseOnceAt(onceAt) {
  if (!onceAt) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$/.exec(onceAt.trim());
  if (m) {
    return {
      date: m[1] + '-' + m[2] + '-' + m[3],
      hhmm: m[4] + ':' + m[5]
    };
  }
  const d = new Date(onceAt);
  if (!isNaN(d.getTime())) {
    const bj = new Date(d.getTime() + 8 * 60 * 60 * 1000);
    return {
      date: bj.getUTCFullYear() + '-' + pad(bj.getUTCMonth() + 1) + '-' + pad(bj.getUTCDate()),
      hhmm: pad(bj.getUTCHours()) + ':' + pad(bj.getUTCMinutes())
    };
  }
  return null;
}

// 计算某 time 规则在 (hhmm, 今天) 是否应触发及动作值；返回 null=不触发，true/false=动作
function shouldFireTimeRule(rule, hhmm, now) {
  if (!repeatMatches(rule, now)) return null;

  if (rule.once) {
    if (rule.consumed) return null;
    const at = parseOnceAt(rule.onceAt);
    if (!at) return null;
    if (at.date !== todayStr(now) || at.hhmm !== hhmm) return null;
    return rule.actionValue !== false; // 单次动作
  }

  if (rule.timeMode === 'pair') {
    if (rule.onTime === hhmm) return true;    // 开
    if (rule.offTime === hhmm) return false;  // 关
    return null;
  }

  // single（向后兼容）
  if (rule.triggerValue === hhmm) return rule.actionValue !== false;
  return null;
}

function todayStr(now) {
  return now.getUTCFullYear() + '-' + pad(now.getUTCMonth() + 1) + '-' + pad(now.getUTCDate());
}

// ========== 定时规则主流程 ==========
// opts.manual: true 时跳过 lastFired 防重入（用于前端手动扫描 + 验证链路）
async function runTimeRules(opts) {
  opts = opts || {};
  const isManual = !!opts.manual;
  const hhmm = nowHHMM();
  const stamp = todayStamp();
  console.log('[ruleEngine] runTimeRules start manual=' + isManual + ' stamp=' + stamp + ' hhmm=' + hhmm);

  let users = [];
  let fired = [];
  let skipped = [];
  let failedDetails = [];
  let timeRulesSeen = 0;
  let timeRulesEvaluated = 0;
  let timeRulesMatched = 0;

  try {
    users = await getAllUsers();
    console.log('[ruleEngine] getAllUsers returned ' + users.length + ' users');
  } catch (e) {
    console.error('[ruleEngine] getAllUsers FAILED:', e && e.message, e && e.stack);
    const fatal = 'getAllUsers: ' + (e && e.message || 'unknown');
    // 关键：即使 getAllUsers 失败也要写心跳——否则 cron 每次都在第一行失败，
    // 心跳永远不更新，前端永远"尚未运行"，看起来像"cron 没跑"
    try {
      await writeHeartbeat({
        checkedAt: hhmm,
        scanned: 0,
        fired: 0,
        skipped: 0,
        errors: [fatal]
      });
    } catch (_) { /* 写心跳也失败也吞 */ }
    return {
      success: false,
      checkedAt: hhmm,
      error: fatal,
      hint: 'users 集合查询失败。最常见原因：集合权限 = 「仅创建者可读写」，云函数 cron 触发时无用户上下文无权读。' +
            '修复：云开发控制台 → 数据库 → users → 权限设置 → 改为「所有用户可读，仅创建者可读写」'
    };
  }

  for (const user of users) {
    const rules = user.rules || [];
    const devices = user.devices || [];
    console.log('[ruleEngine] scanning user openid=' + (user.openid || '?').slice(0, 10) + '... rules=' + rules.length + ' devices=' + devices.length);
    if (!rules.length || !devices.length) {
      console.log('[ruleEngine]   → SKIP: no rules(' + rules.length + ') or no devices(' + devices.length + ')');
      continue;
    }

    // 打印所有 time 规则的摘要（关键诊断：确认 DB 里到底有哪些规则）
    const timeRuleSummary = rules.filter(function (r) { return r.triggerType === 'time'; }).map(function (r) {
      return r.name + '(enabled=' + (r.enabled !== false) + ',tv=' + (r.triggerValue || '-') + ',lf=' + !!r.lastFired + ')';
    });
    console.log('[ruleEngine]   time rules found: [' + timeRuleSummary.join(' | ') + ']');

    const hits = [];
    for (const rule of rules) {
      if (!rule.enabled) { console.log('[ruleEngine]     rule "' + rule.name + '" SKIP: not enabled'); continue; }
      if (rule.triggerType !== 'time') { console.log('[ruleEngine]     rule "' + rule.name + '" SKIP: type=' + rule.triggerType); continue; }
      timeRulesSeen++;
      console.log('[ruleEngine]     rule "' + rule.name + '" EVAL: tv=' + (rule.triggerValue || '?') + ' stamp=' + stamp +
                  ' lastFired=' + (rule.lastFired || 'never'));
      if (!isManual && rule.lastFired === stamp) {
        console.log('[ruleEngine]       → SKIP: lastFired === stamp (already fired this minute)');
        continue;
      }
      const actionVal = shouldFireTimeRule(rule, hhmm, beijingNow());
      timeRulesEvaluated++;
      console.log('[ruleEngine]       shouldFireTimeRule returned:', actionVal,
                  '(hhmm=' + hhmm + ', repeat=' + (rule.repeat || '?') + ')');
      if (actionVal === null) {
        // 进一步打印为什么不匹配
        if ((rule.triggerValue || '') !== hhmm) {
          console.log('[ruleEngine]       → NO MATCH: triggerValue="' + rule.triggerValue + '" != hhmm="' + hhmm + '"');
        } else if (!repeatMatches(rule, beijingNow())) {
          console.log('[ruleEngine]       → NO MATCH: repeat not match today');
        } else {
          console.log('[ruleEngine]       → NO MATCH: unknown reason');
        }
        continue;
      }
      timeRulesMatched++;
      console.log('[ruleEngine]       ✅ MATCHED! actionVal=' + actionVal + ' → calling executeRule...');

      const fakeRule = {
        id: rule.id, name: rule.name,
        actionChannelId: rule.actionChannelId, actionValue: actionVal
      };
      const result = await executeRule(fakeRule, devices, user.openid);
      console.log('[ruleEngine]       executeRule returned:', JSON.stringify(result));
      let reason = '定时 ' + hhmm + ' 命中';
      if (rule.timeMode === 'pair') reason = (actionVal ? '开' : '关') + '时间 ' + hhmm + ' 命中';
      if (rule.once) reason = '单次定时 ' + (rule.onceAt || hhmm) + ' 执行';

      if (result.ok) {
        fired.push(result);
        hits.push(rule.id);
        if (rule.once) rule.consumed = true; // 单次规则标记已消费
        logRuleFire(user.openid, rule, result, 'time', reason);
      } else {
        // 失败/skipped 也写日志（用户能看到"为什么没启动"）
        console.error('[ruleEngine] time rule FAILED: ' + rule.name + ' reason=' + (result.reason || '?') +
                      ' actionChannelId=' + rule.actionChannelId + ' platform=' + (result.platform || '?'));
        logRuleFire(user.openid, rule, result, 'time', reason);
        // 关键：失败**不**写 lastFired——这样下一分钟 cron 会再试一次，
        // 且用户看到的"上次触发"也只反映真正成功的触发
        if (result.skipped) skipped.push(result);
        else failedDetails.push({ rule: rule.name, reason: result.reason });
      }
    }

    // 批量写回命中规则的 lastFired（及单次 consumed）—— 只写真正成功的
    console.log('[ruleEngine]   写回 lastFired: hits=' + JSON.stringify(hits) + ' user._id=' + (user._id || 'MISSING') + ' openid=' + (user.openid || '?'));
    if (hits.length > 0) {
      const nowIso = new Date().toISOString();
      const newRules = rules.map(r =>
        hits.indexOf(r.id) >= 0 ? Object.assign({}, r, { lastFired: nowIso }) : r);
      try {
        let updateTarget = user._id ? db.collection(USERS_COLLECTION).doc(user._id)
                                    : db.collection(USERS_COLLECTION).where({ openid: user.openid });
        const updateRes = await updateTarget.update({ data: { rules: newRules } });
        console.log('[ruleEngine]   ✅ lastFired 写回成功 updated=' + (updateRes && updateRes.updated) + ' stats=' + JSON.stringify(updateRes && updateRes.stats));
      } catch (e) {
        console.error('[ruleEngine]   ❌ 更新 lastFired 失败 openid=' + (user.openid || '') + ':', e.message, e.stack || '');
      }
    }
  }

  console.log('[ruleEngine] checkedAt=' + hhmm + ' seen=' + timeRulesSeen + ' evaluated=' + timeRulesEvaluated +
              ' matched=' + timeRulesMatched + ' fired=' + fired.length + ' skipped=' + skipped.length +
              ' failed=' + failedDetails.length);

  // 写引擎心跳
  const hbRes = await writeHeartbeat({
    checkedAt: hhmm,
    scanned: timeRulesSeen,
    fired: fired.length,
    skipped: skipped.length,
    errors: (failedDetails || []).concat(
      skipped.filter(s => !s.skipped && !s.ok).map(s => s.rule + ': ' + s.reason)
    )
  });

  return {
    success: true,
    checkedAt: hhmm,
    fired: fired.length,
    firedDetails: fired,
    skipped: skipped,
    seen: timeRulesSeen,
    evaluated: timeRulesEvaluated,
    matched: timeRulesMatched,
    heartbeatWrite: hbRes
  };
}

// ========== 联动 / 传感器 / 事件 评估引擎 ==========
// input: { deviceId, channels(归一化数字键 map), online(bool), openid?(可选) }
async function evaluateLinkage(input) {
  const deviceId = input.deviceId;
  const channels = input.channels || {};
  const online = input.online !== false;
  let openid = input.openid || null;
  if (!openid) openid = await findOwnerOpenid(deviceId);
  if (!openid) return { evaluated: 0, reason: 'no owner for ' + deviceId };

  const userRes = await db.collection(USERS_COLLECTION)
    .where({ openid }).field({ _id: true, rules: true, devices: true }).get();
  const user = userRes.data && userRes.data[0];
  if (!user) return { evaluated: 0, reason: 'no user' };
  const rules = user.rules || [];
  const devices = user.devices || [];
  if (!rules.length || !devices.length) return { evaluated: 0 };

  // 旧状态（用于边沿检测）
  let oldState = null;
  try {
    const ds = await db.collection('device_states').doc(deviceId).get();
    oldState = ds.data;
  } catch (e) { oldState = null; }
  const oldChannels = oldState ? oldState.channels : null;
  const oldOnline = oldState ? !!oldState.online : null;

  const fired = [];
  const now = Date.now();

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const tt = rule.triggerType;
    if (tt !== 'linkage' && tt !== 'temp' && tt !== 'humidity' && tt !== 'event') continue;

    let hit = false;

    if (tt === 'linkage') {
      const ch = channelNumById(devices, rule.sourceChannelId);
      if (ch == null) continue;
      const srcState = !!readChannel(channels, ch);
      const wantOn = rule.sourceState === 'on';
      const prev = oldChannels ? readChannel(oldChannels, ch) : null;
      const prevBool = prev == null ? null : !!prev;
      const edge = (prevBool === null) || (prevBool !== srcState); // 仅状态翻转瞬间
      hit = (srcState === wantOn) && edge;

    } else if (tt === 'temp' || tt === 'humidity') {
      const ch = channelNumById(devices, rule.sourceChannelId);
      if (ch == null) continue;
      const val = readChannel(channels, ch);
      if (typeof val === 'number') {
        const th = parseFloat(rule.triggerValue);
        const cond = rule.triggerCondition;
        let condHit = false;
        if (cond === 'gt') condHit = val > th;
        else if (cond === 'lt') condHit = val < th;
        else condHit = (val === th);
        // 冷却 5 分钟防刷屏
        const last = rule.lastFired ? new Date(rule.lastFired).getTime() : 0;
        hit = condHit && (now - last > 5 * 60 * 1000);
      }

    } else if (tt === 'event') {
      // 事件规则须绑定「关注设备」，仅该设备上下线才触发（sourceChannelId 存设备 unid）
      if (rule.sourceChannelId && rule.sourceChannelId !== deviceId) continue;
      if (rule.eventType === 'online' && online && oldOnline === false) hit = true;
      else if (rule.eventType === 'offline' && !online && oldOnline === true) hit = true;
      // 首次(oldOnline === null)不触发
    }

    if (!hit) continue;

    // 互锁模式：目标取源相反态
    let actionValue = rule.actionValue !== false;
    if (rule.mode === 'interlock') {
      actionValue = !(rule.sourceState === 'on');
    }

    const fakeRule = {
      id: rule.id, name: rule.name,
      actionChannelId: rule.actionChannelId, actionValue
    };
    const result = await executeRule(fakeRule, devices, openid);
    if (result.ok) {
      fired.push(result);
      rule.lastFired = new Date();
      // 写触发日志
      let reason = '';
      if (tt === 'linkage') reason = '通道 ' + ch + ' 变为' + (rule.sourceState === 'on' ? '开' : '关') + (rule.mode === 'interlock' ? '(互锁)' : '');
      else if (tt === 'temp') reason = '温度 ' + val + '°C' + (rule.triggerCondition || '') + rule.triggerValue;
      else if (tt === 'humidity') reason = '湿度 ' + val + '%' + (rule.triggerCondition || '') + rule.triggerValue;
      else if (tt === 'event') reason = '设备' + (rule.eventType === 'online' ? '上线' : '离线');
      logRuleFire(openid, rule, result, tt, reason);
    } else {
      skipped.push(result);
    }
  }

  // 写回 lastFired（联动/传感器/事件共用，防重复触发）
  if (fired.length > 0 && user._id) {
    const newRules = rules.map(r => {
      const f = fired.find(x => x.rule === r.name);
      return f ? Object.assign({}, r, { lastFired: new Date() }) : r;
    });
    try {
      await db.collection(USERS_COLLECTION).doc(user._id).update({ data: { rules: newRules } });
    } catch (e) {
      console.error('[ruleEngine] evaluateLinkage 写回 lastFired 失败:', e.message);
    }
  }

  console.log('[ruleEngine] evaluateLinkage deviceId=' + deviceId + ' evaluated=' + rules.length + ' fired=' + fired.length);

  // 写引擎心跳（联动也复用同一文档，type 标记为 linkage）
  const hbRes = await writeHeartbeat({
    checkedAt: 'linkage:' + deviceId.slice(-8),
    scanned: rules.length,
    fired: fired.length,
    skipped: skipped.length,
    errors: skipped.filter(s => !s.skipped && !s.ok).map(s => s.rule + ': ' + s.reason)
  });

  return {
    success: true,
    evaluated: rules.length,
    fired: fired.length,
    firedDetails: fired,
    skipped: skipped,
    heartbeatWrite: hbRes
  };
}

// ========== 引擎心跳（每分钟定时器落库，前端可查询） ==========
// 单独写一个固定 _id 文档，存最近 N 次扫描结果 + 累计统计 + 最近错误
// 返回 { ok, error }，失败时错误向上抛供前端/手动扫描显示
async function writeHeartbeat(payload) {
  const now = new Date();
  const _ = db.command;
  // 先取出旧记录以便追加 lastRuns
  let old = null;
  let readErr = null;
  try {
    const res = await db.collection('engine_heartbeat').doc(HEARTBEAT_DOC_ID).get();
    old = res.data;
  } catch (e) {
    // 文档不存在是正常的；其他错误（集合不存在等）记下
    if (e && e.errCode !== -1 && e.errCode !== 'DATABASE_COLLECTION_NOT_EXIST') {
      readErr = e.message;
    }
  }
  const lastRuns = (old && old.lastRuns) || [];
  lastRuns.unshift({
    at: now,
    checkedAt: payload.checkedAt,
    scanned: payload.scanned || 0,
    fired: payload.fired || 0,
    skipped: payload.skipped || 0,
    errors: (payload.errors || []).slice(0, 3)
  });
  if (lastRuns.length > 20) lastRuns.length = 20;
  const totalFired = (old && old.totalFired || 0) + (payload.fired || 0);
  const totalRuns = (old && old.totalRuns || 0) + 1;
  try {
    await db.collection('engine_heartbeat').doc(HEARTBEAT_DOC_ID).set({
      data: {
        engineVersion: ENGINE_VERSION,
        lastRunAt: now,
        lastCheckedAt: payload.checkedAt || '',
        lastFired: payload.fired || 0,
        lastScanned: payload.scanned || 0,
        lastSkipped: payload.skipped || 0,
        lastError: (payload.errors && payload.errors[0]) || '',
        lastRuns: lastRuns,
        totalRuns: totalRuns,
        totalFired: totalFired,
        updatedAt: now
      }
    });
    return { ok: true, error: readErr ? 'read-old: ' + readErr : '' };
  } catch (e) {
    console.error('[ruleEngine] writeHeartbeat 失败:', e.message);
    return { ok: false, error: e.message || 'unknown', hint: '请到云开发控制台 → 数据库 → 新建集合 engine_heartbeat（权限：仅创建者可读写）' };
  }
}

// 查询引擎心跳（前端调用）
async function getEngineStatus() {
  try {
    const res = await db.collection('engine_heartbeat').doc(HEARTBEAT_DOC_ID).get();
    return { ok: true, version: ENGINE_VERSION, heartbeat: res.data };
  } catch (e) {
    // 集合/文档可能还没建过（首次部署）
    return { ok: false, version: ENGINE_VERSION, error: e.message, heartbeat: null };
  }
}

// 调试用：返回当前时间 + 当前用户所有 time 规则的详细评估（前端/手动调）
// 包括 triggerValue/lastFired/匹配判断/原因——用来排查"为什么 7:55 没触发"
async function debugTimeRules(openid) {
  const now = new Date();
  const hhmm = nowHHMM();
  const stamp = todayStamp();
  const beijing = beijingNow();

  // 读取引擎心跳，直接判断 cron 定时器是否在跑（最关键的排查信息）
  let engine = { checkedAt: hhmm };
  try {
    const hbRes = await db.collection('engine_heartbeat').doc(HEARTBEAT_DOC_ID).get();
    const hb = hbRes.data;
    if (hb && hb.lastRunAt) {
      const lastRunEpoch = (hb.lastRunAt instanceof Date) ? hb.lastRunAt.getTime()
        : (hb.lastRunAt && hb.lastRunAt.$date) ? hb.lastRunAt.$date
        : (typeof hb.lastRunAt === 'number') ? hb.lastRunAt
        : 0;
      const secsAgo = lastRunEpoch ? Math.floor((Date.now() - lastRunEpoch) / 1000) : -1;
      engine.lastRunAt = new Date(lastRunEpoch + 8 * 60 * 60 * 1000).toISOString();
      engine.secondsAgo = secsAgo;
      engine.lastCheckedAt = hb.lastCheckedAt || '';
      engine.lastFired = hb.lastFired || 0;
      engine.totalRuns = hb.totalRuns || 0;
      engine.cronAlive = secsAgo >= 0 && secsAgo < 180; // 3分钟内算活着
    } else {
      engine.status = 'heartbeat_not_found';
    }
  } catch (e) {
    engine.status = 'heartbeat_read_error';
    engine.error = e.message;
  }

  const result = {
    serverNow: {
      utc: now.toISOString(),
      beijingStamp: stamp,           // 'YYYY-MM-DD HH:MM' 旧格式（生产端 todayStamp）
      beijingHhmm: hhmm,              // 'HH:MM' 当前 Beijing 分钟
      beijingIso: beijing.toISOString(),
      getDayInBeijing: beijing.getUTCDay()  // 0=Sun, 1=Mon...6=Sat（北京时间）
    },
    engine: engine,
    rules: []
  };
  if (!openid) {
    return Object.assign(result, {
      error: '缺少 openid（小程序未登录或匿名鉴权被关）',
      hint: '请确认 app.js 已通过 wx.cloud.callFunction 调 login 拿到 openid 并写入 globalData'
    });
  }

  try {
    const userRes = await db.collection(USERS_COLLECTION)
      .where({ openid }).field({ rules: true, devices: true }).get();
    const user = userRes.data && userRes.data[0];
    if (!user) return Object.assign(result, { error: '用户不存在（openid=' + openid.slice(0, 8) + '...，可能在测试号/正式号切换之间）' });
    const rules = user.rules || [];
    const devices = user.devices || [];
    result.deviceCount = devices.length;

    // 查询最近触发日志（看规则是否曾经"匹配成功但执行失败"）
    let recentFireLogs = [];
    try {
      const fireRes = await db.collection(FIRE_LOGS_COLLECTION)
        .where({ openid })
        .orderBy('createdAt', 'desc')
        .limit(10)
        .get();
      recentFireLogs = fireRes.data || [];
    } catch (_) { /* 日志查询失败不阻塞 */ }
    result.recentFireLogs = recentFireLogs.map(function (log) {
      return {
        ruleName: log.ruleName,
        triggerType: log.triggerType,
        triggerReason: log.triggerReason,
        actionChannel: log.actionChannel,
        actionValue: log.actionValue,
        platform: log.platform,
        success: log.success,
        skipped: log.skipped,
        error: log.error || '',
        createdAt: log.createdAt ? (log.createdAt instanceof Date ? log.createdAt.toISOString() : String(log.createdAt)) : ''
      };
    });

    rules.forEach(function (rule) {
      if (rule.triggerType !== 'time') return;
      const item = {
        id: rule.id,
        name: rule.name,
        enabled: rule.enabled !== false,
        timeMode: rule.timeMode || 'single',
        triggerValue: rule.triggerValue || '',
        onTime: rule.onTime || '',
        offTime: rule.offTime || '',
        repeat: rule.repeat || 'daily',
        actionChannelId: rule.actionChannelId || '',
        lastFired: rule.lastFired || null,
        lastFiredType: rule.lastFired ? (typeof rule.lastFired + ' / ' + (rule.lastFired.constructor ? rule.lastFired.constructor.name : '?')) : 'null',
        eval: {}
      };

      // --- 模拟"上一分钟"评估（核心诊断：如果 triggerValue 是刚才那分钟，当时是否该触发？）---
      const prevHhmm = item.triggerValue || ''; // 规则设定的目标时间
      if (prevHhmm && prevHhmm !== hhmm) {
        // 用规则的目标时间做一次 shouldFireTimeRule 模拟（复用当前日期/星期）
        const simVal = shouldFireTimeRule(rule, prevHhmm, beijing);
        if (simVal !== null) {
          item.eval.prevMinuteSim = {
            hhmm: prevHhmm,
            wouldFire: true,
            actionValue: simVal,
            note: '⚡ 该时间点本应触发！若 lastFired 未更新 → 说明当时 cron 未执行到这条规则，或 executeRule 失败'
          };
          // 从 fire_logs 里找这条规则最近的执行记录
          const ruleLog = recentFireLogs.find(function (l) { return l.ruleName === rule.name; });
          if (ruleLog) {
            item.eval.prevMinuteSim.recentLog = ruleLog;
            if (!ruleLog.success && !ruleLog.skipped) {
              item.eval.prevMinuteSim.note = '❌ 规则在最近一次尝试中执行失败：' + (ruleLog.error || '未知错误');
            } else if (ruleLog.success) {
              item.eval.prevMinuteSim.note = '✅ 规则最近一次执行成功（但 lastFired 可能未正确写回）';
            }
          } else {
            item.eval.prevMinuteSim.note += '（fire_logs 中无此规则的任何记录 → 说明 cron 根本没扫到或没尝试执行）';
          }
        } else {
          // 即使时间相等也不该触发（repeat 不匹配 / once consumed 等）
          item.eval.prevMinuteSim = {
            hhmm: prevHhmm,
            wouldFire: false,
            note: '即使时间相等也不会触发（可能 repeat 不匹配或 once 已消费）'
          };
        }
      }

      // 模拟 runTimeRules 的判断流程（当前分钟）
      if (!item.enabled) {
        item.eval.skip = '规则未启用';
      } else if (item.lastFired === stamp) {
        item.eval.skip = '本分钟已执行(lastFired === stamp)';
      } else {
        const actionVal = shouldFireTimeRule(rule, hhmm, beijing);
        if (actionVal === null) {
          // 进一步诊断：为什么不匹配
          if (item.timeMode === 'pair') {
            if (rule.onTime !== hhmm && rule.offTime !== hhmm) {
              item.eval.skip = 'pair 模式 onTime=' + rule.onTime + ' offTime=' + rule.offTime + ' 都不匹配当前 hhmm=' + hhmm;
            } else {
              item.eval.skip = 'shouldFireTimeRule 返回 null（未知原因）';
            }
          } else if (rule.once) {
            item.eval.skip = 'once 模式：onceAt=' + (rule.onceAt || '?') + ' 当前=' + stamp + ' consumed=' + !!rule.consumed;
          } else {
            if (item.triggerValue !== hhmm) {
              item.eval.skip = 'triggerValue="' + item.triggerValue + '" != 当前 hhmm="' + hhmm + '"';
            } else {
              item.eval.skip = 'shouldFireTimeRule 返回 null（未知原因）';
            }
          }
        } else {
          item.eval.willFire = true;
          item.eval.actionValue = actionVal;
        }
      }

      // 额外：检测 actionChannelId 是否能匹配到设备
      const rec = devices.find(function (d) { return d.id === item.actionChannelId; });
      if (!rec) {
        item.eval.actionTarget = '❌ 找不到 actionChannelId=' + item.actionChannelId + ' 对应的设备/通道（设备共 ' + devices.length + ' 个）';
      } else {
        item.eval.actionTarget = '✅ 通道 ' + (rec.channel || '?') + ' (' + (rec.name || '?') + ') / ' + (rec.platform || 'ebyte');
      }

      result.rules.push(item);
    });

    return result;
  } catch (e) {
    return Object.assign(result, { error: e.message });
  }
}

// ========== 入口 ==========
exports.main = async (event, context) => {
  try {
    // 查询触发日志（前端调用）
    if (event && event.action === 'queryFireLogs') {
      const openid = event.openid || (cloud.getWXContext && cloud.getWXContext().openid);
      if (!openid) return { logs: [], error: '缺少 openid' };
      return await queryFireLogs(openid, event.options || {});
    }
    // 查询引擎心跳（前端调用，公共只读，不需 openid）
    if (event && event.action === 'getEngineStatus') {
      return await getEngineStatus();
    }
    // 调试：返回当前时间 + 当前用户所有 time 规则的评估详情（前端/手动排查用）
    if (event && event.action === 'debugTimeRules') {
      const openid = event.openid || (cloud.getWXContext && cloud.getWXContext().openid);
      return await debugTimeRules(openid);
    }
    // 手动触发一次扫描（前端"立即扫描"按钮）—— 不复用定时器内 stamp 防重入，因为是手动
    if (event && event.action === 'manualScan') {
      return await runTimeRules({ manual: true });
    }
    // 支持由 deviceApi 经内部 callFunction 调用联动评估
    if (event && event.action === 'evaluateLinkage') {
      return await evaluateLinkage(event);
    }
    // === 默认入口：cron 定时触发器调用 ===
    return await runTimeRules();
  } catch (e) {
    // 兜底：即使主流程抛异常，也写一条心跳（让前端能看到"cron 在跑但失败了"），
    // 避免看起来"cron 没跑"
    console.error('[ruleEngine] exports.main FATAL:', e && e.message, e && e.stack);
    try {
      await writeHeartbeat({
        checkedAt: nowHHMM(),
        scanned: 0,
        fired: 0,
        skipped: 0,
        errors: ['fatal: ' + (e && e.message || 'unknown')]
      });
    } catch (_) { /* 写心跳也失败也吞 */ }
    return { success: false, error: e && e.message || 'unknown' };
  }
};
