// utils/authorize.js · 权限统一申请与引导（2026-11-28）
// ============================================================
// 背景：全项目 20+ 处各自写 getSetting/authorize/openSetting，文案不一、
//       有的手机在微信设置页里根本找不到对应开关，用户卡死在设置页。
//
// 四级递进策略（关键新增：第④级——一键跳手机系统设置）：
//   ① 已授权 → 直接过
//   ② 没问过 → wx.authorize 正常弹窗（微信原生，最快）
//   ③ 拒绝过 → 弹窗说人话 → wx.openSetting（小程序设置页）
//   ④ 设置页里也没开/找不到开关 → wx.openSystemPermissionSetting
//      直接跳手机系统里给微信开权限（基础库 2.26.0+，低版本给手动路径指引）
//
// 用法（所有调用方统一走这里，不要再自己拼 getSetting）：
//   const auth = require('../../utils/authorize');
//   auth.ensureLocation({ interactive: true }).then(ok => { ... });
//   auth.ensureRecord().then(ok => { ... });
//   auth.getLocation().then(loc => { ... }).catch(() => { ... });

const SCOPE_INFO = {
  'scope.userLocation': {
    name: '定位',
    tip: '方便给您找最近的门店和服务',
    settingKey: '位置信息',
    sysTip: '手机「设置 → 应用 → 微信 → 权限 → 位置」打开「允许」（同时确认手机定位开关是开的）'
  },
  'scope.camera': {
    name: '相机',
    tip: '拍照上传服务照片、扫码核销',
    settingKey: '摄像头',
    sysTip: '手机「设置 → 应用 → 微信 → 权限 → 相机」打开「允许」'
  },
  'scope.record': {
    name: '麦克风',
    tip: '用于长护险服务过程录音留痕，或录下您说的话让语音助手听清（只在您主动点录音时采集）',
    settingKey: '麦克风',
    sysTip: '手机「设置 → 应用 → 微信 → 权限 → 麦克风」打开「允许」'
  },
  'scope.writePhotosAlbum': {
    name: '相册（保存）',
    tip: '把海报、二维码保存到您手机相册',
    settingKey: '添加照片',
    sysTip: '手机「设置 → 应用 → 微信 → 权限 → 照片」选「所有照片」或「添加照片」'
  }
};

/** 读某个权限当前状态：true 已授权 / false 拒绝过 / undefined 没问过 / null 查询失败 */
function check(scope) {
  return new Promise((resolve) => {
    wx.getSetting({
      success: (res) => resolve((res.authSetting || {})[scope]),
      fail: () => resolve(null),
    });
  });
}

/** 微信小程序设置页（openSetting）打开后核对结果 */
function openMiniSetting(scope) {
  return new Promise((resolve) => {
    wx.openSetting({
      success: (res) => resolve(!!(res.authSetting && res.authSetting[scope])),
      fail: () => resolve(false),
    });
  });
}

/** 一键跳手机系统设置（基础库 2.26.0+；低版本返回 false 让上层给手动指引） */
function openSystemSetting(scope) {
  return new Promise((resolve) => {
    if (typeof wx.openSystemPermissionSetting !== 'function') return resolve(false);
    wx.openSystemPermissionSetting({
      success: () => {
        // 跳完系统设置回来后再核对一次（用户可能开了也可能没开）
        setTimeout(() => {
          check(scope).then((st) => resolve(st === true));
        }, 600);
      },
      fail: () => resolve(false),
    });
  });
}

/** 第③级弹窗：说人话 + 去开启 */
function guideModal(info) {
  return new Promise((resolve) => {
    wx.showModal({
      title: '需要' + info.name + '权限',
      content: info.tip + '。点「去开启」，在弹出的页面里把「' + info.settingKey + '」开关打开就行。',
      confirmText: '去开启',
      cancelText: '暂不',
      success: (res) => resolve(!!res.confirm),
      fail: () => resolve(false),
    });
  });
}

/** 第④级弹窗：系统设置手动路径（老人照着念就能找到） */
function systemModal(info) {
  return new Promise((resolve) => {
    wx.showModal({
      title: '还差最后一步',
      content: '微信的设置页里找不到开关？那就去手机设置开：\n' + info.sysTip,
      confirmText: '去手机设置',
      cancelText: '先不了',
      success: (res) => resolve(!!res.confirm),
      fail: () => resolve(false),
    });
  });
}

/**
 * 权限保障主入口（Promise<boolean>）
 * @param {string} scope  如 'scope.userLocation'
 * @param {object} opts   { interactive: true 时被拒过会弹引导；false 则静默失败 }
 */
function ensure(scope, opts) {
  const o = opts || {};
  const info = SCOPE_INFO[scope] || { name: '相关', tip: '使用对应功能', settingKey: '对应开关', sysTip: '手机「设置 → 应用 → 微信 → 权限」里打开对应开关' };
  return new Promise((resolve) => {
    check(scope).then((st) => {
      if (st === true) return resolve(true);
      // 2026-12-04 修正：静默模式 = 只要不是「已授权」，一律不弹。
      // 原写法 `if (st === false && !o.interactive)` 只挡「拒绝过」，
      // 没问过(st===undefined)照样 wx.authorize，导致 login.js 注释写
      // 「静默定位不打扰长者」实际一进登录页就弹授权框。
      if (!o.interactive && st !== true) return resolve(false);
      if (st === undefined) {
        // 没问过：微信原生弹窗，一次机会
        wx.authorize({
          scope,
          success: () => resolve(true),
          fail: () => {
            // 用户当场点了拒绝 → 视为拒绝过
            check(scope).then((st2) => resolve(st2 === true));
          },
        });
        return;
      }
      // 拒绝过：交互式四级递进
      guideModal(info).then((go) => {
        if (!go) return resolve(false);
        openMiniSetting(scope).then((ok) => {
          if (ok) return resolve(true);
          // 设置页没开（找不到开关/系统级关闭）→ 系统设置兜底
          systemModal(info).then((go2) => {
            if (!go2) return resolve(false);
            openSystemSetting(scope).then(resolve);
          });
        });
      });
    });
  });
}

// ===== 四个常用快捷方法（都带本项目标准话术） =====
function ensureLocation(opts) { return ensure('scope.userLocation', Object.assign({ interactive: true }, opts)); }
function ensureCamera(opts) { return ensure('scope.camera', Object.assign({ interactive: true }, opts)); }
function ensureRecord(opts) { return ensure('scope.record', Object.assign({ interactive: true }, opts)); }
function ensureAlbum(opts) { return ensure('scope.writePhotosAlbum', Object.assign({ interactive: true }, opts)); }

/**
 * 带权限保障的定位：先确保授权，再调 wx.getLocation
 * 成功 resolve({latitude, longitude})，任何一步失败 reject(errMsg)
 */
function getLocation(opts) {
  const o = opts || {};
  return new Promise((resolve, reject) => {
    ensureLocation({ interactive: o.interactive !== false }).then((ok) => {
      if (!ok) return reject(new Error('未授权定位'));
      wx.getLocation({
        type: o.type || 'gcj02',
        isHighAccuracy: o.isHighAccuracy !== false,
        success: (loc) => resolve({ latitude: loc.latitude, longitude: loc.longitude, raw: loc }),
        fail: (err) => reject(err),
      });
    });
  });
}

module.exports = {
  check,
  ensure,
  ensureLocation,
  ensureCamera,
  ensureRecord,
  ensureAlbum,
  getLocation,
};
