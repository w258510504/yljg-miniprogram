// utils/cache.js · 统一缓存机制（2026-12-04）
// ============================================================
// 之前各处直接 wx.setStorageSync('xxx', true)，没有 TTL、没有版本、
// 改了口径也不知道旧标记还留着，导致「已设置过」判断错乱。
//
// 本模块提供完整生命周期：
//   ① 读写   get / set / update / has
//   ② 失效   remove(单个) / invalidate(批量或全部)
//   ③ TTL    opts.ttl 毫秒，到期自动删除
//   ④ 版本   opts.version 变更时旧缓存自动失效（改口径不用手动清缓存）
//
// 内存 + 本地双层：内存命中最快；本地用于跨会话保持。
// 任何 wx 存储异常都静默降级到内存，不打断主流程。

const PREFIX = 'yljg_c2_';
const memory = {};

function _key(k) { return PREFIX + String(k); }

function _wrap(value, opts) {
  const o = opts || {};
  return {
    v: value,
    t: Date.now(),
    ttl: o.ttl > 0 ? Number(o.ttl) : 0,   // 0 = 永不过期
    ver: o.version != null ? o.version : 1,
  };
}

function _alive(entry, expectedVersion) {
  if (!entry || typeof entry !== 'object' || !('v' in entry)) return false;
  if (expectedVersion != null && entry.ver !== expectedVersion) return false;
  if (entry.ttl > 0 && Date.now() - entry.t > entry.ttl) return false;
  return true;
}

/** 读缓存。opts: { ttl, version, default }；过期/版本不符会自动清除 */
function get(key, opts) {
  const o = opts || {};
  const k = _key(key);
  let entry = memory[k];
  if (!entry) {
    try {
      const raw = wx.getStorageSync(k);
      entry = (raw && typeof raw === 'object' && 'v' in raw) ? raw : null;
      if (entry) memory[k] = entry;
    } catch (e) {
      entry = null;
    }
  }
  if (!_alive(entry, o.version != null ? o.version : null)) {
    if (entry) remove(key);
    return 'default' in o ? o.default : null;
  }
  return entry.v;
}

/** 写缓存。opts: { ttl, version } */
function set(key, value, opts) {
  const k = _key(key);
  const entry = _wrap(value, opts);
  memory[k] = entry;
  try { wx.setStorageSync(k, entry); } catch (e) {}
  return value;
}

/** 读-改-写，避免各处自己拼 get+set */
function update(key, updater, opts) {
  const cur = get(key, opts);
  const next = typeof updater === 'function' ? updater(cur) : updater;
  return set(key, next, opts);
}

/** 是否存在有效缓存（区别于值为 false / 0 的情况） */
function has(key, opts) {
  const o = Object.assign({}, opts || {}, { default: undefined });
  return get(key, o) !== undefined;
}

/** 删除单个缓存 key */
function remove(key) {
  const k = _key(key);
  delete memory[k];
  try { wx.removeStorageSync(k); } catch (e) {}
}

/**
 * 批量失效。传 key 数组 → 删指定；不传 → 清本模块所有缓存。
 * 注意只清 PREFIX 前缀，不动业务自己的 storage（如 token、careInfo）。
 */
function invalidate(keys) {
  const list = Array.isArray(keys) ? keys.map(_key) : Object.keys(memory);
  list.forEach((k) => {
    delete memory[k];
    try { wx.removeStorageSync(k); } catch (e) {}
  });
}

module.exports = { get, set, update, has, remove, invalidate, PREFIX };
