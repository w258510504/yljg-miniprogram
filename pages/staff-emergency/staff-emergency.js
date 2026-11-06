// 员工端 - 紧急求助处理
const api = require('../../utils/api');
const app = getApp();

Page({
  data: {
    pendingList: [],
    processingList: [],
    currentLocation: null,
    // 完成弹窗
    showCompleteModal: false,
    currentEmergencyId: null,
    completeResult: 'resolved',
    completeNote: '',
    submitting: false,
    boundOpenid: false,
  },

  onLoad() {
    this.setData({ boundOpenid: !!wx.getStorageSync('staffBoundOpenid') });
    this.getCurrentLocation();
    this.loadEmergencyList();
    // 每30秒刷新一次
    this.timer = setInterval(() => {
      this.loadEmergencyList();
    }, 30000);
  },

  // 绑定微信，接收紧急求助实时推送
  async bindWechat() {
    try {
      wx.showLoading({ title: '绑定中...' });
      const code = await api.getWxCode();
      await api.bindStaff(code);
      // 绑定成功后引导授权订阅
      const res = await api.getWxTemplates();
      const list = (res && res.list) || [];
      const tmplIds = list.map(t => t.templateId).filter(Boolean);
      if (tmplIds.length) {
        const authRes = await api.subscribeMessage(tmplIds);
        const accepted = tmplIds.filter(tid => authRes[tid] === 'accept');
        if (accepted.length) await api.reportSubscribe(accepted);
      }
      wx.hideLoading();
      wx.setStorageSync('staffBoundOpenid', '1');
      this.setData({ boundOpenid: true });
      wx.showToast({ title: '已开启实时提醒', icon: 'success' });
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: (err && err.message) || '绑定失败', icon: 'none' });
    }
  },

  onShow() {
    this.loadEmergencyList();
  },

  onUnload() {
    if (this.timer) {
      clearInterval(this.timer);
    }
  },

  // 获取当前位置
  getCurrentLocation() {
    wx.getLocation({
      type: 'gcj02',
      success: (res) => {
        this.setData({
          currentLocation: { latitude: res.latitude, longitude: res.longitude }
        });
      },
      fail: () => {
        console.log('获取位置失败');
      }
    });
  },

  // 加载紧急求助列表
  async loadEmergencyList() {
    try {
      const data = await api.request({
        url: '/api/emergency/list',
        method: 'GET',
        staffToken: true,
      });

      const list = (data.list || []).map(item => {
        // 紧急联系人（老人打不通时可拨打家属备用）
        let contacts = item.contacts;
        if (typeof contacts === 'string') {
          try { contacts = JSON.parse(contacts); } catch (e) { contacts = []; }
        }
        if (!Array.isArray(contacts)) contacts = [];
        return {
          id: item.id,
          userName: item.user_name || '长者',
          phone: item.user_phone || '',
          address: item.address || '',
          latitude: item.lat,
          longitude: item.lng,
          status: item.status,
          type: item.type,
          storeName: item.store_name || '',
          contacts,
          sosType: item.type === 'fall' ? '跌倒报警' : '一键SOS',
          timeAgo: this.formatTimeAgo(item.created_at),
          acceptTime: item.handled_at ? this.formatTimeAgo(item.handled_at) : '',
          distance: this.calculateDistance(item.lat, item.lng),
        };
      });

      this.setData({
        pendingList: list.filter(i => i.status === 0),
        processingList: list.filter(i => i.status === 1),
      });
    } catch (err) {
      // 拉取失败清空，绝不用假数据误导员工
      this.setData({ pendingList: [], processingList: [] });
    }
  },

  // 相对时间显示（x分钟前）
  formatTimeAgo(dateStr) {
    if (!dateStr) return '';
    const diff = Date.now() - new Date(dateStr).getTime();
    if (diff < 0) return '刚刚';
    const min = Math.floor(diff / 60000);
    if (min < 1) return '刚刚';
    if (min < 60) return min + '分钟前';
    const hour = Math.floor(min / 60);
    if (hour < 24) return hour + '小时前';
    return Math.floor(hour / 24) + '天前';
  },

  // 计算距离
  calculateDistance(lat2, lng2) {
    const loc = this.data.currentLocation;
    if (!loc || !lat2 || !lng2) return '未知';

    const rad = (d) => d * Math.PI / 180;
    const R = 6371; // 地球半径 km

    const lat1 = loc.latitude;
    const lng1 = loc.longitude;

    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);

    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(rad(lat1)) * Math.cos(rad(lat2)) *
              Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const d = R * c;

    if (d < 1) {
      return Math.round(d * 1000) + 'm';
    }
    return d.toFixed(1) + 'km';
  },

  // 拨打电话
  callUser(e) {
    const phone = e.currentTarget.dataset.phone;
    if (!phone) {
      wx.showToast({ title: '该用户未留手机号', icon: 'none' });
      return;
    }
    wx.makePhoneCall({
      phoneNumber: phone,
      fail: () => {}
    });
  },

  // 导航到老人位置
  navigateToUser(e) {
    const item = e.currentTarget.dataset.item;
    wx.openLocation({
      latitude: parseFloat(item.latitude),
      longitude: parseFloat(item.longitude),
      name: item.userName,
      address: item.address,
      scale: 18
    });
  },

  // 接受紧急求助
  async acceptEmergency(e) {
    const id = e.currentTarget.dataset.id;

    wx.showModal({
      title: '确认接受',
      content: '接受后将由您负责处理此紧急求助，确定接受吗？',
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '处理中...' });

          try {
            await api.request({
              url: `/api/emergency/${id}/handle`,
              method: 'POST',
              data: { action: 'accept' },
              staffToken: true,
            });

            wx.hideLoading();
            wx.showToast({ title: '已接受', icon: 'success' });
            this.loadEmergencyList();
          } catch (err) {
            wx.hideLoading();
            wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
          }
        }
      }
    });
  },

  // 打开完成弹窗
  completeEmergency(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({
      showCompleteModal: true,
      currentEmergencyId: id,
      completeResult: 'resolved',
      completeNote: ''
    });
  },

  closeCompleteModal() {
    this.setData({
      showCompleteModal: false,
      currentEmergencyId: null
    });
  },

  onResultChange(e) {
    this.setData({ completeResult: e.detail.value });
  },

  onNoteInput(e) {
    this.setData({ completeNote: e.detail.value });
  },

  // 提交完成
  async submitComplete() {
    const { currentEmergencyId, completeResult, completeNote, submitting } = this.data;
    if (submitting) return;

    if (!completeNote.trim()) {
      wx.showToast({ title: '请填写处理说明', icon: 'none' });
      return;
    }

    this.setData({ submitting: true });
    wx.showLoading({ title: '提交中...' });

    try {
      const resultText = completeResult === 'referred' ? '已转介' : completeResult === 'false_alarm' ? '误报' : '已解决';
      const remark = resultText + '：' + completeNote.trim();
      await api.request({
        url: `/api/emergency/${currentEmergencyId}/handle`,
        method: 'POST',
        data: { action: 'resolve', remark },
        staffToken: true,
      });

      wx.hideLoading();
      this.setData({
        showCompleteModal: false,
        submitting: false
      });
      wx.showToast({ title: '已完成', icon: 'success' });
      this.loadEmergencyList();
    } catch (err) {
      wx.hideLoading();
      this.setData({ submitting: false });
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
    }
  },

  goBack() {
    wx.navigateBack();
  }
});
