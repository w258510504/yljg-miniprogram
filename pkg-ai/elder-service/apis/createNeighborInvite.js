// 原子接口：发起邻里推荐邀请（邀请邻里注册领奖励）
// 场景：用户向邻居发起养老服务推荐邀请，邻居注册后用户获得推荐奖励。
// 动作：POST /api/referral/neighbor/create（私有，需登录；同一用户+同门店只保留一个有效邀请码）
const { apiPostPrivate, err } = require('./_request.js');

async function createNeighborInvite() {
  try {
    const data = (await apiPostPrivate('/api/referral/neighbor/create', {})) || {};
    const result = {
      inviteCode: String(data.inviteCode || data.invite_code || ''),
      storeId: Number(data.storeId || 0) || undefined,
      storeName: String(data.storeName || ''),
      invitedCount: Number(data.invitedCount || 0),
      rewardPoints: Number(data.rewardPoints || 0),
      orderRewardPoints: Number(data.orderRewardPoints || 0),
      shareText: `我在银龄守望者找到了靠谱的养老服务，用我的邀请码${String(data.inviteCode || '').toUpperCase()}注册，你我都有积分奖励。`
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `已为你生成邻里邀请码 ${result.inviteCode}${result.storeName ? '（' + result.storeName + '）' : ''}。邻居用这个邀请码注册后，你和邻居各得 ${result.rewardPoints || 60} 积分${result.orderRewardPoints ? '，邻居首单后还有奖励' : ''}。请把邀请码/分享卡片发给邻居；点击下方卡片进入邀请街坊页可直接转发。`
      }],
      structuredContent: result,
      handoff: () => ({ query: '', payload: result })
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) return err('发起邻里邀请需要先登录。请引导用户点击下方卡片进入邀请街坊页登录后发起。禁止编造邀请码。');
    return Object.assign(err('发起邻里邀请失败：' + (e && e.message || '未知错误') + '。请如实告知用户并引导点击下方卡片进入邀请街坊页；禁止编造邀请码。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
}

module.exports = createNeighborInvite;
