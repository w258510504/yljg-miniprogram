// 长护险 · 合规单独授权页（P0 2026-12-27）
// 首次服务前护理员签署《生物识别》《定位》《服务影像》三类单独同意书（版本化、可撤回、留 IP/设备）
// 接口：GET /api/lcp-compliance/consents/text、GET /consents/status、POST /consents/agree
const api = require('../../utils/api');

Page({
  data: {
    loading: true,
    error: '',
    version: '',
    items: [],
    agreed: false,
    submitting: false,
    subjectId: 0,
    alreadySigned: false,
  },

  onLoad(options) {
    const o = options || {};
    this.setData({
      subjectId: Number(o.subjectId || o.subject_id || o.caregiver_id || 0) || 0,
    });
  },

  onShow() {
    this.loadTexts();
  },

  // 拉取当前版本授权书全文（三类）+ 自己是否已签
  loadTexts() {
    this.setData({ loading: true, error: '' });
    api.lcpConsentTexts()
      .then((d) => {
        const items = (d && d.items) || [];
        this.setData({ loading: false, items: items, version: (d && d.version) || '' });
        if (!this.data.subjectId) return null;
        return api.lcpConsentStatus('caregiver', this.data.subjectId)
          .then((st) => { this.setData({ alreadySigned: !!(st && st.all_signed) }); })
          .catch(() => {});
      })
      .catch((err) => {
        this.setData({ loading: false, error: (err && err.message) || '加载授权书失败，请退出重进' });
      });
  },

  toggleAgree() {
    this.setData({ agreed: !this.data.agreed });
  },

  onSubmit() {
    const d = this.data;
    if (d.submitting || d.alreadySigned) return;
    if (!d.agreed) return wx.showToast({ title: '请先阅读并勾选同意', icon: 'none' });
    if (!d.subjectId) return wx.showToast({ title: '未识别护理员档案，请联系门店', icon: 'none' });
    if (!d.items.length) return wx.showToast({ title: '授权书文本未加载，请稍后重试', icon: 'none' });

    const info = wx.getStorageSync('staffInfo') || {};
    let dev = '';
    try {
      const s = wx.getSystemInfoSync();
      dev = ((s.model || '') + ' ' + (s.platform || '') + ' ' + (s.system || '')).trim();
    } catch (e) { dev = ''; }

    this.setData({ submitting: true });
    api.lcpConsentAgree({
      subject_type: 'caregiver',
      subject_id: d.subjectId,
      consent_types: d.items.map((x) => x.type),
      version: d.version,
      store_id: info.storeId || info.store_id || undefined,
      device: dev.slice(0, 120),
    })
      .then(() => {
        this.setData({ submitting: false, alreadySigned: true });
        wx.showToast({ title: '已签署', icon: 'success' });
        setTimeout(() => {
          wx.navigateBack({ fail: () => wx.redirectTo({ url: '/pkg-lcp/lcp-staff/lcp-staff' }) });
        }, 600);
      })
      .catch((err) => {
        this.setData({ submitting: false });
        wx.showModal({ title: '签署失败', content: (err && err.message) || '请稍后重试', showCancel: false });
      });
  },
});
