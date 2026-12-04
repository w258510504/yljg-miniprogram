// utils/analytics.js
// 签到裂变埋点（2026-12-04 规划第5步）：一次只测一个变量
//
// 事件（规划固定口径）：
//   sign_result_show          签到结果弹窗曝光
//   sign_result_invite_click  主按钮点击率（第一周只测这个）
//   sign_result_redeem_click  次按钮点击率
//   invite_share / invite_register / invite_first_signin  分享→注册→激活
//   market_gap_click          「还差X分」点击→邀请页
//
// 双通道：本地留痕（开发者工具/真机可查） + 后端异步上报（尽力而为，绝不阻塞主流程）
const api = require('./api');

const KEY = 'yljg_analytics_events';
const MAX = 500;

function track(event, extra) {
  const item = {
    event: String(event || ''),
    ts: Date.now(),
    extra: extra || {},
  };
  if (!item.event) return;
  // 本地留痕（最新 500 条）
  try {
    const list = wx.getStorageSync(KEY) || [];
    list.unshift(item);
    wx.setStorageSync(KEY, list.slice(0, MAX));
  } catch (e) {}
  // 后端上报：异步、静默、不重试，接口不存在也不影响页面
  try {
    api.request({
      url: '/api/points/track',
      method: 'POST',
      data: item,
      noToken: true,
    }).catch(() => {});
  } catch (e) {}
}

function getLocalEvents() {
  try { return wx.getStorageSync(KEY) || []; } catch (e) { return []; }
}

function clearLocalEvents() {
  try { wx.removeStorageSync(KEY); } catch (e) {}
}

module.exports = { track, getLocalEvents, clearLocalEvents };
