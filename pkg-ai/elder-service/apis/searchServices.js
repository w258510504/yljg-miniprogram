// 原子接口：按关键词搜索 / 浏览养老服务
// 业务对象：养老服务列表。关键词来自用户原话；留空则浏览全部。
//
// 2026-12-25 AI 评测修复（回复与落地页不匹配主因）：
//   1) 改走服务端 /api/service/match（同义词 + 词序模糊 + 多词分别命中 + 同名去重），
//      解决「洗衣机全拆洗」「代取检查报告」「擦玻璃」「洗衣服和熨烫」「个人清洁和助餐」搜不到/推错；
//   2) 响应从「多次分页拉全库」变为 1 次请求，接口耗时大幅下降；
//   3) 查无结果也返回 handoff（带关键词的小程序卡片），不再出现「调了接口却没触发页面接力」；
//   4) 出参严格按 mcp.json 的 outputSchema 输出（price 统一 number，keyword 永远 string）。
const { apiGet, err } = require('./_request.js');

function toNum(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

async function searchServices({ keyword } = {}) {
  const kw = (keyword && typeof keyword === 'string') ? keyword.trim() : '';
  const buildHandoff = (items) => () => ({
    query: kw ? ('keyword=' + encodeURIComponent(kw)) : '',
    payload: { items: items, total: items.length, keyword: kw }
  });

  try {
    const data = await apiGet('/api/service/match?keyword=' + encodeURIComponent(kw) + '&limit=30', { noToken: true });
    const raw = (data && Array.isArray(data.list)) ? data.list : (Array.isArray(data) ? data : []);
    const total = (data && typeof data.total === 'number') ? data.total : raw.length;

    const items = raw.map(function (s) {
      const item = {
        serviceId: Number(s.id),
        name: String(s.name || ''),
        categoryName: String(s.categoryName || s.category || ''),
        unit: String(s.unit || ''),
        description: String(s.description || '').slice(0, 150)
      };
      const price = toNum(s.price != null ? s.price : s.price_cash);
      if (price != null) item.price = price;
      const pricePoints = toNum(s.price_points);
      if (pricePoints != null) item.pricePoints = pricePoints;
      return item;
    });

    if (!items.length) {
      return {
        isError: false,
        content: [{
          type: 'text',
          text: kw
            ? `服务库中没有查到与「${kw}」匹配的养老服务项目。请如实告诉用户暂时没有这项服务（不要编造服务名或价格），可建议换个说法（如保洁、个人清洁、助餐、陪诊、家电清洗、管道疏通）或点击下方小程序卡片浏览全部 ${total || 62} 项服务；禁止再用空关键词调用本接口、把全部服务当替代项目逐条列出。用户还问了附近门店或积分抵扣时要逐项回应（门店以 findNearbyStores 为准，积分规则用 getPointsRules 查）。`
            : '当前暂时没有可展示的服务。请引导用户点击下方小程序卡片进入服务列表查看，或稍后再试。'
        }],
        structuredContent: { items: [], total: 0, keyword: kw },
        handoff: buildHandoff([])
      };
    }

    const brief = items.slice(0, 8).map(function (x) {
      return x.name + (x.price != null ? '（' + x.price + '元' + (x.unit ? '/' + x.unit : '') + '）' : '');
    }).join('、');
    return {
      isError: false,
      content: [{
        type: 'text',
        text: kw
          ? `已查到 ${total} 项与「${kw}」相关的服务：${brief}${total > 8 ? ' 等' : ''}。请先用 1～2 句话直接回答用户的提问（价格、对比哪个便宜等，严格按 structuredContent 里的真实价格），再引导用户点击下方小程序卡片在列表里挑选、查看详情或预约。禁止编造未返回的服务或价格。`
          : `已为用户列出全部 ${total} 项服务（如：${brief} 等）。请用一句话概括并引导用户点击下方小程序卡片进入服务列表挑选，具体价格以 structuredContent 为准。禁止编造未返回的服务或价格。`
      }],
      structuredContent: { items: items, total: total, keyword: kw },
      handoff: () => {
        const top = items[0];
        // 2026-12-29：精准命中且结果很少（如「上门洗衣」）直接落该服务详情页，避免列表页排序把别的服务放前面
        if (items.length <= 3 && kw && top && String(top.name || '').indexOf(kw) >= 0) {
          return { path: '/pages/service-detail/service-detail', query: 'id=' + encodeURIComponent(String(top.serviceId)), payload: { items: items, total: total, keyword: kw, focus: top.serviceId } };
        }
        return { query: kw ? ('keyword=' + encodeURIComponent(kw)) : '', payload: { items: items, total: items.length, keyword: kw } };
      }
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(err('查询服务需要先登录。请引导用户点击下方小程序卡片进入服务列表，登录后即可查看全部服务。禁止反复调用本接口。'), { handoff: buildHandoff([]) });
    }
    return Object.assign(err('服务查询失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试，或点击小程序卡片进入服务列表。禁止反复调用本接口。'), { handoff: buildHandoff([]) });
  }
}

module.exports = searchServices;
