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
    elderId: null,
    elderName: '',
  },

  onLoad() {
    const userInfo = api.getUserInfo() || {};
    this.setData({
      elderId: userInfo.id || null,
      elderName: userInfo.name || '',
    });
    this.loadContacts();
    this.getUserLocation();
    this.trySubscribeSOS();
  },

  // 引导订阅 SOS 紧急求助提醒（一次性订阅，攒发送次数）
  async trySubscribeSOS() {
    try {
      const res = await api.getWxTemplates();
      const list = (res && res.list) || [];
      const sosTpl = list.find(t => t.key === 'sos');
      if (!sosTpl || !sosTpl.templateId) return; // 模板未配置，跳过
      const tmplIds = [sosTpl.templateId];
      const authRes = await api.subscribeMessage(tmplIds);
      const accepted = tmplIds.filter(tid => authRes[tid] === 'accept');
      if (accepted.length) {
        await api.reportSubscribe(accepted);
      }
    } catch (e) {
      console.error('订阅引导失败:', e);
    }
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/home' }) });
  },

  // 分享给家人绑定（带长者 id 和姓名）
  onShareAppMessage() {
    const { elderId, elderName } = this.data;
    return {
      title: '绑定家人，接收紧急求助提醒',
      path: `/pages/family-bind/family-bind?elderId=${elderId || ''}&elderName=${encodeURIComponent(elderName || '')}`,
    };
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
      // 重新获取位置（带超时）；拿不到位置也不阻断求助发出
      const loc = await this.getLocationWithTimeout();

      const res = await api.sendEmergencyAlert({
        type: 'manual',
        lat: loc ? loc.lat : null,
        lng: loc ? loc.lng : null,
        address: '',
      });

      const alertId = res.alert_id;
      this.setData({ alertId });
      wx.showToast({ title: (res.message || '求助已发送'), icon: 'success' });
      if (alertId) {
        wx.navigateTo({ url: `/pages/emergency/status/status?alertId=${alertId}` });
      }
    } catch (err) {
      wx.showModal({
        title: '紧急求助',
        content: '求助未能发送：' + ((err && err.message) || '请检查网络') + '。请立即拨打120（急救）或110（报警）。',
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

  // 带超时获取位置，失败返回 null（不阻断求助）
  getLocationWithTimeout() {
    return new Promise((resolve) => {
      let done = false;
      const finish = (val) => {
        if (!done) { done = true; resolve(val); }
      };
      wx.getLocation({
        type: 'gcj02',
        success: (res) => finish({ lat: res.latitude, lng: res.longitude }),
        fail: () => finish(null),
      });
      setTimeout(() => finish(null), 3000);
    });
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