/**
 * maintenance - 定时运维云函数
 *
 * 由 config.json 中的定时触发器每天凌晨 3:00 自动调用。
 * 也可通过云函数手动调用（event.action 指定任务）。
 *
 * 任务：
 *   - cleanLogs:      清理 api_logs 中超过 30 天的审计日志
 *   - backupData:     备份核心集合到 backup_ 前缀集合（保留最近 7 天）
 *   - cleanBackups:   清理超过 7 天的备份集合
 *   - all (默认):      依次执行上述全部任务
 *
 * 定时触发器调用时不传 action，默认执行 all。
 */
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

// 日志保留天数
const LOG_RETENTION_DAYS = 30;
// 备份保留天数
const BACKUP_RETENTION_DAYS = 7;
// 需要备份的核心集合
const COLLECTIONS_TO_BACKUP = ['users', 'admin_config', 'api_keys', 'webhooks'];
// 每批删除上限（云开发单次 remove 限制 20 条）
const BATCH_LIMIT = 20;

// ========== 工具函数 ==========

function formatDate(d) {
  var y = d.getFullYear();
  var m = ('0' + (d.getMonth() + 1)).slice(-2);
  var day = ('0' + d.getDate()).slice(-2);
  return y + m + day;
}

function log(msg) {
  console.log('[maintenance] ' + msg);
}

// ========== 任务1：清理过期日志 ==========

async function cleanLogs() {
  var cutoff = new Date(Date.now() - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  log('开始清理 ' + LOG_RETENTION_DAYS + ' 天前的 api_logs（截止: ' + cutoff.toISOString() + '）');

  var totalDeleted = 0;
  var batch = 0;

  while (true) {
    batch++;
    try {
      // 查询过期日志（限定批次大小）
      var res = await db.collection('api_logs')
        .where({ timestamp: _.lt(cutoff) })
        .limit(BATCH_LIMIT)
        .get();

      if (!res.data || res.data.length === 0) {
        break;
      }

      // 逐条删除（云开发 remove 支持条件删除，但为安全起见用 _id）
      var ids = res.data.map(function(r) { return r._id; });

      // 使用 where 条件批量删除
      var delRes = await db.collection('api_logs')
        .where({ _id: _.in(ids) })
        .remove();

      totalDeleted += delRes.stats.removed;
      log('批次 ' + batch + ': 删除 ' + delRes.stats.removed + ' 条');

      // 如果本批不足 BATCH_LIMIT，说明已经清理完毕
      if (res.data.length < BATCH_LIMIT) {
        break;
      }
    } catch (err) {
      log('清理日志批次 ' + batch + ' 失败: ' + err.message);
      break;
    }
  }

  log('日志清理完成，共删除 ' + totalDeleted + ' 条');
  return { deleted: totalDeleted };
}

// ========== 任务2：数据备份 ==========

async function backupData() {
  var dateStr = formatDate(new Date());
  log('开始数据备份，日期标记: ' + dateStr);

  var results = {};

  for (var i = 0; i < COLLECTIONS_TO_BACKUP.length; i++) {
    var collName = COLLECTIONS_TO_BACKUP[i];
    var backupCollName = 'backup_' + collName + '_' + dateStr;

    try {
      // 读取源集合所有数据
      var allData = [];
      var skip = 0;
      var pageSize = 100;

      while (true) {
        var res = await db.collection(collName)
          .skip(skip)
          .limit(pageSize)
          .get();

        if (!res.data || res.data.length === 0) break;
        allData = allData.concat(res.data);
        skip += pageSize;
        if (res.data.length < pageSize) break;
      }

      log(collName + ': 读取 ' + allData.length + ' 条记录');

      // 写入备份集合（分批 add，每批 20 条）
      for (var j = 0; j < allData.length; j += BATCH_LIMIT) {
        var batch = allData.slice(j, j + BATCH_LIMIT);
        // 清除 _id，让备份集合自动生成新 _id
        var cleanBatch = batch.map(function(d) {
          var copy = Object.assign({}, d);
          delete copy._id;
          copy._originalId = d._id;
          copy._backupDate = dateStr;
          copy._backupTime = new Date();
          return copy;
        });

        try {
          await db.collection(backupCollName).add({ data: cleanBatch });
        } catch (err) {
          // 备份集合可能不存在，需要先创建（add 会自动创建集合）
          log('写入备份集合 ' + backupCollName + ' 批次失败: ' + err.message);
        }
      }

      results[collName] = { count: allData.length, backupCollection: backupCollName };
      log(collName + ' 备份完成 -> ' + backupCollName);
    } catch (err) {
      log('备份 ' + collName + ' 失败: ' + err.message);
      results[collName] = { error: err.message };
    }
  }

  log('数据备份完成');
  return results;
}

// ========== 任务3：清理过期备份 ==========

async function cleanBackups() {
  log('开始清理 ' + BACKUP_RETENTION_DAYS + ' 天前的备份集合');

  var cutoffDate = new Date(Date.now() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  var cutoffStr = formatDate(cutoffDate);
  log('截止日期: ' + cutoffStr);

  // 获取所有集合（通过尝试读取来判断）
  var cleaned = [];

  for (var i = 0; i < COLLECTIONS_TO_BACKUP.length; i++) {
    var collName = COLLECTIONS_TO_BACKUP[i];

    // 检查过去 N+7 天的备份集合是否存在（往前多查 7 天确保不遗漏）
    for (var d = 0; d < BACKUP_RETENTION_DAYS + 7; d++) {
      var checkDate = new Date(Date.now() - (BACKUP_RETENTION_DAYS + d) * 24 * 60 * 60 * 1000);
      var checkStr = formatDate(checkDate);
      var backupCollName = 'backup_' + collName + '_' + checkStr;

      try {
        var res = await db.collection(backupCollName).limit(1).get();
        // 集合存在且是过期的，清空它
        if (res.data.length >= 0) {
          var delCount = 0;
          while (true) {
            var batchRes = await db.collection(backupCollName).limit(BATCH_LIMIT).get();
            if (!batchRes.data || batchRes.data.length === 0) break;
            var ids = batchRes.data.map(function(r) { return r._id; });
            var delRes = await db.collection(backupCollName).where({ _id: _.in(ids) }).remove();
            delCount += delRes.stats.removed;
            if (batchRes.data.length < BATCH_LIMIT) break;
          }
          if (delCount > 0) {
            cleaned.push({ collection: backupCollName, deleted: delCount });
            log('已清理过期备份: ' + backupCollName + ' (' + delCount + ' 条)');
          }
        }
      } catch (err) {
        // 集合不存在，跳过
      }
    }
  }

  log('过期备份清理完成，共清理 ' + cleaned.length + ' 个集合');
  return { cleaned: cleaned };
}

// ========== 入口 ==========

exports.main = async (event, context) => {
  var action = event.action || 'all';
  log('运维任务开始: ' + action + ' (触发方式: ' + (event.triggerName ? '定时触发器' : '手动调用') + ')');

  var report = {
    action: action,
    startTime: new Date().toISOString(),
    results: {}
  };

  try {
    if (action === 'cleanLogs' || action === 'all') {
      report.results.cleanLogs = await cleanLogs();
    }

    if (action === 'backupData' || action === 'all') {
      report.results.backupData = await backupData();
    }

    if (action === 'cleanBackups' || action === 'all') {
      report.results.cleanBackups = await cleanBackups();
    }

    report.endTime = new Date().toISOString();
    report.success = true;
    log('运维任务完成: ' + action);
  } catch (err) {
    console.error('[maintenance] 任务执行失败:', err);
    report.endTime = new Date().toISOString();
    report.success = false;
    report.error = err.message;
  }

  return report;
};
