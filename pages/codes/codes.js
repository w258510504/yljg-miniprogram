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
      const codes = (codesData && codesData.list) || codesData || [];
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
