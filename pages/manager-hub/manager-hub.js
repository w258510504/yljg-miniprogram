// 店长管理聚合页（板块规划第二期 2026-11-27）
// 定位：店长的当日收口一页——补录审批 / 封账回单 / 积分审核 / 合同 / 员工权限。
// 数据全部复用现有接口，不加新后端。入口：员工首页 ③店长管理 卡片（仅 accountRole==='admin' 可见）。
const api = require('../../utils/api');

Page({
  data: {
    backfillPending: 0,   // 当日补录待审批条数
    pendingCount: 0,      // 积分（存时间）待审核条数
    pendingTasks: 0,      // 服务工单待打卡条数
  },

  onShow() {
    this.loadPending();
  },

  onPullDownRefresh() {
    this.loadPending(() => wx.stopPullDownRefresh());
  },

  // 三个待办数字：口径与员工首页今日待办一致
  loadPending(cb) {
    if (!api.checkStaffLogin || !api.checkStaffLogin()) { if (cb) cb(); return; }
    const jobs = [];
    // 1) 服务工单待打卡（accepted 也算待打卡，与 staff-tasks 同口径）
    jobs.push(api.staffDispatchList('pending,accepted,rejected')
      .then((d) => this.setData({ pendingTasks: ((d && d.list) || []).length }))
      .catch(() => {}));
    // 2) 积分待审核
    jobs.push(api.staffGetTodayStats()
      .then((d) => this.setData({ pendingCount: (d && d.pendingCount) || 0 }))
      .catch(() => {}));
    // 3) 补录待审批（当日 backfills 里 status=pending）
    const day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    jobs.push(api.request({ url: '/api/daycare-batches/backfills', data: { service_date: day } })
      .then((r) => {
        const list = (r && r.list) || [];
        this.setData({ backfillPending: list.filter((x) => x.status === 'pending').length });
      })
      .catch(() => {}));
    Promise.all(jobs).then(() => { if (cb) cb(); });
  },

  // ===== 跳转 =====
  goBackfill() { wx.navigateTo({ url: '/pages/daycare-checkin/daycare-checkin?panel=backfill' }); },
  goDaycare() { wx.navigateTo({ url: '/pages/daycare-checkin/daycare-checkin' }); },
  goPointsAudit() { wx.navigateTo({ url: '/pages/staff-home/staff-home?panel=audit' }); },
  goStaffTasks() { wx.navigateTo({ url: '/pages/staff-tasks/staff-tasks' }); },
  goContracts() { wx.navigateTo({ url: '/pages/staff-contracts/staff-contracts' }); },
  goStaffPerm() { wx.navigateTo({ url: '/pages/staff-permissions/staff-permissions' }); },
  goCustomers() { wx.navigateTo({ url: '/pages/staff-customers/staff-customers' }); },
});
