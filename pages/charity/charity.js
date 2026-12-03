// pages/charity/charity - 邻里互助·互助赚分（2026-11-29 服务费版）
// 口径：发布/接单服务费标准价 1 元（划线展示），总部全局开关控制实收；推广期免收不拉支付，支付链路保留；积分与现金分开；
// 发布者用自己积分兑换服务，接单人完成并核实后才发分；禁止留联系方式/引导线下交易。
const api = require('../../utils/api');
const pay = require('../../utils/payment');

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

Page({
  data: {
    loading: true,
    needLogin: false,

    helpList: [],
    helpMineList: [],
    publishHelp: false,
    hpType: '陪伴',
    hpTitle: '',
    hpDetail: '',
    hpElderName: '',
    hpCareLevel: '中度',
    hpNeedTime: '',
    hpPoints: 20,
    hpSubmitting: false,
    focusId: '',
    helpTypes: ['陪伴', '陪诊', '助餐', '保洁', '代办', '照护'],
    careLevels: ['中度', '重度'],

    config: null,
    freePromotion: true,
    chargeEnabled: false,
    publishListYuan: '1.00',
    claimListYuan: '1.00',
    publishFeeYuan: '0.00',
    claimFeeYuan: '0.00',
    agreementVersion: 'v3',
    agreementBtnText: '同意并确认',
    publishAgreementText: '',
    claimAgreementText: '',
    noticeText: '',
    realnameRequired: false,
    realnameVerified: true,
    realnameHint: '',

    showAgreement: false,
    agreementType: '',
    agreementText: '',
    agreeChecked: false,
    pendingAction: '',
    pendingPayload: null,

    showComments: false,
    comments: [],
    cmtId: null,
    cmtText: '',
  },

  onShow() {
    this.loadConfig();
    this.loadHelpAll();
  },

  async loadConfig() {
    try {
      const c = await api.helpConfig();
      if (!c) return;
      const free = c.freePromotion !== false;
      this.setData({
        config: c,
        freePromotion: free,
        chargeEnabled: !!c.chargeEnabled,
        publishListYuan: c.publishListYuan || '1.00',
        claimListYuan: c.claimListYuan || '1.00',
        publishFeeYuan: c.publishFeeYuan || '0.00',
        claimFeeYuan: c.claimFeeYuan || '0.00',
        agreementVersion: c.agreementVersion || 'v3',
        publishAgreementText: c.publishAgreementText || '',
        claimAgreementText: c.claimAgreementText || '',
        noticeText: c.noticeText || '',
        realnameRequired: c.realnameRequired !== false,
        realnameVerified: c.realnameVerified !== false,
        realnameHint: c.realnameHint || '请先绑定本人手机号，完成实名账号校验后再发布或接单',
      });
    } catch (e) { /* 配置失败时用默认展示 */ }
  },

  async loadHelpAll() {
    if (!api.checkLogin()) {
      this.setData({ loading: false, needLogin: true });
      return;
    }
    this.setData({ needLogin: false });
    try {
      const [open, mine] = await Promise.all([api.helpOrders({}), api.helpMine()]);
      this.setData({
        helpList: (open && open.list) || [],
        helpMineList: (mine && mine.list) || [],
        loading: false,
      });
    } catch (e) {
      this.setData({ loading: false });
    }
  },

  /** 实名账号：服务端也会强校验，这里只做提前提示 */
  checkRealname() {
    if (!this.data.realnameRequired || this.data.realnameVerified) return true;
    wx.showModal({
      title: '需要实名账号',
      content: this.data.realnameHint || '请先绑定本人手机号，完成实名账号校验后再发布或接单',
      confirmText: '去绑定',
      cancelText: '稍后再说',
      success: (r) => { if (r.confirm) this.goLogin(); },
    });
    return false;
  },

  openPublish() {
    if (!api.checkLogin()) {
      wx.showToast({ title: '请先登录', icon: 'none' });
      return;
    }
    if (!this.checkRealname()) return;
    this.setData({
      publishHelp: true, focusId: '', hpTitle: '', hpDetail: '', hpElderName: '', hpNeedTime: '',
      hpPoints: 20, hpType: '陪伴', hpCareLevel: '中度',
    });
  },
  closePublish() { this.setData({ publishHelp: false, focusId: '' }); },
  noop() {},
  onFldFocus(e) { this.setData({ focusId: e.currentTarget.id || '' }); },
  onHpType(e) { this.setData({ hpType: this.data.helpTypes[e.currentTarget.dataset.i] }); },
  onHpCare(e) { this.setData({ hpCareLevel: this.data.careLevels[e.currentTarget.dataset.i] }); },
  onHpTitle(e) { this.setData({ hpTitle: e.detail.value }); },
  onHpDetail(e) { this.setData({ hpDetail: e.detail.value }); },
  onHpElder(e) { this.setData({ hpElderName: e.detail.value }); },
  onHpTime(e) { this.setData({ hpNeedTime: e.detail.value }); },
  onHpPoints(e) {
    const v = String(e.detail.value || '').replace(/[^\d]/g, '').slice(0, 5);
    this.setData({ hpPoints: v });
  },

  /** 提交前先弹声明，不直接支付 */
  submitHelp() {
    const d = this.data;
    if (d.hpSubmitting) return;
    if (!d.hpTitle.trim()) { wx.showToast({ title: '写清楚要帮什么', icon: 'none' }); return; }
    const pts = Number(d.hpPoints);
    if (!pts || pts <= 0) { wx.showToast({ title: '积分数不对', icon: 'none' }); return; }
    this.setData({
      showAgreement: true, agreementType: 'publish', agreeChecked: false,
      agreementText: d.publishAgreementText || '请先阅读并同意发布声明',
      agreementBtnText: d.freePromotion ? '同意并免费发布' : '同意并支付' + d.publishFeeYuan + '元服务费',
      pendingAction: 'publish',
      pendingPayload: {
        helpType: d.hpType, title: d.hpTitle.trim(), detail: d.hpDetail.trim(),
        elderName: d.hpElderName.trim(), careLevel: d.hpCareLevel, needTime: d.hpNeedTime.trim(),
        points: pts,
      },
    });
  },

  claimHelpTap(e) {
    if (!api.checkLogin()) {
      wx.showToast({ title: '请先登录', icon: 'none' });
      return;
    }
    if (!this.checkRealname()) return;
    const id = e.currentTarget.dataset.id;
    this.setData({
      showAgreement: true, agreementType: 'claim', agreeChecked: false,
      agreementText: this.data.claimAgreementText || '请先阅读并同意接单声明',
      agreementBtnText: this.data.freePromotion ? '同意并免费接单' : '同意并支付' + this.data.claimFeeYuan + '元服务费',
      pendingAction: 'claim', pendingPayload: { id: id },
    });
  },

  closeAgreement() { this.setData({ showAgreement: false, agreeChecked: false }); },
  toggleAgree() { this.setData({ agreeChecked: !this.data.agreeChecked }); },

  async confirmAgreement() {
    if (!this.data.agreeChecked) {
      wx.showToast({ title: '请先勾选同意声明', icon: 'none' });
      return;
    }
    const t = this.data.pendingAction;
    const p = this.data.pendingPayload;
    this.setData({ showAgreement: false, agreeChecked: false });
    if (t === 'publish') await this.doPublishPay(p);
    else if (t === 'claim') await this.doClaimPay(p);
  },

  async doPayAndWait(prepayResult, body) {
    // 推广期免收：后端已直接激活任务/接单，不拉起微信支付（支付链路保留，开关一开即恢复）
    if (prepayResult && prepayResult.free === true) return prepayResult;
    const r = await pay.wxPay({
      amount: Number(prepayResult.feeCents || 100) / 100,
      order_no: prepayResult.orderNo,
      source: 'neighbor_help',
      body: body,
    });
    // 微信前端 success 不代表业务回调已落库，轮询确认
    let result = null;
    for (let i = 0; i < 8; i++) {
      try {
        result = await api.helpPayResult(prepayResult.orderNo);
        if (result && result.paid) return result;
      } catch (e) { /* 继续轮询 */ }
      await sleep(800);
    }
    if (result && result.payStatus === 4) {
      throw { message: '支付已收，但业务处理异常，请联系总部处理' };
    }
    throw { message: '支付结果确认中，请稍后在「我的互助」查看' };
  },

  async doPublishPay(p) {
    if (!p) return;
    if (this.data.hpSubmitting) return;
    this.setData({ hpSubmitting: true });
    let prepay = null;
    try {
      const reqId = 'nh' + Date.now() + Math.floor(Math.random() * 1000);
      prepay = await api.helpPrepay(Object.assign({}, p, {
        reqId: reqId, agreed: true, agreementVersion: this.data.agreementVersion,
      }));
      await this.doPayAndWait(prepay, '银龄时光增辉-邻里互助发布服务费');
      wx.showToast({ title: prepay && prepay.free ? '已免费发布，等邻居接单' : '已发布，等邻居接单', icon: 'none' });
      this.setData({ publishHelp: false, hpSubmitting: false });
      await this.loadHelpAll();
    } catch (e) {
      if (prepay && prepay.orderNo) {
        try { await api.helpPayCancel(prepay.orderNo); } catch (_) {}
      }
      this.setData({ hpSubmitting: false });
      wx.showToast({ title: (e && e.message) || '发布失败', icon: 'none' });
    }
  },

  async doClaimPay(p) {
    if (!p) return;
    let prepay = null;
    try {
      prepay = await api.helpClaimPrepay({
        id: p.id, agreed: true, agreementVersion: this.data.agreementVersion,
      });
      await this.doPayAndWait(prepay, '银龄时光增辉-邻里互助接单服务费');
      wx.showToast({ title: prepay && prepay.free ? '已免费接单，做完后点完成' : '接单成功，做完后点完成', icon: 'none' });
      await this.loadHelpAll();
    } catch (e) {
      if (prepay && prepay.orderNo) {
        try { await api.helpPayCancel(prepay.orderNo); } catch (_) {}
      }
      wx.showToast({ title: (e && e.message) || '接单失败', icon: 'none' });
    }
  },

  /** 投诉举报：违法违规内容进入总部风控日志 */
  reportTap(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '举报违规需求',
      editable: true,
      placeholderText: '请简要填写举报原因',
      success: async (r) => {
        if (!r.confirm) return;
        const reason = String(r.content || '').trim() || '违规信息';
        try {
          await api.helpReport({ id: id, reason: reason });
          wx.showToast({ title: '举报已提交', icon: 'none' });
        } catch (err) {
          wx.showToast({ title: (err && err.message) || '举报失败', icon: 'none' });
        }
      },
    });
  },

  finishHelpTap(e) {
    this.confirmTip(e.currentTarget.dataset.id, '确认完成', '门店核实后积分到账', 'doFinish');
  },
  async doFinish(id) {
    try {
      const r = await api.helpFinish(id);
      wx.showToast({ title: (r && r.message) || '已提交', icon: 'none' });
      await this.loadHelpAll();
    } catch (err) { wx.showToast({ title: (err && err.message) || '提交失败', icon: 'none' }); }
  },

  confirmTip(id, title, content, action) {
    wx.showModal({
      title, content,
      success: (r) => { if (r.confirm) this[action](id); },
    });
  },

  /** 留言：服务端会拦手机号/座机号/微信/引导线下交易 */
  async openComments(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ showComments: true, cmtId: id, cmtText: '', comments: [] });
    try {
      const r = await api.helpComments(id);
      this.setData({ comments: (r && r.list) || [] });
    } catch (err) { wx.showToast({ title: '留言加载失败', icon: 'none' }); }
  },
  closeComments() { this.setData({ showComments: false, cmtId: null }); },
  onCmtInput(e) { this.setData({ cmtText: e.detail.value }); },
  async submitComment() {
    const text = this.data.cmtText.trim();
    if (!text) { wx.showToast({ title: '写点留言再发', icon: 'none' }); return; }
    try {
      await api.helpComment({ id: this.data.cmtId, content: text });
      const r = await api.helpComments(this.data.cmtId);
      this.setData({ cmtText: '', comments: (r && r.list) || [] });
      wx.showToast({ title: '留言已提交', icon: 'none' });
    } catch (e) { wx.showToast({ title: (e && e.message) || '留言失败', icon: 'none' }); }
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login?from=charity&bindPhone=1' });
  },

  onShareAppMessage() {
    return {
      title: '银龄时光增辉·邻里互助',
      path: '/pages/charity/charity',
      imageUrl: '/images/icons/xiaonuan_round.png',
    };
  },
});
