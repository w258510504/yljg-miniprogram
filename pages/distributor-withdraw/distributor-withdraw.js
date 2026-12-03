// 服务酬劳结算
const api = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "服务酬劳结算",
    withdrawable: 0,
    amount: '',
    method: 'wechat',      // 收款方式：wechat 微信零钱 / bank 银行卡（2026-11-28 审核整改）
    accountName: '',       // 收款人姓名（后端 account_name）
    accountNo: '',         // 收款账号：微信号/手机号 或 银行卡号（后端 bank_account）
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

  // 2026-11-28 审核整改：收款信息录入，与后端 withdraw 接口字段对齐
  onMethodChange(e) {
    this.setData({ method: e.detail.value });
  },

  onAccountNameInput(e) {
    this.setData({ accountName: e.detail.value });
  },

  onAccountNoInput(e) {
    this.setData({ accountNo: e.detail.value });
  },

  // 全部结算
  setAllAmount() {
    this.setData({ amount: String(this.data.withdrawable) });
  },

  async submitWithdraw() {
    const { amount, withdrawable, method, accountName, accountNo, submitting } = this.data;

    if (submitting) return;

    if (!amount || parseFloat(amount) <= 0) {
      wx.showToast({ title: '请输入正确的结算金额', icon: 'none' });
      return;
    }

    if (parseFloat(amount) > parseFloat(withdrawable)) {
      wx.showToast({ title: '可结算金额不足', icon: 'none' });
      return;
    }

    // 2026-11-28 审核整改：移除「单笔最低1元」提现门槛，改为收款信息完整性与金额有效性校验
    if (!accountName || !accountName.trim()) {
      wx.showToast({ title: '请填写收款人姓名', icon: 'none' });
      return;
    }
    if (!accountNo || !accountNo.trim()) {
      wx.showToast({ title: method === 'bank' ? '请填写收款银行卡号' : '请填写收款微信号或手机号', icon: 'none' });
      return;
    }

    this.setData({ submitting: true });

    try {
      // 字段与后端 POST /api/distributor/my/withdraw 对齐：bank_name=收款方式说明，bank_account=收款账号，account_name=收款人
      const res = await this.request('/api/distributor/my/withdraw', 'POST', {
        amount: parseFloat(amount),
        bank_name: method === 'bank' ? '银行卡' : '微信零钱',
        bank_account: accountNo.trim(),
        account_name: accountName.trim()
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

  // 复用全局 api（token / 401 自动重登），返回保持 {code, data}（P11）
  request(url, method = 'GET', data = {}) {
    return api.request({ url, method, data })
      .then(inner => ({ code: 0, data: inner }))
      .catch(err => { throw err; });
  },

  goBack() {
    wx.navigateBack();
  }

});
