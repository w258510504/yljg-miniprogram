const app = getApp();
const api = require('../../utils/api');
const locReporter = require('../../utils/location-report');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "员工中心",
    staffInfo: {},
    todayVerify: 0,
    todayPoints: 0,
    todayEmergency: 0,
    pendingCount: 0,
    todayVolunteers: 0,
    onDuty: false,
    publicPhone: false,
    showVerifyResult: false,
    verifyResult: null,
    showAuditList: false,
    auditTab: 'time',
    auditList: [],
    applyAuditList: [],
    auditPage: 1,
    applyPage: 1,
    auditLoading: false,
    applyLoading: false,
    applyPendingCount: 0,
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    const staffInfo = api.getStaffInfo() || {};
    this.setData({ staffInfo });
    this.loadTodayStats();
  },

  onShow() {
    const staffInfo = api.getStaffInfo() || {};
    this.setData({ staffInfo });
    this.loadTodayStats();
    // 恢复待命状态（开关持久化，静默恢复不弹授权窗）
    const onDuty = wx.getStorageSync('staff_on_duty') === true;
    const publicPhone = wx.getStorageSync('staff_public_phone') === true;
    this.setData({ onDuty, publicPhone });
    if (onDuty) locReporter.start('staff', { silent: true });
  },

  onUnload() {
    locReporter.stop();
  },

  // 待命接单：开启后定时上报位置，用于 SOS 5 公里就近通知
  toggleDuty() {
    const onDuty = !this.data.onDuty;
    this.setData({ onDuty });
    wx.setStorageSync('staff_on_duty', onDuty);
    if (onDuty) {
      locReporter.start('staff');
      wx.showToast({ title: '已开启待命，就近接单中', icon: 'success' });
    } else {
      locReporter.stop();
      wx.showToast({ title: '已关闭待命', icon: 'none' });
    }
  },

  // 公开电话（非紧急互助）：自愿公开本人手机号，供大屏 SOS 详情给附近老人/家属非紧急拨打
  togglePublicPhone() {
    if (!this.data.onDuty) {
      wx.showToast({ title: '请先开启待命接单', icon: 'none' });
      this.setData({ publicPhone: false });
      return;
    }
    const v = !this.data.publicPhone;
    this.setData({ publicPhone: v });
    wx.setStorageSync('staff_public_phone', v);
    wx.showToast({ title: v ? '已公开电话（非紧急互助）' : '已关闭公开电话', icon: 'none' });
  },

  loadTodayStats() {
    api.staffGetTodayStats().then(data => {
      this.setData({
        todayVerify: (data && data.verifyCount) || 0,
        todayPoints: (data && data.auditCount) || 0,
        todayEmergency: (data && data.emergencyCount) || 0,
        pendingCount: (data && data.pendingCount) || 0,
      });
    }).catch(() => {
      // 后端不可用时显示 mock 数据
      this.setData({
        todayVerify: 5,
        todayPoints: 3,
        todayEmergency: 1,
        pendingCount: 2,
      });
    });
  },

  // ===== 跳转页面 =====
  goToScan() {
    wx.navigateTo({ url: '/pages/staff-scan/staff-scan' });
  },

  goToOrders() {
    wx.navigateTo({ url: '/pages/staff-orders/staff-orders' });
  },

  // ===== 扫码核销 =====
  goScan() {
    wx.scanCode({
      scanType: ['qrCode', 'barCode'],
      success: (res) => {
        this.doVerify(res.result);
      },
      fail: () => {
        wx.showToast({ title: '扫码取消', icon: 'none' });
      }
    });
  },

  // 手动输入核销码
  goManualVerify() {
    wx.showModal({
      title: '手动核销',
      editable: true,
      placeholderText: '请输入核销码',
      success: (res) => {
        if (res.confirm && res.content) {
          this.doVerify(res.content.trim());
        }
      }
    });
  },

  doVerify(code) {
    wx.showLoading({ title: '核销中...' });
    api.staffVerifyCode(code).then(data => {
      wx.hideLoading();
      this.setData({
        showVerifyResult: true,
        verifyResult: {
          success: true,
          productName: (data && data.productName) || '',
          points: (data && data.points) || 0,
          userName: (data && data.userName) || '',
        }
      });
      this.loadTodayStats();
    }).catch(err => {
      wx.hideLoading();
      this.setData({
        showVerifyResult: true,
        verifyResult: {
          success: false,
          message: err.message || '核销失败，请检查核销码',
        }
      });
    });
  },

  closeVerifyResult() {
    this.setData({ showVerifyResult: false, verifyResult: null });
  },

  // ===== 积分审核 =====
  goPointsAudit() {
    this.setData({ showAuditList: true, auditTab: 'time', auditPage: 1, auditList: [], applyPage: 1, applyAuditList: [] });
    this.loadAuditList();
    this.loadApplyAuditList();
  },

  loadAuditList() {
    this.setData({ auditLoading: true });
    api.staffGetPendingPoints(this.data.auditPage).then(data => {
      const list = (data && data.records) || data || [];
      this.setData({ auditList: this.data.auditPage === 1 ? list : this.data.auditList.concat(list), auditLoading: false });
    }).catch(() => { this.setData({ auditLoading: false }); });
  },

  loadApplyAuditList() {
    this.setData({ applyLoading: true });
    api.staffGetApplyList('pending', this.data.applyPage).then(res => {
      const data = res && (res.data || res) || {};
      const list = (data && data.list) || (data && data.records) || data || [];
      this.setData({ applyAuditList: this.data.applyPage === 1 ? list : this.data.applyAuditList.concat(list), applyPendingCount: (data && data.pagination && data.pagination.total) || list.length, applyLoading: false });
    }).catch(() => { this.setData({ applyLoading: false }); });
  },

  loadMoreAudit() {
    if (this.data.auditTab === 'time') {
      this.setData({ auditPage: this.data.auditPage + 1 });
      this.loadAuditList();
    } else {
      this.setData({ applyPage: this.data.applyPage + 1 });
      this.loadApplyAuditList();
    }
  },

  switchAuditTab(e) {
    this.setData({ auditTab: e.currentTarget.dataset.tab });
  },

  auditAction(e) {
    const { id, action, type } = e.currentTarget.dataset;
    if (action === 'reject') {
      wx.showModal({ title: '拒绝原因', editable: true, placeholderText: '请输入拒绝原因', success: (res) => {
        if (res.confirm) this.doAudit(id, action, type, res.content || '');
      }});
    } else {
      this.doAudit(id, action, type, '');
    }
  },

  doAudit(recordId, action, type, remark) {
    if (type === 'apply') {
      api.staffAuditApply(recordId, action === 'approve', remark).then(() => {
        wx.showToast({ title: action === 'approve' ? '已通过' : '已拒绝', icon: 'success' });
        const list = this.data.applyAuditList.filter(item => item.id !== recordId);
        this.setData({ applyAuditList: list, applyPendingCount: Math.max(0, this.data.applyPendingCount - 1) });
        this.loadTodayStats();
      }).catch(err => { wx.showToast({ title: err.message || '操作失败', icon: 'none' }); });
    } else {
      api.staffAuditPoints(recordId, action, remark).then(() => {
        wx.showToast({ title: action === 'approve' ? '已通过' : '已拒绝', icon: 'success' });
        const list = this.data.auditList.filter(item => item.id !== recordId);
        this.setData({ auditList: list, pendingCount: Math.max(0, this.data.pendingCount - 1) });
        this.loadTodayStats();
      }).catch(err => { wx.showToast({ title: err.message || '操作失败', icon: 'none' }); });
    }
  },

  closeAuditList() {
    this.setData({ showAuditList: false });
  },

  // ===== 客户管理 =====
  goCustomers() {
    wx.navigateTo({ url: '/pages/staff-customers/staff-customers' });
  },

  // ===== 紧急求助 =====
  goEmergency() {
    wx.navigateTo({ url: '/pages/staff-emergency/staff-emergency' });
  },

  // ===== 积分动态（展示给客户） =====
  goPointsDynamic() {
    const storeInfo = api.getStaffInfo() || {};
    const storeName = storeInfo.storeName || '本店';
    const storeId = storeInfo.storeId || '';
    wx.navigateTo({
      url: `/pages/points-dynamic/points-dynamic?storeName=${encodeURIComponent(storeName)}&storeId=${storeId}`
    });
  },

  // ===== 志愿服务管理 =====
  goVolunteerManage() {
    wx.showModal({
      title: '志愿服务',
      content: '志愿服务记录与审核请在门店管理后台查看，如需开通请联系总部。',
      showCancel: false,
      confirmText: '知道了'
    });
  },

  // ===== 餐饮台账 =====
  goLedger() {
    wx.navigateTo({ url: '/pages/ledger/ledger' });
  },

  // ===== 切换到长者端 =====
  goElderHome() {
    wx.switchTab({ url: '/pages/home/home' });
  },

  // ===== 退出登录 =====
  onLogout() {
    wx.showModal({
      title: '确认退出',
      content: '确定要退出员工登录吗？',
      success: (res) => {
        if (res.confirm) {
          locReporter.stop();
          wx.removeStorageSync('staff_on_duty');
          wx.removeStorageSync(api.STAFF_TOKEN_KEY);
          wx.removeStorageSync(api.STAFF_USER_KEY);
          app.globalData.isStaff = false;
          wx.switchTab({ url: '/pages/home/home' });
        }
      }
    });
  },

  goBack() {
    wx.navigateBack();
  }

});
