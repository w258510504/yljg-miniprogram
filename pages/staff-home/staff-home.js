const app = getApp();
const api = require('../../utils/api');
const locReporter = require('../../utils/location-report');
const cameraPerm = require('../../utils/camera-permission');

Page({
  // 空函数：弹窗面板阻止点击冒泡到遮罩层（2026-11-28 修复弹窗误触关闭）
  noop() {},

  data: {
    statusBarHeight: 20,
    pageTitle: "员工中心",
    staffInfo: {},
    canManagePerm: false,
    todayVerify: 0,
    todayPoints: 0,
    todayEmergency: 0,
    pendingCount: 0,
    pendingTasks: 0,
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
    // 板块规划第一期（2026-11-27）：店长身份 + 补录待审批数（今日待办聚合）
    isManager: false,
    backfillPending: 0,
    managerPendingTotal: 0,  // ③店长管理卡角标 = 积分待审 + 补录待审
    // 2026-11-27 工作台整合：工单直嵌首屏，登录即见、直接打卡
    workList: [],
    workShown: [],         // 首屏只内嵌 3 单，更多点「查看全部」进 staff-tasks
    workStats: { todo: 0, serving: 0 },
    workLoading: true,
    showItemsPanel: false,
    pendingCheckoutId: null,
    acting: false,           // 打卡/签退防重复点
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    const staffInfo = api.getStaffInfo() || {};
    this.setData({ staffInfo });
    this.loadTodayStats();
    // 板块规划第二期：店长聚合页「积分审核」跳回本页自动打开审核弹窗
    if (options && options.panel === 'audit') {
      setTimeout(() => this.goPointsAudit(), 400);
    }
  },

  onShow() {
    const staffInfo = api.getStaffInfo() || {};
    this.setData({ staffInfo });
    // 2026-11-25 刷新权限身份（高级员工/店长才显示「员工权限配置」入口）；失败静默不影响主流程
    if (api.staffPermMy) {
      api.staffPermMy().then((p) => {
        this.setData({ canManagePerm: !!(p && p.isSenior) });
      }).catch(() => {
        this.setData({ canManagePerm: staffInfo.isSenior === true || staffInfo.accountRole === 'admin' });
      });
    } else {
      this.setData({ canManagePerm: staffInfo.isSenior === true || staffInfo.accountRole === 'admin' });
    }
    this.loadTodayStats();
    this.loadPendingTasks();
    this.loadWorkList();
    // 店长身份：accountRole==='admin'（门店管理员），用于③店长管理组与补录待办
    const isManager = staffInfo.accountRole === 'admin';
    this.setData({ isManager });
    if (isManager) this.loadBackfillPending();
    // 恢复待命状态（开关持久化，静默恢复不弹授权窗）
    const onDuty = wx.getStorageSync('staff_on_duty') === true;
    const publicPhone = wx.getStorageSync('staff_public_phone') === true;
    this.setData({ onDuty, publicPhone });
    if (onDuty) locReporter.start('staff', { silent: true });
  },

  onUnload() {
    locReporter.stop();
  },

  // 2026-12-14 加固：员工开启待命时引导订阅接收 SOS 推送
  // 之前员工端只上报位置、没引导订阅 → 就算在 5 公里内也收不到微信订阅消息
  async ensureSubscribe() {
    try {
      const res = await api.getWxTemplates();
      const list = (res && res.list) || [];
      const tmplIds = list.map((t) => t.templateId).filter(Boolean);
      if (!tmplIds.length) return;
      const authRes = await api.subscribeMessage(tmplIds);
      const accepted = tmplIds.filter((tid) => authRes[tid] === 'accept');
      // 员工用 staffToken 上报，后端从 store_accounts 取员工 openid
      if (accepted.length) await api.reportSubscribe(accepted, { staffToken: true });
    } catch (e) {
      console.error('员工订阅授权失败:', e);
    }
  },

  // 待命接单：开启后定时上报位置，用于 SOS 5 公里就近通知
  async toggleDuty() {
    const onDuty = !this.data.onDuty;
    this.setData({ onDuty });
    wx.setStorageSync('staff_on_duty', onDuty);
    if (onDuty) {
      // 先引导订阅（否则 5 公里内有位置也收不到求助推送），再启动位置上报
      await this.ensureSubscribe();
      locReporter.start('staff');
      wx.showToast({ title: '已开启待命，就近接单中', icon: 'success' });
      // 打开待命接单时引导关注服务号，保证派单/SOS 推送能触达
      setTimeout(() => {
        const c = this.selectComponent('#followMpGuide');
        if (c && c.guide) c.guide('staff');
      }, 800);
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
      this.updateManagerTotal();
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

  // ③店长管理卡角标 = 积分待审 + 补录待审（每次数字变化后重算）
  updateManagerTotal() {
    this.setData({ managerPendingTotal: (this.data.pendingCount || 0) + (this.data.backfillPending || 0) });
  },

  // 补录待审批数（仅店长）：当日 backfills 里 status=pending 的条数，失败静默
  loadBackfillPending() {
    const d = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    api.request({ url: '/api/daycare-batches/backfills', data: { service_date: d } })
      .then((r) => {
        const list = (r && r.list) || [];
        this.setData({ backfillPending: list.filter((x) => x.status === 'pending').length });
        this.updateManagerTotal();
      })
      .catch(() => {});
  },

  // 店长聚合页（板块规划第二期）
  goManagerHub() {
    wx.navigateTo({ url: '/pages/manager-hub/manager-hub' });
  },

  // ===== 跳转页面 =====
  // 服务工单（上门合同派单打卡）
  goStaffTasks() {
    wx.navigateTo({ url: '/pages/staff-tasks/staff-tasks' });
  },

  // 补录申请/审批（直达日间照料补录面板）
  goBackfill() {
    wx.navigateTo({ url: '/pages/daycare-checkin/daycare-checkin?panel=backfill' });
  },

  goToScan() {
    wx.navigateTo({ url: '/pages/staff-scan/staff-scan' });
  },

  goToOrders() {
    wx.navigateTo({ url: '/pages/staff-orders/staff-orders' });
  },

  // 服务工单：门店派单后的待办数量，红点提示别漏单
  loadPendingTasks() {
    if (!api.checkStaffLogin || !api.checkStaffLogin()) return;
    // 与 staff-tasks / checkin-workbench 同口径：accepted 也是「待打卡」，不能漏
    api.staffDispatchList('pending,accepted,rejected').then((d) => {
      const list = (d && d.list) || [];
      this.setData({ pendingTasks: list.length });
    }).catch(() => {});
  },

  // ===== 今日工单（2026-11-27 工作台整合）：待打卡+服务中直嵌首屏 =====
  loadWorkList() {
    if (!api.checkStaffLogin || !api.checkStaffLogin()) return;
    this.setData({ workLoading: true });
    // rejected（已退回）不进工作台干活区；批量签到/历史记录走「全部」进 staff-tasks
    api.staffDispatchList('pending,accepted,serving')
      .then((d) => {
        let list = (d && d.list) || [];
        // 2026-11-27 口径：日间照料（部门5）走独立五节点打卡模块，上门服务打卡只含
        // 聘用护理员（部门7）+ 居家上门服务（部门6）及未分部门单，这里剔除部门5
        list = list.filter((r) => String(r.department_id || '') !== '5');
        const deptMap = { 5: '日间照料', 6: '居家上门服务', 7: '聘用护理员' };
        const mapped = list.map((r) => Object.assign({}, r, {
          checkinText: r.checkin_at ? this.fmt(r.checkin_at) : '',
          statusText: this.statusText(r.status),
          deptText: r.department_id ? (deptMap[r.department_id] || '已分部门') : '未分部门',
          canCheckIn: r.status === 'pending' || r.status === 'accepted',
          canCheckOut: r.status === 'serving',
        }));
        // 服务中的排前面（先收尾再开新单），首屏只显示 3 单防列表过长
        mapped.sort((a, b) => (b.canCheckOut ? 1 : 0) - (a.canCheckOut ? 1 : 0));
        this.setData({
          workList: mapped,
          workShown: mapped.slice(0, 3),
          workStats: {
            todo: mapped.filter((r) => r.canCheckIn).length,
            serving: mapped.filter((r) => r.canCheckOut).length,
          },
          workLoading: false,
        });
      })
      .catch(() => this.setData({ workLoading: false }));
  },

  fmt(s) {
    if (!s) return '未定';
    const raw = String(s);
    // ISO 串（带 T/Z）原样 new Date 解析；先 replace(/-/g,'/') 会把带 T 的串搞成 NaN
    let d = /T/.test(raw) ? new Date(raw) : null;
    if (!d || isNaN(d.getTime())) d = new Date(raw.replace(/-/g, '/'));
    if (isNaN(d.getTime())) return raw.slice(0, 16);
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  statusText(s) {
    return { pending: '待打卡', accepted: '待打卡', serving: '服务中', done: '已完成', canceled: '已取消', rejected: '已退回' }[s] || s;
  },

  // —— 签到：定位 + 现场照（与 staff-tasks 同流程同接口）——
  onCheckIn(e) {
    const id = e.currentTarget.dataset.id;
    if (this.data.acting) return;
    wx.showModal({
      title: '确认签到',
      content: '现在到了老人家里，开始服务并记录定位和现场照片？',
      confirmText: '签到',
      success: (r) => { if (r.confirm) this.doCheckIn(id); },
    });
  },

  doCheckIn(id) {
    this.setData({ acting: true });
    wx.getLocation({
      type: 'gcj02',
      isHighAccuracy: true,
      success: (loc) => {
        wx.showLoading({ title: '正在拍照…', mask: true });
        this.takePhoto()
          .then((photo) => api.staffDispatchCheckIn(id, {
            gps_lng: loc.longitude,
            gps_lat: loc.latitude,
            checkin_photo: photo,
          }))
          .then(() => {
            wx.hideLoading();
            wx.showToast({ title: '签到成功', icon: 'success' });
            this.setData({ acting: false });
            this.loadWorkList();
            this.loadPendingTasks();
          })
          .catch((err) => {
            wx.hideLoading();
            this.setData({ acting: false });
            wx.showToast({ title: (err && err.message) || '签到失败', icon: 'none' });
          });
      },
      fail: (err) => {
        this.setData({ acting: false });
        const msg = /auth|deny|denied/i.test(String(err && err.errMsg))
          ? '没有定位权限，请在右上角「…」-设置里打开位置信息后再签到'
          : '定位没拿到，到院子里或窗边再试一次';
        wx.showModal({ title: '签到失败', content: msg, showCancel: false });
      },
    });
  },

  // —— 签退：先勾选本次实际完成的服务项目（国标），再拍完成照提交 ——
  onCheckOut(e) {
    const id = e.currentTarget.dataset.id;
    if (this.data.acting) return;
    this.setData({ showItemsPanel: true, pendingCheckoutId: id });
  },

  onItemsConfirm(ev) {
    const items = (ev && ev.detail && ev.detail.items) || [];
    const id = this.data.pendingCheckoutId;
    this.setData({ showItemsPanel: false, pendingCheckoutId: null, acting: true });
    wx.showLoading({ title: '正在拍照…', mask: true });
    this.takePhoto()
      .then((photo) => api.staffDispatchCheckOut(id, { checkout_photo: photo, service_items: items }))
      .then((d) => {
        wx.hideLoading();
        const mins = (d && d.duration_min) || 0;
        wx.showModal({
          title: '签退完成',
          content: `本次服务 ${mins} 分钟，已记录 ${items.length} 项服务项目并回传门店后台。`,
          showCancel: false,
        });
        this.setData({ acting: false });
        this.loadWorkList();
        this.loadPendingTasks();
        this.loadTodayStats();
      })
      .catch((err) => {
        wx.hideLoading();
        this.setData({ acting: false });
        wx.showToast({ title: (err && err.message) || '签退失败', icon: 'none' });
      });
  },

  onItemsCancel() {
    this.setData({ showItemsPanel: false, pendingCheckoutId: null });
  },

  // 拍一张压缩后的现场照（base64，与 staff-tasks 同 photo-compress）
  takePhoto() {
    const photoCompress = require('../../utils/photo-compress');
    return new Promise((resolve, reject) => {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['camera'],
        sizeType: ['compressed'],
        camera: 'back',
        success: (res) => {
          photoCompress.pickOneAndCompress(res)
            .then(resolve)
            .catch(() => reject({ message: '照片读取失败' }));
        },
        fail: (err) => {
          const cancel = /cancel/i.test(String(err && err.errMsg));
          reject({ message: cancel ? '已取消拍照，签到需要现场照' : '拍照失败，请重试' });
        },
      });
    });
  },

  callElder(e) {
    const phone = e.currentTarget.dataset.phone;
    if (phone) wx.makePhoneCall({ phoneNumber: String(phone) }).catch(() => {});
  },

  openMap(e) {
    const { addr, lat, lng } = e.currentTarget.dataset;
    if (lat && lng) {
      wx.openLocation({ latitude: Number(lat), longitude: Number(lng), name: addr || '老人住址', scale: 17 });
      return;
    }
    if (addr) {
      wx.setClipboardData({
        data: String(addr),
        success: () => wx.showToast({ title: '地址已复制，可粘贴到地图搜索', icon: 'none' }),
      });
    }
  },

  goTasks() {
    wx.navigateTo({ url: '/pages/checkin-workbench/checkin-workbench' });
  },

  goDaycare() {
    wx.navigateTo({ url: '/pages/daycare-checkin/daycare-checkin' });
  },

  // 打卡管理：任意人员打卡 / 接送时间 / 巡查上报 / 打卡记录查询
  goCheckinExtra() {
    wx.navigateTo({ url: '/pages/checkin-extra/checkin-extra' });
  },

  // 长护险服务打卡（2026-12-18）：我的长护任务 → 上门签到/签退
  goLcp() {
    wx.navigateTo({ url: '/pkg-lcp/lcp-staff/lcp-staff' });
  },

  // 部门工作台（P0-A）：选部门 → 看本部门长者 → 逐户五步打卡
  goDeptWork() {
    wx.navigateTo({ url: '/pages/dept-work/dept-work' });
  },

  // 员工权限配置（仅店长/高级员工可见）
  goStaffPerm() {
    wx.navigateTo({ url: '/pages/staff-permissions/staff-permissions' });
  },

  // ===== 扫码核销（接入相机权限引导）=====
  goScan() {
    cameraPerm.scanCode({
      scanType: ['qrCode', 'barCode'],
      success: (res) => {
        this.doVerify(res.result);
      },
      fail: () => {
        wx.showToast({ title: '扫码失败，请重试', icon: 'none' });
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

  // ===== 合同管理（本店全部合同，可转发给家属签署） =====
  goContracts() {
    wx.navigateTo({ url: '/pages/staff-contracts/staff-contracts' });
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
