// utils/contract-claim.js
// 2026-11-15：家属「绑定长者姓名 → 按姓名刷合同 → 签前核对 → 认领」的共用逻辑。
// 家属中心与合同列表两个入口都调这里，保证防同名同姓的规则只有一份、不会走偏。
const api = require('./api');

function fmtTime(s) {
  return s ? String(s).replace('T', ' ').slice(0, 16) : '';
}

// 后端已脱敏，这里只补一个可读时间，不做任何正文/文件/签名处理
function decorateCandidates(list) {
  return (Array.isArray(list) ? list : []).map(c => Object.assign({}, c, { createdText: fmtTime(c.created_at) }));
}

/**
 * 弹核对层 → 家属确认「是我家老人」 → 服务端二次校验并认领 → 跳签署页
 * 服务端会再比一次「合同 elder_name === 本人绑定姓名」，前端传值不算数，防篡改。
 * @param {object} c 候选合同（needConfirm: true）
 * @param {string} boundName 当前绑定的长者姓名
 * @returns Promise<boolean> 是否成功认领
 */
function confirmAndClaim(c, boundName) {
  return new Promise((resolve) => {
    if (!c || !c.id) { resolve(false); return; }
    const name = c.elder_name || boundName || '';
    wx.showModal({
      title: '请核对是不是您家老人',
      content: `长者姓名：${name}\n合同编号：${c.contract_no || ''}\n发起时间：${fmtTime(c.created_at)}\n\n同名同姓较常见，确认无误后再签署。`,
      confirmText: '确认，去签署',
      cancelText: '不是我家老人',
      success: async (r) => {
        if (!r.confirm) { resolve(false); return; }
        wx.showLoading({ title: '核对中...' });
        try {
          await api.claimContractByName(c.id, name);
          wx.hideLoading();
          wx.navigateTo({ url: '/pages/contracts/detail/detail?id=' + c.id });
          resolve(true);
        } catch (err) {
          wx.hideLoading();
          wx.showModal({ title: '无法认领', content: (err && err.message) || '请稍后重试', showCancel: false });
          resolve(false);
        }
      },
      fail: () => resolve(false),
    });
  });
}

module.exports = { fmtTime, decorateCandidates, confirmAndClaim };
