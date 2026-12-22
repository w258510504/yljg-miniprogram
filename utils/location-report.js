// utils/location-report.js
// 救援人员（员工/志愿者/社区工作者）位置上报公共模块
// 用于 SOS「5 公里内就近通知」——开启待命后持续上报经纬度到 /api/wx/report-location
//
// 定位策略（2026-11-07 按微信审核结果调整：后台定位接口未获权限，不再申请/调用）：
//   1. 先确保 scope.userLocation（前台定位）
//   2. 统一 wx.startLocationUpdate（仅前台持续定位）+ 60 秒定时兜底
//   3. 切到后台时暂停更新（既定设计，SOS/大屏/心跳在前台照常工作）
//   位置变化经 30 秒节流后上报，避免频繁请求
//   注：requestBackgroundAuth 函数保留未删，若日后后台定位权限获批可直接恢复分支。
const api = require('./api');

let running = false;
let currentType = 'volunteer';
let lastReportAt = 0;
let fallbackTimer = null;
let listenerRegistered = false;

const REPORT_THROTTLE = 30000; // 位置上报节流：30 秒

// ===== 授权检查与引导 =====
function checkScope(scope) {
  return new Promise((resolve) => {
    wx.getSetting({
      success: (res) => resolve(!!(res.authSetting && res.authSetting[scope])),
      fail: () => resolve(false),
    });
  });
}

function authorize(scope) {
  return new Promise((resolve) => {
    wx.authorize({
      scope,
      success: () => resolve(true),
      fail: () => resolve(false),
    });
  });
}

// 引导开启后台定位（弹窗说明 → authorize；失败则引导去设置页）
function requestBackgroundAuth() {
  return new Promise((resolve) => {
    wx.showModal({
      title: '开启后台定位',
      content: '开启后，即使您离开小程序，也能持续上报位置、就近接收老人的紧急求助（SOS）。仅在「待命接单」期间使用。',
      confirmText: '开启',
      cancelText: '暂不',
      success: async (res) => {
        if (!res.confirm) return resolve(false);
        const ok = await authorize('scope.userLocationBackground');
        if (ok) return resolve(true);
        // 授权失败（可能之前拒绝过，wx.authorize 不会再弹窗），引导手动开启
        wx.showModal({
          title: '需手动开启',
          content: '请在设置中将「位置信息」改为「使用小程序期间和离开小程序后」，才能后台接单。',
          confirmText: '去设置',
          cancelText: '取消',
          success: (r2) => {
            if (r2.confirm) wx.openSetting();
            resolve(false);
          },
        });
      },
    });
  });
}

// ===== 位置上报 =====
function report(lat, lng) {
  if (!running) return;
  const now = Date.now();
  if (now - lastReportAt < REPORT_THROTTLE) return;
  lastReportAt = now;
  // 员工是否自愿公开电话（非紧急互助），仅本次上报携带，默认关闭
  const publicPhone = wx.getStorageSync('staff_public_phone') === true;
  // 救援人员位置（员工/志愿者/社区）：SOS「5 公里内就近通知」+ 大屏实时层
  // 老人端（type==='elder'）只上报心跳，不写救援表（老人不是救援人员）
  if (currentType !== 'elder') {
    api.reportRescuerLocation(lat, lng, currentType).catch(() => {});
  }
  /* 2026-12-22 修复：员工头像不显示根因之一。
     原 heartbeat 调用没带身份 token，request() 默认读长者 token('token')；
     员工端只有 staffToken、志愿者/社区只有 careToken → 该请求 401 失败，
     realtime_locations 救援角色表实测为空 → 大屏地图看不到员工头像。
     按当前角色带对应 token，确保心跳写入 realtime_locations。 */
  var tokenOpt = {};
  if (currentType === 'staff') tokenOpt.staffToken = true;
  else if (currentType === 'volunteer' || currentType === 'community' || currentType === 'guardian') tokenOpt.careToken = true;
  api.request(Object.assign({ url: '/api/location/heartbeat', method: 'POST', data: { lat, lng, publicPhone } }, tokenOpt)).catch(() => {});
}

function getLocationAndReport() {
  if (!running) return;
  wx.getLocation({
    type: 'gcj02',
    success: (loc) => report(loc.latitude, loc.longitude),
    fail: () => {},
  });
}

function startForegroundOnly() {
  wx.startLocationUpdate({
    success: () => {},
    fail: () => {},
  });
  // 前台定位失败时，用定时兜底
  fallbackTimer = setInterval(getLocationAndReport, 60000);
}

// ===== 启动 / 停止 =====
async function start(accountType, options = {}) {
  const silent = !!options.silent; // silent=true 时不弹授权引导（页面 onShow 恢复用）
  const foregroundOnly = !!options.foregroundOnly; // 老人端：仅前台定位，不弹后台授权、不写救援表（尊重隐私、省电）
  stop();
  running = true;
  currentType = accountType;
  lastReportAt = 0;

  // 位置变化监听（全局只注册一次）
  if (!listenerRegistered) {
    wx.onLocationChange((res) => {
      report(res.latitude, res.longitude);
    });
    listenerRegistered = true;
  }

  // 1. 确保前台定位授权
  let hasFg = await checkScope('scope.userLocation');
  if (!hasFg) hasFg = await authorize('scope.userLocation');
  if (!hasFg) {
    // 连前台定位都没有，只能定时尝试
    fallbackTimer = setInterval(getLocationAndReport, 60000);
    return;
  }

  // 2. 老人端前台-only：只做前台定位 + 定时兜底，绝不请求后台定位授权、不写救援表
  if (foregroundOnly) {
    startForegroundOnly();
    return;
  }

  // 3. 后台定位接口 wx.startLocationUpdateBackground 未获微信权限（MP后台显示"审核不通过"），
  //    已从 app.json requiredPrivateInfos 与 privacy.json 移除声明，不再申请、不再调用。
  //    统一走前台持续定位 + 60秒定时兜底：SOS 就近通知、大屏实时位置、位置心跳均照常工作，
  //    只是切到后台时暂停更新（本来就是既定设计，功能无删减）。
  //    requestBackgroundAuth 保留备用，权限若日后获批可直接恢复此处分支。
  startForegroundOnly();
}

function stop() {
  running = false;
  if (fallbackTimer) { clearInterval(fallbackTimer); fallbackTimer = null; }
  wx.stopLocationUpdate({ success: () => {}, fail: () => {} });
}

function isRunning() { return running; }
function getType() { return currentType; }

module.exports = { start, stop, isRunning, getType, getLocation: getLocationAndReport };
