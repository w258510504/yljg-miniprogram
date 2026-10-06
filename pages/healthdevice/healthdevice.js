const app = getApp();

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "健康设备",
  },

  // 跳转到外部设备管理平台（携带用户token）
  goToPlatform() {
    const token = wx.getStorageSync('token') || '';
    const url = `https://web.yiyangiot.com/device/#/?token=${token}`;
    wx.navigateTo({
      url: `/pages/webview/webview?url=${encodeURIComponent(url)}`
    });
  },

  goBack() {
    wx.navigateBack();
  }

});
