// 结算记录
const api = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "结算记录",
    list: []
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    this.loadList();
  },

  async loadList() {
    try {
      const res = await this.request('/api/distributor/my/withdraws');
      if (res.code === 0) {
        this.setData({ list: res.data.list || [] });
      }
    } catch (err) {
      console.error(err);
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
