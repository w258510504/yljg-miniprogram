// pages/emergency/sos/sos.js
const api = require('../../../utils/api');

Page({
  data: {
    countdown: 0,
    isSending: false,
    contacts: [],
    userLocation: null,
    alertId: null,
    sosStarted: false,
    isCounting: false, // 替代 countdown > 0 避免 WXML 里写 >
  },

  onLoad() {
    this.loadContacts();
    this.getUserLocation();
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/home' }) });
  },

  // 返回首页
  goHome() {
    wx.switchTab({ url: '/pages/home/home' });
  },

  // 加载紧急联系人
  async loadContacts() {
    try {
      const contacts = await api.getEmergencyContacts();
      this.setData({ contacts: contacts || [] });
    } catch (err) {
      console.error('加载紧急联系人失败:', err);
      // 如果失败，显示默认提示
      this.setData({ contacts: [] });
    }
  },

  // 获取用户位置
  getUserLocation() {
    wx.getLocation({
      type: 'gcj02',
      highAccuracyExpireTime: 3000,
      success: (res) => {
        this.setData({
          userLocation: {
            lat: res.latitude,
            lng: res.longitude,
            accuracy: res.accuracy,
          },
        });
      },
      fail: () => {
        wx.showToast({ title: '请授权获取位置', icon: 'none' });
      },
    });
  },

  // SOS按钮长按触发
  onSosLongPress() {
    if (this.data.sosStarted) return;
    this.setData({ countdown: 3, sosStarted: true, isCounting: true });

    this.sosTimer = setInterval(() => {
      const newCount = this.data.countdown - 1;
      this.setData({ countdown: newCount, isCounting: newCount > 0 });

      if (newCount <= 0) {
        clearInterval(this.sosTimer);
        this.sendEmergencyAlert();
      }
    }, 1000);
  },

  // 取消SOS
  cancelSos() {
    if (this.sosTimer) {
      clearInterval(this.sosTimer);
      this.setData({ countdown: 0, sosStarted: false, isCounting: false });
    }
  },

  // 发送紧急求助
  async sendEmergencyAlert() {
    this.setData({ isSending: true });

    try {
      // 确保有位置
      if (!this.data.userLocation) {
        this.getUserLocation();
      }

      const loc = this.data.userLocation;
      const res = await api.sendEmergencyAlert({
        type: 'manual',
        lat: loc ? loc.lat : 0,
        lng: loc ? loc.lng : 0,
        address: '',
      });

      const alertId = res.alert_id || 'LOCAL_' + Date.now();
      this.setData({ alertId });

      // 紧急求助后端尚未实现完整，本地模式下直接拨打电话
      if (alertId.startsWith('LOCAL_')) {
        wx.showModal({
          title: '紧急求助已记录',
          content: '紧急求助功能正在完善中。如果您需要立即帮助，请直接拨打以下电话：\n120（急救）\n110（报警）\n或联系您的门店工作人员。',
          confirmText: '拨打120',
          cancelText: '关闭',
          success: (modalRes) => {
            if (modalRes.confirm) {
              wx.makePhoneCall({ phoneNumber: '120' });
            }
          }
        });
      } else {
        wx.showToast({ title: '求助已发送', icon: 'success' });
        wx.navigateTo({ url: `/pages/emergency/status/status?alertId=${alertId}` });
      }
    } catch (err) {
      wx.showModal({
        title: '紧急求助',
        content: '网络异常，紧急求助未能发送。请直接拨打120（急救）或110（报警）。',
        confirmText: '拨打120',
        cancelText: '关闭',
        success: (res) => {
          if (res.confirm) wx.makePhoneCall({ phoneNumber: '120' });
        }
      });
    } finally {
      this.setData({ isSending: false, countdown: 0, sosStarted: false });
    }
  },

  // 启动实时追踪
  startTracking(alertId) {
    wx.startLocationUpdate({
      success: () => {
        wx.onLocationChange((res) => {
          this.reportTrackingLocation(alertId, res);
        });
      },
    });
    this.alertId = alertId;
  },

  // 上报追踪位置
  reportTrackingLocation(alertId, res) {
    const now = Date.now();
    if (this.lastTrackReport && now - this.lastTrackReport < 10000) return;

    api.getEmergencyTracking(alertId).then(() => {
      // 位置已记录
    }).catch(() => {});

    this.lastTrackReport = now;
  },

  // 添加紧急联系人
  addContact() {
    wx.showModal({
      title: '添加紧急联系人',
      editable: true,
      placeholderText: '请输入联系人姓名',
      success: (res) => {
        if (res.confirm && res.content) {
          this.showAddContactModal(res.content);
        }
      },
    });
  },

  showAddContactModal(name) {
    wx.showModal({
      title: '输入电话',
      editable: true,
      placeholderText: '请输入手机号',
      success: async (res) => {
        if (res.confirm && res.content) {
          try {
            await api.addEmergencyContact({
              name: name,
              phone: res.content,
              relationship: '家属',
              priority: 0,
            });
            wx.showToast({ title: '添加成功', icon: 'success' });
            this.loadContacts();
          } catch (err) {
            wx.showToast({ title: err.message || '添加失败', icon: 'none' });
          }
        }
      },
    });
  },

  // 打电话
  callContact(e) {
    const phone = e.currentTarget.dataset.phone;
    wx.makePhoneCall({ phoneNumber: phone });
  },

  // 停止追踪
  onUnload() {
    wx.stopLocationUpdate();
    wx.offLocationChange();
  },
});