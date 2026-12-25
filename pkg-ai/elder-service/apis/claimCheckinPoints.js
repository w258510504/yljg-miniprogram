// 原子接口：领取每日签到/任务积分入账（今日打卡领积分）
// 场景：查看赚积分任务清单并完成指定任务，积分累积到账后可用于兑换。
// 动作：POST /api/time-bank/checkin（私有，需登录）；同一入口与平安签到合并，
// 今日已签则返回已签状态与连续天数，不重复发分。
const { apiPostPrivate, err } = require('./_request.js');

async function claimCheckinPoints() {
  try {
    let data = null;
    let already = false;
    try {
      data = (await apiPostPrivate('/api/time-bank/checkin', {})) || {};
    } catch (e) {
      // 今日已签到在后端可能返回 code=1（非 0），apiRaw 会抛错 → 转为查一次状态确认
      if (e && e.code === 1 && /已签到/.test(String(e.message || ''))) {
        already = true;
        data = {};
      } else throw e;
    }
    const result = {
      claimed: !already,
      alreadySignedToday: already,
      pointsAwarded: Number(data.points_awarded || data.pointsAwarded || data.points || 0),
      consecutiveDays: Number(data.consecutive_days || data.consecutiveDays || 0),
      message: String(data.message || (already ? '今日已签到' : '签到成功，积分已入账'))
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: result.alreadySignedToday
          ? `今天已经签到过了${result.consecutiveDays ? '（已连续签到 ' + result.consecutiveDays + ' 天）' : ''}，不重复发放积分。可以查看其它赚积分任务，或点击下方卡片进入获取积分页。`
          : `签到成功${result.pointsAwarded ? '，积分 +' + result.pointsAwarded + ' 已入账' : '，积分已入账'}${result.consecutiveDays ? '，已连续签到 ' + result.consecutiveDays + ' 天' : ''}。点击下方卡片可查看积分余额与更多赚积分任务。`
      }],
      structuredContent: result,
      handoff: () => ({ query: '', payload: result })
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) return err('领取签到积分需要先登录。请引导用户点击下方卡片进入获取积分页登录后签到。禁止声称积分已到账。');
    return err('领取签到积分失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入获取积分页签到。禁止声称积分已到账。');
  }
}

module.exports = claimCheckinPoints;
