// pages/contact-us/contact-us.js
const api = require('../../utils/api');
const identity = require('../../utils/identity');
const { SERVICE_PHONE } = require('../../utils/constants');
const STORE = require('../../utils/package-store');

Page({
  data: {
    // 平台统一客服号（门店自己的电话不进公共频道）
    phone: SERVICE_PHONE,
    wechatId: 'ylgj_kefu',
    // SaaS：门店名称/地址/营业时间一律从后端按当前选中门店读取，不再写死
    address: '',
    serviceHours: '',
    storeName: '银龄守望者 · 社区养老服务',
    latitude: null,
    longitude: null,
  },

  onLoad() {
    this.loadStoreInfo();
  },

  // ===== 加载门店信息（按当前选中门店，从服务器读取） =====
  // 只取名称/地址/营业时间/坐标；门店电话与微信号一律不进公共页面
  async loadStoreInfo() {
    try {
      const storeId = STORE.currentStoreId();
      if (!storeId) return;
      const store = await api.request({ url: '/api/store/detail/' + storeId, method: 'GET', noToken: true }).catch(() => null);
      if (store) {
        this.setData({
          address: store.address || '',
          storeName: store.name || this.data.storeName,
          latitude: store.latitude ? Number(store.latitude) : null,
          longitude: store.longitude ? Number(store.longitude) : null,
          serviceHours: store.business_hours || '',
        });
      }
    } catch (err) {
      console.error('加载门店信息失败:', err);
    }
  },

  goBack() {
    wx.navigateBack({ delta: 1, fail: () => identity.safeBack(1) });
  },

  // 统一引导到平台在线下单
  goOrder() {
    wx.navigateTo({ url: '/pages/package-order/package-order' });
  },

  // ===== 拨打电话 =====
  onCall() {
    wx.makePhoneCall({
      phoneNumber: this.data.phone,
    });
  },

  // ===== 复制客服电话 =====
  onCopyPhone() {
    wx.setClipboardData({
      data: this.data.phone,
      success: () => {
        wx.showToast({ title: '客服电话已复制', icon: 'success' });
      },
    });
  },

  // ===== 复制微信号 =====
  onCopyWechat() {
    wx.setClipboardData({
      data: this.data.wechatId,
      success: () => {
        wx.showToast({ title: '微信号已复制', icon: 'success' });
      },
    });
  },

  // ===== 导航到门店 =====
  onNavigateToStore() {
    if (!this.data.latitude || !this.data.longitude) {
      wx.showToast({ title: '该门店暂未设置坐标', icon: 'none' });
      return;
    }
    wx.openLocation({
      latitude: this.data.latitude,
      longitude: this.data.longitude,
      name: this.data.storeName,
      address: this.data.address,
      scale: 18,
    });
  },

  // ===== 复制门店地址 =====
  onCopyAddress() {
    wx.setClipboardData({
      data: this.data.address,
      success: () => {
        wx.showToast({ title: '地址已复制', icon: 'success' });
      },
    });
  },
});
