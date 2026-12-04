// utils/reward-config.js
// 全站积分口径单一来源（2026-12-04 封版）
//
// 为什么有这个文件：《签到裂变_逐页流程与文案规划_20261204》第 1 步——
// 此前「邀请新用户」在三个页面显示三套数字（100/300、20/30、60），
// 用户看到三个数必然投诉。现在所有分值一律从后端 /api/points/reward-config 读，
// 接口异常时用下面的封版兜底值（与后端 REWARD_CONFIG_DEFAULTS 一致）。
// 禁止在任何页面再写死第二套数字。
const api = require('./api');

// 2026-12-04 老吴封版口径（兜底值，正常情况下以后端下发为准）
const FALLBACK = {
  checkin: { daily: 5 },
  new_user: { register: 60, activate: 20, first_order: 40 },
  lead: { visit: 100, deal: 300 },
  activity: { note: '到场参加完、签到满1小时才发放', range: '20~130' },
  volunteer: { per_hour: 60 },
  redeem: { footbath: 50, moxa: 50, member_month: 450 },
  point_per_yuan: 10,
  invite_daily_cap: 3,
  freeze: { invite_hours: 168, share_hours: 24 },
};

const CACHE_KEY = 'reward_config_cache';
const CACHE_TTL = 30 * 60 * 1000; // 30 分钟，后台改价后最多半小时生效

let memoryCache = null;
let fetching = null;

/**
 * 拉取全站积分口径（内存缓存 → 本地缓存 30 分钟 → 后端）
 * @returns {Promise<Object>} 口径对象，结构同 FALLBACK
 */
function getConfig() {
  if (memoryCache) return Promise.resolve(memoryCache);
  try {
    const cached = wx.getStorageSync(CACHE_KEY);
    if (cached && cached.ts && (Date.now() - cached.ts) < CACHE_TTL && cached.data) {
      memoryCache = cached.data;
      return Promise.resolve(memoryCache);
    }
  } catch (e) {}
  if (fetching) return fetching;
  fetching = api.request({ url: '/api/points/reward-config', method: 'GET' })
    .then((data) => {
      const merged = deepMerge(deepClone(FALLBACK), data || {});
      memoryCache = merged;
      try { wx.setStorageSync(CACHE_KEY, { ts: Date.now(), data: merged }); } catch (e) {}
      return merged;
    })
    .catch(() => {
      // 接口异常用封版兜底，不打扰长者
      memoryCache = deepClone(FALLBACK);
      return memoryCache;
    })
    .finally(() => { fetching = null; });
  return fetching;
}

/**
 * 同步拿兜底口径（不等待网络）——渲染弹窗首帧用，
 * 后端口径到达后由调用方刷新。
 */
function getFallback() {
  return deepClone(FALLBACK);
}

/**
 * 按「就近目标」挑权益：泡脚 50 → 会员卡 450 →（更高去商城逛）
 * 规划 C：把大目标翻译成「还差几个人」。
 * @param {number} balance 当前积分
 * @returns {{name:string, points:number, gap:number}|null} gap=0 表示已够
 */
function pickTarget(balance) {
  return getConfig().then((c) => {
    const b = Number(balance) || 0;
    const ladder = [
      { name: '泡脚一次', key: 'footbath' },
      { name: '门店会员卡（月卡）', key: 'member_month' },
    ];
    for (const it of ladder) {
      const pts = Number(c.redeem && c.redeem[it.key]) || 0;
      if (pts > 0 && b < pts) {
        return { name: it.name, points: pts, gap: pts - b };
      }
    }
    return null; // 积分已够所有固定档，引导去商城
  });
}

/**
 * 还差 X 分需要邀几位好友（向上取整，按邀请注册分算）
 */
function inviteNeeded(gap) {
  return getConfig().then((c) => {
    const per = Number(c.new_user && c.new_user.register) || FALLBACK.new_user.register;
    return Math.max(1, Math.ceil(Number(gap) / per));
  });
}

/**
 * 弹窗第 3 行文案：距「泡脚一次」还差 15 分；已够则返回 ''
 */
async function gapLine(balance) {
  const target = await pickTarget(balance);
  if (!target) return '';
  return '距「' + target.name + '」还差 ' + target.gap + ' 分';
}

/**
 * 弹窗第 4 行文案：邀 1 位新用户 +60 分，还差 6 位
 */
async function inviteLine(balance) {
  const target = await pickTarget(balance);
  if (!target) return '';
  const n = await inviteNeeded(target.gap);
  const cfg = await getConfig();
  const per = Number(cfg.new_user && cfg.new_user.register) || 60;
  return '邀 ' + n + ' 位新用户 +' + per + ' 分即可够';
}

function deepClone(o) {
  return JSON.parse(JSON.stringify(o));
}

function deepMerge(base, patch) {
  const out = base;
  for (const k of Object.keys(patch || {})) {
    const v = patch[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      deepMerge(base[k], v);
    } else if (v !== undefined && v !== null && v !== '') {
      out[k] = v;
    }
  }
  return out;
}

module.exports = {
  getConfig,
  getFallback,
  pickTarget,
  inviteNeeded,
  gapLine,
  inviteLine,
  FALLBACK,
};
