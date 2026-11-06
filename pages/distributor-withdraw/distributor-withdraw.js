// 服务酬劳结算
const API_BASE = 'https://api.ysjbj.cn';

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "服务酬劳结算",
    withdrawable: 0,
    amount: '',
    submitting: false
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    this.loadDistributorInfo();
  },

  async loadDistributorInfo() {
    try {
      const res = await this.request('/api/distributor/my');
      if (res.code === 0 && res.data) {
        this.setData({ withdrawable: res.data.withdrawable_amount || 0 });
      }
    } catch (err) {
      console.error(err);
    }
  },

  onAmountInput(e) {
    this.setData({ amount: e.detail.value });
  },

  // 全部结算
  setAllAmount() {
    this.setData({ amount: String(this.data.withdrawable) });
  },

  async submitWithdraw() {
    const { amount, withdrawable, submitting } = this.data;

    if (submitting) return;

    if (!amount || parseFloat(amount) <= 0) {
      wx.showToast({ title: '请输入正确的结算金额', icon: 'none' });
      return;
    }

    if (parseFloat(amount) > parseFloat(withdrawable)) {
      wx.showToast({ title: '可结算金额不足', icon: 'none' });
      return;
    }

    if (parseFloat(amount) < 1) {
      wx.showToast({ title: '单笔最低结算1元', icon: 'none' });
      return;
    }

    this.setData({ submitting: true });

    try {
      const res = await this.request('/api/distributor/my/withdraw', 'POST', {
        amount: parseFloat(amount),
        method: 'wechat'
      });

      if (res.code === 0) {
        wx.showToast({ title: '申请已提交', icon: 'success' });
        setTimeout(() => wx.navigateBack(), 1500);
      } else {
        wx.showToast({ title: res.message || '申请提交失败', icon: 'none' });
      }
    } catch (err) {
      wx.showToast({ title: err.message || '申请提交失败', icon: 'none' });
    } finally {
      this.setData({ submitting: false });
    }
  },

  request(url, method = 'GET', data = {}) {
    return new Promise((resolve, reject) => {
      const token = wx.getStorageSync('token');
      wx.request({
        url: API_BASE + url,
        method,
        data,
        header: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        success: (res) => resolve(res.data),
        fail: reject
      });
    });
  },

  goBack() {
    wx.navigateBack();
  }

});
