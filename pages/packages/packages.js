/**
 * 服务套餐频道页
 * 数据来自 utils/package-data.js（纯前端配置，后续可平滑替换为接口）
 */
const PKG = require('../../utils/package-data');

function decorate(list) {
  return list.map(function (p) {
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
      audience: p.audience,
      summary: p.summary,
      itemCount: p.items.length,
      previewItems: p.items.slice(0, 4),
      restItems: p.items.slice(4),
      hasMore: p.items.length > 4,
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
    contact: null
  },

  onLoad: function () {
    this.setData({
      tiers: PKG.getTiers(),
      displayPackages: decorate(PKG.getPackages()),
      compare: PKG.getCompare(),
      notes: PKG.NOTES,
      contact: PKG.CONTACT
    });
  },

  onFilter: function (e) {
    const key = e.currentTarget.dataset.key;
    const all = PKG.getPackages();
    const list = key === 'all' ? all : all.filter(function (p) { return p.tierShort === key; });
    this.setData({ activeTier: key, expandedId: '', displayPackages: decorate(list) });
  },

  toggleItems: function (e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ expandedId: this.data.expandedId === id ? '' : id });
  },

  goDetail: function (e) {
    wx.navigateTo({ url: '/pages/package-detail/package-detail?id=' + e.currentTarget.dataset.id });
  },

  callPhone: function () {
    wx.makePhoneCall({ phoneNumber: PKG.CONTACT.phone, fail: function () {} });
  },

  copyWechat: function () {
    wx.setClipboardData({
      data: PKG.CONTACT.phone,
      success: function () { wx.showToast({ title: '微信号已复制', icon: 'none' }); }
    });
  },

  goServices: function () {
    wx.switchTab({ url: '/pages/tasks/tasks' });
  },

  onShareAppMessage: function () {
    return { title: '银龄时光 · 养老服务价格公示', path: '/pages/packages/packages' };
  }
});
