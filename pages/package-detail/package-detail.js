/**
 * 套餐详情页（SaaS）：门店价格/信息由后端合并，统一引导在线下单
 */
const PKG = require('../../utils/package-data');
const STORE = require('../../utils/package-store');

Page({
  data: {
    pkg: null,
    others: [],
    showCompare: false,
    compare: null,
    notes: null,
    storeName: '',
    storeAddr: '',
    storeHours: '',
    hasStore: false,
    orderEnabled: true,
    showPicker: false,
    storeList: []
  },

  onLoad: function (options) {
    this._id = options.id || 'p365';
    this.setData({ compare: PKG.getCompare(), notes: PKG.NOTES });
    this._loaded = true;
    const self = this;
    STORE.ensure().then(function () { self.render(); });
  },

  onShow: function () {
    if (this._loaded) {
      const self = this;
      STORE.ensure().then(function () { self.render(); });
    }
    this._loaded = true;
  },

  render: function () {
    const raw = PKG.getPackageById(this._id);
    if (!raw) {
      wx.showToast({ title: '该门店未上架此套餐', icon: 'none' });
      this.setData({ pkg: null });
      return;
    }
    const groups = raw.serviceGroups || null;
    const totalCount = groups
      ? groups.reduce(function (s, g) { return s + (g.items ? g.items.length : 0); }, 0)
      : (raw.items || []).length;
    const pkg = Object.assign({}, raw, {
      serviceGroups: groups,
      itemCount: totalCount
    });
    const id = this._id;
    const others = PKG.getPackages().filter(function (p) { return p.id !== id; }).map(function (p) {
      return {
        id: p.id, icon: p.icon, name: p.name, price: p.price,
        priceUnit: p.priceUnit, tagline: p.tagline, badge: p.badge
      };
    });
    const info = PKG.getStoreInfo();
    this.setData({
      pkg: pkg,
      others: others,
      showCompare: this._id === 'p4680',
      notes: PKG.NOTES,
      storeName: info ? (info.name || '') : '',
      storeAddr: info ? (info.address || '') : '',
      storeHours: info ? (info.businessHours || '') : '',
      hasStore: !!(info && info.id),
      orderEnabled: PKG.isOrderEnabled()
    });
  },

  goOther: function (e) {
    wx.redirectTo({ url: '/pages/package-detail/package-detail?id=' + e.currentTarget.dataset.id });
  },

  goPackages: function () {
    wx.navigateTo({ url: '/pages/packages/packages' });
  },

  goOrder: function () {
    wx.navigateTo({ url: '/pages/package-order/package-order?id=' + this._id });
  },

  goMyOrders: function () {
    wx.navigateTo({ url: '/pages/package-orders/package-orders' });
  },

  openPicker: function () {
    const self = this;
    STORE.loadStores().then(function (list) {
      if (!list.length) { wx.showToast({ title: '暂无可选门店', icon: 'none' }); return; }
      self.setData({ storeList: list, showPicker: true });
    });
  },

  closePicker: function () { this.setData({ showPicker: false }); },

  noop: function () {},

  pickStore: function (e) {
    STORE.setCurrentStore(e.currentTarget.dataset.id, e.currentTarget.dataset.name);
    STORE.invalidate();
    this.setData({ showPicker: false });
    const self = this;
    STORE.ensure().then(function () { self.render(); });
  },

  onShareAppMessage: function () {
    const p = this.data.pkg;
    return {
      title: p ? p.name + ' · 银龄守望者服务价格公示' : '银龄守望者 · 服务套餐',
      path: '/pages/package-detail/package-detail?id=' + (p ? p.id : 'p365')
    };
  }
});
