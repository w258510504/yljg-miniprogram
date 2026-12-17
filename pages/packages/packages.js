/**
 * 服务套餐频道页（SaaS）
 * 套餐模板在 utils/package-data.js；门店名称/地址/价格由 package-store 从后端合并。
 * 公共频道不展示门店电话与二维码，统一引导在线下单。
 */
const PKG = require('../../utils/package-data');
const STORE = require('../../utils/package-store');

function decorate(list) {
  return list.map(function (p) {
    const groups = p.serviceGroups || null;
    const totalCount = groups
      ? groups.reduce(function (s, g) { return s + (g.items ? g.items.length : 0); }, 0)
      : (p.items || []).length;
    // 服务矩阵：给每个分组取前 4 项作为卡片预览标签
    const matrix = groups
      ? groups.map(function (g) {
          return {
            type: g.type,
            label: g.label,
            desc: g.desc || '',
            items: g.items || [],
            sampleItems: (g.items || []).slice(0, 4)
          };
        })
      : null;
    return {
      id: p.id,
      tier: p.tier,
      tierShort: p.tierShort,
      icon: p.icon,
      theme: p.theme,
      name: p.name,
      tagline: p.tagline,
      badge: p.badge,
      price: p.price,
      priceUnit: p.priceUnit,
      originalPrice: p.originalPrice,
      priceTag: p.priceTag,
      subsidyText: p.subsidyText,
      subsidyTag: p.subsidyTag || '',
      audience: p.audience,
      summary: p.summary,
      itemCount: totalCount,
      serviceGroups: matrix,
      hasGroups: !!matrix,
      previewItems: (p.items || []).slice(0, 4),
      restItems: (p.items || []).slice(4),
      hasMore: !!matrix || (p.items || []).length > 4,
      hasUpgrade: !!p.upgrade
    };
  });
}

Page({
  data: {
    tiers: [],
    activeTier: 'all',
    displayPackages: [],
    expandedId: '',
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
    // 2026-12-10 多店：微信位置服务「在线选购」链接可带 storeId（位置相关参数），
    // 设置为本次浏览门店（不改老人归属门店），让套餐价按这家店显示。
    if (options && options.storeId) {
      STORE.setVisitStore(options.storeId);
    }
    this.setData({ tiers: PKG.getTiers(), compare: PKG.getCompare(), notes: PKG.NOTES });
    this._loaded = true;
    this.load();
  },

  onShow: function () {
    // 后台被位置链接重新唤起时只走 onShow：补一次浏览门店设置（双保险）
    var opts = this.options || {};
    if (opts.storeId) STORE.setVisitStore(opts.storeId);
    // 从下单页选完门店返回时刷新（ensure 有缓存，不重复请求）
    if (this._loaded) STORE.ensure().then(this.refresh.bind(this));
    this._loaded = true;
  },

  refresh: function () {
    const self = this;
    const all = PKG.getPackages();
    const key = self.data.activeTier;
    const list = key === 'all' ? all : all.filter(function (p) { return p.tierShort === key; });
    const info = PKG.getStoreInfo();
    self.setData({
      displayPackages: decorate(list),
      notes: PKG.NOTES,
      storeName: info ? (info.name || '') : '',
      storeAddr: info ? (info.address || '') : '',
      storeHours: info ? (info.businessHours || '') : '',
      hasStore: !!(info && info.id),
      orderEnabled: PKG.isOrderEnabled()
    });
  },

  load: function () {
    const self = this;
    return STORE.ensure().then(function () { self.refresh(); });
  },

  // 初次进入与切换门店后都走这里
  onPullDownRefresh: function () {
    STORE.invalidate();
    this.load().then(function () { wx.stopPullDownRefresh(); });
  },

  onFilter: function (e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ activeTier: key, expandedId: '' });
    this.refresh();
  },

  toggleItems: function (e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ expandedId: this.data.expandedId === id ? '' : id });
  },

  goDetail: function (e) {
    wx.navigateTo({ url: '/pages/package-detail/package-detail?id=' + e.currentTarget.dataset.id });
  },

  goOrder: function () {
    wx.navigateTo({ url: '/pages/package-order/package-order' });
  },

  goMyOrders: function () {
    wx.navigateTo({ url: '/pages/package-orders/package-orders' });
  },

  openPicker: function () {
    const self = this;
    STORE.loadStores().then(function (list) {
      if (!list.length) {
        wx.showToast({ title: '暂无可选门店，请稍后再试', icon: 'none' });
        return;
      }
      self.setData({ storeList: list, showPicker: true });
    });
  },

  closePicker: function () { this.setData({ showPicker: false }); },

  noop: function () {},

  pickStore: function (e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name;
    STORE.setCurrentStore(id, name);
    STORE.invalidate();
    this.setData({ showPicker: false });
    this.load();
    wx.showToast({ title: '已切换至' + name, icon: 'none' });
  },

  goServices: function () {
    wx.switchTab({ url: '/pages/tasks/tasks' });
  },

  onShareAppMessage: function () {
    return { title: '银龄守望者 · 养老服务价格公示', path: '/pages/packages/packages' };
  }
});
