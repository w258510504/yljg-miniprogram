// miniprogram/pages/codes/codes.js
const api = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "兑换码",
    codes: [],
    filteredCodes: [],
    loading: true,
    activeTab: 'pending'
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    this.loadCodes();
  },

  onShow() {
    this.loadCodes();
  },

  async loadCodes() {
    this.setData({ loading: true });
    try {
      const codesData = await api.getMyCodes();
      const rawCodes = (codesData && codesData.list) || codesData || [];
      // 后端 status 是数字：0待核销 1已核销 2已过期；页面原有字符串判断会全部显示待使用
      const codes = rawCodes.map(c => Object.assign({}, c, {
        points: c.points || c.points_cost || 0,
        status: Number(c.status) === 1 ? 'verified' : (Number(c.status) === 2 ? 'cancelled' : 'pending'),
        userConfirmed: Number(c.user_confirmed) === 1,
      }));
      this.setData({
        codes,
        loading: false
      });
      this.filterCodes();
    } catch (e) {
      console.error('加载兑换码失败', e);
      this.setData({ loading: false });
      wx.showToast({ title: '加载失败', icon: 'none' });
    }
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    this.setData({ activeTab: tab });
    this.filterCodes();
  },

  filterCodes() {
    const { codes, activeTab } = this.data;

    // 后端订单状态：pending=待核销, verified=已核销, cancelled=已取消
    const filtered = codes.filter(code => {
      const status = code.status || '';

      if (activeTab === 'pending') {
        return status === 'pending';
      } else if (activeTab === 'redeemed') {
        return status === 'verified';
      } else if (activeTab === 'expired') {
        return status === 'cancelled';
      }
      return true;
    });

    this.setData({ filteredCodes: filtered });
  },

  showCode(e) {
    const code = e.currentTarget.dataset.code;
    wx.showModal({
      title: '兑换码',
      content: `码：${code.code}\n商品：${code.product_name}\n积分：${code.points}`,
      showCancel: false
    });
  },

  // 说明书：店员扫码后必须用户端确认，禁止单方面补录核销
  async confirmRedeem(e) {
    const code = e.currentTarget.dataset.code;
    if (!code || !code.code) return;
    try {
      await api.viralRedeemConfirm(code.code);
      wx.showToast({ title: '已确认核销', icon: 'success' });
      this.loadCodes();
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '确认失败', icon: 'none' });
    }
  },

  // 复制兑换码
  copyCode(e) {
    const code = e.currentTarget.dataset.code;
    wx.setClipboardData({
      data: code.code,  // 复制兑换码字符串
      success: () => {
        wx.showToast({ title: '已复制', icon: 'success' });
      }
    });
  },

  onPullDownRefresh() {
    this.loadCodes().then(() => {
      wx.stopPullDownRefresh();
    });
  },

  goBack() {
    wx.navigateBack();
  }

});
