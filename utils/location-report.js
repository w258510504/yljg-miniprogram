// utils/location-report.js
// 救援人员（员工/志愿者/社区工作者）位置上报公共模块
// 用于 SOS「5 公里内就近通知」——开启待命后定时上报经纬度到 /api/wx/report-location
const api = require('./api');

let timer = null;
let running = false;
let currentType = 'volunteer';

function getLocation() {
  return new Promise((resolve) => {
    wx.getLocation({
      type: 'gcj02',
      success: (loc) => resolve({ lat: loc.latitude, lng: loc.longitude }),
      fail: () => resolve(null),
    });
  });
}

// 上报一次位置（返回是否成功）
async function reportOnce(accountType) {
  const loc = await getLocation();
  if (!loc) return false;
  try {
    await api.reportRescuerLocation(loc.lat, loc.lng, accountType);
    return true;
  } catch (e) {
    return false;
  }
}

// 开始定时上报（立即上报一次，之后按 intervalMs 循环）
function start(accountType, intervalMs = 60000) {
  stop();
  running = true;
  currentType = accountType;
  reportOnce(accountType);
  timer = setInterval(() => reportOnce(accountType), intervalMs);
}

function stop() {
  if (timer) { clearInterval(timer); timer = null; }
  running = false;
}

function isRunning() { return running; }
function getType() { return currentType; }

module.exports = { start, stop, reportOnce, isRunning, getType, getLocation };
