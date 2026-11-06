// 酬劳记录
const API_BASE = 'https://api.ysjbj.cn';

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
