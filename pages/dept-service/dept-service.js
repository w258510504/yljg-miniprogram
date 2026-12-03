// 服务对象详情 · 五步服务闭环（P0-A）
// 到岗打卡 / 巡查检查 / 服务记录 / 异常备注 / 状态更新
// 五步均写入 service_checkins（事实源），用 service_type 阶段标记 + department_id 归属，统一导出可查。
const api = require('../../utils/api');

const STEPS = [
  { key: 'arrive', label: '到岗打卡', type: '到岗打卡', icon: '📍', hint: '到达长者处，记录到岗时间' },
  { key: 'patrol', label: '巡查检查', type: '巡查检查', icon: '🔍', hint: '巡查居家/在园环境，记录发现问题' },
  { key: 'record', label: '服务记录', type: '服务记录', icon: '📝', hint: '记录本次服务内容与完成情况' },
  { key: 'abnormal', label: '异常备注', type: '异常上报', icon: '⚠️', hint: '发现异常情况，如实上报（必填问题描述）' },
  { key: 'status', label: '状态更新', type: '状态更新', icon: '✅', hint: '更新本次服务状态与离岗时间' },
];

function nowStr() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

Page({
  data: {
    elderId: null,
    elderName: '',
    departmentId: null,
    steps: STEPS,
    currentStep: 'arrive',
    currentHint: STEPS[0].hint,
    currentIcon: STEPS[0].icon,
    staffName: '',
    problem: '',
    content: '',
    pickupAt: '',
    dropoffAt: '',
    checkAt: '',
    submitting: false,
    records: [],
    loadingRecords: false,
  },

  onLoad(query) {
    this.setData({
      elderId: query.elderId ? Number(query.elderId) : null,
      elderName: decodeURIComponent(query.elderName || ''),
      departmentId: query.departmentId ? Number(query.departmentId) : null,
      checkAt: nowStr(),
    });
    const staff = api.getStaffInfo && api.getStaffInfo();
    const sn = staff && (staff.name || staff.username || staff.realName);
    if (sn) this.setData({ staffName: sn });
    if (!api.checkStaffLogin || !api.checkStaffLogin()) {
      wx.showToast({ title: '请先以员工身份登录', icon: 'none' });
      setTimeout(() => wx.navigateTo({ url: '/pages/staff-login/staff-login?from=dept-service' }), 800);
    }
    this.loadRecords();
  },

  onPullDownRefresh() {
    this.loadRecords().then(() => wx.stopPullDownRefresh());
  },

  switchStep(e) {
    const key = e.currentTarget.dataset.key;
    const step = STEPS.find(s => s.key === key);
    this.setData({ currentStep: key, currentHint: step ? step.hint : '', currentIcon: step ? step.icon : '' });
  },

  onField(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  // 提交当前步骤打卡
  submit() {
    const d = this.data;
    if (!d.staffName) {
      wx.showToast({ title: '未获取到员工姓名，请重新登录', icon: 'none' });
      return;
    }
    const step = STEPS.find(s => s.key === d.currentStep);
    if (step.key === 'abnormal' && !d.problem.trim()) {
      wx.showToast({ title: '异常备注必须填写问题描述', icon: 'none' });
      return;
    }
    if ((step.key === 'record' || step.key === 'status') && !d.content.trim()) {
      wx.showToast({ title: '请填写服务内容', icon: 'none' });
      return;
    }
    if (d.submitting) return;
    this.setData({ submitting: true });
    const body = {
      person_name: d.staffName,
      elder_user_id: d.elderId,
      elder_name: d.elderName,
      department_id: d.departmentId,
      service_type: step.type,
      check_at: d.checkAt || nowStr(),
      pickup_at: d.pickupAt || null,
      dropoff_at: d.dropoffAt || null,
      problem: (step.key === 'abnormal' || step.key === 'patrol') ? d.problem.trim() : '',
      remark: d.content.trim(),
      channel: 'miniapp_dept_work',
    };
    api.request({ url: '/api/service-checkin/wb/manual-checkin', method: 'POST', data: body, staffToken: true })
      .then(() => {
        this.setData({ submitting: false, problem: '', content: '', checkAt: nowStr() });
        wx.showToast({ title: step.label + '已记录', icon: 'success' });
        const idx = STEPS.findIndex(s => s.key === d.currentStep);
        if (idx >= 0 && idx < STEPS.length - 1) {
          const nx = STEPS[idx + 1];
          this.setData({ currentStep: nx.key, currentHint: nx.hint, currentIcon: nx.icon });
        }
        this.loadRecords();
      })
      .catch((e) => {
        this.setData({ submitting: false });
        wx.showToast({ title: (e && e.message) || '记录失败', icon: 'none' });
      });
  },

  // 加载该长者近期打卡记录
  loadRecords() {
    if (!this.data.elderName) return Promise.resolve();
    this.setData({ loadingRecords: true });
    return api.request({
      url: '/api/service-checkin/wb/search', method: 'GET',
      data: { person: this.data.elderName, page: 1, page_size: 20 }, staffToken: true,
    }).then((d) => {
      const list = ((d && d.list) || []).map(r => Object.assign({}, r, {
        timeText: r.check_in_at ? String(r.check_in_at).replace('T', ' ').slice(0, 16) : '',
      }));
      this.setData({ records: list, loadingRecords: false });
    }).catch(() => this.setData({ loadingRecords: false }));
  },
});
