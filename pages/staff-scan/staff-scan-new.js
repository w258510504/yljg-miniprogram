// pages/staff-scan/staff-scan-new.js
const api = require('../../utils/api');

Page({
  data: {
    manualCode: '',
    verifying: false,
    verifyResult: null,
    recentList: [],
    navBarHeight: 88
  },

  onLoad() {
    // 计算导航栏高度
    const systemInfo = wx.getSystemInfoSync();
    this.setData({
      navBarHeight: (systemInfo.statusBarHeight || 20) + 44
    });
    this.loadRecentRecords();
  },

  onShow() {
    this.loadRecentRecords();
  },

  // 开始扫码
  startScan() {
    wx.scanCode({
      scanType: ['qrCode', 'barCode'],
      success: (res) => {
        const code = res.result;
        this.verifyCode(code);
      },
      fail: (err) => {
        if (err.errMsg !== 'scanCode:fail cancel') {
          wx.showToast({
            title: '扫码失败',
            icon: 'none'
          });
        }
      }
    });
  },

  // 输入核销码
  onCodeInput(e) {
    this.setData({
      manualCode: e.detail.value
    });
  },

  // 手动核销
  verifyManual() {
    const { manualCode } = this.data;
    if (!manualCode || manualCode.length !== 6) {
      wx.showToast({
        title: '请输入6位核销码',
        icon: 'none'
      });
      return;
    }
    this.verifyCode(manualCode);
  },

  // 核销接口
  async verifyCode(code) {
    this.setData({ verifying: true });
    
    try {
      const res = await api.staffVerifyCode(code);
      this.setData({
        verifyResult: {
          success: true,
          orderNo: res.orderNo,
          goodsName: res.goodsName,
          points: res.points,
          userName: res.userName,
          verifyTime: new Date().toLocaleString()
        }
      });
      this.loadRecentRecords();
      wx.showToast({
        title: '核销成功',
        icon: 'success'
      });
    } catch (err) {
      this.setData({
        verifyResult: {
          success: false,
          message: err.message || '核销失败'
        }
      });
    } finally {
      this.setData({ verifying: false });
    }
  },

  // 加载最近记录
  loadRecentRecords() {
    // 从本地存储或接口加载
    const records = wx.getStorageSync('todayVerifyRecords') || [];
    this.setData({
      recentList: records
    });
  }
});
