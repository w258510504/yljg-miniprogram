// 打卡管理 · 随时给任意人员打卡 / 接送老人记接和送 / 巡查问题上报 / 记录多维查询
// 2026-11-25：员工端入口，接口与店长后台共用（/wb/roster、/wb/manual-checkin、/wb/search）
const api = require('../../utils/api');

const pad = (n) => (n < 10 ? '0' + n : '' + n);
function nowParts() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return {
    date: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()),
    time: pad(d.getHours()) + ':' + pad(d.getMinutes()),
  };
}
const TYPES = ['居家上门', '日间照料', '日间照料巡查', '接送老人', '助餐送餐', '托养照护', '康复护理', '其他'];

Page({
  data: {
    tab: 'form',
    types: TYPES,
    typeIndex: 0,
    roster: [],
    personNames: [],
    personIndex: -1,
    personName: '',
    personOther: '',
    elderName: '',
    remark: '',
    problem: '',
    checkDate: '',
    checkTime: '',
    pickupDate: '',
    pickupTime: '',
    dropoffDate: '',
    dropoffTime: '',
    qPerson: '',
    qTypeIndex: 0,
    qFrom: '',
    qTo: '',
    records: [],
    recordTotal: 0,
    loading: false,
    submitting: false,
  },

  onLoad() {
    const n = nowParts();
    this.setData({ checkDate: n.date, checkTime: n.time });
  },

  onShow() {
    if (!api.checkStaffLogin || !api.checkStaffLogin()) {
      wx.showToast({ title: '请先以员工身份登录', icon: 'none' });
      setTimeout(() => wx.navigateTo({ url: '/pages/staff-login/staff-login?from=checkin-extra' }), 800);
      return;
    }
    this.loadRoster();
  },

  onPullDownRefresh() {
    (this.data.tab === 'form' ? this.loadRoster() : this.search()).then(() => wx.stopPullDownRefresh());
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.tab) return;
    this.setData({ tab });
    if (tab === 'list') this.search();
    else this.loadRoster();
  },

  // 统一走员工 token；后端按 token 里的 storeId 做门店隔离
  req(url, method, data) {
    return api.request({ url, method: method || 'GET', data: data || {}, staffToken: true });
  },

  loadRoster() {
    return this.req('/api/service-checkin/wb/roster')
      .then((d) => {
        const roster = (d && d.list) || [];
        this.setData({
          roster,
          personNames: roster.map((x) => x.name + (x.post ? ' · ' + x.post : '') + '（已打卡' + (x.checkins || 0) + '次）'),
        });
      })
      .catch((e) => wx.showToast({ title: (e && e.message) || '名册加载失败', icon: 'none' }));
  },

  onPerson(e) {
    const i = Number(e.detail.value);
    const row = this.data.roster[i];
    this.setData({ personIndex: i, personName: row ? row.name : '' });
  },
  onInput(e) { const k = e.currentTarget.dataset.k; this.setData({ [k]: e.detail.value }); },
  onType(e) { this.setData({ typeIndex: Number(e.detail.value) }); },
  onQType(e) { this.setData({ qTypeIndex: Number(e.detail.value) }); },
  onPick(e) { const k = e.currentTarget.dataset.k; this.setData({ [k]: e.detail.value }); },
  join(date, time) { return date && time ? date + ' ' + time : ''; },

  submit() {
    if (this.data.submitting) return;
    const name = String(this.data.personOther || '').trim() || String(this.data.personName || '').trim();
    if (!name) { wx.showToast({ title: '请选择或输入打卡人员', icon: 'none' }); return; }
    const b = {
      person_name: name,
      elder_name: String(this.data.elderName || '').trim(),
      service_type: this.data.types[this.data.typeIndex],
      check_at: this.join(this.data.checkDate, this.data.checkTime),
      pickup_at: this.join(this.data.pickupDate, this.data.pickupTime),
      dropoff_at: this.join(this.data.dropoffDate, this.data.dropoffTime),
      problem: String(this.data.problem || '').trim(),
      remark: String(this.data.remark || '').trim(),
      channel: 'miniprogram',
    };
    this.setData({ submitting: true });
    this.req('/api/service-checkin/wb/manual-checkin', 'POST', b)
      .then(() => {
        this.setData({ submitting: false, personOther: '', elderName: '', problem: '', remark: '',
          pickupDate: '', pickupTime: '', dropoffDate: '', dropoffTime: '' });
        wx.showToast({ title: '打卡已记录', icon: 'success' });
        this.loadRoster();
      })
      .catch((e) => {
        this.setData({ submitting: false });
        wx.showModal({ title: '没存上', content: (e && e.message) || '请检查网络后重试', showCancel: false });
      });
  },

  search() {
    this.setData({ loading: true });
    const q = [];
    if (this.data.qPerson) q.push('person=' + encodeURIComponent(this.data.qPerson));
    q.push('service_type=' + encodeURIComponent(this.data.types[this.data.qTypeIndex] || ''));
    if (this.data.qFrom) q.push('date_from=' + this.data.qFrom);
    if (this.data.qTo) q.push('date_to=' + this.data.qTo);
    q.push('page_size=100');
    return this.req('/api/service-checkin/wb/search?' + q.join('&'))
      .then((d) => {
        const list = (d && d.list) || [];
        const records = list.map((r) => {
          let x = {};
          try { x = (r.raw_json && typeof r.raw_json === 'object') ? r.raw_json : JSON.parse(r.raw_json || '{}'); } catch (e) { x = {}; }
          const t = (s) => s ? String(s).slice(11, 16) : '—';
          return Object.assign({}, r, {
            timeText: r.check_in_at ? String(r.check_in_at).replace('T', ' ').slice(5, 16) : '—',
            pickupText: t(x.pickup_at),
            dropoffText: t(x.dropoff_at),
            noteText: x.problem ? ('问题：' + x.problem) : (x.remark || ''),
          });
        });
        this.setData({ records, recordTotal: (d && d.total) || 0, loading: false });
      })
      .catch((e) => {
        this.setData({ loading: false });
        wx.showToast({ title: (e && e.message) || '查询失败', icon: 'none' });
      });
  },
});
