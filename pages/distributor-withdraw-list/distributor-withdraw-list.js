// 提现记录
const API_BASE = 'https://api.ysjbj.cn';

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "提现记录",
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

  request(url) {
    return new Promise((resolve, reject) => {
      const token = wx.getStorageSync('token');
      wx.request({
        url: API_BASE + url,
        header: { 'Authorization': `Bearer ${token}` },
        success: (res) => resolve(res.data),
        fail: reject
      });
    });
  },

  goBack() {
    wx.navigateBack();
  }

});
