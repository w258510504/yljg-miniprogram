const ledgerDB = require('../../utils/ledger-db');
const cameraPerm = require('../../utils/camera-permission');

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
    lastExpense: null,   // 2026-12-21 人性化：上一笔记录，供「照上一笔再记」一键填入
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20,
      categories: ledgerDB.getCategories(),
      todayDate: ledgerDB.getToday(),
    });
    this.loadLastExpense();
  },

  // 取最近一笔，展示「上一笔」快捷卡；没有记录时不显示
  loadLastExpense() {
    var that = this;
    ledgerDB.getRecentExpenses(1).then(function(list) {
      var last = list && list[0];
      if (!last) return;
      var amt = Number(last.amount) || 0;
      if (amt <= 0) return;
      that.setData({ lastExpense: {
        category: last.category || '其他',
        amountText: (Math.round(amt * 100) / 100).toString(),
        items: last.items || '',
        note: last.note || ''
      } });
    }).catch(function() {});
  },

  // 照上一笔填好分类/金额/明细/备注（凭证和日期不照抄），改个金额就能存
  useLast() {
    var last = this.data.lastExpense;
    if (!last) return;
    var cats = this.data.categories || [];
    var ci = cats.indexOf(last.category);
    var patch = {
      amount: last.amountText || '',
      items: last.items || '',
      note: last.note || ''
    };
    if (ci >= 0) patch.categoryIndex = ci;
    this.setData(patch);
    wx.showToast({ title: '已照上一笔填好，核对后保存', icon: 'none' });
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

  // 拍照上传（接入相机权限引导）
  takePhoto() {
    var that = this;
    cameraPerm.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['camera', 'album'],
      sizeType: ['compressed'],
      success: function(res) {
        that.setData({ photoPath: res.tempFiles[0].tempFilePath });
      },
      fail: function() {
        wx.showToast({ title: '打不开相机，请检查权限', icon: 'none' });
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

    ledgerDB.uploadPhoto(that.data.photoPath).then(function (photoUrl) {
      return ledgerDB.addExpense({
        category: category,
        amount: amount,
        items: that.data.items,
        photoPath: photoUrl,
        note: that.data.note,
      });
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
    }).catch(function (err) {
      that.setData({ submitting: false });
      wx.showToast({ title: (err && err.message) || '记账失败，请检查网络', icon: 'none' });
    });
  },
});
