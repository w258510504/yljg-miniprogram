// pages/privacy/privacy.js
Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "隐私政策"
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    wx.setNavigationBarTitle({ title: '隐私政策' });
  },

  goBack() {
    wx.navigateBack();
  }
});
