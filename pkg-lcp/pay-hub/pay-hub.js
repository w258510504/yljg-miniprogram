// pages/pay-hub/pay-hub.js
// 付费资料入口：小程序登录态换取 pay_tk → 跳 web-view 打开 /pay/list
const { request } = require('../../utils/api');
const PAY_BASE = 'https://api.ysjbj.cn';

Page({
  data: { loading: true },

  onShow() {
    this.enter();
  },

  async enter() {
    try {
      const res = await request({ url: '/api/payment/mint-pay-tk', method: 'POST', noToken: false });
      const tk = (res && res.tk) || (res && res.data && res.data.tk);
      if (!tk) throw new Error('无法获取身份凭证');
      const url = PAY_BASE + '/pay/list?tk=' + encodeURIComponent(tk);
      wx.navigateTo({ url: '/pages/webview/webview?url=' + encodeURIComponent(url) });
      this.setData({ loading: false });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: (e && e.message) || '请先登录', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 1200);
    }
  }
});
