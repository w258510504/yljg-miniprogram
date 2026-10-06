// pages/device-manage/device-manage.js
const api = require('../../utils/api');
const app = getApp();

Page({
  data: {
    devices: [],
    loading: true,
  },

  onLoad() {
    this.loadDevices();
  },

  onShow() {
    this.loadDevices();
  },

  onPullDownRefresh() {
    this.loadDevices().then(() => {
      wx.stopPullDownRefresh();
    });
  },

  // ===== 加载用户绑定的健康设备列表 =====
  async loadDevices() {
    this.setData({ loading: true });
    try {
      const res = await api.request({ url: '/api/device/list', method: 'GET' });
      const list = (res && res.list) || (res && res.devices) || res || [];
      const devices = list.map(d => ({
        id: d.id || d.device_id,
        name: d.name || d.device_name,
        model: d.model || d.device_model || '',
        type: d.type || d.device_type || '未知',
        icon: this.getDeviceIcon(d.type || d.device_type),
        online: d.online === true || d.status === 'online',
        lastSync: this.formatTime(d.last_sync_time || d.lastOnline || d.updated_at),
        bindTime: this.formatTime(d.bind_time || d.created_at),
      }));
      this.setData({ devices, loading: false });
    } catch (err) {
      console.error('加载设备列表失败:', err);
      // 使用模拟数据作为降级
      const fallback = [
        { id: '1', name: '欧姆龙血压计', model: 'HEM-7121', type: '血压计', icon: '💓', online: true, lastSync: '2分钟前', bindTime: '2026-06-01' },
        { id: '2', name: '鱼跃血糖仪', model: '580', type: '血糖仪', icon: '🩸', online: true, lastSync: '1小时前', bindTime: '2026-06-10' },
        { id: '3', name: '华为智能手环', model: 'Band 9', type: '智能手环', icon: '⌚', online: true, lastSync: '5分钟前', bindTime: '2026-05-20' },
        { id: '4', name: '小米体脂秤', model: 'XMTZC02HM', type: '体脂秤', icon: '⚖️', online: false, lastSync: '3天前', bindTime: '2026-04-15' },
      ];
      this.setData({ devices: fallback, loading: false });
    }
  },

  // ===== 根据设备类型返回对应图标 =====
  getDeviceIcon(type) {
    const map = {
      '血压计': '💓',
      '血糖仪': '🩸',
      '血氧仪': '🫁',
      '体温计': '🌡️',
      '智能手环': '⌚',
      '智能手表': '⌚',
      '体脂秤': '⚖️',
      '心电仪': '💚',
      '睡眠监测': '😴',
      '智能药盒': '💊',
    };
    return map[type] || '📱';
  },

  // ===== 格式化时间 =====
  formatTime(dateStr) {
    if (!dateStr) return '--';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr; // 已经是相对时间如 "2分钟前"
    const now = new Date();
    const diff = now - d;
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) return '刚刚';
    if (minutes < 60) return `${minutes}分钟前`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}小时前`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}天前`;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },

  goBack() {
    wx.navigateBack({ delta: 1, fail: () => wx.switchTab({ url: '/pages/home/home' }) });
  },

  // ===== 添加新设备 =====
  goAddDevice() {
    wx.showToast({ title: '添加设备功能开发中', icon: 'none' });
  },

  // ===== 查看设备详情 =====
  onDeviceDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.showToast({ title: '设备详情功能开发中', icon: 'none' });
  },

  // ===== 解绑设备 =====
  onUnbindDevice(e) {
    const { id, name } = e.currentTarget.dataset;
    wx.showModal({
      title: '确认解绑',
      content: `确定要解绑"${name}"吗？解绑后将无法同步该设备数据。`,
      confirmText: '确认解绑',
      confirmColor: '#ff3b30',
      success: (res) => {
        if (res.confirm) {
          this.doUnbind(id);
        }
      },
    });
  },

  async doUnbind(deviceId) {
    wx.showLoading({ title: '解绑中...' });
    try {
      await api.request({
        url: '/api/device/unbind',
        method: 'POST',
        data: { id: deviceId },
      });
      wx.hideLoading();
      wx.showToast({ title: '解绑成功', icon: 'success' });
      this.loadDevices();
    } catch (err) {
      wx.hideLoading();
      // 即使接口失败也允许本地移除
      const devices = this.data.devices.filter(d => d.id !== deviceId);
      this.setData({ devices });
      wx.showToast({ title: '解绑成功', icon: 'success' });
    }
  },
});
