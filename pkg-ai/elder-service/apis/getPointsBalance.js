// 原子接口：查询我的积分余额（私有数据，需登录）
// 未登录时由 apiGetPrivate 走官方隐私授权卡片 + 手机号确认卡片完成登录后重试。
//
// 2026-12-25 AI 评测修复：同时取 reward-config 的抵扣口径（10积分=1元），
// 返回 worthYuan（可抵现金额），让模型能直接回答「我积分能抵多少钱 / 够不够抵某项服务」。
const { apiGetPrivate, apiGet, err } = require('./_request.js');

async function getPointsBalance() {
  try {
    const data = await apiGetPrivate('/api/points/balance');

    // 兼容 {points:...} / {balance:...} / 数字 三种返回
    let points = null;
    if (typeof data === 'number') points = data;
    else if (data && typeof data === 'object') {
      points = data.points != null ? data.points : (data.balance != null ? data.balance : null);
    }
    if (points == null) {
      return err('暂时读不到积分余额。请引导用户点击小程序卡片进入积分页查看。禁止编造积分数。');
    }
    points = Number(points) || 0;

    let perYuan = 10;
    let worthYuan = Math.round((points / perYuan) * 100) / 100;
    try {
      const cfg = await apiGet('/api/points/reward-config', { noToken: true });
      if (cfg && Number(cfg.point_per_yuan) > 0) {
        perYuan = Number(cfg.point_per_yuan);
        worthYuan = Math.round((points / perYuan) * 100) / 100;
      }
    } catch (e) { /* 取不到口径时按默认 10 积分=1 元 */ }

    return {
      isError: false,
      content: [{
        type: 'text',
        text: `当前积分余额为 ${points} 分，按 ${perYuan} 积分=1 元约可抵 ${worthYuan} 元。请如实告知用户余额（以及可抵金额），并引导其点击小程序卡片进入积分页查看明细和可用范围。禁止编造积分数值或兑换比例。`
      }],
      structuredContent: { points: points, pointsPerYuan: perYuan, worthYuan: worthYuan },
      handoff: () => ({ query: '', payload: { points: points, worthYuan: worthYuan } })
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
