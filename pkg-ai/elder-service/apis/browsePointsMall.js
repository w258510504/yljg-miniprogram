// 原子接口：浏览积分商城适老商品（选定积分商品）
// 场景：用户浏览积分商城，选定适老商品后用积分提交兑换。
// 数据源：GET /api/mall/products/list（公开只读，只返回上架商品）
const { apiGet, err } = require('./_request.js');

function toNum(v) { const n = Number(v); return isFinite(n) ? n : null; }

async function browsePointsMall({ keyword, categoryId } = {}) {
  try {
    const qs = ['page=1', 'pageSize=30'];
    if (keyword) qs.push('keyword=' + encodeURIComponent(String(keyword).trim()));
    if (categoryId != null && categoryId !== '') qs.push('categoryId=' + encodeURIComponent(String(categoryId)));
    const data = await apiGet('/api/mall/products/list?' + qs.join('&'), { noToken: true });
    const raw = (data && (data.list || data.items || data.products || data.rows)) || (Array.isArray(data) ? data : []);
    const list = (Array.isArray(raw) ? raw : []).slice(0, 30).map(function (p) {
      const points = toNum(p.price_points != null ? p.price_points : (p.points != null ? p.points : p.points_cost));
      const cash = toNum(p.price != null ? p.price : p.price_cash);
      const item = {
        productId: Number(p.id),
        name: String(p.name || ''),
        subtitle: String(p.subtitle || ''),
        category: String(p.category || ''),
        stock: p.stock != null ? Number(p.stock) : (p.inventory != null ? Number(p.inventory) : undefined),
        pointsPrice: points || 0
      };
      if (cash != null) item.cashPrice = cash;
      return item;
    });
    const kw = String(keyword || '').trim();
    if (!list.length) {
      return {
        isError: false,
        content: [{ type: 'text', text: `积分商城里没有查到${kw ? '「' + kw + '」相关的' : ''}上架商品。请如实告知用户，可点击下方卡片进入积分商城浏览全部商品。` }],
        structuredContent: { products: [], total: 0, keyword: kw },
        handoff: () => ({ query: kw ? ('keyword=' + encodeURIComponent(kw)) : '', payload: { products: [] } })
      };
    }
    const brief = list.slice(0, 6).map(function (g) { return `${g.name}（${g.pointsPrice}积分${g.cashPrice != null ? '/' + g.cashPrice + '元' : ''}）`; }).join('、');
    // 用户点名具体商品（唯一命中，或名称精确匹配关键词）时，通过 handoff.path 动态落到该商品详情页，
    // 仅改 query 无效：mcp.json 静态 pagePath 是 /pages/market/market 商城首页，不认 productId（2026-12-28 评测关联性差根因）。
    const exact = kw ? list.find(function (g) { return g.name === kw || g.name.indexOf(kw) >= 0 || kw.indexOf(g.name) >= 0; }) : null;
    const single = exact || (kw && list.length === 1 ? list[0] : null);
    const handoffQuery = single ? ('id=' + single.productId) : (kw ? ('keyword=' + encodeURIComponent(kw)) : '');
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `积分商城共查到 ${list.length} 件商品：${brief}${list.length > 6 ? ' 等' : ''}。请先直接说出用户问到的商品名与所需积分，再引导点击下方卡片查看商品详情并提交积分兑换（兑换下单请调用 redeemPointsProduct，或在小程序商品页确认收货地址后提交）。`
      }],
      structuredContent: { products: list, total: list.length, keyword: kw },
      handoff: () => single
        ? { path: '/pages/product-detail/product-detail', query: handoffQuery, payload: { products: list, focus: single.productId } }
        : { query: handoffQuery, payload: { products: list } }
    };
  } catch (e) {
    return Object.assign(err('查询积分商城失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入积分商城查看。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
}

module.exports = browsePointsMall;
