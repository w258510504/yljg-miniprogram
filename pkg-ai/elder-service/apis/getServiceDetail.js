// 原子接口：查看某项养老服务的详情与价格
// 前置：serviceId 必须来自 searchServices 的返回，禁止编造。
const { apiGet, err } = require('./_request.js');

async function getServiceDetail({ serviceId } = {}) {
  if (!serviceId) {
    return err('缺少服务编号。请先调用 searchServices 拿到具体服务的 serviceId，禁止编造编号。');
  }
  try {
    const s = await apiGet('/api/service/detail/' + encodeURIComponent(serviceId), { noToken: true });

    if (!s || (!s.name && !s.title)) {
      return err(`没有查到编号为 ${serviceId} 的服务。禁止编造服务详情或换号重试。正确出口：先调用 searchServices 重新检索，拿到真实 serviceId 后再看详情。`);
    }

    const detail = {
      serviceId: s.id != null ? s.id : serviceId,
      name: s.name || s.title || '',
      price: s.price != null ? s.price : null,
      categoryName: s.categoryName || s.category_name || '',
      description: s.description || s.notes || ''
    };

    return {
      isError: false,
      content: [{
        type: 'text',
        text: `已查到「${detail.name}」的详情。请用一句话引导用户点击下方小程序卡片进入服务详情页，查看完整介绍并预约。禁止用纯文本展开详情全文，预约动作请在小程序页面内完成。`
      }],
      structuredContent: detail,
      handoff: () => ({
        query: 'id=' + encodeURIComponent(String(detail.serviceId)),
        payload: detail
      })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return err('查看服务详情需要先登录。请引导用户点击小程序卡片进入服务详情页。禁止反复调用本接口。');
    }
    return err('查询服务详情失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试或点击小程序卡片进入服务详情。禁止反复调用本接口。');
  }
}

module.exports = getServiceDetail;
