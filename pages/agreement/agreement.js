// pages/agreement/agreement.js
Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "用户协议",
    type: 'user', // user=用户协议 privacy=隐私政策
    title: '用户协议',
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    const type = options.type || 'user';
    this.setData({
      type,
      title: type === 'privacy' ? '隐私政策' : '用户协议'
    });
    wx.setNavigationBarTitle({ title: this.data.title });
  },

  goBack() {
    wx.navigateBack();
  }

});
