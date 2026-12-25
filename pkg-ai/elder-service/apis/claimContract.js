// 原子接口：认领服务合约（家属/老人签署端）
// 场景：用户在合约列表中选定待认领合约，认领并进入签署（签署由本人在页面内手写完成）。
// 动作：POST /api/contracts/my/claim（家属 token）——一次性签约凭证来自机构转发链接，
// 只认用户显式提供的 contractNo + claimCode；AI 不代签、不自动发起签署。
const { apiFamilyPost, err } = require('./_request.js');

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
      handoff: () => ({ query: '', payload: result })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(err('认领合约需要先登录家属/长者账号。请引导用户点击下方卡片进入合同页登录后认领。禁止声称已认领。'), { handoff: () => ({ query: '', payload: {} }) });
    }
    return Object.assign(err('认领合约失败：' + (e && e.message || '链接已失效或已被认领') + '。请引导用户联系机构重新转发，或点击下方卡片进入合同页查看。禁止声称已认领。'), { handoff: () => ({ query: '', payload: {} }) });
  }
}

module.exports = claimContract;
