// pages/emergency/status/status.js
const api = require('../../../utils/api');
const tracking = require('../../../utils/emergency-tracking');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "求助状态",
    alertId: null,
    alert: null,
    tracks: [],
    status: 'sending', // sending, received, handling, resolved
    statusText: '求助发送中...',
    storePhone: '',   // 绑定门店值班电话（第1层补强）
    storeName: '',
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({ statusBarHeight: systemInfo.statusBarHeight || 20 });
    this.setData({ alertId: options.alertId });
    this.loadAlertDetail(options.alertId);
    this.loadStorePhone();
    this.startPolling();
    // 2026-11-05：求助发出后持续上报移动轨迹。
    // 两条发报入口（sos 页长按、悬浮 SOS 按钮）最终都会跳到本页，故只在此处启动一次。
    tracking.start(options.alertId);
  },

  // 定时刷新：只在这里建一个定时器（严禁在 loadAlertDetail 里再建，会指数级套娃刷爆请求）
  startPolling() {
    if (this._stopped || this.refreshTimer) return;
    this.refreshTimer = setInterval(() => {
      this.loadAlertDetail(this.data.alertId);
    }, 10000);
  },

  // 从拨号盘 / 切后台回来恢复轮询；轨迹上报全程不中断
  onShow() {
    if (!this._stopped && !this.refreshTimer && this.data.alertId) {
      this.startPolling();
      this.loadAlertDetail(this.data.alertId);
    }
  },

  async loadAlertDetail(alertId) {
    // 防重入：上一次还没回来就跳过本轮
    if (this._loading) return;
    this._loading = true;
    try {
      // 获取求助详情（不按 status 过滤，否则工单状态变更后读取不到、进度卡死，P5）
      const res = await api.getEmergencyList();
      const alert = res.list && res.list.find((a) => a.id == alertId);
      if (alert) {
        const app = getApp();
        const me = (app && app.globalData && app.globalData.userInfo) || {};
        const hasGeo = Number(alert.lat) || Number(alert.lng);
        this.setData({
          alert,
          // 求助者本人头像 + 位置：触发警报后手机屏首要显示
          selfProfile: {
            name: alert.user_name || me.nickName || '我',
            avatar: alert.user_avatar || me.avatarUrl || '',
            address: alert.address || '位置获取中…',
            lat: Number(alert.lat) || 0,
            lng: Number(alert.lng) || 0,
            hasGeo: !!hasGeo,
          },
          selfMarkers: hasGeo ? [{
            id: 1,
            latitude: Number(alert.lat),
            longitude: Number(alert.lng),
            iconPath: '/images/icons/m_sos.png',
            width: 32,
            height: 32,
            callout: { content: '我在这里', color: '#fff', bgColor: '#e64340', padding: 6, borderRadius: 4, display: 'ALWAYS' },
          }] : [],
          status: this.getStatusFromCode(alert.status),
          statusText: this.getStatusText(alert.status),
        });
        // 已处理完成：停轮询、停轨迹上报
        if (alert.status === 2) {
          this._stopped = true;
          this.stopPolling();
          tracking.stop();
        }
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
        this._stopped = true;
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

  // 停止刷新 + 停止轨迹上报
  onUnload() {
    this._stopped = true;
    this.stopPolling();
    tracking.stop();
  },

  // 页面隐藏（跳走/切后台）只停轮询，轨迹上报继续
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
              this._stopped = true;
              this.stopPolling();
              tracking.stop();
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

  // 加载绑定门店值班电话
  async loadStorePhone() {
    try {
      const res = await api.getEmergencyStorePhone();
      const d = (res && res.data) || {};
      this.setData({ storePhone: d.phone || '', storeName: d.storeName || '' });
    } catch (e) {
      console.error('加载门店值班电话失败:', e);
    }
  },

  // 打电话给处理人
  callHandler() {
    if (this.data.alert && this.data.alert.handler_phone) {
      wx.makePhoneCall({ phoneNumber: this.data.alert.handler_phone });
    }
  },

  // 打电话给门店值班室
  callStore() {
    if (this.data.storePhone) {
      wx.makePhoneCall({ phoneNumber: this.data.storePhone });
    }
  },

  goBack() {
    wx.navigateBack();
  }

});
