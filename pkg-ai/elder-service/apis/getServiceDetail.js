// 原子接口：查看某项养老服务的详情与价格
// 前置：serviceId 必须来自 searchServices 的返回，禁止编造。
//
// 2026-12-25 出参校验修复：/api/service/detail/:id 返回的 price 是 DECIMAL 字符串（如 "120.00"），
// 旧代码原样塞进 structuredContent，与 mcp.json 里 number 类型的 outputSchema 冲突 → 接口质量扣分。
// 这里统一转成 number，pricePoints/unit/duration 一并带出，供 AI 直接回答价格、时长、积分抵扣。
const { apiGet, err } = require('./_request.js');

function toNum(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

async function getServiceDetail({ serviceId } = {}) {
  if (!serviceId && serviceId !== 0) {
    return Object.assign(err('缺少服务编号。请先调用 searchServices 拿到具体服务的 serviceId，禁止编造编号。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
  const sid = Number(serviceId);
  try {
    const s = await apiGet('/api/service/detail/' + encodeURIComponent(String(serviceId)), { noToken: true });

    if (!s || (!s.name && !s.title)) {
      return Object.assign(
        err(`没有查到编号为 ${serviceId} 的服务。禁止编造服务详情或换号重试。正确出口：先调用 searchServices 重新检索，拿到真实 serviceId 后再看详情。`),
        { handoff: () => ({ query: '', payload: {} }) }
      );
    }

    const detail = {
      serviceId: s.id != null && isFinite(Number(s.id)) ? Number(s.id) : (isFinite(sid) ? sid : 0),
      name: String(s.name || s.title || ''),
      categoryName: String(s.categoryName || s.category_name || s.category || ''),
      description: String(s.description || s.notes || ''),
      unit: String(s.unit || '')
    };
    const price = toNum(s.price != null ? s.price : s.price_cash);
    if (price != null) detail.price = price;
    const priceCash = toNum(s.price_cash);
    if (priceCash != null) detail.priceCash = priceCash;
    const pricePoints = toNum(s.price_points != null ? s.price_points : s.points);
    if (pricePoints != null) detail.pricePoints = pricePoints;
    if (s.duration) detail.duration = String(s.duration);

    return {
      isError: false,
      content: [{
        type: 'text',
        text: `已查到「${detail.name}」的详情` + (price != null ? `，价格 ${price} 元${detail.unit ? '/' + detail.unit : ''}` : '') +
          (pricePoints != null ? `，积分价 ${pricePoints} 分（10 积分=1 元）` : '') +
          (detail.duration ? `，服务时长约 ${detail.duration}` : '') +
          (detail.description ? `；服务内容：${String(detail.description).slice(0, 200)}` : '') +
          `。用户问到价格、包含什么、要做多久时，必须直接按上面返回的价格/时长/内容回答（时长看 duration，没返回时长就说明以门店确认为准，不要拿预约日期代替时长）；再引导用户点击下方小程序卡片进入服务详情页查看完整介绍并预约。禁止编造未返回的信息；预约动作在小程序页面内完成。`
      }],
      structuredContent: detail,
      handoff: () => ({
        query: 'id=' + encodeURIComponent(String(detail.serviceId)),
        payload: detail
      })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(err('查看服务详情需要先登录。请引导用户点击小程序卡片进入服务详情页。禁止反复调用本接口。'), {
        handoff: () => ({ query: '', payload: {} })
      });
    }
    return Object.assign(err('查询服务详情失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试或点击小程序卡片进入服务详情。禁止反复调用本接口。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
}

module.exports = getServiceDetail;
