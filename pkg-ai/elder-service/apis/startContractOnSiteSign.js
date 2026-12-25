// 原子接口：打开现场合同签署页（员工端，上门现场录入信息完成签署）
// 场景：工作人员上门现场录入信息完成签署。本接口只核对合同编号并交接给
// 「现场签署」页面：页面内由工作人员点「开始现场签署」生成一次性凭证，登记签署人信息，
// 再由签署人本人在页面内手写签名完成签署。AI 不代签、不自动提交签名。
const { err } = require('./_request.js');

async function startContractOnSiteSign({ contractId } = {}) {
  const id = Number(contractId);
  if (!contractId || !isFinite(id) || id <= 0) {
    return err('缺少合同编号 contractId。请先调用 getPendingContracts 拿到待签合同的 contractId，禁止编造。');
  }
  return {
    isError: false,
    content: [{
      type: 'text',
      text: `已打开合同 ${id} 的现场签署页。请工作人员在页面内核对合同信息、填写现场签署人信息并点击开始现场签署，由签署人本人手写签名完成合同签署；助手不代为签字。`
    }],
    structuredContent: { contractId: id, needSign: true, page: 'pages/staff-contracts/on-site-sign/on-site-sign' },
    handoff: () => ({ query: 'id=' + id, payload: { contractId: id } })
  };
}

module.exports = startContractOnSiteSign;
