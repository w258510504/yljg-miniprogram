// pages/contracts/contracts.js - 家属端电子合同列表（待签署 / 已签署）
const api = require('../../utils/api');
const claimUtil = require('../../utils/contract-claim');

const TYPE_MAP = {
  pension_service: '养老服务协议',
  nursing: '老人护理服务合同',
  daycare: '日间照料日托合同',
  home_service: '上门服务包合同',
  custom: '其他/自主上传合同',
};
const STATUS_MAP = { pending: '待签署', signed: '已签署', draft: '草稿', canceled: '已作废', expired: '已过期' };

function decorate(list) {
  // 2026-11-15：后端任何一项返回非数组时一律当空列表，避免渲染层「undefined is not iterable」
  return (Array.isArray(list) ? list : []).map((it) => ({
    ...it,
    typeName: TYPE_MAP[it.template_type] || it.template_type,
    statusName: STATUS_MAP[it.status] || it.status,
  }));
}

Page({
  data: {
    activeTab: 'pending',
    pending: [],
    signed: [],
    others: [],
    loading: true,
    // 2026-11-15：未登录 / 登录过期时展示明确引导，按钮落点区分，
    // 不再一律跳登录页形成「登录 → 又让登记 → 又回登录」的循环。
    needLogin: false,
    loginTip: '',
    loginBtnText: '去家属中心 ›',
    loginAction: 'home',   // home=回家属中心；login=去微信一键登录
    // 绑定长者姓名后按姓名刷出的待核对合同
    boundElderName: '',
    candidates: [],
    // 2026-11-15：已登录但没绑定长者姓名 → 页内直接填姓名登记，不再推去家属中心/登录页
    needBind: false,
    bindName: '',
  },

  onShow() {
    this.loadContracts();
  },

  async loadContracts() {
    // 无家属登录态：不发请求，避免 /api/contracts/my 恒 401 刷控制台红错
    if (!api.hasFamilyLogin()) {
      this.setData({
        needLogin: true,
        loginTip: '请先用家属微信一键登录，登录后直接进入家属中心',
        loginBtnText: '微信一键登录 ›',
        loginAction: 'login',
        pending: [], signed: [], others: [], candidates: [], loading: false,
      });
      return;
    }

    this.setData({ loading: true, needLogin: false, needBind: false, loginTip: '' });
    try {
      // api.request 已解包，返回体就是 { pending, signed, others, candidates, boundElderName }
      const res = await api.getMyContracts();
      if (res && (Array.isArray(res.pending) || Array.isArray(res.signed))) {
        const pending = decorate(res.pending);
        const signed = decorate(res.signed);
        const others = decorate(res.others);
        const bound = res.boundElderName || '';
        const candidates = claimUtil.decorateCandidates(res.candidates);
        // 2026-11-15：登录正常但既没绑定姓名也没有任何合同 → 页内填姓名即可登记，
        // 同姓名合同自动出现；不再推用户去别处（「无需强制二次操作」）
        const needBind = !bound && !pending.length && !signed.length && !others.length && !candidates.length;
        this.setData({
          pending, signed, others,
          boundElderName: bound,
          candidates,
          needBind,
          loading: false,
        });
      } else {
        this.setData({ loading: false });
        wx.showToast({ title: '暂无合同或加载失败', icon: 'none' });
      }
    } catch (e) {
      const code = e && e.code;
      const msg = (e && e.message) || '';
      if (code === 401) {
        this.setData({
          needLogin: true,
          loginTip: msg || '登录已过期，请重新用微信一键登录',
          loginBtnText: '重新登录 ›',
          loginAction: 'login',
          pending: [], signed: [], others: [], candidates: [], loading: false, needBind: false,
        });
        return;
      }
      if (code === 403) {
        // 2026-11-15：403 = 已登录但身份未确认。按老吴口径：不逼登录、不跳走，
        // 页内直接填长者姓名登记，同名合同自动出现。
        this.setData({
          needLogin: false,
          needBind: true,
          pending: [], signed: [], others: [], candidates: [], loading: false,
        });
        return;
      }
      this.setData({ loading: false });
      wx.showToast({ title: msg || '网络异常，请重试', icon: 'none' });
    }
  },

  // ===== 2026-11-15 页内登记长者姓名（身份确认只填姓名，不要手机号、不要二次登录） =====
  onBindInput(e) {
    this.setData({ bindName: e.detail.value });
  },

  async doBind() {
    const name = (this.data.bindName || '').trim();
    if (name.length < 2 || name.length > 20) {
      wx.showToast({ title: '请输入长者姓名（2-20 字）', icon: 'none' });
      return;
    }
    this.setData({ loading: true, needBind: false });
    try {
      await api.bindElderName(name);
      wx.showToast({ title: '登记成功', icon: 'success' });
      this.loadContracts();
    } catch (e) {
      this.setData({ loading: false, needBind: true });
      wx.showToast({ title: (e && e.message) || '登记失败，请重试', icon: 'none' });
    }
  },

  // 按落点分流：真未登录去登录页（登录后会直达家属中心）；已登录但缺绑定则回家属中心
  goLogin() {
    if (this.data.loginAction === 'login') {
      wx.navigateTo({ url: '/pages/login/login?from=contracts&tab=5' });
    } else {
      wx.reLaunch({ url: '/pages/care-home/care-home' });
    }
  },

  // 没绑定长者姓名时的轻提示：一键回家属中心，不新开页面
  goHome() {
    wx.reLaunch({ url: '/pages/care-home/care-home' });
  },

  // 待核对合同：先弹「是不是您家老人」，确认后才认领（防同名同姓签错）
  confirmCandidate(e) {
    const id = e.currentTarget.dataset.id;
    const c = (this.data.candidates || []).find(x => String(x.id) === String(id));
    claimUtil.confirmAndClaim(c, this.data.boundElderName);
  },

  switchTab(e) {
    this.setData({ activeTab: e.currentTarget.dataset.tab });
  },

  goDetail(e) {
    wx.navigateTo({ url: '/pages/contracts/detail/detail?id=' + e.currentTarget.dataset.id });
  },

  goInvite() {
    wx.navigateTo({ url: '/pages/family/invite/invite' });
  },

  goGuide() {
    wx.navigateTo({ url: '/pages/contracts/guide/guide' });
  },

  // 签署链接中转页 pages/contracts/claim/claim 供员工微信转发卡片/签署二维码自动打开；
  // 列表不再提供任何手动输码入口（2026-11-13 老吴定稿：取消认领码）。
});
