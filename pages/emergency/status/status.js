// pages/emergency/status/status.js
const api = require('../../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "求助状态",
    alertId: null,
    alert: null,
    tracks: [],
    status: 'sending', // sending, received, handling, resolved
    statusText: '求助发送中...',
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({ statusBarHeight: systemInfo.statusBarHeight || 20 });
    this.setData({ alertId: options.alertId });
    this.loadAlertDetail(options.alertId);
  },

  async loadAlertDetail(alertId) {
    try {
      // 获取求助详情
      const res = await api.getEmergencyList(0);
      const alert = res.list && res.list.find((a) => a.id == alertId);
      if (alert) {
        this.setData({
          alert,
          status: this.getStatusFromCode(alert.status),
          statusText: this.getStatusText(alert.status),
        });
      }

      // 获取轨迹坐标
      const tracks = await api.getEmergencyTracking(alertId);
      this.setData({ tracks: (tracks && tracks.tracks) || [] });
    } catch (err) {
      console.error('加载求助详情失败:', err);
    }

    // 定时刷新
    this.refreshTimer = setInterval(() => {
      this.loadAlertDetail(this.data.alertId);
    }, 10000);
  },

  getStatusFromCode(code) {
    const map = { 0: 'received', 1: 'handling', 2: 'resolved' };
    return map[code] || 'sending';
  },

  getStatusText(code) {
    const map = {
      0: '求助已收到，正在处理',
      1: '工作人员正在赶来',
      2: '已处理完成',
    };
    return map[code] || '求助发送中...';
  },

  // 停止刷新
  onUnload() {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
    }
  },

  // 取消求助
  cancelAlert() {
    wx.showModal({
      title: '取消求助',
      content: '确定要取消此次紧急求助吗？',
      success: (res) => {
        if (res.confirm) {
          api
            .handleEmergency(this.data.alertId, 'resolve', '用户取消')
            .then(() => {
              wx.showToast({ title: '已取消', icon: 'success' });
              wx.navigateBack();
            })
            .catch((err) => {
              wx.showToast({ title: err.message || '取消失败', icon: 'none' });
            });
        }
      },
    });
  },

  // 打电话给处理人
  callHandler() {
    if (this.data.alert && this.data.alert.handler_phone) {
      wx.makePhoneCall({ phoneNumber: this.data.alert.handler_phone });
    }
  },

  goBack() {
    wx.navigateBack();
  }

});
