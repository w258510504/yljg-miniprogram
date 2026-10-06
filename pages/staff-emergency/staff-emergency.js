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
  },

  onLoad() {
    this.getCurrentLocation();
    this.loadEmergencyList();
    // 每30秒刷新一次
    this.timer = setInterval(() => {
      this.loadEmergencyList();
    }, 30000);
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
      });

      const pending = (data.pending || []).map(item => ({
        ...item,
        distance: this.calculateDistance(item.latitude, item.longitude)
      }));

      this.setData({
        pendingList: pending,
        processingList: data.processing || []
      });
    } catch (err) {
      // 使用 mock 数据
      this.setData({
        pendingList: [
          {
            id: 1,
            userName: '张大爷',
            phone: '13800138001',
            address: '北京市朝阳区望京街道花家地小区3号楼',
            latitude: 39.995,
            longitude: 116.481,
            distance: '1.2km',
            timeAgo: '2分钟前',
            sosType: '一键SOS'
          },
          {
            id: 2,
            userName: '李奶奶',
            phone: '13800138002',
            address: '北京市朝阳区望京街道南湖西园小区',
            latitude: 39.99,
            longitude: 116.47,
            distance: '2.5km',
            timeAgo: '5分钟前',
            sosType: '跌倒报警'
          }
        ],
        processingList: []
      });
    }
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
            });

            wx.hideLoading();
            wx.showToast({ title: '已接受', icon: 'success' });
            this.loadEmergencyList();
          } catch (err) {
            wx.hideLoading();
            // Mock 成功
            const pending = this.data.pendingList.filter(p => p.id !== id);
            const item = this.data.pendingList.find(p => p.id === id);
            if (item) {
              item.acceptTime = '刚刚';
              this.setData({
                pendingList: pending,
                processingList: [item, ...this.data.processingList]
              });
            }
            wx.showToast({ title: '已接受（预览模式）', icon: 'none' });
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
      await api.request({
        url: `/api/emergency/${currentEmergencyId}/handle`,
        method: 'POST',
        data: {
          result: completeResult,
          note: completeNote.trim()
        }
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
      // Mock 成功
      const processing = this.data.processingList.filter(p => p.id !== currentEmergencyId);
      this.setData({
        processingList: processing,
        showCompleteModal: false,
        submitting: false
      });
      wx.showToast({ title: '已完成（预览模式）', icon: 'none' });
    }
  },

  goBack() {
    wx.navigateBack();
  }
});
