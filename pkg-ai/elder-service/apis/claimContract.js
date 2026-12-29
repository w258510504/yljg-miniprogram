// 原子接口：认领服务合约（家属/老人签署端）
// 场景：用户在合约列表中选定待认领合约，认领并进入签署（签署由本人在页面内手写完成）。
// 动作：POST /api/contracts/my/claim（家属 token）——一次性签约凭证来自机构转发链接，
// 只认用户显式提供的 contractNo + claimCode；AI 不代签、不自动发起签署。
const { apiFamilyPost, err, notice } = require('./_request.js');

async function claimContract({ contractNo, claimCode } = {}) {
  const no = String(contractNo || '').trim();
  const code = String(claimCode || '').trim().toUpperCase();
  if (!no || !code) {
    return Object.assign(err('认领合约需要机构发来的一次性签约凭证（合同编号 + 认领码），当前缺少凭证。请勿编造，点击下方卡片进入「我的合约」页，从机构转发的小程序卡片进入签署链接即可自动认领。'), {
      handoff: () => ({ query: '', payload: { needVoucher: true } })
    });
  }
  try {
    const data = (await apiFamilyPost('/api/contracts/my/claim', { contract_no: no, claim_code: code })) || {};
    const result = { contractId: Number(data.id || data.contractId || 0) || undefined, claimed: true, message: String(data.message || '认领成功，合同已绑定到您的账号') };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `合同 ${no} 已认领并绑定到您的账号。请引导用户点击下方卡片进入合同页核对合同内容，由本人手写签名完成签署（助手不代签）。`
      }],
      structuredContent: result,
      handoff: () => (result.contractId ? { path: '/pages/contracts/detail/detail', query: 'id=' + result.contractId, payload: result } : { query: '', payload: result })
    };
  } catch (e) {
    // 2026-12-29：带合同编号+认领码时直接落「打开合同」认领页（展示该合同摘要与登录/登记入口）
    const claimHandoff = () => ({ path: '/pages/contracts/claim/claim', query: 'no=' + encodeURIComponent(no) + '&code=' + encodeURIComponent(code), payload: { contractNo: no } });
    if (e && e.code === 401) {
      return Object.assign(notice('未能认领合约：认领合约需要先登录家属/长者账号（本次未认领成功）。请如实告知用户需先登录，并引导点击下方卡片进入该合同的认领页，登录/登记后即可认领并签署；禁止声称已认领。'), { handoff: claimHandoff });
    }
    return Object.assign(err('认领合约失败：' + (e && e.message || '链接已失效或已被认领') + '。请引导用户联系机构重新转发，或点击下方卡片进入该合同认领页核对。禁止声称已认领。'), { handoff: claimHandoff });
  }
}

module.exports = claimContract;
