// pages/store/nearby/nearby.js
const api = require('../../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "附近门店",
    userLocation: null,
    stores: [],
    markers: [],
    loading: true,
    mapHeight: 500,
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({ statusBarHeight: systemInfo.statusBarHeight || 20 });
    this.getUserLocation();
  },

  // 获取用户位置
  getUserLocation() {
    this.setData({ loading: true });
    wx.getLocation({
      type: 'gcj02',
      success: (res) => {
        this.setData({
          userLocation: {
            lat: res.latitude,
            lng: res.longitude,
          },
        });
        this.loadNearbyStores(res.latitude, res.longitude);
      },
      fail: () => {
        wx.showToast({ title: '请授权获取位置', icon: 'none' });
        // 使用默认位置
        this.loadNearbyStores(39.9042, 116.4074);
      },
    });
  },

  // 加载附近门店
  async loadNearbyStores(lat, lng) {
    try {
      const res = await api.getNearbyStores(lat, lng);
      const stores = res.stores || [];

      // 生成地图标记
      const markers = stores.map((store, index) => ({
        id: store.id || index,
        latitude: store.latitude || lat + Math.random() * 0.02,
        longitude: store.longitude || lng + Math.random() * 0.02,
        title: store.name,
        width: 40,
        height: 40,
        iconPath: '/images/store-marker.png',
        callout: {
          content: `${store.name}\n距您${store.distance}米`,
          padding: 10,
          borderRadius: 8,
          bgColor: '#e8a87c',
          color: '#fff',
          fontSize: 14,
          display: 'ALWAYS',
        },
      }));

      // 添加用户位置标记
      markers.unshift({
        id: 0,
        latitude: lat,
        longitude: lng,
        title: '我的位置',
        width: 30,
        height: 30,
        iconPath: '/images/user-marker.png',
      });

      this.setData({
        stores,
        markers,
        loading: false,
      });
    } catch (err) {
      console.error('加载附近门店失败:', err);
      // 使用模拟数据
      this.setData({
        stores: [
          {
            id: 1,
            name: '银辉日用品店',
            address: '北京市朝阳区建国路XX号SOHO现代城',
            distance: 1500,
            business_hours: '09:00-18:00',
            phone: '010-12345678',
            latitude: lat + 0.01,
            longitude: lng + 0.01,
          },
        ],
        markers: [
          { id: 0, latitude: lat, longitude: lng, title: '我的位置', iconPath: '/images/user-marker.png' },
        ],
        loading: false,
      });
    }
  },

  // 选择位置（切换位置）
  chooseLocation() {
    wx.chooseLocation({
      success: (res) => {
        this.setData({
          userLocation: {
            lat: res.latitude,
            lng: res.longitude,
            name: res.name,
          },
        });
        this.loadNearbyStores(res.latitude, res.longitude);
      },
    });
  },

  // 导航到门店
  navigateToStore(e) {
    const { store } = e.currentTarget.dataset;
    if (!store.latitude || !store.longitude) {
      wx.showToast({ title: '门店位置信息不完整', icon: 'none' });
      return;
    }

    wx.openLocation({
      latitude: parseFloat(store.latitude),
      longitude: parseFloat(store.longitude),
      name: store.name,
      address: store.address,
      scale: 18,
    });
  },

  // 拨打电话
  makePhoneCall(e) {
    const phone = e.currentTarget.dataset.phone;
    if (phone) {
      wx.makePhoneCall({ phoneNumber: phone });
    }
  },

  // 点击标记
  onMarkerTap(e) {
    const markerId = e.detail.markerId || e.markerId;
    const store = this.data.stores.find((s) => s.id === markerId);
    if (store) {
      wx.showModal({
        title: store.name,
        content: `${store.address}\n营业时间: ${store.business_hours || '未知'}\n电话: ${store.phone || '无'}`,
        confirmText: '导航',
        cancelText: '取消',
        success: (res) => {
          if (res.confirm) {
            this.navigateToStore({ currentTarget: { dataset: { store } } });
          }
        },
      });
    }
  },

  goBack() {
    wx.navigateBack();
  }

});
