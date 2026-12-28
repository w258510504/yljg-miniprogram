// pages/pay-cashier/pay-cashier.js
// 付费内容 H5（小程序 web-view）支付中转页：web-view 内不能自己调起支付，
// 由 H5 wx.miniProgram.navigateTo 跳到本页，复用现有 wxPay 调 wx.requestPayment。
const { wxPay } = require('../../utils/payment');

Page({
  data: {
    status: 'paying', // paying | ok | fail
    msg: '正在拉起微信支付…',
    orderNo: ''
  },

  onLoad(options) {
    this.opts = {
      order_no: decodeURIComponent(options.order_no || ''),
      amount: Number(options.amount) || 0,
      content_id: decodeURIComponent(options.content_id || '')
    };
    if (!this.opts.order_no || !this.opts.amount) {
      this.setData({ status: 'fail', msg: '订单参数不完整' });
      return;
    }
    this.doPay();
  },

  doPay() {
    this.setData({ status: 'paying', msg: '正在拉起微信支付…' });
    wxPay({
      amount: this.opts.amount,
      source: 'pay_content',
      order_no: this.opts.order_no
    }).then(() => {
      this.setData({ status: 'ok', msg: '支付成功，正在解锁…' });
      // 通知来源 web-view 刷新（支付成功后重新拉 access 显示全文/附件）
      const pages = getCurrentPages();
      for (let i = pages.length - 1; i >= 0; i--) {
        if (pages[i].route === 'pages/webview/webview' && typeof pages[i].reloadContent === 'function') {
          pages[i].reloadContent();
          break;
        }
      }
      setTimeout(() => wx.navigateBack(), 600);
    }).catch((err) => {
      this.setData({
        status: 'fail',
        msg: (err && err.message) || '支付未完成'
      });
    });
  },

  goBack() {
    // 返回 web-view 时刷新一次，覆盖「用户在小程序支付成功但中转页异常」的情况
    const pages = getCurrentPages();
    for (let i = pages.length - 1; i >= 0; i--) {
      if (pages[i].route === 'pages/webview/webview' && typeof pages[i].reloadContent === 'function') {
        pages[i].reloadContent();
        break;
      }
    }
    wx.navigateBack();
  }
});
