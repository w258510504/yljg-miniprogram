const ledgerDB = require('../../utils/ledger-db');
const cameraPerm = require('../../utils/camera-permission');

// 生成近 N 个月份列表 ['YYYY-MM', ...]，含当月，最新在前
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

// 某月的默认归属日期：当月就取今天，往月取该月最后一天（补录整月小票）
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
    photoPath: '',
    categories: [],
    categoryIndex: 0,
    items: [
      { name: '', price: '' }
    ],
    totalAmount: '0.00',
    note: '',
    submitting: false,
    recognizing: false,    // OCR 识别中
    recognizingItems: [],  // 识别结果
    manualMode: false,     // 手动记账模式：不拍照也能填明细（2026-12-11 补）
    monthList: [],         // 可选月份（近12个月）
    monthIndex: 0,         // 默认当前月
    expenseDate: '',       // 记账归属日期 YYYY-MM-DD（默认所选月份当天）
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    // 生成近12个月份列表（含当月），支持补录上月/往月小票
    var months = buildMonthList(12);
    var idx = 0;
    if (options && options.yearMonth) {
      var found = months.indexOf(options.yearMonth);
      if (found >= 0) idx = found;
    }
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20,
      categories: ledgerDB.getCategories(),
      monthList: months,
      monthIndex: idx,
      expenseDate: defaultDateForMonth(months[idx]),
    });
  },

  // 切换归属月份
  onMonthChange(e) {
    var idx = Number(e.detail.value);
    this.setData({
      monthIndex: idx,
      expenseDate: defaultDateForMonth(this.data.monthList[idx]),
    });
  },

  // 进入手动记账模式（不碰相机/相册权限）
  startManual() {
    this.setData({ manualMode: true, photoPath: '' });
  },

  // 退出手动模式，回到拍照入口
  exitManual() {
    this.setData({ manualMode: false });
  },

  // 拍照（2026-11-25 华为机修复：接入权限引导 + 相机失败可退回相册）
  takePhoto() {
    var that = this;
    cameraPerm.chooseMedia({
      count: 1,
      mediaType: ['image'],
      // 不再写死相机：相机被系统关掉时，微信会退回让用户选相册，不至于卡死
      sourceType: ['camera', 'album'],
      sizeType: ['compressed'],
      camera: 'back',
      success: function(res) {
        var path = res.tempFiles[0].tempFilePath;
        that.setData({ photoPath: path });
        that.compressImage(path).then(function(compressedPath) {
          that._doOcr(compressedPath);
        });
      },
      onCancel: function() {
        // 用户主动取消，静默
      },
      fail: function() {
        wx.showToast({ title: '打不开相机，可试着从相册选', icon: 'none' });
      }
    });
  },

  // 从相册选择（接入权限引导）
  choosePhoto() {
    var that = this;
    cameraPerm.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album'],
      sizeType: ['compressed'],
      success: function(res) {
        var path = res.tempFiles[0].tempFilePath;
        that.setData({ photoPath: path });
        that.compressImage(path).then(function(compressedPath) {
          that._doOcr(compressedPath);
        });
      },
      fail: function() {
        wx.showToast({ title: '打不开相册，请检查权限', icon: 'none' });
      }
    });
  },

  // 压缩图片（2026-11-01 修复：wx.chooseMedia 的 sizeType:'compressed' 已失效，
  // 拍到的原图 base64 会超后端 4MB 限制被拒；这里手动 wx.compressImage 压缩）
  compressImage(src) {
    return new Promise(function(resolve) {
      wx.compressImage({
        src: src,
        quality: 60,
        success: function(res) {
          resolve(res.tempFilePath);
        },
        fail: function() {
          resolve(src); // 压缩失败用原图兜底
        }
      });
    });
  },

  // 执行 OCR 识别
  _doOcr(filePath) {
    var that = this;
    that.setData({ recognizing: true, recognizingItems: [] });
    wx.showLoading({ title: '识别小票中...' });

    ledgerDB.recognizeReceipt(filePath).then(function(result) {
      wx.hideLoading();
      that.setData({ recognizing: false });

      // 注意：api.request 内部已解包，result 就是后端 data 本身（不是 { code, data }）。
      // 之前写成 result.code === 0 恒为 false，导致每次扫描都提示"识别失败"。
      var data = result || {};
      var items = Array.isArray(data.items) ? data.items : [];

      // 填充明细
      if (items.length > 0) {
        var filledItems = items.map(function(item) {
          return {
            name: item.name || '',
            price: item.price !== null && item.price !== undefined ? String(item.price) : ''
          };
        });
        that.setData({ items: filledItems, recognizingItems: filledItems });
      }

      // 填充备注（商户名）
      if (data.note) {
        that.setData({ note: data.note });
      }

      // 填充总金额：优先用模型结果，缺失时用明细汇总兜底
      if (data.total !== null && data.total !== undefined && !isNaN(Number(data.total))) {
        that.setData({ totalAmount: Number(data.total).toFixed(2) });
      } else if (items.length > 0) {
        var sum = 0;
        for (var k = 0; k < items.length; k++) {
          sum += parseFloat(items[k].price) || 0;
        }
        if (sum > 0) {
          that.setData({ totalAmount: sum.toFixed(2) });
        }
      }

      // 结果提示
      if (items.length === 0) {
        wx.showToast({ title: '未识别到商品，请手动填写', icon: 'none', duration: 2000 });
      } else {
        wx.showToast({
          title: '识别到 ' + items.length + ' 个商品，请核对后保存',
          icon: 'none',
          duration: 2000
        });
      }
    }).catch(function(err) {
      wx.hideLoading();
      that.setData({ recognizing: false });
      console.error('OCR error:', err);
      // 展示后端返回的真实原因（图片过大 / 密钥未配置 / 额度不足等）
      var msg = (err && (err.message || err.msg)) || '识别失败，请手动填写';
      wx.showToast({ title: msg, icon: 'none', duration: 2500 });
    });
  },

  // 预览照片
  previewPhoto() {
    if (this.data.photoPath) {
      wx.previewImage({ urls: [this.data.photoPath] });
    }
  },

  // 删除照片
  deletePhoto() {
    this.setData({ photoPath: '' });
  },

  // 切换分类
  onCategoryChange(e) {
    this.setData({ categoryIndex: Number(e.detail.value) });
  },

  // 添加明细行
  addItem() {
    var items = this.data.items;
    items.push({ name: '', price: '' });
    this.setData({ items: items });
  },

  // 删除明细行
  removeItem(e) {
    var index = e.currentTarget.dataset.index;
    var items = this.data.items;
    if (items.length <= 1) return;
    items.splice(index, 1);
    this.setData({ items: items });
    this.calcTotal();
  },

  // 明细输入
  onItemNameInput(e) {
    var index = e.currentTarget.dataset.index;
    var items = this.data.items;
    items[index].name = e.detail.value;
    this.setData({ items: items });
  },

  onItemPriceInput(e) {
    var index = e.currentTarget.dataset.index;
    var items = this.data.items;
    items[index].price = e.detail.value;
    this.setData({ items: items });
    this.calcTotal();
  },

  // 计算总金额
  calcTotal() {
    var total = 0;
    var items = this.data.items;
    for (var i = 0; i < items.length; i++) {
      total += parseFloat(items[i].price) || 0;
    }
    this.setData({ totalAmount: total.toFixed(2) });
  },

  // 备注输入
  onNoteInput(e) {
    this.setData({ note: e.detail.value });
  },

  // 提交保存
  submitExpense() {
    var that = this;
    if (that.data.submitting) return;

    var total = parseFloat(that.data.totalAmount) || 0;
    if (total === 0) {
      wx.showToast({ title: '请输入金额', icon: 'none' });
      return;
    }

    that.setData({ submitting: true });

    var categories = that.data.categories;
    var category = categories[that.data.categoryIndex] || '其他';

    // 拼接明细
    var itemNames = [];
    for (var i = 0; i < that.data.items.length; i++) {
      var item = that.data.items[i];
      if (item.name) {
        itemNames.push(item.name + ' ' + (item.price || '0') + '元');
      }
    }

    ledgerDB.uploadPhoto(that.data.photoPath).then(function (photoUrl) {
      return ledgerDB.addExpense({
        category: category,
        amount: total,
        items: itemNames.join('，'),
        date: that.data.expenseDate || undefined,  // 归属到所选月份（补录往月小票）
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

  // 快捷金额
  quickAmount(e) {
    var amount = e.currentTarget.dataset.amount;
    var items = this.data.items;
    var found = false;
    for (var i = 0; i < items.length; i++) {
      if (!items[i].price || items[i].price === '0') {
        items[i].price = String(amount);
        found = true;
        break;
      }
    }
    if (!found) {
      items.push({ name: '', price: String(amount) });
    }
    this.setData({ items: items });
    this.calcTotal();
  },
});
