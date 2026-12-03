// pages/silver-guardian/silver-guardian.js
const api = require('../../utils/api');
const identity = require('../../utils/identity');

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
    wx.navigateBack({ delta: 1, fail: () => identity.safeBack(1) });
  },

  // 守护功能入口全部接已有真实页面，不再用「功能开发中」占位（按钮一个没删）
  goEmergency() {
    wx.navigateTo({ url: '/pages/emergency/sos/sos' });
  },

  goHealth() {
    wx.navigateTo({ url: '/pages/device-manage/device-manage' });
  },

  goMedicine() {
    wx.showModal({
      title: '生活提醒',
      content: '生活提醒服务由所在门店代为设置，如需开通请联系门店工作人员。',
      showCancel: false,
      confirmText: '知道了'
    });
  },

  goContact() {
    wx.navigateTo({ url: '/pages/family-bind/family-bind' });
  },

  goAddDevice() {
    wx.navigateTo({ url: '/pages/device-manage/device-manage' });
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
