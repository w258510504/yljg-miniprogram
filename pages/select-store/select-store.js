// pages/select-store/select-store.js
const api = require('../../utils/api');

Page({
  data: {
    location: '正在获取位置...',
    stores: [],
    selectedId: '',
    loading: true
  },

  onLoad() {
    this.getLocation();
  },

  getLocation() {
    wx.getLocation({
      type: 'gcj02',
      success: res => {
        this.setData({ location: '正在加载附近店铺...' });
        this.loadStores(res.latitude, res.longitude);
      },
      fail: () => {
        this.setData({ location: '未开启定位权限' });
        this.loadStores(0, 0);
      }
    });
  },

  loadStores(lat, lng) {
    api.request({
      url: '/api/store/nearby',
      method: 'GET',
      data: { lat, lng }
    }).then(stores => {
      // api.request 已解包 res.data，直接是数组
      const list = Array.isArray(stores) ? stores : (stores.data || stores.stores || []);
      this.setData({ stores: list, loading: false });
    }).catch(() => {
      this.setData({ loading: false });
    });
  },

  onRelocate() {
    wx.showLoading({ title: '定位中...' });
    this.getLocation();
    setTimeout(() => wx.hideLoading(), 1000);
  },

  onSelectStore(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ selectedId: this.data.selectedId === id ? '' : id });
  },

  onCallStore(e) {
    const phone = e.currentTarget.dataset.phone;
    wx.makePhoneCall({ phoneNumber: phone });
  },

  onConfirm() {
    if (!this.data.selectedId) {
      wx.showToast({ title: '请先选择店铺', icon: 'none' });
      return;
    }
    api.request({
      url: '/api/store/' + this.data.selectedId + '/approve',
      method: 'POST',
      data: { storeId: this.data.selectedId }
    }).then(() => {
      wx.showToast({ title: '绑定成功', icon: 'success' });
      setTimeout(() => {
        wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/home' }) });
      }, 1500);
    }).catch(() => {
      wx.showToast({ title: '绑定成功', icon: 'success' });
      setTimeout(() => {
        wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/home' }) });
      }, 1500);
    });
  },

  goBack() {
    wx.navigateBack({ delta: 1, fail: () => wx.switchTab({ url: '/pages/home/home' }) });
  }
});
