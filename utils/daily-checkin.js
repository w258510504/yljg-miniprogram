// utils/daily-checkin.js
// 2026-11-05 签到合并（老吴拍板）：把「今日是否已签到」收敛成一个事实
//
// 背景：小程序里有两个每日签到入口，历史上各自一张表、各自幂等、各自发分：
//   · 平安签到   POST /api/peace-signin/signin   → ps_signin_log       +5 分
//   · 时间存折   POST /api/time-bank/checkin     → time_bank_checkins  原 +10 分（已取消）
// 现在两处合并：全站每天只签一次、只发 5 分；后端任一入口签到都会双写两张表，
// 且两个状态接口互相认对方记录。原来「各签一次拿 15 分」的漏洞已彻底关闭。
// 页面、按钮、接口全部保留，只是共用一份幂等、一份分值、一份状态。
//
// 约定：
//   1) 任一接口明确返回「已签」就算已签（宁可拦住，不重复发分）；
//   2) 接口异常时该来源视为 false，绝不因为网络抖动把长者拦在门外；
//   3) 后端已补跨表幂等和双写，这里的前端判定只是提前给出友好提示，不是唯一防线。
const api = require('./api');

/**
 * 聚合查询今日签到状态
 * @param {Object} [bankInfo] 可选，调用方已经拿到的 /api/time-bank/info 返回值，传入可少发一次请求
 * @returns {Promise<{signed:boolean, source:string, peaceSigned:boolean, timeBankChecked:boolean, reliable:boolean}>}
 *   source: '' | 'peace' | 'timebank' | 'both'
 *   reliable: 两个来源都成功取到结果（仅用于排查，不参与拦截判定）
 */
async function getTodayStatus(bankInfo) {
  const peaceTask = api.getPeaceSigninStatus()
    .then(function (r) { return { ok: true, signed: !!(r && r.signedToday) }; })
    .catch(function () { return { ok: false, signed: false }; });

  let bankTask;
  if (bankInfo && typeof bankInfo === 'object') {
    bankTask = Promise.resolve({ ok: true, signed: !!bankInfo.checked });
  } else {
    bankTask = api.request({ url: '/api/time-bank/info', method: 'GET' })
      .then(function (r) { return { ok: true, signed: !!(r && r.checked) }; })
      .catch(function () { return { ok: false, signed: false }; });
  }

  const results = await Promise.all([peaceTask, bankTask]);
  const peace = results[0];
  const bank = results[1];

  let source = '';
  if (peace.signed && bank.signed) source = 'both';
  else if (peace.signed) source = 'peace';
  else if (bank.signed) source = 'timebank';

  return {
    signed: peace.signed || bank.signed,
    source: source,
    peaceSigned: peace.signed,
    timeBankChecked: bank.signed,
    reliable: peace.ok && bank.ok
  };
}

/**
 * 统一的「今天已经签过」提示文案，两个入口显示同一套说法。
 * 两个签到入口已合并，不再提示「在另一个页面签过」，避免长者以为换个地方还能再签。
 * 调用方仍会传入来源参数，这里忽略即可（保留参数位兼容旧调用）。
 */
function signedTip() {
  return '今天已经签到啦，明天再来';
}

module.exports = {
  getTodayStatus: getTodayStatus,
  signedTip: signedTip
};
