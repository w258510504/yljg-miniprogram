// pages/stores/stores.js
const api = require('../../utils/api');
const app = getApp();

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "门店列表",
    stores: [],
    loading: true,
    myStoreId: null,
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    this.setData({ myStoreId: (app.globalData.userInfo || {}).storeId || (app.globalData.userInfo || {}).store_id });
    this.loadStores();
  },

  async loadStores() {
    this.setData({ loading: true });
    try {
      const res = await api.nearbyStores({ page: 1, pageSize: 50 });
      const rawList = res.data || res || [];
      const stores = Array.isArray(rawList) ? rawList : [];
      this.setData({ stores: stores, loading: false });
    } catch (err) {
      console.error('门店列表加载失败:', err);
      this.setData({ stores: [], loading: false });
      wx.showToast({ title: '门店列表加载失败，请重新登录', icon: 'none' });
    }
  },

  async enterStore(e) {
    const storeId = e.currentTarget.dataset.id;
    const storeName = e.currentTarget.dataset.name;
    // 长者端：自由切换店铺，不用绑定，直接进入
    const userInfo = { ...app.globalData.userInfo, storeId, store_name: storeName };
    app.globalData.userInfo = userInfo;
    wx.setStorageSync(api.USER_KEY, userInfo);
    wx.showToast({ title: `已进入${storeName}`, icon: 'none' });
    setTimeout(() => wx.switchTab({ url: '/pages/tasks/tasks' }), 600);
  },

  callStore(e) {
    const phone = e.currentTarget.dataset.phone;
    if (phone) {
      wx.makePhoneCall({ phoneNumber: phone });
    } else {
      wx.showToast({ title: '暂无联系电话', icon: 'none' });
    }
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({ delta: 1 });
  },
});
