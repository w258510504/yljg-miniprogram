// 长护险 · C 端（长者 / 家属）：我的长护险
// 数据走 /api/lcp-ops/my/elder、/my/evaluations、/my/complaints、/my/records、/records/:id/confirm|refuse（普通用户 token）
// 老人本人看自己的档案；家属（child）自动看绑定长辈的档案
// 2026-12-18 新增：服务记录单确认签字（老人/家属手写签名）/ 拒签
// 2026-12-27 #10 新增：老人/家属本人人脸确认 / 拒签（生物识别单独授权 → 前置摄像头人脸照 → 存证）
const api = require('../../utils/api');
const photoCompress = require('../../utils/photo-compress');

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
// ISO 串用 new Date 解析（自动转本地时区）；非 ISO 走 replace 兜底
function fmtTime(s) {
  if (!s) return '';
  const raw = String(s);
  let d = /T/.test(raw) ? new Date(raw) : null;
  if (!d || isNaN(d.getTime())) d = new Date(raw.replace(/-/g, '/'));
  if (isNaN(d.getTime())) return raw.replace('T', ' ').slice(5, 16);
  const p = (n) => (n < 10 ? '0' + n : '' + n);
  return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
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
    // #10 老人侧人脸确认
    faceConsentOk: true,    // 是否已签《生物识别单独同意书》（生物识别类型）
    showFaceConsent: false, // 人脸确认授权弹层
    consentItem: null,      // { type,title,body,version,content_hash }
    consentChecked: false,
    consentSubmitting: false,
    faceCapturing: false,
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
          confirmMethod: t.record_confirm_method || '',
          needRecordSign: t.record_status === 'pending_confirm',
          recordWaitText: t.record_status === 'pending_confirm'
            ? ('待您确认' + (t.record_pending_hours != null ? '（已 ' + t.record_pending_hours + ' 小时）' : '')
              + (Number(t.record_remind_count) > 0 ? ' · 门店已催办 ' + t.record_remind_count + ' 次' : '')
              + (t.record_overdue ? ' · 请尽快核对确认' : '')
              + (Number(t.record_revision_count) > 0 ? ' · 记录单已修改 ' + t.record_revision_count + ' 次，请重新核对' : ''))
            : '',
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
        // 2027-01-01：老人端只展示与本人核对相关的提示（跨日打卡），
        // 模拟定位/离线补传/定位偏离/人脸/照片EXIF 等内部风控标记只给门店与护理员看，避免吓到老人
        const recShow = Object.assign({}, rec, {
          service_date: rec.service_date ? String(rec.service_date).slice(0, 10) : '',
          remind_at_text: rec.last_remind_at ? fmtTime(rec.last_remind_at) : '',
          riskTips: (rec.risks || []).filter((r) => r.key === 'cross_day'),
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
          showFaceConsent: false,
          consentChecked: false,
          consentSubmitting: false,
          faceCapturing: false,
        });
        this._mySig = null;
        this.loadFaceConsent();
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

  // ========== #10 人脸确认（老人/家属本人在自己手机上） ==========
  /** 查询本人生物识别单独授权状态（用于判断人脸确认前是否要签同意书） */
  loadFaceConsent() {
    const app = this.data.applicant || {};
    if (!app.id) { this.setData({ faceConsentOk: true }); return Promise.resolve(); }
    return api.lcpConsentStatusC('applicant', app.id)
      .then((st) => {
        const ok = !!(st && st.consents && st.consents.biometric && st.consents.biometric.active);
        this.setData({ faceConsentOk: ok });
      })
      .catch(() => { this.setData({ faceConsentOk: false }); });
  },

  /** 确保已签生物识别单独同意书；未签则弹授权书勾选签署（返回 Promise<boolean>） */
  ensureFaceConsent() {
    if (this.data.faceConsentOk) return Promise.resolve(true);
    return new Promise((resolve) => {
      this._consentResolve = resolve;
      wx.showLoading({ title: '加载授权书…', mask: true });
      api.lcpConsentTextsC()
        .then((d) => {
          wx.hideLoading();
          const items = (d && d.items) || [];
          const bio = items.find((x) => x.type === 'biometric') || items[0] || null;
          if (!bio) {
            wx.showToast({ title: '授权书加载失败，请稍后重试', icon: 'none' });
            this._consentResolve = null;
            resolve(false);
            return;
          }
          this.setData({ showFaceConsent: true, consentItem: bio, consentChecked: false });
        })
        .catch((err) => {
          wx.hideLoading();
          wx.showToast({ title: (err && err.message) || '授权书加载失败', icon: 'none' });
          this._consentResolve = null;
          resolve(false);
        });
    });
  },
  closeFaceConsent() {
    if (this.data.consentSubmitting) return;
    this.setData({ showFaceConsent: false, consentChecked: false });
    if (this._consentResolve) { const r = this._consentResolve; this._consentResolve = null; r(false); }
  },
  toggleConsentCheck() {
    this.setData({ consentChecked: !this.data.consentChecked });
  },
  submitFaceConsent() {
    if (this.data.consentSubmitting) return;
    const it = this.data.consentItem || {};
    const app = this.data.applicant || {};
    if (!this.data.consentChecked) { wx.showToast({ title: '请先勾选同意', icon: 'none' }); return; }
    if (!app.id) { wx.showToast({ title: '未识别参保人档案，请联系门店', icon: 'none' }); return; }
    let dev = '';
    try {
      const sys = wx.getSystemInfoSync();
      dev = ((sys.model || '') + ' ' + (sys.platform || '') + ' ' + (sys.system || '')).trim();
    } catch (e) { dev = ''; }
    this.setData({ consentSubmitting: true });
    api.lcpConsentAgreeC({
      subject_type: 'applicant',
      subject_id: app.id,
      store_id: app.store_id || undefined,
      consent_types: [it.type || 'biometric'],
      version: it.version || undefined,
      device: dev.slice(0, 120),
    })
      .then(() => {
        this.setData({ consentSubmitting: false, showFaceConsent: false, faceConsentOk: true, consentChecked: false });
        wx.showToast({ title: '已签署授权', icon: 'success' });
        if (this._consentResolve) { const r = this._consentResolve; this._consentResolve = null; r(true); }
      })
      .catch((err) => {
        this.setData({ consentSubmitting: false });
        wx.showToast({ title: (err && err.message) || '签署失败，请重试', icon: 'none' });
      });
  },

  /** 前置摄像头拍人脸照 → 压缩成 data URL */
  captureFace() {
    return new Promise((resolve, reject) => {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['camera'],
        sizeType: ['compressed'],
        camera: 'front',
        success: (res) => {
          photoCompress.pickOneAndCompress(res, { targetKB: 250 })
            .then(resolve)
            .catch(() => reject({ message: '人脸照读取失败，请重试' }));
        },
        fail: (err) => {
          const cancel = /cancel/i.test(String(err && err.errMsg));
          reject({ message: cancel ? '已取消人脸拍照' : '人脸拍照失败，请重试' });
        },
      });
    });
  },

  // 确认无误：人脸确认（免手写，本人/绑定家属账号 + 前置摄像头）
  submitFaceConfirm() {
    if (this.data.recSubmitting || this.data.faceCapturing) return;
    const rec = this.data.rec || {};
    if (!rec.id) return;
    const base = this._signerBase();
    if (!base) return;
    this.ensureFaceConsent().then((ok) => {
      if (!ok) return;
      this.setData({ faceCapturing: true, recSubmitting: true });
      wx.showLoading({ title: '请正对屏幕拍摄人脸…', mask: true });
      this.captureFace()
        .then((image) => {
          wx.showLoading({ title: '正在核验确认…', mask: true });
          return api.lcpMyRecordFaceConfirm(rec.id, Object.assign({
            action: 'confirm',
            image: image,
          }, base));
        })
        .then((d) => {
          wx.hideLoading();
          this.setData({ faceCapturing: false, recSubmitting: false, showRecord: false });
          const warns = (d && d.warnings) || [];
          wx.showModal({
            title: '已人脸确认',
            content: '本次服务记录已归档。' + (d && d.face_enrolled ? '本次已采集为您的确认基准照，下次将自动比对。' : '') + (warns.length ? '\n\n注意：\n' + warns.join('\n') : ''),
            showCancel: false,
          });
          this.load();
        })
        .catch((err) => {
          wx.hideLoading();
          this.setData({ faceCapturing: false, recSubmitting: false });
          const msg = (err && err.message) || '人脸确认失败，请重试';
          if (err && err.code === 400) {
            wx.showModal({ title: '人脸确认未完成', content: msg + '\n\n也可以改用下方「手写签名」确认。', showCancel: false });
          } else {
            wx.showToast({ title: msg, icon: 'none' });
          }
        });
    });
  },

  // 有异议：人脸确认 + 拒签原因
  submitFaceRefuse() {
    if (this.data.recSubmitting || this.data.faceCapturing) return;
    const rec = this.data.rec || {};
    if (!rec.id) return;
    const reason = (this.data.refuseReason || '').trim();
    if (!reason) { wx.showToast({ title: '请写明对哪些服务有异议', icon: 'none' }); return; }
    const base = this._signerBase();
    if (!base) return;
    this.ensureFaceConsent().then((ok) => {
      if (!ok) return;
      this.setData({ faceCapturing: true, recSubmitting: true });
      wx.showLoading({ title: '请正对屏幕拍摄人脸…', mask: true });
      this.captureFace()
        .then((image) => {
          wx.showLoading({ title: '正在提交异议…', mask: true });
          return api.lcpMyRecordFaceConfirm(rec.id, Object.assign({
            action: 'refuse',
            reason: reason,
            image: image,
          }, base));
        })
        .then(() => {
          wx.hideLoading();
          this.setData({ faceCapturing: false, recSubmitting: false, showRecord: false });
          wx.showModal({ title: '已提交异议', content: '已记录您的反馈，门店会尽快联系您核实处理。', showCancel: false });
          this.load();
        })
        .catch((err) => {
          wx.hideLoading();
          this.setData({ faceCapturing: false, recSubmitting: false });
          const msg = (err && err.message) || '提交失败，请重试';
          if (err && err.code === 400) {
            wx.showModal({ title: '提交未完成', content: msg, showCancel: false });
          } else {
            wx.showToast({ title: msg, icon: 'none' });
          }
        });
    });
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
