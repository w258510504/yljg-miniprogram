// 长护险 · C 端（长者 / 家属）：我的长护险
// 数据走 /api/lcp-ops/my/elder、/my/evaluations、/my/complaints、/my/records、/records/:id/confirm|refuse（普通用户 token）
// 老人本人看自己的档案；家属（child）自动看绑定长辈的档案
// 2026-12-18 新增：服务记录单确认签字（老人/家属手写签名）/ 拒签
const api = require('../../utils/api');

const LEVEL_TEXT = { '0无': '能力完好', '1轻度': '轻度失能', '2中度': '中度失能', '3重度': '重度失能', '4极重度': '极重度失能' };
const APPLICANT_STATUS = { pending: '评估中', active: '在享待遇', suspended: '暂停', terminated: '已终止' };
const PLAN_STATUS = { draft: '草稿', active: '执行中', expired: '已到期' };
const CARE_MODE = { home: '居家', community: '社区', institution: '机构' };
const TASK_STATUS = { in_progress: '服务中', done: '已完成', abnormal: '异常', cancelled: '已取消' };

function fmtDate(s) {
  if (!s) return '';
  const t = String(s);
  return t.length >= 10 ? t.slice(0, 10) : t;
}
function fmtTime(s) {
  if (!s) return '';
  const t = String(s).replace('T', ' ');
  return t.length >= 16 ? t.slice(5, 16) : t;
}

Page({
  data: {
    loading: true,
    loggedIn: false,
    elderName: '',
    raterRole: 'elder',
    applicant: null,
    plans: [],
    tasks: [],
    // 评价弹层
    showEval: false,
    evalTask: null,
    evalScore: 5,
    evalContent: '',
    evalStars: [1, 2, 3, 4, 5],
    submitting: false,
    // 投诉弹层
    showComplaint: false,
    compTypes: ['服务态度', '服务质量', '收费', '其他'],
    compType: '服务质量',
    compContent: '',
    // 服务记录单确认签字弹层
    showRecord: false,
    rec: null,
    recItems: [],
    signerRole: 'elder',
    signerName: '',
    signerRelation: '',
    relations: ['子女', '配偶', '其他'],
    refuseMode: false,      // false 确认签字 / true 填写异议（拒签）
    refuseReason: '',
    recSubmitting: false,
    mySignVisible: false,   // 手写签名板（全屏横屏 · 同电子合同签名板）
    mySigned: false,
  },

  onShow() {
    const token = wx.getStorageSync('token') || wx.getStorageSync('careToken') || wx.getStorageSync('guardian_token');
    if (!token) {
      this.setData({ loading: false, loggedIn: false });
      return;
    }
    this.setData({ loggedIn: true });
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh()).catch(() => wx.stopPullDownRefresh());
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login' });
  },

  load() {
    this.setData({ loading: true });
    return api.lcpMyElder()
      .then((r) => {
        r = r || {};
        const applicant = r.applicant || null;
        const plans = (r.plans || []).map((p) => Object.assign({}, p, {
          modeText: CARE_MODE[p.care_mode] || p.care_mode || '',
          statusText: PLAN_STATUS[p.status] || p.status || '',
          itemNames: (p.items || []).map((i) => i.name || i.code).filter(Boolean),
          rangeText: (p.start_date ? fmtDate(p.start_date) : '') + (p.end_date ? ' 至 ' + fmtDate(p.end_date) : ''),
        }));
        const tasks = (r.tasks || []).map((t) => Object.assign({}, t, {
          statusText: TASK_STATUS[t.status] || t.status || '',
          dateText: fmtDate(t.service_date) || fmtTime(t.log_start_time),
          durationText: t.duration_min ? t.duration_min + ' 分钟' : '',
          evaluated: !!t.eval_id,
          starText: t.eval_score ? '★★★★★'.slice(0, t.eval_score) + '☆☆☆☆☆'.slice(0, 5 - t.eval_score) : '',
          // 服务记录单确认状态
          recordId: t.record_id || 0,
          recordStatus: t.record_status || '',
          recordSignerName: t.record_signer_name || '',
          needRecordSign: t.record_status === 'pending_confirm',
          recordConfirmed: t.record_status === 'confirmed',
          recordRefused: t.record_status === 'refused',
          noRecordYet: t.status === 'done' && !t.record_status,
        }));
        const a = applicant ? Object.assign({}, applicant, {
          levelText: LEVEL_TEXT[applicant.care_level] || applicant.care_level || '未评估',
          benefitText: CARE_MODE[applicant.benefit_type] || applicant.benefit_type || '',
          statusText: APPLICANT_STATUS[applicant.status] || applicant.status || '',
          effectText: (applicant.effect_from ? fmtDate(applicant.effect_from) : '') + (applicant.effect_to ? ' 至 ' + fmtDate(applicant.effect_to) : ''),
        }) : null;
        this.setData({
          loading: false,
          elderName: r.elderName || '',
          raterRole: r.raterRole || 'elder',
          applicant: a,
          plans: plans,
          tasks: tasks,
        });
      })
      .catch((err) => {
        this.setData({ loading: false });
        if (err && err.code === 401) {
          this.setData({ loggedIn: false });
        } else {
          wx.showToast({ title: (err && err.message) || '加载失败，请下拉重试', icon: 'none' });
        }
      });
  },

  // ---------- 评价 ----------
  openEval(e) {
    const id = Number(e.currentTarget.dataset.id);
    const t = (this.data.tasks || []).find((x) => Number(x.id) === id);
    if (!t) return;
    this.setData({
      showEval: true,
      evalTask: t,
      evalScore: t.eval_score || 5,
      evalContent: t.eval_content || '',
    });
  },
  closeEval() {
    if (this.data.submitting) return;
    this.setData({ showEval: false });
  },
  tapStar(e) {
    this.setData({ evalScore: Number(e.currentTarget.dataset.v) || 5 });
  },
  onEvalInput(e) {
    this.setData({ evalContent: e.detail.value || '' });
  },
  submitEval() {
    const t = this.data.evalTask;
    if (!t || this.data.submitting) return;
    this.setData({ submitting: true });
    api.lcpMyEvaluate({ task_id: t.id, score: this.data.evalScore, content: this.data.evalContent })
      .then(() => {
        this.setData({ submitting: false, showEval: false });
        wx.showToast({ title: '评价已提交，谢谢反馈', icon: 'none' });
        this.load();
      })
      .catch((err) => {
        this.setData({ submitting: false });
        wx.showToast({ title: (err && err.message) || '提交失败，请重试', icon: 'none' });
      });
  },

  // ---------- 投诉 ----------
  openComplaint() {
    this.setData({ showComplaint: true, compType: '服务质量', compContent: '' });
  },
  closeComplaint() {
    if (this.data.submitting) return;
    this.setData({ showComplaint: false });
  },
  pickCompType(e) {
    this.setData({ compType: e.currentTarget.dataset.v });
  },
  onCompInput(e) {
    this.setData({ compContent: e.detail.value || '' });
  },
  submitComplaint() {
    const content = (this.data.compContent || '').trim();
    if (!content) {
      wx.showToast({ title: '请填写投诉内容', icon: 'none' });
      return;
    }
    if (this.data.submitting) return;
    this.setData({ submitting: true });
    api.lcpMyComplaint({ type: this.data.compType, content })
      .then(() => {
        this.setData({ submitting: false, showComplaint: false });
        wx.showToast({ title: '投诉已提交，门店会尽快联系您', icon: 'none' });
      })
      .catch((err) => {
        this.setData({ submitting: false });
        wx.showToast({ title: (err && err.message) || '提交失败，请重试', icon: 'none' });
      });
  },

  // ---------- 服务记录单：确认签字 / 拒签 ----------
  openRecord(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    wx.showLoading({ title: '加载记录单…', mask: true });
    api.lcpMyRecordDetail(id)
      .then((d) => {
        wx.hideLoading();
        d = d || {};
        const rec = d.record || null;
        if (!rec) {
          wx.showToast({ title: '服务记录单不存在', icon: 'none' });
          return;
        }
        if (rec.status !== 'pending_confirm') {
          wx.showToast({ title: rec.status === 'confirmed' ? '该记录单已签字确认' : '该记录单已拒签，门店会联系您', icon: 'none' });
          this.load();
          return;
        }
        const role = d.raterRole === 'family' ? 'family' : 'elder';
        // service_date 可能是 MySQL DATE 序列化的 ISO 串，只留日期部分展示
        const recShow = Object.assign({}, rec, {
          service_date: rec.service_date ? String(rec.service_date).slice(0, 10) : '',
        });
        this.setData({
          showRecord: true,
          rec: recShow,
          recItems: rec.items || [],
          signerRole: role,
          signerName: role === 'family' ? '' : (d.elderName || ''),
          signerRelation: role === 'family' ? '' : '本人',
          refuseMode: false,
          refuseReason: '',
          recSubmitting: false,
          mySigned: false,
          mySignVisible: false,
        });
        this._mySig = null;
        const sp = this.selectComponent('#mySign');
        if (sp && sp.reset) sp.reset();
      })
      .catch((err) => {
        wx.hideLoading();
        wx.showToast({ title: (err && err.message) || '加载记录单失败', icon: 'none' });
      });
  },

  closeRecord() {
    if (this.data.recSubmitting) return;
    this.setData({ showRecord: false, mySignVisible: false });
  },

  onSignerName(e) {
    this.setData({ signerName: e.detail.value || '' });
  },
  pickRelation(e) {
    this.setData({ signerRelation: e.currentTarget.dataset.v || '' });
  },
  onRefuseReason(e) {
    this.setData({ refuseReason: e.detail.value || '' });
  },
  // ===== 手写签名板（全屏横屏 · 同电子合同已真机验证的签名板）=====
  openMySign() {
    this.setData({ mySignVisible: true });
  },
  onMySignConfirm(e) {
    const d = (e && e.detail) || null;
    if (!d || !d.signature) return;
    this._mySig = d; // { signature, stroke_data, device, ink_points }
    this.setData({ mySignVisible: false, mySigned: true });
  },
  onMySignCancel() {
    this.setData({ mySignVisible: false, mySigned: !!(this._mySig && this._mySig.signature) });
  },
  switchRefuse() {
    this.setData({ refuseMode: true });
  },
  cancelRefuse() {
    this.setData({ refuseMode: false });
  },

  _signerBase() {
    const isFamily = this.data.signerRole === 'family';
    const name = (this.data.signerName || '').trim();
    if (!name) {
      wx.showToast({ title: '请填写签字人姓名', icon: 'none' });
      return null;
    }
    if (isFamily && !this.data.signerRelation) {
      wx.showToast({ title: '请选择与老人的关系', icon: 'none' });
      return null;
    }
    return {
      signer_name: name,
      signer_relation: isFamily ? this.data.signerRelation : '本人',
    };
  },

  // 确认无误：手写签名后提交
  submitConfirm() {
    if (this.data.recSubmitting) return;
    const rec = this.data.rec || {};
    if (!rec.id) return;
    const base = this._signerBase();
    if (!base) return;
    const sig = this._mySig;
    if (!sig || !sig.signature) {
      wx.showToast({ title: '请点「手写签名」，由本人手写签名', icon: 'none' });
      return;
    }
    this.setData({ recSubmitting: true });
    api.lcpMyRecordConfirm(rec.id, Object.assign({
      signature: sig.signature,
      stroke_data: sig.stroke_data || '',
      sign_device: sig.device || '',
    }, base))
      .then(() => {
        const sp = this.selectComponent('#mySign');
        if (sp && sp.reset) sp.reset();
        this._mySig = null;
        this.setData({ recSubmitting: false, showRecord: false, mySigned: false, mySignVisible: false });
        wx.showModal({ title: '已签字确认', content: '感谢您的确认，本次服务记录已归档。', showCancel: false });
        this.load();
      })
      .catch((err) => {
        this.setData({ recSubmitting: false });
        wx.showToast({ title: (err && err.message) || '提交失败，请重试', icon: 'none' });
      });
  },

  // 有异议：填写原因提交（按拒签记录，门店跟进处理）
  submitRefuse() {
    if (this.data.recSubmitting) return;
    const rec = this.data.rec || {};
    if (!rec.id) return;
    const base = this._signerBase();
    if (!base) return;
    const reason = (this.data.refuseReason || '').trim();
    if (!reason) {
      wx.showToast({ title: '请写明对哪些服务有异议', icon: 'none' });
      return;
    }
    this.setData({ recSubmitting: true });
    api.lcpMyRecordRefuse(rec.id, Object.assign({ reason: reason }, base))
      .then(() => {
        this.setData({ recSubmitting: false, showRecord: false });
        wx.showModal({ title: '已提交异议', content: '门店会尽快联系您核实处理。', showCancel: false });
        this.load();
      })
      .catch((err) => {
        this.setData({ recSubmitting: false });
        wx.showToast({ title: (err && err.message) || '提交失败，请重试', icon: 'none' });
      });
  },

  noop() {},
});
