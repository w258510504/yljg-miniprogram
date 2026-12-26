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

  // 付费内容支付成功后由 pay-cashier 调用：刷新 web-view 让 H5 重新拉已购全文/附件
  reloadContent() {
    const u = this.data.url || '';
    if (!u) return;
    const sep = u.indexOf('?') >= 0 ? '&' : '?';
    this.setData({ url: u + sep + '_r=' + Date.now() });
  },

  goBack() {
    wx.navigateBack();
  }
});