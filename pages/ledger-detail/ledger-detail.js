const ledgerDB = require('../../utils/ledger-db');

Page({
  data: {
    statusBarHeight: 20,
    detailDate: '',
    list: [],
    totalAmount: '0.00',
    totalCount: 0,
    loading: true,
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20,
      detailDate: options.date || ledgerDB.getToday(),
    });
    this.loadData();
  },

  loadData() {
    var that = this;
    that.setData({ loading: true });

    ledgerDB.getExpensesByDate(that.data.detailDate).then(function(list) {
      var total = 0;
      for (var i = 0; i < list.length; i++) {
        total += Number(list[i].amount) || 0;
      }
      that.setData({
        list: list || [],
        totalAmount: total.toFixed(2),
        totalCount: (list || []).length,
        loading: false,
      });
    }).catch(function() {
      that.setData({
        list: [],
        totalAmount: '0.00',
        totalCount: 0,
        loading: false,
      });
    });
  },

  // 长按删除
  onLongPress(e) {
    var that = this;
    var id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '删除确认',
      content: '确定删除这条记录吗？',
      success: function(res) {
        if (res.confirm) {
          ledgerDB.deleteExpense(id).then(function() {
            that.loadData();
            wx.showToast({ title: '已删除', icon: 'success' });
          }).catch(function() {
            wx.showToast({ title: '删除失败', icon: 'none' });
          });
        }
      }
    });
  },

  // 预览图片
  previewPhoto(e) {
    var src = e.currentTarget.dataset.src;
    if (src) {
      wx.previewImage({ urls: [src], current: src });
    }
  },
});
