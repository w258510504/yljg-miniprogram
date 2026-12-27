// utils/offline-queue.js
// 长护险打卡离线队列（#19）：断网期间签到/签退请求本地暂存，恢复网络后按序自动补传
// 存储：wx storage key lcp_offline_queue_v1（数组，最多 MAX_ITEMS 条，超限丢最旧）
// 每条：{ id, scene: 'checkin'|'checkout', task_id, payload, device_time(ISO), created_at(ISO) }
// 补传统一加 offline_sync=1，并按场景带 device_start_time / device_end_time（设备时间，仅作参考）；
// 服务时长仍由后端按服务端时间计算（/api/lcp-ops 签到/签退内部逻辑，设备时间不能改时长）。

const STORAGE_KEY = 'lcp_offline_queue_v1';
const MAX_ITEMS = 10;
const NET_RE = /网络错误|网络异常|断网|超时|timeout|request:fail|fail abort|fail timeout/i;

function wxObj() { return (typeof wx !== 'undefined' && wx) ? wx : null; }

function readRaw() {
  const w = wxObj();
  if (!w) return [];
  try {
    const raw = w.getStorageSync(STORAGE_KEY);
    let arr = raw;
    if (typeof raw === 'string') arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}

function writeRaw(list) {
  const w = wxObj();
  if (!w) return false;
  try { w.setStorageSync(STORAGE_KEY, list); return true; } catch (e) { return false; }
}

/** 是否网络类失败（断网/超时）；业务错误带 code（400/401/403）不算 */
function isNetworkError(err) {
  if (!err) return false;
  if (err.offline_queued) return false;
  if (err.code && Number(err.code) !== 0) return false;
  if (err.isNetworkError === true || err.offline === true) return true;
  return NET_RE.test(String(err.message || err.errMsg || ''));
}

/** 入队一条打卡请求；成功返回队列 id，写入失败（如存储配额不足）返回 null */
function enqueue(item) {
  const it = item || {};
  const rec = {
    id: 'q' + Date.now() + '_' + Math.floor(Math.random() * 10000),
    scene: it.scene === 'checkout' ? 'checkout' : 'checkin',
    task_id: Number(it.task_id) || 0,
    payload: Object.assign({}, it.payload || {}),
    device_time: it.device_time || new Date().toISOString(),
    created_at: new Date().toISOString(),
  };
  const list = readRaw();
  list.push(rec);
  while (list.length > MAX_ITEMS) list.shift();
  if (!writeRaw(list)) return null;
  return rec.id;
}

function list() { return readRaw(); }
function count() { return readRaw().length; }

function remove(id) {
  return writeRaw(readRaw().filter((x) => x && x.id !== id));
}

function clear() { return writeRaw([]); }

/** 补传时的请求体：加 offline_sync=1，并按场景带设备打卡时间 */
function buildPayload(rec) {
  const p = Object.assign({}, (rec && rec.payload) || {}, { offline_sync: 1 });
  if (rec && rec.scene === 'checkout') p.device_end_time = rec.device_time;
  else p.device_start_time = rec && rec.device_time;
  return p;
}

function defaultReplay(rec, payload) {
  const api = require('./api');
  if (rec.scene === 'checkout') return api.lcpTaskCheckOut(rec.task_id, payload);
  return api.lcpTaskCheckIn(rec.task_id, payload);
}

let flushing = false;

/**
 * 按入队顺序补传（同一时刻只跑一个 flush）
 * @param {Object} [opts] { replay(rec, payload) => Promise }
 * @returns {Promise<{synced:Array, failed:Array, pending:number, busy?:boolean}>}
 */
function flush(opts) {
  const o = opts || {};
  if (flushing) return Promise.resolve({ synced: [], failed: [], pending: count(), busy: true });
  const snapshot = readRaw();
  if (!snapshot.length) return Promise.resolve({ synced: [], failed: [], pending: 0 });
  const replay = typeof o.replay === 'function' ? o.replay : defaultReplay;
  flushing = true;
  const synced = [];
  const failed = [];
  return new Promise((resolve) => {
    let i = 0;
    const done = () => { flushing = false; resolve({ synced: synced, failed: failed, pending: count() }); };
    const next = () => {
      if (i >= snapshot.length) return done();
      const rec = snapshot[i++];
      // 队列可能已被其它入口补传/清空：按 id 再确认一次，不存在则跳过
      if (!readRaw().some((x) => x && x.id === rec.id)) return next();
      let pr;
      try { pr = Promise.resolve(replay(rec, buildPayload(rec))); } catch (e) { pr = Promise.reject(e); }
      pr.then(
        (res) => {
          remove(rec.id);
          synced.push({ id: rec.id, scene: rec.scene, task_id: rec.task_id, result: res });
          next();
        },
        (err) => {
          if (isNetworkError(err)) {
            // 仍断网：保留队列并停止本次补传，等下一次网络恢复
            failed.push({ id: rec.id, scene: rec.scene, task_id: rec.task_id, message: '网络不可用，稍后自动重试', network: true });
            return done();
          }
          if (err && Number(err.code) === 401) {
            // 登录态过期：保留队列，重新登录后再补传
            failed.push({ id: rec.id, scene: rec.scene, task_id: rec.task_id, message: '员工登录已过期，重新登录后自动补传', keep: true, network: false, code: 401 });
            return done();
          }
          // 业务拒绝（400/403/404 等）：移出队列避免死循环，结果交页面提示
          remove(rec.id);
          failed.push({ id: rec.id, scene: rec.scene, task_id: rec.task_id, message: (err && err.message) || '补传被拒', code: (err && err.code) || null, network: false });
          next();
        }
      );
    };
    next();
  });
}

module.exports = { STORAGE_KEY, MAX_ITEMS, isNetworkError, enqueue, list, count, remove, clear, flush, buildPayload };
