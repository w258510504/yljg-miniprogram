const app = getApp();
const api = require('../../utils/api');
const ledgerDB = require('../../utils/ledger-db');

Page({
  data: {
    statusBarHeight: 20,
    todayTotal: '0.00',
    todayCount: 0,
    expenseList: [],
    loading: true,
    storeName: '',
    todayDate: '',
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20,
      todayDate: ledgerDB.getToday(),
    });
    this.loadStoreInfo();
  },

  onShow() {
    this.loadStoreInfo();
    this.loadTodayStats();
  },

  loadStoreInfo() {
    var staffInfo = api.getStaffInfo();
    var storeName = (staffInfo && staffInfo.storeName) || '当前门店';
    // 选中了子门店就显示子门店名（各门店台账数据隔离的可见反馈）
    try {
      var sub = wx.getStorageSync('ledgerCurrentSubStore');
      if (sub && sub.name) storeName = sub.name;
    } catch (e) {}
    this.setData({ storeName: storeName });
  },

  loadTodayStats() {
    var that = this;
    that.setData({ loading: true });
    ledgerDB.getTodayStats().then(function(stats) {
      that.setData({
        todayTotal: stats.todayTotal || '0.00',
        todayCount: stats.todayCount || 0,
      });
      // 再加载今日列表
      return ledgerDB.getExpensesByDate(that.data.todayDate);
    }).then(function(list) {
      that.setData({
        expenseList: list || [],
        loading: false,
      });
    }).catch(function() {
      that.setData({
        expenseList: [],
        loading: false,
      });
    });
  },

  // 跳转 - 扫小票
  goScan() {
    wx.navigateTo({ url: '/pages/ledger-scan/ledger-scan' });
  },

  // 跳转 - 手动记账
  goAdd() {
    wx.navigateTo({ url: '/pages/ledger-add/ledger-add' });
  },

  // 跳转 - 月度统计
  goStats() {
    wx.navigateTo({ url: '/pages/ledger-stats/ledger-stats' });
  },

  // 跳转 - 子门店管理
  goStores() {
    wx.navigateTo({ url: '/pages/ledger-stores/ledger-stores' });
  },

  // 查看某日明细
  viewDate(e) {
    var date = e.currentTarget.dataset.date;
    wx.navigateTo({ url: '/pages/ledger-detail/ledger-detail?date=' + date });
  },

  // 删除确认（点"删除"按钮和长按都走这里）
  confirmDelete(id) {
    var that = this;
    if (!id) return;
    wx.showModal({
      title: '删除确认',
      content: '确定要删除这条记录吗？删除后不可恢复。',
      confirmColor: '#ff3b30',
      success: function(res) {
        if (res.confirm) {
          ledgerDB.deleteExpense(id).then(function() {
            that.loadTodayStats();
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
