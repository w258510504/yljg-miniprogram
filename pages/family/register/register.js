// pages/family/register/register.js
// 家属（合同签署方）轻量注册/登录页：仅用于签署养老服务电子合同。
// 与陪诊员注册(pages/guardian/register)区分：不要求身份证/资质、注册即审核通过。
// 注册即绑定门店（来自二维码 scene=s{storeId} 或 ?store_id=），首月免费，次月起可邀请或付费。
const identity = require('../../../utils/identity');
const api = require('../../../utils/api');
const CONSENT_VERSION = '2026-07-16';

const RELATION_OPTIONS = ['子女', '配偶', '父母', '孙辈', '其他'];

Page({
  data: {
    mode: 'register',           // 'register' | 'login'
    loginForm: { phone: '', password: '' },
    loginSubmitting: false,
    // 2026-11-11：被照护长辈姓名必填（父母/长辈/被监护人均可）；父/母姓名可选补充
    form: { name: '', phone: '', password: '', elder_name: '', father_name: '', mother_name: '' },
    submitting: false,
    agreements: { service: false, info_auth: false, privacy: false },
    // 门店选择
    stores: [],
    storeIndex: -1,
    storeId: '',
    storeLocked: false,         // 来自门店二维码 / 直推邀请时锁定
    // 直推邀请状态
    inviteCode: '',             // 由分享链接/二维码解析出的邀请人邀请码
    inviterName: '',            // 邀请人姓名（展示用）
    storeName: '',              // 邀请人所在门店名（展示用）
    inviteError: '',            // 邀请码无效提示
    phoneWxAuthorized: false,   // 是否已用微信授权手机号（免填）
    // 与老人关系
    relationOptions: RELATION_OPTIONS,
    relationIndex: 0,
    protocolModal: { show: false, title: '', sections: [] },
    protocols: {
      service: {
        title: '银龄时光增辉服务协议',
        sections: [
          { subtitle: '一、协议主体', content: '本协议由您（以下简称"家属/监护人"）与鹿邑县银龄港湾养老运营管理有限公司（运营"银龄时光增辉"平台）共同缔结。您作为长者家属注册并在平台签署电子合同，即表示同意接受本协议全部条款。' },
          { subtitle: '二、电子合同签署', content: '1. 您确认在平台签署的养老服务合同、知情同意书等电子文件，与纸质签署具有同等确认效力。\n2. 您应如实提供长者及签署所需信息，并对所填内容真实性负责。' },
          { subtitle: '三、信息使用与保护', content: '平台仅在合同签署、服务对接、售后维权等必要范围内使用您的个人信息，并采取加密传输与安全存储措施保护您的信息。' }
        ]
      },
      info_auth: {
        title: '个人信息授权书',
        sections: [
          { subtitle: '一、授权目的', content: '为完成合同签署、身份核验与售后维权，您授权平台在必要范围内收集、使用、存储以下个人信息：真实姓名、手机号码、父母姓名及与长者关系。' },
          { subtitle: '二、信息保护', content: '平台采用加密传输（HTTPS）和安全存储措施保护您的信息，不会向无关第三方提供。' }
        ]
      },
      privacy: {
        title: '银龄时光增辉隐私政策',
        sections: [
          { subtitle: '一、我们收集的信息', content: '注册信息：手机号码、姓名、父母姓名及与长者关系。' },
          { subtitle: '二、信息使用目的', content: '提供合同签署、身份核验与售后服务。' },
          { subtitle: '三、您的权利', content: '您有权查询、更正个人信息，并可在注销账号后要求删除。' }
        ]
      }
    }
  },

  onLoad(query) {
    let presetStoreId = '';
    let inviteCode = '';
    // 签署链接：从转发卡片跳来时带上签约凭证，注册/登录成功后自动认领并直达签名页
    this._claim = null;
    if (query && query.claim_code) {
      this._claim = { code: String(query.claim_code).trim().toUpperCase(), no: (query.claim_no || '').trim() };
    }
    if (query && query.mode === 'login') {
      this.setData({ mode: 'login' });
    }
    // 直推邀请码：分享链接 ?invite_code= 或 小程序码 scene=i{CODE}
    if (query && query.invite_code) {
      inviteCode = String(query.invite_code).trim();
    } else if (query && query.scene) {
      const scene = decodeURIComponent(query.scene);
      const im = scene.match(/i([A-Za-z0-9]+)/);
      if (im) inviteCode = im[1];
      const sm = scene.match(/s(\d+)/i);
      if (sm) presetStoreId = sm[1];
    }
    // 门店码 ?store_id=
    if (query && query.store_id) {
      presetStoreId = String(query.store_id).trim();
    }
    if (presetStoreId) {
      this.setData({ storeId: presetStoreId, storeLocked: true });
    }
    if (inviteCode) {
      this.setData({ inviteCode, storeLocked: true });
    }
    this.loadStores();
    if (inviteCode) {
      this.loadInviter(inviteCode);
    }
  },

  async loadStores() {
    try {
      const res = await api.request({ url: '/api/auth/stores', method: 'GET', noToken: true });
      // 2026-11-11 修复：api.request 已解包，返回体就是门店数组；此前取 res.data 恒为空，
      // 导致门店下拉永远「门店加载中...」、注册走不通
      const stores = Array.isArray(res) ? res : ((res && res.data) || []);
      const inviteCode = this.data.inviteCode;
      const preset = this.data.storeId;
      let storeIndex = -1;
      if (preset) {
        storeIndex = stores.findIndex(s => String(s.id) === String(preset));
      }
      // 有直推邀请码时，门店由 loadInviter 按邀请人门店锁定，这里不强行选第一个
      if (storeIndex < 0 && !inviteCode && stores.length > 0) storeIndex = 0;
      const storeId = storeIndex >= 0 ? String(stores[storeIndex].id) : (preset || '');
      this.setData({ stores, storeIndex, storeId: inviteCode ? this.data.storeId : storeId });
    } catch (e) {
      wx.showToast({ title: '门店列表加载失败', icon: 'none' });
    }
  },

  async loadInviter(code) {
    try {
      const res = await api.request({
        url: '/api/guardian/public/inviter-info?code=' + encodeURIComponent(code),
        method: 'GET',
        noToken: true
      });
      // 2026-11-11 修复：api.request 已解包，返回体就是 inviter-info 对象；
      // 此前判 res.code===0 恒不成立，邀请链接永远显示「无效」
      if (res && (res.name || res.store_id)) {
        const d = res;
        const storeId = d.store_id ? String(d.store_id) : '';
        let storeIndex = -1;
        if (storeId && this.data.stores.length) {
          storeIndex = this.data.stores.findIndex(s => String(s.id) === storeId);
        }
        this.setData({
          inviterName: d.name || '好友',
          storeName: d.store_name || '',
          storeId: storeId,
          storeIndex: storeIndex,
          storeLocked: true
        });
      } else {
        this.setData({ inviteCode: '', inviteError: (res && res.message) || '邀请链接无效', storeLocked: false });
      }
    } catch (e) {
      this.setData({ inviteCode: '', inviteError: '邀请链接解析失败', storeLocked: false });
    }
  },

  switchMode(e) {
    this.setData({ mode: e.currentTarget.dataset.mode });
  },

  onLoginInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`loginForm.${field}`]: e.detail.value });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },

  // 微信手机号一键授权（<button open-type="getPhoneNumber"> 触发，免填免短信）
  // 仅拿到一次性 code，真实手机号由后端解密；本地不落明文，提交时一并带上 phoneCode。
  onWxGetPhone(e) {
    const detail = (e && e.detail) || {};
    const code = detail.code;
    // 2026-12-11 修复：没拿到 code（用户拒绝/能力未开通 errno=1400001/基础库旧）一律提示手填，
    // 不把空 code 当成功。兼容新版 errno 字段。
    if (!code) {
      wx.showToast({
        title: detail.errno === 1400001 ? '手机号授权未开通，请手动填写' : '可手动填写手机号',
        icon: 'none',
        duration: 2500,
      });
      return;
    }
    this._phoneCode = code;
    this.setData({ phoneWxAuthorized: true });
    wx.showToast({ title: '手机号已微信授权', icon: 'success' });
  },

  // 2026-11-11：家属登录态统一落盘。
  // 只写 guardian_token 时「我的」页和首页仍按长者端 token 判断，会显示"未登录"、
  // 要求重新登录；这里同时写带身份标记的 guardian_info，供 home / profile 识别为家属。
  saveFamilyLogin(token, guardian, extra) {
    const g = Object.assign({}, guardian || {}, extra || {});
    const hasElder = !!(g.elder_name || g.father_name || g.mother_name || g.relation);
    g.account_type = (guardian && guardian.account_type) || (hasElder ? 'family' : 'guardian');
    wx.setStorageSync('guardian_token', token);
    wx.setStorageSync('guardian_info', g);
    identity.setActive(g.account_type === 'family' ? 'family' : 'guardian');
  },

  // 注册/登录成功后的收口——带签署链接凭证就自动认领并直达签名页，否则进家属门户。
  // 此前无链接凭证时直接扔到合同列表页，家属登录后看不到「我的合同/我的订单/父母预警」
  // 等任何门户内容；统一先落家属门户（care-home 已兼容 guardian_token 身份）。
  _finishWithClaim() {
    const c = this._claim;
    if (!c || !c.code) {
      wx.switchTab({ url: '/pages/profile/profile' });
      return;
    }
    wx.showLoading({ title: '正在打开合同…' });
    api.claimContract({ contract_no: c.no || undefined, claim_code: c.code }).then((r) => {
      wx.hideLoading();
      const d = (r && r.data) ? r.data : (r || {});
      const id = d.id || r.id;
      wx.showToast({ title: '认领成功，去签署', icon: 'success' });
      setTimeout(() => {
        wx.redirectTo({ url: '/pages/contracts/detail/detail' + (id ? '?id=' + id : '') });
      }, 900);
    }).catch((e) => {
      wx.hideLoading();
      wx.showToast({ title: (e && e.message) || '认领失败，请稍后在合同列表查看', icon: 'none' });
      setTimeout(() => { wx.switchTab({ url: '/pages/profile/profile' }); }, 1400);
    });
  },

  onStoreChange(e) {
    const idx = Number(e.detail.value);
    this.setData({ storeIndex: idx, storeId: String(this.data.stores[idx].id) });
  },

  onRelationChange(e) {
    this.setData({ relationIndex: Number(e.detail.value) });
  },

  toggleAgree(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ [`agreements.${key}`]: !this.data.agreements[key] });
  },

  openProtocol(e) {
    const type = e.currentTarget.dataset.type;
    const proto = this.data.protocols[type];
    if (!proto) return;
    this.setData({ protocolModal: { show: true, title: proto.title, sections: proto.sections } });
  },

  closeProtocol() {
    this.setData({ 'protocolModal.show': false });
  },

  stopPropagation() {},

  async doLogin() {
    const { loginForm, loginSubmitting } = this.data;
    if (loginSubmitting) return;
    if (!/^1\d{10}$/.test(loginForm.phone)) {
      wx.showToast({ title: '请输入正确的手机号', icon: 'none' }); return;
    }
    if (!loginForm.password) {
      wx.showToast({ title: '请输入密码', icon: 'none' }); return;
    }
    this.setData({ loginSubmitting: true });
    wx.showLoading({ title: '登录中...' });
    try {
      const res = await api.request({
        url: '/api/guardian/public/login',
        method: 'POST',
        data: { phone: loginForm.phone, password: loginForm.password },
        noToken: true,
      });
      wx.hideLoading();
      this.setData({ loginSubmitting: false });
      this.saveFamilyLogin(res.token, res.guardian);
      wx.showToast({ title: '登录成功', icon: 'success' });
      setTimeout(() => { this._finishWithClaim(); }, 800);
    } catch (err) {
      wx.hideLoading();
      this.setData({ loginSubmitting: false });
      wx.showToast({ title: err.message || '登录失败', icon: 'none' });
    }
  },

  async submitApply() {
    const { form, agreements, submitting, storeId, relationOptions, relationIndex } = this.data;
    if (submitting) return;
    if (!agreements.service || !agreements.info_auth || !agreements.privacy) {
      wx.showToast({ title: '请先阅读并同意三项协议', icon: 'none' }); return;
    }
    if (!storeId) {
      wx.showToast({ title: '请选择所属门店', icon: 'none' }); return;
    }
    if (!form.name.trim()) {
      wx.showToast({ title: '请输入您的真实姓名', icon: 'none' }); return;
    }
    // 被照护长辈姓名：独立必填（父母/其他长辈/被监护人均可）
    const elderName = (form.elder_name || '').trim();
    if (!elderName) {
      wx.showToast({ title: '请填写被照护长辈姓名', icon: 'none' }); return;
    }
    // 父亲 / 母亲姓名：可选补充（照护的是父母才填，提高合同匹配精度）
    const fatherName = (form.father_name || '').trim();
    const motherName = (form.mother_name || '').trim();
    // 手机号：若已用微信授权（phoneCode），则免填；否则校验明文手机号格式
    if (!this._phoneCode && !/^1\d{10}$/.test(form.phone)) {
      wx.showToast({ title: '请输入正确的手机号', icon: 'none' }); return;
    }
    if (!form.password || form.password.length < 6) {
      wx.showToast({ title: '密码至少6位', icon: 'none' }); return;
    }
    this.setData({ submitting: true });
    wx.showLoading({ title: '注册中...' });
    try {
      const reg = await api.request({
        url: '/api/guardian/public/register-family',
        method: 'POST',
        data: {
          name: form.name.trim(),
          phone: form.phone,
          phoneCode: this._phoneCode || '',
          password: form.password,
          elder_name: elderName,
          father_name: fatherName,
          mother_name: motherName,
          relation: relationOptions[relationIndex],
          store_id: Number(storeId),
          invite_code: (this.data.inviteCode || '').trim(),
          agree_service: true,
          agree_info_auth: true,
          agree_privacy: true,
          consent_version: CONSENT_VERSION
        },
        noToken: true,
      });
      wx.hideLoading();
      this.setData({ submitting: false });
      wx.showToast({ title: '注册成功，正在登录', icon: 'success' });
      // 2026-11-15 修复：注册接口已直接返回 token + guardian，优先用它落登录态。
      // 旧逻辑拿空的 form.phone 二次登录必然失败（微信授权场景下 phone 留空），异常还被吞。
      const extra = {
        father_name: fatherName, mother_name: motherName, elder_name: elderName,
        relation: relationOptions[relationIndex]
      };
      if (reg && reg.token) {
        // 一步到位：后端签发登录态，直接落盘，不依赖明文手机号
        this.saveFamilyLogin(reg.token, reg.guardian || {}, extra);
      } else {
        // 兼容旧后端：无 token 时用后端回显的手机号（或用户手填的）二次登录
        const loginPhone = (reg && (reg.phone || (reg.guardian && reg.guardian.phone))) || form.phone;
        try {
          const lg = await api.request({
            url: '/api/guardian/public/login',
            method: 'POST',
            data: { phone: loginPhone, password: form.password },
            noToken: true,
          });
          this.saveFamilyLogin(lg.token, lg.guardian, extra);
        } catch (e) {
          // 只有真登录失败才提示，不再静默放行到"看着注册成功其实没登录"
          wx.showToast({ title: '注册成功，请手动登录', icon: 'none' });
          return;
        }
      }
      setTimeout(() => { this._finishWithClaim(); }, 1000);
    } catch (err) {
      wx.hideLoading();
      this.setData({ submitting: false });
      wx.showToast({ title: err.message || '注册失败', icon: 'none' });
    }
  }
});
