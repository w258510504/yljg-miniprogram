// 日间照料 · 批次化作业（2026-11-26 重构）
// 设计：按批次操作，不逐个老人。三段作业：接送批次 → 批次签到(含三餐/活动) → 批次巡查
// 事实源：/api/daycare-batches/* → 联动回写 daycare_daily_records / daycare_patrol_records，导出国标表可带出
const api = require('../../utils/api');
const app = getApp();
// 2026-12-25 修复：员工登录后只存 staffToken、长者 token 为空；原本页所有 api.request 默认走长者 token
// → Authorization 空 → 后端 401 → 各 .catch(()=>{}) 静默吞掉 → 老人名册/批次/签到全空。
// 统一按 activeRole 选当前真实持有的令牌（与 ledger-db.js 同口径），员工端/店长端均正常。
function req(options) { return api.request(Object.assign({}, options, api.pickToken())); }

const MEALS = ['none', 'eaten', 'self', 'delivered'];
const MEAL_IDX = { none: 0, eaten: 1, self: 2, delivered: 3 };
const MEAL_LABEL = { none: '未用餐', eaten: '已用餐', self: '自带', delivered: '送餐' };
const ACTIVITIES = ['none', 'joined', 'rest', 'other'];
const ACT_IDX = { none: 0, joined: 1, rest: 2, other: 3 };
const ACT_LABEL = { none: '未参加', joined: '已参加', rest: '午休', other: '其他' };
const QUICK = [
  { code: 'civil_bp', name: '测血压', icon: '🩺' },
  { code: 'civil_bs', name: '测血糖', icon: '💉' },
  { code: 'civil_temp', name: '测体温', icon: '🌡️' },
  { code: 'civil_meal', name: '用餐', icon: '🍚' },
  { code: 'civil_moxibustion', name: '艾灸', icon: '🔥' },
  { code: 'civil_activity', name: '活动', icon: '🎨' },
  { code: 'civil_toilet', name: '如厕', icon: '🚻' },
  { code: 'civil_nap', name: '午休', icon: '😴' }
];
const STATUS_TEXT = { pending: '待服务', in_progress: '服务中', done: '已完成', exception: '有异常' };
const ABSENT_REASON_LABELS = ['未到现场', '已回家', '家人接走', '其他'];
const ABSENT_REASON_VALUES = ['not_on_site', 'gone_home', 'picked_by_family', 'other'];
const BATCH_TYPES_LABEL = { pickup: '接送', send: '送回', checkin: '签到', patrol: '巡查' };

function timeStr(v) {
  if (!v) return '';
  const s = String(v).replace('T', ' ').replace(/\..+$/, '');
  return s.length > 16 ? s.slice(0, 16) : s;
}
function reasonName(v) {
  const i = ABSENT_REASON_VALUES.indexOf(v);
  return i >= 0 ? ABSENT_REASON_LABELS[i] : (v || '');
}

Page({
  data: {
    serviceDate: '',
    // 一级视图：batch 批次作业 / detail 逐人明细 / standard 国标模板
    view: 'batch',
    // 批次作业子段：pickup 接送 / checkin 签到 / patrol 巡查
    seg: 'pickup',
    loading: true,

    // === 通用名册 ===
    roster: [],            // 当日日托记录（可选老人）
    rosterMap: {},         // id -> 老人
    // === 批次列表（后端回读） ===
    batches: [],           // 全部批次
    pickupBatches: [], checkinBatches: [], patrolBatches: [],

    // === 接送批次编辑 ===
    editingPickup: false,
    editBatch: { type: 'pickup', no: 1, label: '', time_from: '', time_to: '', planned_count: '', elderIds: [], remark: '' },
    editSelected: {},      // recordId -> true
    // 2026-12-21 人性化：上一天可沿用的批次提示（当天没有接送批次时出现）
    carryTip: null,        // { source_date, source_label, batch_count, elder_count, summary }
    carryLoading: false,

    // === 批次签到编辑 ===
    checkinBatchId: '',
    checkinMembers: [],    // [{record_id,elder_name,attended,breakfast,lunch,dinner,activity}]
    checkinTime: '',       // HH:MM
    checkinSaving: false,

    // === 批次巡查编辑 ===
    patrolSlot: 'morning',
    patrolSlots: [
      { code: 'morning', name: '上午巡查', time: '09:30' },
      { code: 'noon', name: '中午巡查', time: '12:30' },
      { code: 'afternoon', name: '下午巡查', time: '15:30' }
    ],
    patrolItemsTpl: [],    // 国标巡查项目模板
    patrolItemResults: {}, // code -> {result,remark}
    patrolMembers: [],     // [{record_id,elder_name,status,reason,note}]
    patrolReasonIdx: {},   // recordId -> index
    patrolSaving: false,
    absentReasonLabels: ABSENT_REASON_LABELS,
    absentReasonValues: ABSENT_REASON_VALUES,

    // === 逐人明细（保留原功能，作为补充） ===
    list: [], expanded: -1, genning: false,
    quickItems: QUICK, mealOptions: ['未用餐', '已用餐', '自带', '送餐'], mealIdx: MEAL_IDX,
    activityLabels: ['未参加', '已参加', '午休', '其他'], actIdx: ACT_IDX,
    statusText: STATUS_TEXT, checkedMap: {}, outMap: {},
    patrolEditor: null,

    // === 国标模板 ===
    templates: null,
    // === 五节点流程（DAYCARE_FLOW_V2） ===
    // 给默认全 0 对象：进度条常驻显示，不依赖名单加载完成
    flowStats: { total: 0, arrived: 0, left: 0, signed: 0, finalized: 0, patrolMorning: 0, patrolNoon: 0, patrolAfternoon: 0 },
    finalizeSaving: false,
    finalizeResult: null,   // 封账校验返回

    // === 体征录入（场景5：巡查测血压/体温/血糖 → 健康档案回写） ===
    vitalsEditor: null,     // {idx, record_id, elder_name, bp, temp, bs}

    // === 签单回单第⑤类（场景11） ===
    signoffPanel: false, signoffs: [], signoffLoading: false,

    // === 补录审批（场景10） ===
    backfillPanel: false, backfills: [], backfillLoading: false,
    backfillForm: { node: 'arrive', record_id: '', reason: '', proposed_value: '' },
    backfillNodes: [
      { code: 'arrive', name: '入站签到' }, { code: 'leave', name: '离站签退' },
      { code: 'patrol_morning', name: '上午巡查' }, { code: 'patrol_noon', name: '中午巡查' },
      { code: 'patrol_afternoon', name: '下午巡查' }, { code: 'sign', name: '双方签字' }
    ],
    backfillNodeIdx: 0
  },

  onLoad(options) {
    const d = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
    this.setData({ serviceDate: d, 'editBatch.label': '第一批' });
    this.loadAll();
    // 板块规划第一期：员工首页「补录申请/补录审批」直达补录面板（等名单加载完再开，保证老人下拉可选）
    if (options && options.panel === 'backfill') {
      setTimeout(() => this.openBackfills(), 800);
    }
  },
  onPullDownRefresh() { this.loadAll(() => wx.stopPullDownRefresh()); },

  // 一次性加载：模板 + 名册 + 批次 + 逐人列表
  loadAll(cb) {
    this.loadTemplates();
    this.loadRoster();
    this.loadBatches();
    this.loadList();
    if (cb) cb();
  },

  loadTemplates() {
    req({ url: '/api/daycare-batches/templates' })
      .then(t => {
        const items = (t && t.patrol_items) || [];
        const results = {};
        items.forEach(x => { results[x.code] = { result: 'normal', remark: '' }; });
        this.setData({ templates: t || null, patrolItemsTpl: items, patrolItemResults: results });
      })
      .catch(() => {});
  },

  loadRoster() {
    req({ url: '/api/daycare-batches/roster', data: { service_date: this.data.serviceDate } })
      .then(d => {
        const roster = (d && d.roster) || [];
        const map = {};
        roster.forEach(r => { map[r.id] = r; });
        this.setData({ roster, rosterMap: map });
      })
      .catch(() => {});
  },

  loadBatches() {
    req({ url: '/api/daycare-batches/list', data: { service_date: this.data.serviceDate } })
      .then(d => {
        const all = (d && d.batches) || [];
        const pickup = all.filter(b => b.batch_type === 'pickup');
        const checkin = all.filter(b => b.batch_type === 'checkin');
        const patrol = all.filter(b => b.batch_type === 'patrol');
        this.setData({ batches: all, pickupBatches: pickup, checkinBatches: checkin, patrolBatches: patrol });
        this.loadFlowStats(this.data.list);
        this.loadCarryTip(pickup);
      })
      .catch(() => {});
  },

  // 2026-12-21 人性化：当天还没建接送批次时，查上一有批次的日期能不能一键沿用
  loadCarryTip(pickup) {
    if (pickup && pickup.length) {
      if (this.data.carryTip) this.setData({ carryTip: null });
      return;
    }
    req({ url: '/api/daycare-batches/carry-preview', data: { service_date: this.data.serviceDate } })
      .then(d => {
        if (d && d.batch_count) {
          const sd = String(d.source_date || '');
          const label = sd && sd.length >= 10 ? (Number(sd.slice(5, 7)) + '月' + Number(sd.slice(8, 10)) + '日') : '';
          this.setData({ carryTip: {
            source_date: sd, source_label: label || '上一天',
            batch_count: d.batch_count, elder_count: d.elder_count || 0, summary: d.summary || ''
          } });
        } else {
          this.setData({ carryTip: null });
        }
      }).catch(() => {});
  },

  loadList(cb) {
    req({ url: '/api/daycare/list', data: { service_date: this.data.serviceDate } })
      .then(d => {
        const list = (d && d.list) || [];
        if (!list.length && !this.data._autoTried) {
          this.data._autoTried = true;
          this.genRoster(true);
          return;
        }
        const checkedMap = {}, outMap = {};
        list.forEach(r => {
          checkedMap[r.id] = {};
          (r.checked_items || []).forEach(c => { checkedMap[r.id][c] = true; });
          outMap[r.id] = [];
        });
        this.setData({ list, checkedMap, outMap, loading: false, genning: false });
        this.loadFlowStats(list);
        if (cb) cb();
      })
      .catch(e => { this.setData({ loading: false, genning: false }); wx.showToast({ title: (e && e.message) || '加载失败', icon: 'none' }); });
  },

  // === 五节点进度统计（读当日名单，不额外请求后端） ===
  loadFlowStats(list) {
    const src = list || this.data.list || [];
    const total = src.length;
    let arrived = 0, left = 0, signed = 0, finalized = 0;
    src.forEach(r => {
      if (r.arrive_at) arrived++;
      if (r.leave_at || r.send_home_at) left++;
      if (r.staff_sign_url && r.elder_sign_url) signed++;
      if (r.completed_at) finalized++;
    });
    // 三段巡查：从批次列表读已提交的巡查批次（batch_label 含时段名）
    const pb = this.data.patrolBatches || [];
    const hasSlot = code => {
      const name = { morning: '上午巡查', noon: '中午巡查', afternoon: '下午巡查' }[code];
      return pb.some(b => (b.batch_label || '').indexOf(name) >= 0 && b.status === 'submitted');
    };
    this.setData({ flowStats: {
      total, arrived, left, signed, finalized,
      patrolMorning: hasSlot('morning') ? 1 : 0,
      patrolNoon: hasSlot('noon') ? 1 : 0,
      patrolAfternoon: hasSlot('afternoon') ? 1 : 0
    } });
  },

  // === 封账校验（四表前置一致性检查） ===
  finalizeCheck() {
    if (this.data.finalizeSaving) return;
    this.setData({ finalizeSaving: true });
    req({
      url: '/api/daycare-batches/finalize', method: 'POST',
      data: { service_date: this.data.serviceDate }
    }).then(d => {
      this.setData({ finalizeSaving: false, finalizeResult: d || {} });
      if (d && d.finalized) {
        wx.showToast({ title: '封账完成，四表可导出', icon: 'success' });
        this.loadList(); this.loadBatches();
      } else {
        wx.showToast({ title: '校验未通过，见问题清单', icon: 'none' });
      }
    }).catch(e => {
      this.setData({ finalizeSaving: false });
      wx.showToast({ title: (e && e.message) || '封账失败', icon: 'none' });
    });
  },
  closeFinalize() { this.setData({ finalizeResult: null }); },

  // 封账未通过：关掉结果弹窗直接进补录面板，员工不必再回去找入口
  goFinalizeBackfill() {
    this.setData({ finalizeResult: null });
    this.openBackfills();
  },

  // === 常驻操作条：跳到国标模板视图 ===
  goStandardView() { this.setData({ view: 'standard' }); },

  // === 体征录入（场景5）：巡查时把血压/体温/血糖带进巡查提交，后端回写健康档案 ===
  openVitals(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const m = this.data.patrolMembers[idx];
    if (!m) return;
    const v = m.vitals || {};
    this.setData({ vitalsEditor: {
      idx, record_id: m.record_id, elder_name: m.elder_name,
      bp: v.bp || '', temp: v.temp || '', bs: v.bs || ''
    } });
  },
  closeVitals() { this.setData({ vitalsEditor: null }); },
  onVitalInput(e) {
    const f = e.currentTarget.dataset.field;
    this.setData({ ['vitalsEditor.' + f]: e.detail.value });
  },
  saveVitals() {
    const v = this.data.vitalsEditor;
    if (!v) return;
    const clean = s => String(s || '').trim().slice(0, 20);
    const vitals = { bp: clean(v.bp), temp: clean(v.temp), bs: clean(v.bs) };
    const key = 'patrolMembers[' + v.idx + '].vitals';
    this.setData({ [key]: vitals, vitalsEditor: null });
    wx.showToast({ title: '体征已暂存，提交巡查时入档', icon: 'none' });
  },

  // === 签单回单第⑤类（场景11） ===
  openSignoffs() { this.setData({ signoffPanel: true }); this.loadSignoffs(); },
  closeSignoffs() { this.setData({ signoffPanel: false }); },
  loadSignoffs() {
    this.setData({ signoffLoading: true });
    req({ url: '/api/daycare-batches/signoffs', data: { service_date: this.data.serviceDate } })
      .then(d => this.setData({ signoffs: (d && d.list) || [], signoffLoading: false }))
      .catch(() => this.setData({ signoffs: [], signoffLoading: false }));
  },

  // === 补录审批（场景10） ===
  openBackfills() {
    const labels = (this.data.list || []).map(r => r.elder_name + '（#' + r.id + '）');
    this.setData({ backfillPanel: true, backfillRecordLabels: labels });
    this.loadBackfills();
  },
  closeBackfills() { this.setData({ backfillPanel: false }); },
  loadBackfills() {
    this.setData({ backfillLoading: true });
    req({ url: '/api/daycare-batches/backfills', data: { service_date: this.data.serviceDate } })
      .then(d => this.setData({ backfills: (d && d.list) || [], backfillLoading: false }))
      .catch(() => this.setData({ backfills: [], backfillLoading: false }));
  },
  onBackfillNode(e) {
    const i = Number(e.detail.value);
    this.setData({ backfillNodeIdx: i, 'backfillForm.node': this.data.backfillNodes[i].code });
  },
  onBackfillRecord(e) {
    const i = Number(e.detail.value);
    const r = (this.data.list || [])[i];
    if (!r) return;
    this.setData({ 'backfillForm.record_id': r.id });
  },
  onBackfillReason(e) { this.setData({ 'backfillForm.reason': e.detail.value }); },
  onBackfillValue(e) { this.setData({ 'backfillForm.proposed_value': e.detail.value }); },
  submitBackfill() {
    const f = this.data.backfillForm;
    if (!f.record_id) { wx.showToast({ title: '请选择老人', icon: 'none' }); return; }
    if (!String(f.reason || '').trim()) { wx.showToast({ title: '请填写补录原因', icon: 'none' }); return; }
    req({ url: '/api/daycare-batches/backfill/apply', method: 'POST', data: {
      service_date: this.data.serviceDate, record_id: f.record_id,
      node: f.node, reason: f.reason, proposed_value: f.proposed_value || ''
    } }).then(() => {
      wx.showToast({ title: '已提交，待店长审批', icon: 'success' });
      this.setData({ 'backfillForm.reason': '', 'backfillForm.proposed_value': '' });
      this.loadBackfills();
    }).catch(e => wx.showToast({ title: (e && e.message) || '提交失败', icon: 'none' }));
  },
  approveBackfill(e) {
    const { id, decision } = e.currentTarget.dataset;
    req({ url: '/api/daycare-batches/backfill/approve', method: 'POST', data: { id, decision } })
      .then(() => { wx.showToast({ title: decision === 'approved' ? '已批准' : '已驳回', icon: 'success' }); this.loadBackfills(); this.loadList(); })
      .catch(e => wx.showToast({ title: (e && e.message) || '审批失败', icon: 'none' }));
  },

  genRoster(silent) {
    if (this.data.genning) return;
    this.setData({ genning: true });
    req({ url: '/api/daycare/roster-from-dispatch', method: 'POST', data: { service_date: this.data.serviceDate } })
      .then(d => {
        const created = (d && d.created) || 0, updated = (d && d.updated) || 0;
        if (!silent) wx.showToast({ title: created + updated ? '名册已生成' : '名册已是最新', icon: created + updated ? 'success' : 'none' });
        this.setData({ loading: true });
        this.loadList(); this.loadRoster(); this.loadBatches();
      })
      .catch(e => { this.setData({ loading: false, genning: false }); if (!silent) wx.showToast({ title: (e && e.message) || '生成失败', icon: 'none' }); });
  },

  // === 一级视图切换 ===
  switchView(e) { this.setData({ view: e.currentTarget.dataset.view }); },
  switchSeg(e) { this.setData({ seg: e.currentTarget.dataset.seg }); },

  // ==================== 接送批次 ====================
  newPickup() {
    // 2026-12-21 人性化：当天还没批次、上一天有批次 → 先问要不要沿用，省去重新录时段和名单
    if (!this.data.pickupBatches.length && this.data.carryTip) {
      const tip = this.data.carryTip;
      wx.showModal({
        title: '沿用上一天的批次？',
        content: (tip.source_label || '上一天') + '有 ' + tip.batch_count + ' 个接送批次、共 ' + tip.elder_count + ' 人' +
          (tip.summary ? '（' + tip.summary + '）' : '') + '。沿用后名单直接带过来，不用重新录。',
        confirmText: '一键沿用',
        cancelText: '手动新建',
        success: r => { if (r.confirm) this.carryOver(); else this.openPickupEditor(); }
      });
      return;
    }
    this.openPickupEditor();
  },
  openPickupEditor() {
    const no = this.data.pickupBatches.length + 1;
    this.setData({
      editingPickup: true,
      editBatch: { type: 'pickup', no: no, label: '第' + no + '批', time_from: '', time_to: '', planned_count: '', elderIds: [], remark: '' },
      editSelected: {}
    });
  },
  // 一键沿用上一天（或最近一次）的接送批次；后端自动把老人名单映射到当天记录，缺记录的自动补建
  carryOver() {
    if (this.data.carryLoading) return;
    this.setData({ carryLoading: true });
    wx.showLoading({ title: '沿用中', mask: true });
    req({
      url: '/api/daycare-batches/carry-over', method: 'POST',
      data: { service_date: this.data.serviceDate, source_date: (this.data.carryTip || {}).source_date || '' }
    }).then(d => {
      wx.hideLoading();
      this.setData({ carryLoading: false, carryTip: null });
      wx.showToast({ title: '已沿用 ' + ((d && d.created_batches) || 0) + ' 个批次', icon: 'success' });
      this.loadRoster(); this.loadBatches(); this.loadList();
    }).catch(e => {
      wx.hideLoading();
      this.setData({ carryLoading: false });
      wx.showToast({ title: (e && e.message) || '沿用失败', icon: 'none' });
    });
  },
  editPickup(e) {
    const id = e.currentTarget.dataset.id;
    const b = this.data.pickupBatches.find(x => x.id === id);
    if (!b) return;
    const sel = {};
    (b.elder_ids || []).forEach(rid => { sel[rid] = true; });
    this.setData({
      editingPickup: true,
      editBatch: { type: b.batch_type, no: b.batch_no, label: b.batch_label || '', time_from: b.time_from || '', time_to: b.time_to || '', planned_count: String(b.planned_count || ''), elderIds: (b.elder_ids || []).slice(), remark: b.remark || '' },
      editSelected: sel
    });
  },
  cancelPickup() { this.setData({ editingPickup: false }); },
  onEditField(e) {
    const f = e.currentTarget.dataset.field;
    this.setData({ ['editBatch.' + f]: e.detail.value });
  },
  toggleRoster(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ ['editSelected.' + id]: !this.data.editSelected[id] });
  },
  selectAllRoster() {
    const map = {};
    const allOn = this.data.roster.length > 0 && this.data.roster.every(r => this.data.editSelected[r.id]);
    if (!allOn) this.data.roster.forEach(r => { map[r.id] = true; });
    this.setData({ editSelected: map });
    wx.showToast({ title: allOn ? '已取消全选' : '已全选 ' + this.data.roster.length + ' 人', icon: 'none' });
  },
  savePickup() {
    const b = this.data.editBatch;
    if (!b.time_from || !b.time_to) { wx.showToast({ title: '请填时间段', icon: 'none' }); return; }
    if (b.time_from >= b.time_to) { wx.showToast({ title: '开始须早于结束', icon: 'none' }); return; }
    const elderIds = this.data.roster.filter(r => this.data.editSelected[r.id]).map(r => r.id);
    if (!elderIds.length) { wx.showToast({ title: '请勾选老人名单', icon: 'none' }); return; }
    wx.showLoading({ title: '保存中', mask: true });
    req({
      url: '/api/daycare-batches/save', method: 'POST',
      data: {
        service_date: this.data.serviceDate, batch_type: 'pickup',
        batch_no: Number(b.no) || 1, batch_label: b.label,
        time_from: b.time_from, time_to: b.time_to,
        planned_count: Number(b.planned_count) || elderIds.length,
        elder_ids: elderIds, remark: b.remark
      }
    }).then(() => {
      wx.hideLoading();
      this.setData({ editingPickup: false });
      wx.showToast({ title: '批次已保存', icon: 'success' });
      this.loadBatches();
    }).catch(e => { wx.hideLoading(); wx.showToast({ title: (e && e.message) || '保存失败', icon: 'none' }); });
  },
  removeBatch(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '删除批次', content: '确认删除这个未提交批次？',
      success: r => {
        if (!r.confirm) return;
        req({ url: '/api/daycare-batches/delete', method: 'POST', data: { batch_id: id } })
          .then(() => { wx.showToast({ title: '已删除' }); this.loadBatches(); })
          .catch(e => wx.showToast({ title: (e && e.message) || '删除失败', icon: 'none' }));
      }
    });
  },

  // ==================== 批次签到 ====================
  openCheckin(e) {
    const id = e.currentTarget.dataset.id;
    const b = this.data.batches.find(x => x.id === id);
    if (!b) return;
    const members = []
      .concat(b.members || [])
      .concat((b.elder_ids || []).filter(rid => !(b.members || []).some(m => m.record_id === rid)).map(rid => ({ record_id: rid, elder_name: (this.data.rosterMap[rid] || {}).elder_name || ('记录#' + rid), attended: 0 })));
    members.forEach(m => {
      m.attended = !!m.attended;
      m.breakfast = m.breakfast || 'none';
      m.lunch = m.lunch || 'none';
      m.dinner = m.dinner || 'none';
      m.activity = m.activity || 'none';
    });
    const now = new Date(Date.now() + 8 * 3600e3);
    const hh = String(now.getUTCHours()).padStart(2, '0') + ':' + String(now.getUTCMinutes()).padStart(2, '0');
    this.setData({ checkinBatchId: id, checkinMembers: members, checkinTime: hh });
  },
  closeCheckin() { this.setData({ checkinBatchId: '', checkinMembers: [] }); },
  toggleCheckinMember(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    this.setData({ ['checkinMembers[' + idx + '].attended']: !this.data.checkinMembers[idx].attended });
  },
  checkinAll(e) {
    const on = e.currentTarget.dataset.on === '1';
    const patch = {};
    this.data.checkinMembers.forEach((m, i) => { patch['checkinMembers[' + i + '].attended'] = on; });
    this.setData(patch);
  },
  onCheckinField(e) {
    const { idx, field } = e.currentTarget.dataset;
    this.setData({ ['checkinMembers[' + idx + '].' + field]: e.detail.value });
  },
  onCheckinTime(e) { this.setData({ checkinTime: e.detail.value }); },
  submitCheckin() {
    if (this.data.checkinSaving) return;
    if (!this.data.checkinMembers.length) { wx.showToast({ title: '没有签到成员', icon: 'none' }); return; }
    this.setData({ checkinSaving: true });
    req({
      url: '/api/daycare-batches/checkin', method: 'POST',
      data: {
        batch_id: this.data.checkinBatchId, service_date: this.data.serviceDate,
        checkin_time: this.data.checkinTime,
        members: this.data.checkinMembers.map(m => ({
          record_id: m.record_id, attended: m.attended ? 1 : 0,
          breakfast: m.breakfast, lunch: m.lunch, dinner: m.dinner, activity: m.activity
        }))
      }
    }).then(d => {
      this.setData({ checkinSaving: false, checkinBatchId: '', checkinMembers: [] });
      wx.showToast({ title: '签到 ' + ((d && d.attended) || 0) + ' 人已提交', icon: 'success' });
      this.loadBatches(); this.loadList();
    }).catch(e => { this.setData({ checkinSaving: false }); wx.showToast({ title: (e && e.message) || '提交失败', icon: 'none' }); });
  },

  // ==================== 批次巡查 ====================
  switchSlot(e) {
    const slot = e.currentTarget.dataset.slot;
    this.setData({ patrolSlot: slot });
    // 继承该时段已有巡查批次的结果
    const b = this.data.patrolBatches.find(x => (x.batch_label || '').indexOf(this.slotName(slot)) >= 0 || x.batch_no === (this.data.patrolSlots.findIndex(s => s.code === slot) + 1));
    if (b && b.members && b.members.length) {
      const results = Object.assign({}, this.data.patrolItemResults);
      (b.patrol_items || []).forEach(x => { results[x.code] = { result: x.result, remark: x.remark || '' }; });
      const members = b.members.map(m => ({
        record_id: m.record_id, elder_name: (this.data.rosterMap[m.record_id] || {}).elder_name || m.elder_name,
        status: m.patrol_status || 'normal', reason: m.absent_reason || '', note: m.patrol_note || ''
      }));
      const idxs = {};
      members.forEach(m => { idxs[m.record_id] = Math.max(0, ABSENT_REASON_VALUES.indexOf(m.reason)); });
      this.setData({ patrolMembers: members, patrolReasonIdx: idxs, patrolItemResults: results });
    } else {
      this.buildPatrolMembersFromRoster();
    }
  },
  slotName(slot) {
    const s = this.data.patrolSlots.find(x => x.code === slot);
    return s ? s.name : '巡查';
  },
  buildPatrolMembersFromRoster() {
    const members = this.data.roster.map(r => ({
      record_id: r.id, elder_name: r.elder_name,
      status: 'normal', reason: '', note: ''
    }));
    this.setData({ patrolMembers: members, patrolReasonIdx: {} });
  },
  // 一键：全部到场正常 / 全部清空
  patrolAll(e) {
    const status = e.currentTarget.dataset.status || 'normal';
    const patch = {};
    this.data.patrolMembers.forEach((m, i) => {
      patch['patrolMembers[' + i + '].status'] = status;
      if (status === 'normal') { patch['patrolMembers[' + i + '].reason'] = ''; patch['patrolMembers[' + i + '].note'] = ''; }
    });
    this.setData(patch);
  },
  setPatrolStatus(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const status = e.currentTarget.dataset.status;
    const patch = { ['patrolMembers[' + idx + '].status']: status };
    if (status === 'normal') {
      patch['patrolMembers[' + idx + '].reason'] = '';
      patch['patrolMembers[' + idx + '].note'] = '';
    }
    this.setData(patch);
    if (status === 'abnormal' || status === 'absent') this.openPatrolEditor(e);
  },
  onPatrolReason(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    const value = Number(e.detail.value) || 0;
    const patch = { ['patrolReasonIdx.' + e.currentTarget.dataset.id]: value };
    // 同步进成员，保证弹窗编辑器与列表选择器两条路径提交时原因一致
    if (!isNaN(idx) && this.data.patrolMembers[idx]) {
      patch['patrolMembers[' + idx + '].reason'] = ABSENT_REASON_VALUES[value] || '';
    }
    this.setData(patch);
  },
  onPatrolItem(e) {
    const { code, field } = e.currentTarget.dataset;
    this.setData({ ['patrolItemResults.' + code + '.' + field]: e.detail.value });
  },
  onPatrolItemResult(e) {
    const code = e.currentTarget.dataset.code;
    // 2026-11-27 终审修复：tap 事件没有 e.detail.value，值在 data-v 上
    this.setData({ ['patrolItemResults.' + code + '.result']: e.currentTarget.dataset.v });
  },
  openPatrolEditor(e) {
    const idx = Number(e.currentTarget.dataset.idx !== undefined ? e.currentTarget.dataset.idx : e.currentTarget.dataset.i);
    const m = this.data.patrolMembers[idx];
    if (!m) return;
    this.setData({
      patrolEditor: {
        idx: idx, elderName: m.elder_name, status: m.status,
        reasonIndex: Math.max(0, ABSENT_REASON_VALUES.indexOf(m.reason)), note: m.note || ''
      }
    });
  },
  onReasonChange(e) { if (this.data.patrolEditor) this.setData({ 'patrolEditor.reasonIndex': Number(e.detail.value) || 0 }); },
  onEditorNote(e) { if (this.data.patrolEditor) this.setData({ 'patrolEditor.note': e.detail.value }); },
  closePatrolEditor() { this.setData({ patrolEditor: null }); },
  confirmPatrolEditor() {
    const ed = this.data.patrolEditor;
    if (!ed) return;
    const note = String(ed.note || '').trim();
    if (!note) { wx.showToast({ title: ed.status === 'abnormal' ? '请填写异常说明' : '请填写未到场说明', icon: 'none' }); return; }
    let reason = '';
    if (ed.status === 'absent') {
      reason = ABSENT_REASON_VALUES[Number(ed.reasonIndex) || 0];
      if (!reason) { wx.showToast({ title: '请选择未到场原因', icon: 'none' }); return; }
    }
    const patch = {
      ['patrolMembers[' + ed.idx + '].note']: note,
      ['patrolMembers[' + ed.idx + '].reason']: reason,
      patrolEditor: null
    };
    // 未到场原因同时写索引表：submitPatrol 兼容原来的索引读取，避免弹窗里选的原因提交后丢失
    if (ed.status === 'absent') {
      const m = this.data.patrolMembers[ed.idx];
      if (m && m.record_id) patch['patrolReasonIdx.' + m.record_id] = Number(ed.reasonIndex) || 0;
    }
    this.setData(patch);
  },
  submitPatrol() {
    if (this.data.patrolSaving) return;
    if (!this.data.patrolMembers.length) { wx.showToast({ title: '没有巡查人员', icon: 'none' }); return; }
    this.setData({ patrolSaving: true });
    const items = Object.keys(this.data.patrolItemResults).map(code => {
      const v = this.data.patrolItemResults[code];
      const tpl = this.data.patrolItemsTpl.find(x => x.code === code) || {};
      return { code, name: tpl.name || code, result: v.result || 'normal', remark: v.remark || '' };
    });
    req({
      url: '/api/daycare-batches/patrol', method: 'POST',
      data: {
        service_date: this.data.serviceDate, slot: this.data.patrolSlot,
        batch_no: this.data.patrolSlots.findIndex(s => s.code === this.data.patrolSlot) + 1,
        patrol_items: items,
        members: this.data.patrolMembers.map(m => {
          // 优先取成员上已同步的原因（列表选择器/弹窗编辑器都会写），索引表作兼容兜底
          const reason = m.status === 'absent'
            ? (m.reason || ABSENT_REASON_VALUES[Number(this.data.patrolReasonIdx[m.record_id]) || 0] || ABSENT_REASON_VALUES[0])
            : '';
          // 体征（血压/体温/血糖）随巡查一起提交，后端幂等回写健康档案
          return { record_id: m.record_id, status: m.status, reason, note: m.note || '', vitals: m.vitals || null };
        })
      }
    }).then(d => {
      this.setData({ patrolSaving: false });
      wx.showToast({ title: '巡查已提交：正常' + ((d && d.normal) || 0) + '/异常' + ((d && d.abnormal) || 0), icon: 'success' });
      this.loadBatches(); this.loadList();
    }).catch(e => { this.setData({ patrolSaving: false }); wx.showToast({ title: (e && e.message) || '提交失败', icon: 'none' }); });
  },

  // ==================== 逐人明细（保留原功能） ====================
  toggleExpand(e) { const idx = Number(e.currentTarget.dataset.idx); this.setData({ expanded: this.data.expanded === idx ? -1 : idx }); },
  noop() {},
  post(path, data, successMsg) {
    return req({ url: '/api/daycare/' + path, method: 'POST', data })
      .then(d => { wx.showToast({ title: successMsg || '已保存', icon: 'success' }); this.loadList(); return d; })
      .catch(e => { wx.showToast({ title: (e && e.message) || '操作失败', icon: 'none' }); throw e; });
  },
  arrive(e) { this.post('arrive-leave', { id: e.currentTarget.dataset.id, kind: 'arrive' }, '已到店').catch(() => {}); },
  leave(e) { this.post('arrive-leave', { id: e.currentTarget.dataset.id, kind: 'leave' }, '已离店').catch(() => {}); },
  quickCheck(e) {
    const { id, code, name } = e.currentTarget.dataset;
    const key = 'checkedMap.' + id + '.' + code;
    if (this.data.checkedMap[id] && this.data.checkedMap[id][code]) return;
    const needValue = ['civil_bp', 'civil_bs', 'civil_temp'].includes(code);
    const doIt = (value, abnormal, photo) => {
      const items = [{ item_code: code, item_name: name, item_value: value || '', item_abnormal: abnormal ? 1 : 0, item_photo: photo || '' }];
      this.post('checkin', { id, items }, '已打卡').then(() => { this.setData({ [key]: true }); }).catch(() => {});
    };
    if (!needValue) { doIt('done', false, ''); return; }
    const labels = { civil_bp: '血压(如 120/80)', civil_bs: '血糖值', civil_temp: '体温(如 36.5)' };
    wx.showModal({
      title: name, content: '请输入测量值', editable: true, placeholderText: labels[code],
      success: r => {
        if (!r.confirm) return;
        doIt(r.content || '', false, '');
      }
    });
  },
  onMeal(e) {
    const { id, meal } = e.currentTarget.dataset;
    const patch = { id }; patch[meal] = MEALS[Number(e.detail.value)] || 'none';
    this.post('update', patch, '已保存').catch(() => {});
  },
  onNote(e) {
    const { id, field } = e.currentTarget.dataset;
    if (!e.detail.value) return;
    const patch = { id }; patch[field] = e.detail.value;
    this.post('update', patch, '已保存').catch(() => {});
  },
  tempOut(e) {
    const { id, kind } = e.currentTarget.dataset;
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sourceType: ['camera', 'album'], sizeType: ['compressed'],
      success: r => {
        const file = r.tempFiles && r.tempFiles[0] && r.tempFiles[0].tempFilePath;
        if (!file) { wx.showToast({ title: '必须拍照', icon: 'none' }); return; }
        wx.showLoading({ title: '压缩上传中' });
        // 2026-11-27：先 hideLoading 再 toast（loading 会把 toast 顶掉，错误提示一闪而过），并强制走压缩
        api.uploadFile({ url: '/api/upload/image', filePath: file, name: 'file', forceImage: true, staffToken: true })
          .then(up => { wx.hideLoading(); return this.post('temp-out', { id, kind, photo: (up && (up.url || up.fileUrl)) || '', reason: kind === 'out' ? '临时外出' : '' }, kind === 'out' ? '已记外出' : '已记返回'); })
          .catch(err => { wx.hideLoading(); wx.showToast({ title: (err && (err.message || err.errMsg)) || '失败', icon: 'none', duration: 2500 }); });
      }
    });
  },
  sendHome(e) {
    const id = e.currentTarget.dataset.id;
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sourceType: ['camera', 'album'], sizeType: ['compressed'],
      success: r => {
        const file = r.tempFiles && r.tempFiles[0] && r.tempFiles[0].tempFilePath;
        if (!file) { wx.showToast({ title: '必须拍照', icon: 'none' }); return; }
        wx.showLoading({ title: '压缩上传中' });
        // 2026-11-27：同 tempOut——强制压缩 + 先关 loading 再弹错误提示
        api.uploadFile({ url: '/api/upload/image', filePath: file, name: 'file', forceImage: true, staffToken: true })
          .then(up => { wx.hideLoading(); return this.post('send-home', { id, photo: (up && (up.url || up.fileUrl)) || '', guardian_confirm: 0 }, '已送回家'); })
          .catch(err => { wx.hideLoading(); wx.showToast({ title: (err && (err.message || err.errMsg)) || '失败', icon: 'none', duration: 2500 }); });
      }
    });
  }
});
