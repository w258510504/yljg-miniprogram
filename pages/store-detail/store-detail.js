// pages/store-detail/store-detail.js
const { getStoreDetail } = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "门店详情",
    id: '',
    store: {}
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    if (options.id) {
      this.setData({ id: options.id });
      this.loadStoreDetail(options.id);
    }
  },

  // 加载门店详情
  async loadStoreDetail(id) {
    wx.showLoading({ title: '加载中...' });
    try {
      const res = await getStoreDetail(id);
      if (res.code === 0) {
        this.setData({ store: res.data || {} });
      }
    } catch (err) {
      console.error('加载门店详情失败:', err);
      // 显示mock数据
      this.setData({
        store: {
          id,
          name: '银虹日用品店',
          address: '北京市朝阳区建国路8号SOHO现代城',
          phone: '010-12345678',
          hours: '08:00-21:00',
          type: 'pharmacy',
          tags: '日用品超市',
          isOpen: true,
          cover: '',
          latitude: 39.904,
          longitude: 116.408,
          services: [
            { id: 1, name: '生活咨询', price: 50 },
            { id: 2, name: '代办出行', price: 20 },
            { id: 3, name: '上门陪伴', price: 30 }
          ],
          products: []
        }
      });
    } finally {
      wx.hideLoading();
    }
  },

  // 打开地图
  openMap() {
    const { store } = this.data;
    if (store.latitude && store.longitude) {
      wx.openLocation({
        latitude: parseFloat(store.latitude),
        longitude: parseFloat(store.longitude),
        name: store.name,
        address: store.address
      });
    } else {
      wx.showToast({ title: '暂无位置信息', icon: 'none' });
    }
  },

  // 拨打门店电话
  callStore() {
    const { phone } = this.data.store;
    if (phone) {
      wx.makePhoneCall({ phoneNumber: phone });
    } else {
      wx.showToast({ title: '暂无联系电话', icon: 'none' });
    }
  },

  // 跳转商品详情
  goProduct(e) {
    const { id } = e.currentTarget.dataset;
    wx.navigateTo({ url: `/pages/product-detail/product-detail?id=${id}` });
  },

  // 预约服务
  goAppointment() {
    const { id } = this.data;
    wx.navigateTo({ url: `/pages/appointment/appointment?storeId=${id}` });
  },

  // 分享
  onShare() {
    wx.showShareMenu({
      withShareTicket: true,
      menus: ['shareAppMessage', 'shareTimeline']
    });
  },

  goBack() {
    wx.navigateBack();
  }

});
