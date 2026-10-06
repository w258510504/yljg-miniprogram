// 通用导航栏方法 - 复制到每个子页面的 js
Page({
  data: {
    statusBarHeight: 20,
    pageTitle: '页面标题'
  },

  onLoad(options) {
    // 获取状态栏高度
    const systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
  },

  // 返回上一页
  goBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack({
        delta: 1
      });
    } else {
      // 如果已经是第一页，跳转到首页
      wx.switchTab({
        url: '/pages/home/home'
      });
    }
  }
});
