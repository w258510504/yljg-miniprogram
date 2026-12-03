// pages/laundry/laundry.js - 洗护洗涤专区（本地商家第一家：林河春天洗护馆）
// 商品与价格全部来自后端 /api/service/list?category=laundry，后台改价即时生效（2026-11-25）
const api = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    loading: true,
    products: [],
    partnerName: '林河春天洗护馆',
    errorMsg: ''
  },

  onLoad() {
    try {
      const sys = wx.getSystemInfoSync();
      this.setData({ statusBarHeight: sys.statusBarHeight || 20 });
    } catch (e) {}
    this.loadProducts();
  },

  onPullDownRefresh() {
    this.loadProducts(() => wx.stopPullDownRefresh());
  },

  // 公开接口，无需登录；只取上架(status=1)的洗护商品
  loadProducts(done) {
    const app = getApp();
    const userInfo = (app && app.globalData && app.globalData.userInfo) || wx.getStorageSync('userInfo') || {};
    const storeId = userInfo.storeId || userInfo.store_id || 2;
    api.request({
      url: '/api/service/list',
      data: { category: 'laundry', store_id: storeId, page: 1, pageSize: 50 },
      noToken: true
    }).then(data => {
      let list = Array.isArray(data) ? data : (data && data.list) || [];
      // 兜底：本店无洗护商品时拉全平台
      if (!list.length) {
        return api.request({ url: '/api/service/list', data: { category: 'laundry', page: 1, pageSize: 50 }, noToken: true })
          .then(all => { this.applyList(Array.isArray(all) ? all : (all && all.list) || []); done && done(); })
          .catch(() => { this.applyList([]); done && done(); });
      }
      this.applyList(list);
      done && done();
    }).catch(() => {
      this.setData({ loading: false, errorMsg: '商品加载失败，请下拉重试' });
      done && done();
    });
  },

  applyList(list) {
    const products = list.filter(s => parseInt(s.status) === 1).map(s => ({
      id: s.id,
      name: s.name || '',
      price: this.fmt(s.price_cash != null ? s.price_cash : s.price),
      unit: s.unit || '次',
      desc: s.description || s.price_note || '',
      note: s.price_note || '',
      image: s.cover_image || s.image_url || ''
    }));
    this.setData({ products, loading: false, errorMsg: products.length ? '' : '暂无上架商品' });
  },

  fmt(v) {
    const n = parseFloat(v);
    if (isNaN(n)) return '0';
    return n % 1 === 0 ? String(n) : n.toFixed(2);
  },

  // 沿用现有服务详情 → 预约下单链路
  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/service-detail/service-detail?id=' + id });
  },

  goBack() { wx.navigateBack(); }
});
