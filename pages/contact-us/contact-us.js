// pages/contact-us/contact-us.js
const api = require('../../utils/api');
const { SERVICE_PHONE } = require('../../utils/constants');

Page({
  data: {
    // 可配置项
    phone: SERVICE_PHONE,
    wechatId: 'ylgj_kefu',
    address: '北京市朝阳区望京SOHO塔2-1808',
    serviceHours: '周一至周五 09:00-21:00\n周六周日 09:00-18:00',
    storeName: '银龄管家（望京店）',
    latitude: 39.989,
    longitude: 116.480,
  },

  onLoad() {
    this.loadStoreInfo();
  },

  // ===== 加载门店信息（从服务器） =====
  async loadStoreInfo() {
    try {
      const store = await api.request({ url: '/api/store/detail/1', method: 'GET', noToken: true }).catch(() => null);
      if (store) {
        this.setData({
          phone: store.phone || this.data.phone,
          address: store.address || this.data.address,
          storeName: store.name || this.data.storeName,
          latitude: store.latitude || this.data.latitude,
          longitude: store.longitude || this.data.longitude,
          serviceHours: store.service_hours || this.data.serviceHours,
        });
      }
    } catch (err) {
      console.error('加载门店信息失败:', err);
    }
  },

  goBack() {
    wx.navigateBack({ delta: 1, fail: () => wx.switchTab({ url: '/pages/home/home' }) });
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
