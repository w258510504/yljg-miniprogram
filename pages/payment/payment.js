// pages/payment/payment.js
const { wxPay } = require('../../utils/payment');

Page({
  data: {
    amount: '',
    body: '银龄时光增辉-服务支付',
    quickAmounts: [10, 50, 100, 200, 500, 1000],
    canPay: false,
    paying: false,
    payResult: null
  },

  onAmountInput(e) {
    const amount = e.detail.value;
    this.setData({ 
      amount,
      canPay: parseFloat(amount) > 0
    });
  },

  onDescInput(e) {
    this.setData({ body: e.detail.value || '银龄时光增辉-服务支付' });
  },

  selectQuickAmount(e) {
    const amount = e.currentTarget.dataset.amount;
    this.setData({ 
      amount: String(amount),
      canPay: true
    });
  },

  doPay() {
    if (this.data.paying) return;
    
    const amount = parseFloat(this.data.amount);
    if (!amount || amount <= 0) {
      wx.showToast({ title: '请输入有效金额', icon: 'none' });
      return;
    }

    this.setData({ paying: true });

    wxPay({
      amount: amount,
      body: this.data.body
    })
    .then((res) => {
      this.setData({ 
        paying: false,
        payResult: { success: true, message: `订单号: ${res.orderNo}` }
      });
      wx.showToast({ title: '支付成功', icon: 'success' });
    })
    .catch((err) => {
      this.setData({ 
        paying: false,
        payResult: { success: false, message: err.message || '支付失败' }
      });
      wx.showToast({ title: err.message || '支付失败', icon: 'none' });
    });
  },

  goBack() {
    wx.navigateBack();
  }
});
