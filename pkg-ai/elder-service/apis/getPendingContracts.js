// 原子接口：查看待签/已签的养老服务合同（员工端）
// 场景：工作人员查看名下待签的服务合同，再上门现场录入信息完成签署。
// 数据源：GET /api/contracts（员工 token，按门店隔离）。
const { apiStaffGet, err, notice } = require('./_request.js');

const STATUS_TEXT = { draft: '待发送（草稿）', pending: '待签署', signed: '已签署', canceled: '已作废', expired: '已过期', deleted: '已删除' };

async function getPendingContracts({ status, keyword } = {}) {
  try {
    const qs = [];
    if (status) qs.push('status=' + encodeURIComponent(status));
    if (keyword) qs.push('keyword=' + encodeURIComponent(keyword));
    const data = await apiStaffGet('/api/contracts' + (qs.length ? '?' + qs.join('&') : ''));
    const raw = Array.isArray(data) ? data : ((data && data.list) || []);
    const list = raw.filter(function (c) {
      const s = String(c.status || '');
      return !status ? (s !== 'deleted' && s !== 'signed' && s !== 'canceled' && s !== 'expired') : true;
    }).slice(0, 30).map(function (c) {
      const s = String(c.status || '');
      return {
        contractId: Number(c.id),
        contractNo: String(c.contract_no || ''),
        title: String(c.title || '服务合同'),
        elderName: String(c.elder_name || ''),
        signerName: String(c.signer_name || ''),
        status: s,
        statusText: STATUS_TEXT[s] || s,
        createdAt: String(c.created_at || ''),
        expireAt: String(c.expire_at || '')
      };
    });
    if (!list.length) {
      return {
        isError: false,
        content: [{ type: 'text', text: '当前没有查到待签的服务合同。请如实告知用户；如需查看全部合同（含已签），可点击下方卡片进入员工合同管理页。' }],
        structuredContent: { contracts: [], total: 0 },
        handoff: () => ({ query: '', payload: { contracts: [] } })
      };
    }
    const brief = list.slice(0, 8).map(function (c) { return `${c.elderName || c.signerName || c.contractNo}·${c.title}（${c.statusText}）`; }).join('；');
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `当前共有 ${list.length} 份合同：${brief}${list.length > 8 ? ' 等' : ''}。请先直接用 1～2 句话告诉用户待签合同是哪几位老人的、什么状态；要上门现场签署时，用 contractId 调用 startContractOnSiteSign 获取签署页（由工作人员/家属在页面内核对并手写签名，AI 不代签）。点击下方卡片进入员工合同管理页。`
      }],
      structuredContent: { contracts: list, total: list.length },
      handoff: () => ({ query: '', payload: { contracts: list } })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(notice('未能查看服务合同：查看服务合同需要员工身份登录（本次未查询到任何合同）。请如实告知用户需先用员工账号登录，并引导点击下方卡片进入员工合同管理页登录后查看；禁止编造合同内容。'), {
        handoff: () => ({ query: '', payload: {} })
      });
    }
    return Object.assign(err('查询服务合同失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入员工合同管理页查看。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
}

module.exports = getPendingContracts;
