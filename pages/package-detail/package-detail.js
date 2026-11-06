/**
 * 套餐详情页：完整服务清单 + 升级档 + 对比 + 其他方案 + 咨询转化
 */
const PKG = require('../../utils/package-data');

Page({
  data: {
    pkg: null,
    others: [],
    showCompare: false,
    compare: null,
    notes: null,
    contact: null
  },

  onLoad: function (options) {
    const id = options.id || 'p365';
    const raw = PKG.getPackageById(id);
    if (!raw) {
      wx.showToast({ title: '套餐不存在', icon: 'none' });
      return;
    }
    const pkg = Object.assign({}, raw, { itemCount: raw.items.length });
    const others = PKG.getPackages().filter(function (p) { return p.id !== id; }).map(function (p) {
      return {
        id: p.id, icon: p.icon, name: p.name, price: p.price,
        priceUnit: p.priceUnit, tagline: p.tagline, badge: p.badge
      };
    });
    this.setData({
      pkg: pkg,
      others: others,
      showCompare: id === 'p4680',
      compare: PKG.getCompare(),
      notes: PKG.NOTES,
      contact: PKG.CONTACT
    });
  },

  goOther: function (e) {
    const id = e.currentTarget.dataset.id;
    wx.redirectTo({ url: '/pages/package-detail/package-detail?id=' + id });
  },

  goPackages: function () {
    wx.navigateTo({ url: '/pages/packages/packages' });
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

  onShareAppMessage: function () {
    const p = this.data.pkg;
    return {
      title: p ? p.name + ' · 银龄时光服务价格公示' : '银龄时光 · 服务套餐',
      path: '/pages/package-detail/package-detail?id=' + (p ? p.id : 'p365')
    };
  }
});
