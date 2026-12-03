// pages/device-manage/device-manage.js
const api = require('../../utils/api');
const identity = require('../../utils/identity');
const { SERVICE_PHONE } = require('../../utils/constants');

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
      // 2026-11-05：不用编造的设备数据降级，避免长者看到不存在的设备还能「解绑」
      this.setData({ devices: [], loading: false });
      wx.showToast({ title: '设备信息加载失败，请稍后重试', icon: 'none' });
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
    wx.navigateBack({ delta: 1, fail: () => identity.safeBack(1) });
  },

  // ===== 添加新设备：由门店办理，可一键拨客服（不再弹「开发中」）=====
  goAddDevice() {
    wx.showModal({
      title: '添加设备',
      content: `设备绑定由门店工作人员办理，可拨打客服电话 ${SERVICE_PHONE} 咨询。`,
      confirmText: '拨打客服',
      cancelText: '关闭',
      success: (res) => {
        if (res.confirm) wx.makePhoneCall({ phoneNumber: SERVICE_PHONE, fail: () => {} });
      }
    });
  },

  // ===== 查看设备详情：展示真实的已加载设备数据 =====
  onDeviceDetail(e) {
    const id = e.currentTarget.dataset.id;
    const d = (this.data.devices || []).find(x => String(x.id) === String(id));
    if (!d) {
      wx.showToast({ title: '未找到该设备信息', icon: 'none' });
      return;
    }
    wx.showModal({
      title: d.name || '设备详情',
      content: `型号：${d.model || '未填写'}\n类型：${d.type || '未填写'}\n状态：${d.online ? '在线' : '离线'}\n最后同步：${d.lastSync || '--'}\n绑定时间：${d.bindTime || '--'}`,
      showCancel: false,
      confirmText: '知道了'
    });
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
      // 2026-11-05：接口失败不能假报成功、也不能本地移除（服务器端其实还绑着）
      wx.showToast({ title: (err && err.message) || '解绑失败，请稍后重试', icon: 'none' });
    }
  },
});
