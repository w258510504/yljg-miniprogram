// pages/nearby/nearby.js
const { nearbyStores, getStoreDetail } = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "附近门店",
    keyword: '',
    selectedCategory: '',
    stores: [],
    page: 1,
    pageSize: 20,
    hasMore: true,
    loading: false,
    latitude: '',
    longitude: ''
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    this.getLocation();
  },

  // 获取位置
  getLocation() {
    wx.getLocation({
      type: 'gcj02',
      success: (res) => {
        this.setData({
          latitude: res.latitude,
          longitude: res.longitude
        });
        this.loadStores();
      },
      fail: () => {
        // 无权限时加载附近门店（按距离排序）
        this.loadStores();
      }
    });
  },

  // 加载门店列表
  async loadStores() {
    if (this.data.loading) return;
    this.setData({ loading: true });

    try {
      const { latitude, longitude, keyword, selectedCategory, page, pageSize } = this.data;
      const res = await nearbyStores({
        lat: latitude,
        lng: longitude,
        keyword,
        category: selectedCategory,
        page,
        pageSize
      });

      // api.request 已解包 res.data.data，这里拿到的直接就是数组
      // 兼容后端未来可能改成分页对象 { list: [...] } 的情况
      const rawList = Array.isArray(res) ? res : ((res && (res.data || res.list)) || []);

      // 前端二次过滤关键字（后端 nearby 接口暂不支持 keyword）
      const kw = (keyword || '').trim();
      const filtered = kw
        ? rawList.filter(s => (s.name || '').indexOf(kw) > -1 || (s.address || '').indexOf(kw) > -1)
        : rawList;

      const stores = filtered.map((s) => ({
        ...s,
        distance: s.distance || 0,
        isOpen: s.is_open === 1 || s.is_open === true || s.isOpen === true,
        tags: this.getCategoryTag(s.type)
      }));

      // 2026-11-15 修复：原固定 hasMore:false 导致超过一页的门店永远加载不到。
      // 按本页原始返回条数是否等于 pageSize 判断还有没有下一页。
      this.setData({
        stores: page === 1 ? stores : [...this.data.stores, ...stores],
        hasMore: rawList.length >= pageSize
      });
    } catch (err) {
      console.error('加载门店失败:', err);
      this.setData({ stores: [] });
      wx.showToast({ title: '门店加载失败，请检查网络', icon: 'none' });
    } finally {
      this.setData({ loading: false });
    }
  },

  // 搜索
  onSearch(e) {
    const keyword = e.detail.value || this.data.keyword;
    this.setData({ keyword, page: 1 });
    this.loadStores();
  },

  // 分类切换
  onCategoryChange(e) {
    const category = e.currentTarget.dataset.category;
    this.setData({ selectedCategory: category, page: 1 });
    this.loadStores();
  },

  // 加载更多
  loadMore() {
    if (!this.data.hasMore) return;
    this.setData({ page: this.data.page + 1 });
    this.loadStores();
  },

  // 跳转门店详情
  goStoreDetail(e) {
    const { id } = e.currentTarget.dataset;
    wx.navigateTo({ url: `/pages/store-detail/store-detail?id=${id}` });
  },

  // 拨打门店电话
  callStore(e) {
    const { phone } = e.currentTarget.dataset;
    if (phone) {
      wx.makePhoneCall({ phoneNumber: phone });
    }
  },

  // 获取分类标签
  getCategoryTag(type) {
    const tags = { pharmacy: '日用品超市', clinic: '家政服务', nursing: '养老服务', meal: '老年餐饮' };
    return tags[type] || '综合服务';
  },

  goBack() {
    wx.navigateBack();
  }

});
