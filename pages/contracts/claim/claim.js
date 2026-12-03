// pages/contracts/claim/claim.js - 签署链接中转页
// 2026-11-13 老吴定稿：取消「认领码」流程。
//   ① 未登记的家属：员工在小程序「合同管理」点「微信转发」把合同卡片发给他，
//      卡片链接里带着一次性签约凭证，家属点开本页 → 自动认领 → 直接进签名页。
//      凭证只在链接里，用户看不到、不用输、不用复制。
//   ② 已登记的家属：后台发起合同时直接选签署方，家属在「我的电子合同」直接看到，
//      完全不走本页。
const api = require('../../../utils/api');

Page({
  data: {
    loaded: false,
    info: null,          // 合同摘要（不含全文）
    errMsg: '',
    hasLogin: false,     // 是否已有家属登录态
    claiming: false,
  },

  onLoad(options) {
    const opts = options || {};
    let code = '';
    let no = '';
    if (opts.scene) {
      // 小程序码 scene：k + 签约凭证
      const s = decodeURIComponent(opts.scene);
      const m = s.match(/k([A-Za-z0-9]+)/);
      if (m) code = m[1].toUpperCase();
    }
    if (!code && opts.code) code = String(opts.code).toUpperCase();
    if (opts.no) no = opts.no;
    this._query = { no, code };
    this._claimed = false;
    if (!code) {
      this.setData({
        loaded: true, info: null,
        errMsg: '请从机构发来的小程序卡片进入，不要自行打开此页',
      });
      return;
    }
    this.loadInfo();
  },

  onShow() {
    this.setData({ hasLogin: !!api.getFamilyIdentity() });
    // 2026-11-15 修复：签完/从签名页返回后，本页可能仍在页面栈中。
    // 过去只认 _claimed（本页认领标记），但首次登记走 register 页认领、
    // 本页 _claimed 仍 false，返回后卡在"正在打开签名页…"反复无反应。
    // 现在：凡是从签名页/注册页返回（_leftForSign 标记），或本页已认领，
    // 一律直接 redirectTo 合同列表，不停留本页。
    const hasLoginNow = !!api.getFamilyIdentity();
    if (this._claimed || (this._leftForSign && hasLoginNow)) {
      wx.redirectTo({ url: '/pages/contracts/contracts' });
      return;
    }
    // 兜底：已登录且本页信息已加载（说明不是首次冷启动），也直接回列表，
    // 避免"已登录家属重新进中转页"停在中间态。
    if (this.data.loaded && this.data.hasLogin && this.data.info) {
      wx.redirectTo({ url: '/pages/contracts/contracts' });
    }
  },

  async loadInfo() {
    const { no, code } = this._query || {};
    try {
      let url = '/api/contracts/public/claim-info?code=' + encodeURIComponent(code);
      if (no) url += '&no=' + encodeURIComponent(no);
      const res = await api.request({ url, method: 'GET' });
      const hasLogin = !!api.getFamilyIdentity();
      this.setData({ loaded: true, info: res, errMsg: '', hasLogin });
      // 已登录家属：无需任何操作，自动认领并直达签名页
      if (hasLogin && !this._claimed) this.doClaim();
    } catch (e) {
      this.setData({
        loaded: true, info: null,
        errMsg: (e && e.message) || '签署链接已失效，请联系机构重新发送',
      });
    }
  },

  // 首次签署：登记手机号 + 姓名（这是签署人身份，不是认领码）
  // register.js 的 _finishWithClaim 会在成功后自动认领并 redirectTo 签名页
  goRegister() {
    const { no, code } = this._query || {};
    const finalNo = no || (this.data.info && this.data.info.contract_no) || '';
    this._leftForSign = true;
    wx.navigateTo({
      url: '/pages/family/register/register?mode=register'
        + (code ? '&claim_code=' + code : '') + (finalNo ? '&claim_no=' + finalNo : ''),
    });
  },

  goLogin() {
    const { no, code } = this._query || {};
    const finalNo = no || (this.data.info && this.data.info.contract_no) || '';
    this._leftForSign = true;
    wx.navigateTo({
      url: '/pages/family/register/register?mode=login'
        + (code ? '&claim_code=' + code : '') + (finalNo ? '&claim_no=' + finalNo : ''),
    });
  },

  goContracts() {
    wx.redirectTo({ url: '/pages/contracts/contracts' });
  },

  async doClaim() {
    if (this.data.claiming || this._claimed) return;
    const { no, code } = this._query || {};
    if (!code) return;
    const finalNo = no || (this.data.info && this.data.info.contract_no) || '';
    this.setData({ claiming: true });
    try {
      const r = await api.claimContract({ contract_no: finalNo || undefined, claim_code: code });
      this._claimed = true;
      this._leftForSign = true;
      const id = (r && (r.id || (r.data && r.data.id))) || '';
      wx.showToast({ title: '正在打开合同', icon: 'success' });
      setTimeout(() => {
        if (id) wx.redirectTo({ url: '/pages/contracts/detail/detail?id=' + id });
        else wx.redirectTo({ url: '/pages/contracts/contracts' });
      }, 600);
    } catch (e) {
      this.setData({ claiming: false });
      const msg = (e && e.message) || '';
      // 注册页已完成认领、用户从签名页返回本页时，凭证已作废——
      // 不报错，直接送回合同列表（合同已在 TA 名下）
      if (/已被认领|无需认领|已被签署|已失效|已作废|无效/.test(msg)) {
        setTimeout(() => wx.redirectTo({ url: '/pages/contracts/contracts' }), 600);
        return;
      }
      wx.showToast({ title: msg || '打开合同失败，请联系机构', icon: 'none' });
    }
  },
});
