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

    // 定时刷新：只在这里建一个定时器（严禁在 loadAlertDetail 里再建，会指数级套娃刷爆请求）
    this.refreshTimer = setInterval(() => {
      this.loadAlertDetail(this.data.alertId);
    }, 10000);
  },

  async loadAlertDetail(alertId) {
    // 防重入：上一次还没回来就跳过本轮
    if (this._loading) return;
    this._loading = true;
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
        // 已处理完成就不再轮询
        if (alert.status === 2) this.stopPolling();
      }

      // 获取轨迹坐标
      const tracks = await api.getEmergencyTracking(alertId);
      this.setData({ tracks: (tracks && tracks.tracks) || [] });
      this._failCount = 0; // 成功一次就清零失败计数
    } catch (err) {
      console.error('加载求助详情失败:', err);
      this._failCount = (this._failCount || 0) + 1;
      // 连续失败 3 次：停轮询，避免接口异常时刷屏几千条错误
      if (this._failCount >= 3) {
        this.stopPolling();
        this.setData({ statusText: '状态获取失败，请稍后重新查看' });
        wx.showToast({ title: '状态获取失败，已停止刷新', icon: 'none' });
      }
    } finally {
      this._loading = false;
    }
  },

  // 停止轮询
  stopPolling() {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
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
    this.stopPolling();
  },

  // 页面隐藏（跳走/切后台）也停轮询
  onHide() {
    this.stopPolling();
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
