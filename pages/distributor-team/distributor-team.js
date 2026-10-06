// 我的团队
const API_BASE = 'https://api.ysjbj.cn';

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "我的团队",
    list: [],
    total: 0
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    this.loadTeam();
  },

  async loadTeam() {
    try {
      const res = await this.request('/api/distributor/my/team');
      if (res.code === 0) {
        this.setData({ list: res.data.list || [], total: res.data.total || 0 });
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
