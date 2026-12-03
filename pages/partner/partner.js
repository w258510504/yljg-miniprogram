// pages/partner/partner.js - 本地合作商家板块
// 商家 / 商品价格全部由门店后台维护，公开接口读取，第一版只上洗护一家
const api = require('../../utils/api');

const CATEGORIES = [
  { key: '', name: '全部' },
  { key: 'laundry', name: '洗护洗涤' },
  { key: 'housekeeping', name: '家政服务' },
  { key: 'pharmacy', name: '药店健康' },
  { key: 'food', name: '餐饮美食' },
  { key: 'other', name: '其他商家' }
];

Page({
  data: {
    statusBarHeight: 20,
    loading: true,
    categories: CATEGORIES,
    activeCat: '',
    businessList: [],
    errorMsg: ''
  },

  onLoad() {
    try {
      const sys = wx.getSystemInfoSync();
      this.setData({ statusBarHeight: sys.statusBarHeight || 20 });
    } catch (e) {}
    this.loadBusinesses();
  },

  onPullDownRefresh() {
    this.loadBusinesses(() => wx.stopPullDownRefresh());
  },

  loadBusinesses(done) {
    const app = getApp();
    const userInfo = (app && app.globalData && app.globalData.userInfo) || wx.getStorageSync('userInfo') || {};
    const storeId = userInfo.storeId || userInfo.store_id || (api.getCurrentStoreId && api.getCurrentStoreId()) || 2;
    api.request({
      url: '/api/local-business/public/list',
      data: { store_id: storeId },
      noToken: true
    }).then(data => {
      let list = (data && data.list) || [];
      // 本店暂无商家时展示平台已上架的合作商家，避免空白页
      if (!list.length) {
        return api.request({ url: '/api/local-business/public/list', data: {}, noToken: true })
          .then(all => { this.applyList((all && all.list) || []); done && done(); })
          .catch(() => { this.applyList([]); done && done(); });
      }
      this.applyList(list);
      done && done();
    }).catch(() => {
      this.setData({ loading: false, errorMsg: '商家列表加载失败，请下拉重试' });
      done && done();
    });
  },

  applyList(list) {
    const rows = (list || []).map(b => ({
      id: b.id,
      name: b.name || '',
      category: b.category || 'other',
      category_name: b.category_name || '其他商家',
      description: b.description || '',
      cover_image: b.cover_image || '',
      store_count: (b.stores || []).length,
      stores: b.stores || [],
      products: (b.products || []).map(p => ({
        id: p.id,
        title: p.title || '',
        price: this.fmt(p.price_cash != null ? p.price_cash : p.price),
        price_note: p.price_note || '',
        service_id: p.service_id || null,
        image: p.image || ''
      }))
    }));
    this.allBusinesses = rows;
    this.filterByCat(this.data.activeCat, rows);
  },

  filterByCat(cat, source) {
    const rows = source || this.allBusinesses || [];
    const list = cat ? rows.filter(b => b.category === cat) : rows;
    this.setData({
      loading: false,
      businessList: list,
      errorMsg: list.length ? '' : '这一类还没有合作商家'
    });
  },

  setCat(e) {
    const cat = e.currentTarget.dataset.cat || '';
    this.setData({ activeCat: cat, loading: true });
    this.filterByCat(cat);
  },

  fmt(v) {
    const n = parseFloat(v);
    if (isNaN(n)) return '0';
    return n % 1 === 0 ? String(n) : n.toFixed(2);
  },

  // 沿用现有服务详情 → 预约下单链路
  goProduct(e) {
    const serviceId = e.currentTarget.dataset.service;
    const title = e.currentTarget.dataset.title || '';
    if (!serviceId) {
      wx.showToast({ icon: 'none', title: '该商品请到店咨询或联系商家' });
      return;
    }
    wx.navigateTo({ url: '/pages/service-detail/service-detail?id=' + serviceId });
  },

  goStores(e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name || '';
    if (!id) return;
    wx.navigateTo({ url: '/pages/partner/stores?business_id=' + id + '&name=' + encodeURIComponent(name) });
  },

  goLaundry() {
    wx.navigateTo({ url: '/pages/laundry/laundry' });
  },

  goBack() { wx.navigateBack(); }
});
