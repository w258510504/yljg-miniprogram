// pages/staff-scan/staff-scan.js
const api = require('../../utils/api');
const ledgerDB = require('../../utils/ledger-db');
const cameraPerm = require('../../utils/camera-permission');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "扫码核销",
    manualCode: '',
    verifying: false,
    verifyResult: null,
    recentList: []
  },

  onLoad() {
    if (!api.requireStaffLogin('staff-scan')) return;
    const systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    this.loadRecentList();
  },

  onShow() {
    this.loadRecentList();
  },

  // 开始扫码（接入相机权限引导，解决华为机权限拒绝后无提示）
  startScan() {
    cameraPerm.scanCode({
      onlyFromCamera: false,
      success: (res) => {
        const code = res.result;
        this.verifyCode(code);
      },
      fail: (err) => {
        console.log('扫码失败', err);
        wx.showToast({ title: '扫码失败，请重试', icon: 'none' });
      }
    });
  },

  // 输入核销码
  onCodeInput(e) {
    this.setData({ manualCode: e.detail.value });
  },

  // 手动核销
  verifyManual() {
    const { manualCode } = this.data;
    if (!manualCode || manualCode.length !== 6) {
      wx.showToast({ title: '请输入6位核销码', icon: 'none' });
      return;
    }
    this.verifyCode(manualCode);
  },

  // 核销核验码
  async verifyCode(code) {
    this.setData({ verifying: true, verifyResult: null });

    try {
      // api.request 已解包：能走到这里就是核销成功，失败会 reject 进 catch
      const res = (await api.staffVerifyCode(code)) || {};
      this.setData({
        verifyResult: {
          success: true,
          orderNo: res.orderNo,
          goodsName: res.goodsName,
          points: res.points,
          userName: res.userName,
          verifyTime: this.formatTime(new Date())
        }
      });
      wx.showToast({ title: '核销成功', icon: 'success' });
      this.loadRecentList();
    } catch (err) {
      console.error('核销失败:', err);
      this.setData({
        verifyResult: {
          success: false,
          message: (err && err.message) || '核销失败，请重试'
        }
      });
    } finally {
      this.setData({ verifying: false });
    }
  },

  // 加载今日核销记录
  async loadRecentList() {
    try {
      // 2026-11-15 修复：原写死 date=1 导致"今日核销记录"常年空/错。
      // staffGetVerifyHistory 只收一个 date 参数，用本地当天日期。
      const res = await api.staffGetVerifyHistory(ledgerDB.getToday());
      // api.request 已解包：res 是数组，或 { list: [...] }
      const list = Array.isArray(res) ? res : ((res && (res.list || res.data)) || []);
      this.setData({ recentList: list });
    } catch (err) {
      console.error('加载核销记录失败:', err);
    }
  },

  // 格式化时间
  formatTime(date) {
    const h = date.getHours().toString().padStart(2, '0');
    const m = date.getMinutes().toString().padStart(2, '0');
    return `${h}:${m}`;
  },

  goBack() {
    wx.navigateBack();
  }

});
