// 原子接口：提交每日平安签到（日常签到打卡）
// 场景：老人在小程序完成每日平安状况确认，形成当日签到记录（与时间存折签到合并，每日只发一次积分）。
// 动作：POST /api/peace-signin/signin（私有，需登录；未登录自动走官方授权）
const { apiPostPrivate, err } = require('./_request.js');

async function submitPeaceSignIn({ device } = {}) {
  try {
    const data = (await apiPostPrivate('/api/peace-signin/signin', { device: String(device || 'miniprogram').slice(0, 32) })) || {};
    const result = {
      signedToday: true,
      already: !!data.already,
      signinAt: String(data.signinAt || data.signin_at || ''),
      points: Number(data.points || data.pointsAwarded || 0),
      continuousDays: Number(data.continuousDays || data.continuous_days || 0),
      elderName: String(data.elderName || data.elder_name || '')
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: result.already
          ? `${result.elderName ? result.elderName + ' 今天' : '今天'}已经报过平安了（连续 ${result.continuousDays} 天），无需重复签到。`
          : `平安签到成功${result.elderName ? '（' + result.elderName + '）' : ''}，今日平安已确认${result.points ? '，积分 +' + result.points : ''}${result.continuousDays ? '，已连续签到 ' + result.continuousDays + ' 天' : ''}。点击下方卡片可查看签到日历与记录。`
      }],
      structuredContent: result,
      handoff: () => ({ query: '', payload: result })
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) return err('平安签到需要先登录。请引导用户点击下方卡片进入签到页登录后签到。禁止声称已签到。');
    return err('平安签到失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入签到页办理。禁止声称已签到。');
  }
}

module.exports = submitPeaceSignIn;
