// utils/lcp-config-cache.js
// 长护险客户端 · 规则/阈值配置下发与本地缓存（#19）
// 走 GET /api/lcp-b3/config/delivery?store_id=&since=<版本号>：
//   - 版本未变化（unchanged=true）→ 沿用本地缓存，不重复落盘
//   - 有新版 → 覆盖本地缓存（wx storage key lcp_config_cache_v1）
//   - 断网/接口异常 → 返回上一次缓存（离线也能拿到最近一次规则版本）
// 缓存内容：{ version, config: { modes, rules, geofences, night, thresholds, ttl_sec }, saved_at }

const STORAGE_KEY = 'lcp_config_cache_v1';

function wxObj() { return (typeof wx !== 'undefined' && wx) ? wx : null; }

function readCache() {
  const w = wxObj();
  if (!w) return null;
  try {
    const v = w.getStorageSync(STORAGE_KEY);
    const obj = typeof v === 'string' ? (v ? JSON.parse(v) : null) : v;
    return obj && obj.version ? obj : null;
  } catch (e) { return null; }
}

function writeCache(version, config) {
  const w = wxObj();
  if (!w) return false;
  try {
    w.setStorageSync(STORAGE_KEY, { version: version, config: config || {}, saved_at: Date.now() });
    return true;
  } catch (e) { return false; }
}

/**
 * 拉取配置并更新本地缓存（永不 reject；失败时回退本地缓存或 null）
 * @param {number|string} storeId 门店 id
 * @returns {Promise<{version:string, unchanged:boolean, config:Object, from_cache?:boolean, offline?:boolean}|null>}
 */
function refresh(storeId) {
  const cur = readCache();
  let api;
  try { api = require('../../utils/api'); } catch (e) { return Promise.resolve(cur ? Object.assign({ unchanged: true, from_cache: true }, cur) : null); }
  const since = cur && cur.version ? cur.version : '';
  let url = '/api/lcp-b3/config/delivery?store_id=' + encodeURIComponent(storeId || '');
  if (since) url += '&since=' + encodeURIComponent(since);
  return api.request({ url: url, method: 'GET', staffToken: true })
    .then((out) => {
      if (!out) return cur ? Object.assign({ unchanged: true, from_cache: true }, cur) : null;
      if (out.unchanged) {
        const ver = out.version || (cur && cur.version) || '';
        // 本地没缓存却被服务端告知「未变化」：当成需要重拉，下次 since 留空
        if (!cur) return { version: ver, unchanged: true, config: out.config || {} };
        return { version: cur.version, unchanged: true, config: cur.config || {} };
      }
      const ver = String(out.version || '');
      if (!ver) return cur ? Object.assign({ unchanged: true, from_cache: true }, cur) : null;
      writeCache(ver, out.config || {});
      return { version: ver, unchanged: false, config: out.config || {} };
    })
    .catch(() => {
      // 断网/接口异常：回退本地缓存，不阻断业务
      return cur ? { version: cur.version, unchanged: true, config: cur.config || {}, from_cache: true, offline: true } : null;
    });
}

/** 取本地缓存（不发请求） */
function getCached() { return readCache(); }

function clearCache() {
  const w = wxObj();
  if (!w) return;
  try { w.removeStorageSync(STORAGE_KEY); } catch (e) {}
}

module.exports = { STORAGE_KEY, refresh, getCached, clearCache };
