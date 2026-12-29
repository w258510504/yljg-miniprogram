// 原子接口：查看我的服务合约 / 待认领合约（老人/家属签署端）
// 场景：用户在合约列表中查看平台发布的待认领服务合约，了解待签与已签状态。
// 数据源：GET /api/contracts/my（家属签署端 token）；未登录/无合同时给出引导。
const { apiFamilyGet, err, notice } = require('./_request.js');

const STATUS_TEXT = { draft: '待发送', pending: '待签署', signed: '已签署', canceled: '已作废', expired: '已过期', deleted: '已删除' };

async function getMyContracts() {
  try {
    const data = await apiFamilyGet('/api/contracts/my');
    let raw = Array.isArray(data) ? data : ((data && (data.list || data.contracts)) || []);
    if ((!raw || !raw.length) && data && !Array.isArray(data)) { raw = [].concat(Array.isArray(data.pending) ? data.pending : [], Array.isArray(data.signed) ? data.signed : [], Array.isArray(data.others) ? data.others : []); }
    const contracts = (Array.isArray(raw) ? raw : []).slice(0, 30).map(function (c) {
      const s = String(c.status || '');
      return {
        contractId: Number(c.id),
        contractNo: String(c.contract_no || ''),
        title: String(c.title || '养老服务合同'),
        elderName: String(c.elder_name || ''),
        templateType: String(c.template_type || ''),
        status: s,
        statusText: STATUS_TEXT[s] || s,
        createdAt: String(c.created_at || ''),
        signedAt: String(c.signed_at || ''),
        expireAt: String(c.expire_at || '')
      };
    });
    const pending = contracts.filter(function (c) { return c.status === 'pending' || c.status === 'draft'; });
    const candidates = (data && Array.isArray(data.candidates)) ? data.candidates : [];
    if (!contracts.length && !candidates.length) {
      return {
        isError: false,
        content: [{ type: 'text', text: '没有查到你的服务合约。请如实告知用户；若机构发来签署链接，可点击下方卡片进入合同页查看，或联系机构确认是否已发起合同。' }],
        structuredContent: { contracts: [], pendingCount: 0, candidates: [], total: 0 },
        handoff: () => ({ query: '', payload: { contracts: [] } })
      };
    }
    const brief = (pending.length ? pending : contracts).slice(0, 6).map(function (c) { return `${c.title}${c.elderName ? '（' + c.elderName + '）' : ''}·${c.statusText}`; }).join('；');
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `共查到 ${contracts.length} 份合约${pending.length ? '，其中待签署 ' + pending.length + ' 份' : ''}：${brief}。请先告诉用户有没有待签合约、分别是哪几份；签署必须由本人/家属在下方合同页内核对并手写签名，助手不代签、不代为提交。点击下方卡片查看合同列表。`
      }],
      structuredContent: { contracts: contracts, pendingCount: pending.length, candidates: candidates, total: contracts.length },
      handoff: () => ({ query: '', payload: { contracts: contracts } })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(notice('未能查看合约：查看我的合约需要先登录家属/长者账号（本次未查到任何合约）。请如实告知用户需先登录，并引导点击下方卡片进入合同页登录后查看；禁止编造合同信息。'), {
        handoff: () => ({ query: '', payload: {} })
      });
    }
    return Object.assign(err('查询我的合约失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入合同页查看。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
}

module.exports = getMyContracts;
