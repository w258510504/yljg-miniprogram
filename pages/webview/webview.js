Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "浏览页",
    url: ''
  },

  onLoad(options) {
    const systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    let url = decodeURIComponent(options.url || '');
    const token = options.token ? decodeURIComponent(options.token) : '';
    if (token) {
      this._token = token;
    }
    this.setData({ url });
  },

  onMessage(e) {
    // 接收网页消息
  },

  onLoadError() {
    wx.showToast({ title: '页面加载失败', icon: 'none' });
  },

  goBack() {
    wx.navigateBack();
  }
});