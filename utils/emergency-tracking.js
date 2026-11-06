// utils/emergency-tracking.js
// SOS 求助发出后的持续轨迹上报（2026-11-05 接通）
// 两条发报入口（sos 页长按、悬浮 SOS 按钮）最终都会跳到 status 页，
// 因此统一由 status 页按 alertId 启动/停止，避免两处重复注册 wx.onLocationChange。
// 后端：POST /api/emergency/:id/tracking -> location_updates 表
//       GET  /api/emergency/:id/tracking 按「用户 + 求助创建时间」回读轨迹
const api = require('./api');

const THROTTLE = 10000; // 上报节流 10 秒，与 status 页 10 秒轮询节奏对齐

let currentAlertId = null;
let handler = null;
let fallbackTimer = null;
let lastReportAt = 0;
let started = false;

function report(lat, lng) {
  if (!currentAlertId || lat == null || lng == null) return;
  const now = Date.now();
  if (now - lastReportAt < THROTTLE) return;
  lastReportAt = now;
  api.reportEmergencyTracking(currentAlertId, {
    lat: lat,
    lng: lng,
    timestamp: now,
  }).catch(() => { /* 单条上报失败不阻断求助流程，下一轮继续 */ });
}

// startLocationUpdate 不可用（未授权 / 低版本基础库）时降级为定时主动取点
function startFallback() {
  if (fallbackTimer) return;
  fallbackTimer = setInterval(() => {
    wx.getLocation({
      type: 'gcj02',
      success: (res) => report(res.latitude, res.longitude),
      fail: () => {},
    });
  }, THROTTLE);
}

function start(alertId) {
  if (!alertId) return;
  // 防重复：页面 onShow / 重复调用同一条求助不重新注册监听
  if (started && String(currentAlertId) === String(alertId)) return;
  stop(); // 换了一条求助，先清掉上一条
  currentAlertId = alertId;
  started = true;
  lastReportAt = 0;
  handler = (res) => report(res.latitude, res.longitude);
  wx.onLocationChange(handler);
  wx.startLocationUpdate({
    success: () => {},
    fail: () => startFallback(),
  });
}

function stop() {
  if (handler) {
    // 必须精确移除自己的回调：无参 wx.offLocationChange() 会连带清掉
    // location-report.js 注册的待命定位监听（那是全局单例）
    wx.offLocationChange(handler);
    handler = null;
  }
  if (fallbackTimer) {
    clearInterval(fallbackTimer);
    fallbackTimer = null;
  }
  if (started) {
    // ⚠️ 不要在这里调 wx.stopLocationUpdate()：它是全局开关，前后台位置更新共用，
    // 会连带停掉 location-report.js 的员工待命定位（原来这里误以为互不影响）。
    // SOS 结束只移除本模块注册的回调；位置更新的生命周期交给待命定位模块统一管理。
    started = false;
  }
  currentAlertId = null;
  lastReportAt = 0;
}

module.exports = { start, stop };
