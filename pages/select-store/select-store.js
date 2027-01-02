// pages/select-store/select-store.js
const api = require('../../utils/api');
const identity = require('../../utils/identity');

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
    // 2027-01-02 修复：原来调 /api/store/:id/approve（那是总部审门店的接口，普通用户必然 403 却被 then 吞掉），
    // 改成真正的绑定门店接口 PUT /api/auth/bind-store（写 users.store_id，求助归属门店按它来）
    api.request({
      url: '/api/auth/bind-store',
      method: 'PUT',
      data: { store_id: this.data.selectedId }
    }).then(() => {
      wx.showToast({ title: '绑定成功', icon: 'success' });
      setTimeout(() => {
        wx.navigateBack({ fail: () => identity.safeBack(1) });
      }, 1500);
    }).catch((err) => {
      // 失败必须如实提示，不能谎报"绑定成功"（P8）
      wx.showToast({ title: err.message || '绑定失败，请重试', icon: 'none' });
    });
  },

  goBack() {
    wx.navigateBack({ delta: 1, fail: () => identity.safeBack(1) });
  }
});
