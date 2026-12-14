// components/privacy-popup/privacy-popup.js
// 2026-12-14 隐私授权自定义弹窗（替换 app.js 里点不了链接的 showModal）
// 审核被拒根因：showModal 里《用户协议》《隐私政策》是纯文本，点击无响应。
// 本组件把协议入口做成真正可点的按钮，同意按钮用微信官方 open-type。
const privacy = require('../../utils/privacy-authorize');

Component({
  data: {
    show: false
  },
  lifetimes: {
    attached() {
      // 由全局模块统一注册一次 onNeedPrivacyAuthorization，当前页面实例负责展示
      privacy.register(this);
    },
    detached() {
      privacy.unregister(this);
    }
  },
  methods: {
    // 查看用户协议（真能点）
    // 注意：不隐藏弹窗、不 resolve。navigateTo 覆盖后返回，弹窗仍在，
    // resolveAuth 保持挂起，用户回来后继续点同意/拒绝完成授权，隐私接口不会卡死。
    openUserAgreement() {
      wx.navigateTo({ url: '/pages/agreement/agreement?type=user' });
    },
    // 查看隐私政策（真能点）
    openPrivacyPolicy() {
      wx.navigateTo({ url: '/pages/privacy/privacy' });
    },
    // 同意：官方按钮 bindagreeprivacyauthorization 回调
    onAgreePrivacy() {
      privacy.agree();
      this.setData({ show: false });
    },
    // 拒绝
    onDisagree() {
      privacy.disagree();
      this.setData({ show: false });
    },
    // 阻止弹窗滚动穿透
    noop() {}
  }
});
