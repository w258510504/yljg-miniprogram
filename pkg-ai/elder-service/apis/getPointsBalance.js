// 原子接口：查询我的积分余额（私有数据，需登录）
// 未登录时由 apiGetPrivate 走官方隐私授权卡片 + 手机号确认卡片完成登录后重试。
const { apiGetPrivate, err } = require('./_request.js');

async function getPointsBalance() {
  try {
    const data = await apiGetPrivate('/api/points/balance');

    // 兼容 {points:...} / {balance:...} / {points:...} 扁平结构
    let points = null;
    if (typeof data === 'number') points = data;
    else if (data && typeof data === 'object') {
      points = data.points != null ? data.points : (data.balance != null ? data.balance : null);
    }

    if (points == null) {
      return err('暂时读不到积分余额。请引导用户点击小程序卡片进入积分页查看。禁止编造积分数。');
    }

    return {
      isError: false,
      content: [{
        type: 'text',
        text: `当前积分余额为 ${points} 分。请如实告知用户，并引导其点击小程序卡片进入积分页查看明细和可用范围。禁止编造积分数值或兑换比例。`
      }],
      structuredContent: { points: points },
      handoff: () => ({ query: '', payload: { points: points } })
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) {
      return err('查询积分需要先登录。请引导用户点击小程序卡片进入小程序，登录后即可查看积分余额。禁止反复调用本接口。');
    }
    return err('查询积分失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试或点击小程序卡片进入积分页。禁止反复调用本接口。');
  }
}

module.exports = getPointsBalance;
