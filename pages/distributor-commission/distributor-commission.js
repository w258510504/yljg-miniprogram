// 酬劳记录
const api = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "酬劳明细",
    list: [],
    totalAmount: 0
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    this.loadCommissions();
  },

  async loadCommissions() {
    try {
      const res = await this.request('/api/distributor/my/commissions');
      if (res.code === 0) {
        this.setData({
          list: res.data.list || [],
          totalAmount: res.data.totalAmount || 0
        });
      }
    } catch (err) {
      console.error('加载酬劳记录失败', err);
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
