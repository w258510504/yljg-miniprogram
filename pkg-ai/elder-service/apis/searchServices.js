// 原子接口：按关键词搜索 / 浏览养老服务
// 业务对象：养老服务。关键词来自用户原话；留空则浏览全部。
const { apiGet, err } = require('./_request.js');

async function searchServices({ keyword } = {}) {
  try {
    const hasKw = !!(keyword && typeof keyword === 'string' && keyword.trim());
    const url = '/api/service/search?keyword=' + encodeURIComponent(hasKw ? keyword.trim() : '');
    const data = await apiGet(url);

    // 兼容后端返回数组或 {list:[...]} / {items:[...]}
    const list = Array.isArray(data)
      ? data
      : (data && (data.list || data.items || data.services)) || [];

    if (!list.length) {
      return err(
        hasKw
          ? `没有找到与「${keyword}」相关的服务。已确认本次检索无结果，禁止编造服务名称再次调用本接口。正确出口：引导用户换个说法（如保洁、陪诊、助浴、窗帘清洗、钟点工）重新查询，或点击小程序卡片进入服务列表浏览全部。`
          : '当前暂时没有可展示的服务。请引导用户点击小程序卡片进入服务列表查看，或稍后再试。'
      );
    }

    // structuredContent 给模型理解（精简）
    const items = list.slice(0, 20).map(function (s) {
      return {
        serviceId: s.id,
        name: s.name || s.title || '',
        price: s.price != null ? s.price : null,
        categoryName: s.categoryName || s.category_name || '',
        description: s.description || s.notes || ''
      };
    });

    return {
      isError: false,
      content: [{
        type: 'text',
        text: hasKw
          ? `已查到 ${list.length} 项与「${keyword}」相关的服务。本次检索已完成，请用一句话引导用户点击下方小程序卡片，在列表里挑选具体服务。禁止用纯文本逐条罗列服务详情，禁止再次重复检索。`
          : `已为用户列出全部 ${list.length} 项服务。请用一句话引导用户点击下方小程序卡片进入服务列表挑选。禁止用纯文本逐条罗列服务详情。`
      }],
      structuredContent: {
        items: items,
        total: list.length,
        keyword: hasKw ? keyword.trim() : null
      },
      handoff: {
        query: hasKw ? ('keyword=' + encodeURIComponent(keyword.trim())) : '',
        payload: { items: items }
      }
    };
  } catch (e) {
    if (e && e.code === 401) {
      return err('查询服务需要先登录。请引导用户点击下方小程序卡片进入服务列表，登录后即可查看全部服务。禁止反复调用本接口。');
    }
    return err('服务查询失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试，或点击小程序卡片进入服务列表。禁止反复调用本接口。');
  }
}

module.exports = searchServices;
