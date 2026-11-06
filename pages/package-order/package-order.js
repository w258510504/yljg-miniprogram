/**
 * 套餐统一在线下单页
 * 平台所有门店共用这一条下单链路：选门店 → 选套餐 → 填联系人 → 提交订单。
 * 门店电话/微信不出现在页面；留下的是用户自己的联系方式，仅用于门店回访确认。
 */
const PKG = require('../../utils/package-data');
const STORE = require('../../utils/package-store');

function today() {
  const d = new Date(Date.now() + 8 * 3600 * 1000); // 统一 UTC+8
  const p = function (n) { return n < 10 ? '0' + n : '' + n; };
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
}

Page({
  data: {
    storeId: 0,
    storeName: '',
    storeList: [],
    showStorePicker: false,
    packageId: '',
    pkg: null,
    packageList: [],
    showPkgPicker: false,
    contactName: '',
    contactPhone: '',
    serviceDate: '',
    serviceTime: '',
    remark: '',
    startDate: '',
    notes: null,
    orderEnabled: true,
    submitting: false
  },

  onLoad: function (options) {
    const self = this;
    const date = today();
    this.setData({ packageId: options.id || '', startDate: date, serviceDate: date, notes: PKG.NOTES });
    try {
      const u = wx.getStorageSync('userInfo') || {};
      this.setData({ contactName: u.name || u.nickName || '', contactPhone: u.phone || '' });
    } catch (e) {}

    STORE.loadStores().then(function (list) { self.setData({ storeList: list }); });
    STORE.ensure().then(function () { self.syncStore(); });
  },

  syncStore: function () {
    const info = PKG.getStoreInfo();
    const sid = info && info.id ? info.id : STORE.currentStoreId();
    const pkgList = PKG.getPackages().map(function (p) {
      return { id: p.id, icon: p.icon, name: p.name, price: p.price, priceUnit: p.priceUnit };
    });
    let pid = this.data.packageId;
    if (!pid && pkgList.length) pid = pkgList[0].id;
    this.setData({
      storeId: sid || 0,
      storeName: info ? (info.name || '') : '',
      packageList: pkgList,
      packageId: pid,
      pkg: pid ? PKG.getPackageById(pid) : null,
      notes: PKG.NOTES,
      orderEnabled: PKG.isOrderEnabled()
    });
  },

  openStorePicker: function () { this.setData({ showStorePicker: true }); },
  closeStorePicker: function () { this.setData({ showStorePicker: false }); },
  noop: function () {},

  pickStore: function (e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name;
    STORE.setCurrentStore(id, name);
    const self = this;
    this.setData({ showStorePicker: false, storeId: Number(id) || 0, storeName: name });
    STORE.ensure(id).then(function () { self.syncStore(); });
  },

  openPkgPicker: function () { this.setData({ showPkgPicker: true }); },
  closePkgPicker: function () { this.setData({ showPkgPicker: false }); },

  pickPackage: function (e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ packageId: id, pkg: PKG.getPackageById(id), showPkgPicker: false });
  },

  onName: function (e) { this.setData({ contactName: e.detail.value }); },
  onPhone: function (e) { this.setData({ contactPhone: e.detail.value }); },
  onDate: function (e) { this.setData({ serviceDate: e.detail.value }); },
  onTime: function (e) { this.setData({ serviceTime: e.detail.value }); },
  onRemark: function (e) { this.setData({ remark: e.detail.value }); },

  submit: function () {
    const d = this.data;
    if (d.submitting) return;
    if (!d.storeId) { wx.showToast({ title: '请先选择服务门店', icon: 'none' }); return; }
    if (!d.packageId || !d.pkg) { wx.showToast({ title: '请选择套餐', icon: 'none' }); return; }
    if (!d.contactName.trim()) { wx.showToast({ title: '请填写联系人', icon: 'none' }); return; }
    if (!/^1[3-9]\d{9}$/.test(d.contactPhone.trim())) { wx.showToast({ title: '请填写正确的手机号', icon: 'none' }); return; }
    if (!d.serviceDate || !d.serviceTime) { wx.showToast({ title: '请选择期望上门时间', icon: 'none' }); return; }
    if (!d.orderEnabled) { wx.showToast({ title: '平台暂未开放下单', icon: 'none' }); return; }

    const self = this;
    const summary = d.pkg.name + ' · ' + d.pkg.price + ' ' + (d.pkg.priceUnit || '');
    wx.showModal({
      title: '确认在线下单',
      content: '服务门店：' + (d.storeName || ('#' + d.storeId)) + '\n套餐：' + summary +
        '\n\n提交后由门店与您联系确认，线下签订服务协议后再付款；本页不收取任何费用。',
      confirmText: '确认下单',
      success: function (r) { if (r.confirm) self.doSubmit(); }
    });
  },

  doSubmit: function () {
    const d = this.data;
    const self = this;
    this.setData({ submitting: true });
    wx.showLoading({ title: '提交中...' });
    STORE.createOrder({
      storeId: d.storeId,
      packageKey: d.packageId,
      quantity: 1,
      contactName: d.contactName.trim(),
      contactPhone: d.contactPhone.trim(),
      serviceDate: d.serviceDate,
      serviceTime: d.serviceTime,
      remark: d.remark.trim()
    }).then(function (res) {
      wx.hideLoading();
      self.setData({ submitting: false });
      wx.showModal({
        title: '下单成功',
        content: '订单号：' + (res && res.orderNo ? res.orderNo : '') +
          '\n服务门店：' + (d.storeName || '') +
          '\n门店会按您填写的电话联系确认，请留意接听。',
        confirmText: '查看订单',
        cancelText: '返回',
        success: function (r) {
          if (r.confirm) wx.redirectTo({ url: '/pages/package-orders/package-orders' });
          else wx.navigateBack();
        }
      });
    }).catch(function (err) {
      wx.hideLoading();
      self.setData({ submitting: false });
      wx.showToast({ title: (err && err.message) || '下单失败，请稍后重试', icon: 'none' });
    });
  }
});
