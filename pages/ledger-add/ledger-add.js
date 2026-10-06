const ledgerDB = require('../../utils/ledger-db');

Page({
  data: {
    statusBarHeight: 20,
    categories: [],
    categoryIndex: 0,
    amount: '',
    items: '',
    photoPath: '',
    note: '',
    submitting: false,
    todayDate: '',
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20,
      categories: ledgerDB.getCategories(),
      todayDate: ledgerDB.getToday(),
    });
  },

  onCategoryChange(e) {
    this.setData({ categoryIndex: Number(e.detail.value) });
  },

  onAmountInput(e) {
    this.setData({ amount: e.detail.value });
  },

  onItemsInput(e) {
    this.setData({ items: e.detail.value });
  },

  onNoteInput(e) {
    this.setData({ note: e.detail.value });
  },

  // 拍照上传
  takePhoto() {
    var that = this;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['camera', 'album'],
      sizeType: ['compressed'],
      success: function(res) {
        that.setData({ photoPath: res.tempFiles[0].tempFilePath });
      }
    });
  },

  previewPhoto() {
    if (this.data.photoPath) {
      wx.previewImage({ urls: [this.data.photoPath] });
    }
  },

  deletePhoto() {
    this.setData({ photoPath: '' });
  },

  // 快捷金额
  quickAmount(e) {
    var amount = e.currentTarget.dataset.amount;
    this.setData({ amount: String(amount) });
  },

  // 提交
  submit() {
    var that = this;
    if (that.data.submitting) return;

    var amount = parseFloat(that.data.amount) || 0;
    if (amount <= 0) {
      wx.showToast({ title: '请输入有效金额', icon: 'none' });
      return;
    }

    that.setData({ submitting: true });

    var categories = that.data.categories;
    var category = categories[that.data.categoryIndex] || '其他';

    ledgerDB.addExpense({
      category: category,
      amount: amount,
      items: that.data.items,
      photoPath: that.data.photoPath,
      note: that.data.note,
    }).then(function() {
      wx.showToast({ title: '记账成功', icon: 'success', duration: 1500 });
      setTimeout(function() {
        var pages = getCurrentPages();
        var prevPage = pages[pages.length - 2];
        if (prevPage && prevPage.loadTodayStats) {
          prevPage.loadTodayStats();
        }
        wx.navigateBack();
      }, 1200);
    }).catch(function() {
      that.setData({ submitting: false });
      wx.showToast({ title: '记账失败，请检查网络', icon: 'none' });
    });
  },
});
