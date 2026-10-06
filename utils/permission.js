/**
 * 相机/相册权限封装
 * 策略：直接调 wx.chooseImage，让微信自己弹权限申请框。
 * fail 回调区分：取消 / 权限拒绝 / 模拟器错误。
 */

const PRIVACY_KEY = 'privacy_agreed_v1';
const PRIVACY_VERSION = '2026-07-18';

/** 是否已同意隐私协议 */
function isPrivacyAgreed() {
  return wx.getStorageSync(PRIVACY_KEY) === PRIVACY_VERSION;
}

/** 标记隐私协议已同意 */
function agreePrivacy() {
  wx.setStorageSync(PRIVACY_KEY, PRIVACY_VERSION);
}

/**
 * 带隐私检查的 chooseImage
 */
function chooseImageWithPermission(opts) {
  // 直接调起，微信会自动处理权限申请（首次弹授权/直接选图）
  doChooseImage(opts);
}

function chooseMediaWithPermission(opts) {
  // 与 chooseImageWithPermission 等价，统一走 doChooseImage
  doChooseImage(opts);
}

/**
 * 实际执行 wx.chooseImage
 */
function doChooseImage(opts) {
  const count = opts.count || 1;
  const sizeType = opts.sizeType || ['compressed'];
  const sourceType = opts.sourceType || ['album', 'camera'];

  // 直接调起选图，微信会自动弹出权限申请（首次）或相册/相机选择
  wx.chooseImage({
    count: count,
    sizeType: sizeType,
    sourceType: sourceType,
    success: function (res) {
      if (opts.success) {
        opts.success(res);
      }
    },
    fail: function (err) {
      const msg = (err && err.errMsg) || '';
      console.log('chooseImage fail:', msg);

      // 用户点取消 → 静默，不弹任何提示
      if (msg.indexOf('cancel') !== -1) {
        return;
      }

      // 权限被拒绝（曾经拒绝过）
      if (msg.indexOf('auth deny') !== -1 ||
          msg.indexOf('authorize') !== -1 ||
          msg.indexOf('permission') !== -1) {
        wx.showModal({
          title: '需要相册权限',
          content: '相册权限未开启，请点击"去设置"打开',
          confirmText: '去设置',
          cancelText: '取消',
          success: function (res) {
            if (res.confirm) {
              wx.openSetting();
            }
          }
        });
        return;
      }

      // 开发者工具模拟器不支持
      if (msg.indexOf('not available') !== -1 ||
          msg.indexOf('notExist') !== -1) {
        wx.showModal({
          title: '提示',
          content: '开发者工具不支持相机/相册，请用真机测试',
          showCancel: false,
          confirmText: '知道了'
        });
        return;
      }

      // 未知错误
      wx.showToast({ title: '选择失败，请重试', icon: 'none', duration: 2000 });
    }
  });
}

module.exports = {
  ensureCameraPermission: doChooseImage,
  chooseImageWithPermission: chooseImageWithPermission,
  chooseMediaWithPermission: chooseMediaWithPermission,
  isPrivacyAgreed: isPrivacyAgreed,
  agreePrivacy: agreePrivacy,
};
