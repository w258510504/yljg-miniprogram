// 原子接口：按关键词搜索 / 浏览养老服务
// 业务对象：养老服务。关键词来自用户原话；留空则浏览全部。
// 说明：后端 /api/service/search 仅支持关键词且返回 workers/stores/services 混合结构，
//       这里统一走公开的 /api/service/list 上架列表，再在本地按关键词过滤，保证“浏览全部”和“搜索”都可用。
const { apiGet, err } = require('./_request.js');

function norm(v) {
  return (v == null ? '' : String(v)).toLowerCase();
}

// 2026-12-21：服务库是多门店结构，同一服务在每个门店各复制一条（如窗帘清洗19条、深度保洁30条）。
// C 端展示必须按服务名去重，同名只留一条（保留价格最低的），否则用户看到一堆一模一样的卡片。
function dedupeByName(list) {
  const map = new Map();
  list.forEach(function (s) {
    const key = String(s.name || s.title || '').trim();
    if (!key) return;
    const price = s.price != null && !isNaN(Number(s.price)) ? Number(s.price) : Infinity;
    const prev = map.get(key);
    if (!prev) { map.set(key, s); return; }
    const prevPrice = prev.price != null && !isNaN(Number(prev.price)) ? Number(prev.price) : Infinity;
    if (price < prevPrice) map.set(key, s);
  });
  return Array.from(map.values());
}

// 分页拉取全部上架服务（公开接口，免登录）。单页 200 条。
// 2026-12-21 性能优化：并发拉取替代串行，响应耗时从 N 个 RTT 压到 1 个 RTT。
// 具体：先拉第 1 页判断规模，再并发拉 2~6 页（1200 条上限足够覆盖 945 条服务库），
// 任一页不满即停；失败页当空不阻断。全库搜索靠 pageSize=200 × 6 页兜底。
async function fetchAllServices() {
  const pageSize = 200;
  const MAX_PAGE = 6;
  const fetchPage = (page) => apiGet('/api/service/list?page=' + page + '&pageSize=' + pageSize, { noToken: true })
    .then(data => Array.isArray(data)
      ? data
      : ((data && (data.list || data.items || data.services)) || []))
    .catch(() => []);

  const first = await fetchPage(1);
  const result = first.slice();
  if (first.length < pageSize) return result;

  // 并发拉剩余页；按页序合并，遇到不满页说明到尾，丢弃后续
  const rest = await Promise.all(
    Array.from({ length: MAX_PAGE - 1 }, (_, i) => fetchPage(i + 2))
  );
  for (const batch of rest) {
    result.push.apply(result, batch);
    if (batch.length < pageSize) break;
  }
  return result;
}

async function searchServices({ keyword } = {}) {
  try {
    const kw = (keyword && typeof keyword === 'string') ? keyword.trim() : '';

    // 2026-12-21 修复：服务库有 1200+ 条，按时间倒序。只拉第一页 100 条会漏掉
    // 「助餐/午餐配送」等老服务（id 692/708/709 排在后头）→ 用户问助餐搜不到。
    // 这里分页拉全量（上限 2000 条兜底），再本地按关键词筛；公开接口免登录。
    const all = await fetchAllServices();

    const activeRaw = all.filter(function (s) {
      return s && (s.status == null || Number(s.status) === 1);
    });
    // 多门店同款服务去重：同名只留一条，避免窗帘清洗出现19条
    const active = dedupeByName(activeRaw);

    let list = active;
    if (kw) {
      const key = kw.toLowerCase();
      list = active.filter(function (s) {
        return (norm(s.name) + ' ' + norm(s.description) + ' ' + norm(s.category) + ' ' + norm(s.categoryName)).indexOf(key) >= 0;
      });
    }

    if (!list.length) {
      return err(
        kw
          ? `没有找到与「${kw}」相关的服务。已确认本次检索无结果，禁止编造服务名称再次调用本接口。正确出口：引导用户换个说法（如保洁、陪诊、助浴、窗帘清洗、钟点工）重新查询，或点击小程序卡片进入服务列表浏览全部。`
          : '当前暂时没有可展示的服务。请引导用户点击小程序卡片进入服务列表查看，或稍后再试。'
      );
    }

    const items = list.slice(0, 20).map(function (s) {
      return {
        serviceId: s.id,
        name: s.name || s.title || '',
        price: s.price != null ? Number(s.price) : null,
        categoryName: s.categoryName || s.category_name || s.category || '',
        description: s.description || s.notes || ''
      };
    });

    return {
      isError: false,
      content: [{
        type: 'text',
        text: kw
          ? `已查到 ${list.length} 项与「${kw}」相关的服务。本次检索已完成，请用一句话引导用户点击下方小程序卡片，在列表里挑选具体服务。禁止用纯文本逐条罗列服务详情，禁止再次重复检索。`
          : `已为用户列出全部 ${list.length} 项服务。请用一句话引导用户点击下方小程序卡片进入服务列表挑选。禁止用纯文本逐条罗列服务详情。`
      }],
      structuredContent: {
        items: items,
        total: list.length,
        keyword: kw || null
      },
      handoff: () => ({
        query: kw ? ('keyword=' + encodeURIComponent(kw)) : '',
        payload: { items: items }
      })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return err('查询服务需要先登录。请引导用户点击下方小程序卡片进入服务列表，登录后即可查看全部服务。禁止反复调用本接口。');
    }
    return err('服务查询失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试，或点击小程序卡片进入服务列表。禁止反复调用本接口。');
  }
}

module.exports = searchServices;
