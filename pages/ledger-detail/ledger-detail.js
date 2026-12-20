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
        // 后端存的是 /uploads/... 相对路径，补域名小程序 image 才能显示
        if (list[i].photoPath) list[i].photoPath = ledgerDB.toFullPhotoUrl(list[i].photoPath);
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

  // 删除确认（点"删除"按钮和长按都走这里）
  confirmDelete(id) {
    var that = this;
    if (!id) return;
    wx.showModal({
      title: '删除确认',
      content: '确定删除这条记录吗？删除后不可恢复。',
      confirmColor: '#ff3b30',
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

  // 点"删除"按钮
  onDeleteExpense(e) {
    this.confirmDelete(e.currentTarget.dataset.id);
  },

  // 长按删除（保留，方便老用户）
  onLongPress(e) {
    this.confirmDelete(e.currentTarget.dataset.id);
  },

  // 预览图片
  previewPhoto(e) {
    var src = e.currentTarget.dataset.src;
    if (src) {
      wx.previewImage({ urls: [src], current: src });
    }
  },
});
