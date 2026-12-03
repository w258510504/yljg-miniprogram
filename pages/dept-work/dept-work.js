// 部门工作台（P0-A）：员工登录后选部门 → 看本部门客户 → 逐户发起服务
// 数据源：/api/departments/my + /api/departments/customers（均 staffToken 隔离）
const api = require('../../utils/api');

Page({
  data: {
    departments: [],        // 可见部门
    currentDeptId: null,
    currentDeptName: '',
    customers: [],
    departmentCount: 0,
    keyword: '',
    loading: true,
    isAdmin: false,
  },

  onLoad() {
    if (!api.checkStaffLogin || !api.checkStaffLogin()) {
      wx.showToast({ title: '请先以员工身份登录', icon: 'none' });
      setTimeout(() => wx.navigateTo({ url: '/pages/staff-login/staff-login?from=dept-work' }), 800);
      return;
    }
  },

  onShow() {
    if (!api.checkStaffLogin || !api.checkStaffLogin()) return;
    this.loadDepartments();
  },

  onPullDownRefresh() {
    this.loadDepartments().then(() => wx.stopPullDownRefresh());
  },

  // 加载可见部门；优先沿用已选部门（若仍可见）
  loadDepartments() {
    this.setData({ loading: true });
    return api.deptMy().then((d) => {
      const depts = (d && d.departments) || [];
      const prev = this.data.currentDeptId;
      const pick = depts.some(x => x.id === prev) ? prev : (d && d.default_department_id) || (depts[0] && depts[0].id) || null;
      const cur = depts.find(x => x.id === pick);
      this.setData({
        departments: depts,
        currentDeptId: pick,
        currentDeptName: cur ? cur.name : '',
        isAdmin: !!(d && d.is_admin),
      });
      if (pick) return this.loadCustomers(pick);
      this.setData({ customers: [], departmentCount: 0, loading: false });
    }).catch((e) => {
      this.setData({ loading: false });
      wx.showToast({ title: (e && e.message) || '部门加载失败', icon: 'none' });
    });
  },

  // 切换部门（切换器）
  switchDept(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id || id === this.data.currentDeptId) return;
    const cur = this.data.departments.find(x => x.id === id);
    this.setData({ currentDeptId: id, currentDeptName: cur ? cur.name : '', keyword: '' });
    this.loadCustomers(id);
  },

  // 加载部门客户列表
  loadCustomers(deptId) {
    const kw = this.data.keyword;
    this.setData({ loading: true });
    return api.deptCustomers(deptId, kw).then((d) => {
      const list = ((d && d.customers) || []).map(x => Object.assign({}, x, {
        avatarText: (x.name || '长').slice(0, 1),
        phoneText: x.phone ? String(x.phone).replace(/(\d{3})\d{4}(\d{4})/, '$1****$2') : '未登记',
      }));
      this.setData({
        customers: list,
        department_count: d && d.department_count,
        departmentCount: (d && d.department_count) || 0,
        totalCount: (d && d.total) || list.length,
        loading: false,
      });
    }).catch((e) => {
      this.setData({ loading: false });
      wx.showToast({ title: (e && e.message) || '客户加载失败', icon: 'none' });
    });
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value });
  },
  doSearch() {
    if (this.data.currentDeptId) this.loadCustomers(this.data.currentDeptId);
  },
  clearSearch() {
    this.setData({ keyword: '' });
    if (this.data.currentDeptId) this.loadCustomers(this.data.currentDeptId);
  },

  // 进服务对象详情 → 五步打卡
  goService(e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name;
    const deptId = this.data.currentDeptId;
    wx.navigateTo({
      url: '/pages/dept-service/dept-service?elderId=' + id + '&elderName=' + encodeURIComponent(name || '') + '&departmentId=' + deptId,
    });
  },
});
