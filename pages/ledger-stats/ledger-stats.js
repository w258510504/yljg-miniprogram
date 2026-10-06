const ledgerDB = require('../../utils/ledger-db');

Page({
  data: {
    statusBarHeight: 20,
    currentMonth: '',
    monthLabel: '',
    totalAmount: '0.00',
    totalCount: 0,
    categories: [],
    days: [],
    showExport: false,
    exportLoading: false,
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    var now = new Date();
    var y = now.getFullYear();
    var m = String(now.getMonth() + 1).padStart(2, '0');
    var currentMonth = y + '-' + m;
    var monthLabel = y + '年' + m + '月';

    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20,
      currentMonth: currentMonth,
      monthLabel: monthLabel,
    });
    this.loadStats();
  },

  loadStats() {
    var that = this;
    ledgerDB.getMonthStats(that.data.currentMonth).then(function(stats) {
      that.setData({
        totalAmount: stats.totalAmount || '0.00',
        totalCount: stats.totalCount || 0,
        categories: stats.categories || [],
        days: stats.days || [],
      });
    }).catch(function() {
      that.setData({
        totalAmount: '0.00',
        totalCount: 0,
        categories: [],
        days: [],
      });
    });
  },

  // 切换月份
  prevMonth() {
    this.changeMonth(-1);
  },

  nextMonth() {
    this.changeMonth(1);
  },

  changeMonth(offset) {
    var parts = this.data.currentMonth.split('-');
    var y = parseInt(parts[0]);
    var m = parseInt(parts[1]) + offset;
    if (m > 12) { y += 1; m = 1; }
    if (m < 1) { y -= 1; m = 12; }
    var cm = y + '-' + String(m).padStart(2, '0');
    var ml = y + '年' + m + '月';
    this.setData({
      currentMonth: cm,
      monthLabel: ml,
    });
    this.loadStats();
  },

  // 查看某日明细
  viewDay(e) {
    var date = e.currentTarget.dataset.date;
    wx.navigateTo({ url: '/pages/ledger-detail/ledger-detail?date=' + date });
  },

  // 导出台账
  exportLedger() {
    var that = this;
    wx.showModal({
      title: '导出台账',
      content: '将生成 ' + that.data.monthLabel + ' 完整台账报表，确认导出？',
      success: function(res) {
        if (res.confirm) {
          that.doExport();
        }
      }
    });
  },

  doExport() {
    var that = this;
    that.setData({ exportLoading: true });

    ledgerDB.exportMonthLedger(that.data.currentMonth).then(function(text) {
      that.setData({ exportLoading: false });
      wx.setClipboardData({
        data: text,
        success: function() {
          wx.showModal({
            title: '导出成功',
            content: '台账内容已复制到剪贴板。\n\n可以发送给管理员或粘贴到备忘录保存。\n\n您也可以登录Web后台在线查看和导出数据。',
            showCancel: false,
            confirmText: '知道了',
          });
        },
        fail: function() {
          wx.showToast({ title: '导出失败，请重试', icon: 'none' });
        }
      });
    }).catch(function() {
      that.setData({ exportLoading: false });
      wx.showToast({ title: '导出失败，请检查网络', icon: 'none' });
    });
  },
});
