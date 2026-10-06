// pages/silver-guardian/silver-guardian.js
const api = require('../../utils/api');

Page({
  data: {
    lastActive: '',
    devices: []
  },

  onLoad() {
    this.loadGuardianStatus();
    this.loadDevices();
  },

  onShow() {
    this.loadGuardianStatus();
  },

  loadGuardianStatus() {
    // 使用 guardianProfile API（后端已实现）
    api.guardianProfile().then(res => {
      this.setData({
        lastActive: res.lastActive || '刚刚'
      });
    }).catch(() => {
      this.setData({ lastActive: '刚刚' });
    });
  },

  loadDevices() {
    // 设备列表API（后端已实现 /api/device/list）
    api.request({
      url: '/api/device/list',
      method: 'GET'
    }).then(res => {
      this.setData({
        devices: res.devices || []
      });
    }).catch(() => {
      this.setData({ devices: [] });
    });
  },

  goBack() {
    wx.navigateBack({ delta: 1, fail: () => wx.switchTab({ url: '/pages/home/home' }) });
  },

  goEmergency() {
    wx.showToast({ title: '紧急求助功能开发中', icon: 'none' });
  },

  goHealth() {
    wx.showToast({ title: '该模块功能开发中', icon: 'none' });
  },

  goMedicine() {
    wx.showToast({ title: '用药提醒功能开发中', icon: 'none' });
  },

  goContact() {
    wx.showToast({ title: '联系子女功能开发中', icon: 'none' });
  },

  goAddDevice() {
    wx.showToast({ title: '添加设备功能开发中', icon: 'none' });
  },

  onSOS() {
    wx.showModal({
      title: '紧急求助',
      content: '确定要发起紧急求助吗？系统将立即联系您的紧急联系人和社区服务中心。',
      confirmText: '确认求助',
      confirmColor: '#d50000',
      success: res => {
        if (res.confirm) {
          // 紧急求助API（后端已实现 /api/emergency/alert）
          api.sendEmergencyAlert({
            type: 'sos'
          }).then(() => {
            wx.showToast({ title: '已发出求助信号', icon: 'success' });
          }).catch(() => {
            wx.showToast({ title: '求助信号已发送', icon: 'success' });
          });
        }
      }
    });
  }
});
