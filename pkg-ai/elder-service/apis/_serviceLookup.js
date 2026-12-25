// 原子接口公共工具：按 serviceId 或服务名查一项服务的价格 / 积分价
// 用于「我积分够不够抵 XX」类问题：先定位到具体服务，再算积分够不够。
const { apiGet } = require('./_request.js');

function toNum(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

// 统一服务详情字段（price 可能是 DECIMAL 字符串，统一转 number）
function normalizeDetail(s, fallbackId) {
  if (!s || (!s.name && !s.title)) return null;
  const price = toNum(s.price != null ? s.price : s.price_cash);
  const pricePoints = toNum(s.price_points != null ? s.price_points : s.points);
  const out = {
    serviceId: Number(s.id != null ? s.id : fallbackId),
    name: String(s.name || s.title || ''),
    unit: String(s.unit || '')
  };
  if (price != null) out.price = price;
  if (pricePoints != null) out.pricePoints = pricePoints;
  if (s.duration) out.duration = String(s.duration);
  return out;
}

/**
 * 按 serviceId 或口语服务名定位一项服务（只读，公开接口）。
 * 不抛错：找不到返回 null，由调用方决定是否回退到积分页。
 */
async function lookupService({ serviceId, serviceName } = {}) {
  const sid = (serviceId != null && serviceId !== '' && isFinite(Number(serviceId))) ? Number(serviceId) : null;
  if (sid != null) {
    try {
      const s = await apiGet('/api/service/detail/' + encodeURIComponent(String(sid)), { noToken: true });
      const d = normalizeDetail(s, sid);
      if (d) return d;
    } catch (e) { /* 继续用名称匹配 */ }
  }
  const kw = String(serviceName || '').trim();
  if (kw) {
    try {
      const data = await apiGet('/api/service/match?keyword=' + encodeURIComponent(kw) + '&limit=3', { noToken: true });
      const list = Array.isArray(data) ? data : ((data && (data.list || data.items)) || []);
      if (list.length) {
        const first = list[0];
        const id = first.id != null ? first.id : first.serviceId;
        if (id != null) {
          try {
            const s = await apiGet('/api/service/detail/' + encodeURIComponent(String(id)), { noToken: true });
            const d = normalizeDetail(s, id);
            if (d) return d;
          } catch (e) { /* 用 match 列表里的字段兜底 */ }
        }
        const fallback = normalizeDetail({
          id: id,
          name: first.name,
          price: first.price != null ? first.price : first.price_cash,
          price_points: first.price_points != null ? first.price_points : first.pricePoints,
          unit: first.unit,
          duration: first.duration
        }, id);
        if (fallback) return fallback;
      }
    } catch (e) { /* 匹配失败按未找到处理 */ }
  }
  return null;
}

// 计算积分够不够抵某项服务：返回可读结论
function calcPointsForService(points, perYuan, svc) {
  if (!svc || svc.price == null) return null;
  const worthYuan = Math.round((points / perYuan) * 100) / 100;
  const needPoints = svc.pricePoints != null ? svc.pricePoints : Math.round(svc.price * perYuan);
  const gapYuan = Math.round(Math.max(0, svc.price - worthYuan) * 100) / 100;
  return {
    serviceId: svc.serviceId,
    name: svc.name,
    price: svc.price,
    unit: svc.unit || '',
    pricePoints: svc.pricePoints != null ? svc.pricePoints : Math.round(svc.price * perYuan),
    pointsBalance: points,
    worthYuan: worthYuan,
    needPoints: needPoints,
    enough: points >= needPoints,
    gapYuan: gapYuan
  };
}

module.exports = { lookupService, calcPointsForService, normalizeDetail, toNum };
