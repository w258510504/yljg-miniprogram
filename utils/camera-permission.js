/**
 * 相机/扫码权限统一引导（2026-11-25）
 * 背景：华为/鸿蒙手机权限管控严，两种拒绝场景：
 *   1) 小程序内拒绝过 scope.camera —— wx.authorize 不再弹窗，需 openSetting
 *   2) 手机系统里关了微信的相机权限 —— 小程序内怎么授权都失败，必须去手机设置
 * 策略：先按微信正常流程调起（首次会自动申请）；
 *       fail 时按错误文案区分「取消 / 小程序拒绝 / 系统级关闭」，给对应引导。
 * 只处理权限，不碰业务成功回调，调用方改动极小。
 */

function isCancel(msg) {
  return /cancel/i.test(msg);
}

function isDeny(msg) {
  return /auth deny|authorize|permission deny|scope\.camera|denied/i.test(msg);
}

function isSystemOff(msg) {
  // 华为/鸿蒙系统级关闭微信相机时的典型文案
  return /system.*(permission|deny)|camera.*(disable|unavailable)|not support|not available/i.test(msg);
}

/** 弹出引导：去小程序设置页开相机权限（2026-11-28 补：设置页没开则一键跳手机系统设置） */
function guideToSetting(title, content) {
  wx.showModal({
    title: title || '需要相机权限',
    content: content || '相机权限还没打开，去设置里允许后就能拍照/扫码了',
    confirmText: '去设置',
    cancelText: '暂不',
    success: function (res) {
      if (!res.confirm) return;
      wx.openSetting({
        success: function (r) {
          if (r.authSetting && r.authSetting['scope.camera']) return;
          // 小程序设置页里没开（找不到开关/系统级关闭）→ 引导去手机系统设置
          var auth = require('./authorize');
          auth.ensureCamera({ interactive: true });
        },
        fail: function () {},
      });
    }
  });
}

/** 弹出引导：去手机系统设置给微信开相机（小程序内解决不了） */
function guideToSystem() {
  wx.showModal({
    title: '手机没给微信相机权限',
    content: '请在手机「设置 → 应用 → 微信 → 权限」里把「相机」打开，再回来重试（华为/鸿蒙手机常见）',
    confirmText: '知道了',
    showCancel: false
  });
}

/** 兜底排查引导（2026-11-25 华为机补强；2026-11-28 补系统设置兜底）
 * 坑：华为/鸿蒙 chooseMedia 失败的 errMsg 五花八门，正则常匹配不上，
 * 结果只弹一句「打不开相机」，用户不知道去哪开权限。
 * 现在任何未识别的失败都弹三步排查，能直接照着做。
 */
function guideFullCheck() {
  wx.showModal({
    title: '相机打不开？按这三步查',
    content: '1. 小程序弹的隐私提示要点「同意」\n2. 微信右上角+ → 扫一扫：能开=点下面按钮开小程序相机权限；不能开=手机关了微信相机\n3. 手机设置 → 应用 → 微信 → 权限 → 相机 → 允许，还不行就划掉微信重开',
    confirmText: '去小程序设置',
    cancelText: '知道了',
    success: function (res) {
      if (!res.confirm) return;
      wx.openSetting({
        success: function (r) {
          if (r.authSetting && r.authSetting['scope.camera']) return;
          var auth = require('./authorize');
          auth.ensureCamera({ interactive: true });
        },
        fail: function () {},
      });
    }
  });
}

/**
 * 带权限兜底的 wx.chooseMedia
 * opts 与 wx.chooseMedia 完全一致，额外支持 onPermissionDenied 回调
 */
function chooseMedia(opts) {
  var o = opts || {};
  wx.chooseMedia({
    count: o.count || 1,
    mediaType: o.mediaType || ['image'],
    sourceType: o.sourceType || ['album', 'camera'],
    sizeType: o.sizeType || ['compressed'],
    camera: o.camera || 'back',
    success: o.success,
    fail: function (err) {
      var msg = (err && err.errMsg) || '';
      if (isCancel(msg)) {
        if (o.onCancel) o.onCancel();
        return;
      }
      if (isSystemOff(msg)) {
        guideToSystem();
        if (o.onPermissionDenied) o.onPermissionDenied(msg);
        return;
      }
      if (isDeny(msg)) {
        guideToSetting('需要相机权限', '拍照要用相机，去设置里允许「相机」后就能用了');
        if (o.onPermissionDenied) o.onPermissionDenied(msg);
        return;
      }
      // 未识别的报错也弹三步排查，避免华为机只看到一句「打不开相机」
      guideFullCheck();
      if (o.fail) o.fail(err);
      else wx.showToast({ title: '打开相机失败，请重试', icon: 'none' });
    },
    complete: o.complete
  });
}

/**
 * 带权限兜底的 wx.scanCode
 */
function scanCode(opts) {
  var o = opts || {};
  wx.scanCode({
    onlyFromCamera: o.onlyFromCamera !== undefined ? o.onlyFromCamera : false,
    scanType: o.scanType || ['qrCode', 'barCode'],
    success: o.success,
    fail: function (err) {
      var msg = (err && err.errMsg) || '';
      if (isCancel(msg)) {
        if (o.onCancel) o.onCancel();
        return;
      }
      if (isSystemOff(msg)) {
        guideToSystem();
        if (o.onPermissionDenied) o.onPermissionDenied(msg);
        return;
      }
      if (isDeny(msg)) {
        guideToSetting('需要相机权限', '扫码要用相机，去设置里允许「相机」后就能用了');
        if (o.onPermissionDenied) o.onPermissionDenied(msg);
        return;
      }
      // 未识别的报错也弹三步排查
      guideFullCheck();
      if (o.fail) o.fail(err);
    },
    complete: o.complete
  });
}

module.exports = {
  chooseMedia: chooseMedia,
  scanCode: scanCode,
  guideToSetting: guideToSetting,
  guideToSystem: guideToSystem,
  guideFullCheck: guideFullCheck
};
