const ledgerDB = require('../../utils/ledger-db');
const cameraPerm = require('../../utils/camera-permission');

// 生成近 N 个月份列表 ['YYYY-MM', ...]，含当月，最新在前（与 ledger-scan 同口径）
function buildMonthList(n) {
  var list = [];
  var now = new Date();
  for (var i = 0; i < n; i++) {
    var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    var y = d.getFullYear();
    var m = (d.getMonth() + 1) < 10 ? '0' + (d.getMonth() + 1) : '' + (d.getMonth() + 1);
    list.push(y + '-' + m);
  }
  return list;
}

// 某月的默认归属日期：当月取今天，往月取该月最后一天
function defaultDateForMonth(ym) {
  if (!ym) return '';
  var parts = ym.split('-');
  var y = Number(parts[0]);
  var m = Number(parts[1]);
  var now = new Date();
  if (y === now.getFullYear() && m === (now.getMonth() + 1)) {
    var dd = now.getDate() < 10 ? '0' + now.getDate() : '' + now.getDate();
    return ym + '-' + dd;
  }
  var lastDay = new Date(y, m, 0).getDate();
  return ym + '-' + (lastDay < 10 ? '0' + lastDay : '' + lastDay);
}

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
    monthList: [],         // 可选月份（近12个月，含当月）
    monthIndex: 0,         // 默认当前月
    expenseDate: '',       // 记账归属日期 YYYY-MM-DD
    lastExpense: null,   // 2026-12-21 人性化：上一笔记录，供「照上一笔再记」一键填入
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    var months = buildMonthList(12);
    var idx = 0;
    if (options && options.yearMonth) {
      var found = months.indexOf(options.yearMonth);
      if (found >= 0) idx = found;
    }
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20,
      categories: ledgerDB.getCategories(),
      todayDate: ledgerDB.getToday(),
      monthList: months,
      monthIndex: idx,
      expenseDate: defaultDateForMonth(months[idx]),
    });
    this.loadLastExpense();
  },

  // 切换归属月份
  onMonthChange(e) {
    var idx = Number(e.detail.value);
    this.setData({
      monthIndex: idx,
      expenseDate: defaultDateForMonth(this.data.monthList[idx]),
    });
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
        date: that.data.expenseDate || undefined,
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
