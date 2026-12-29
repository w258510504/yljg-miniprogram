// pages/staff-contracts/staff-contracts.js - 员工端合同管理
// 员工/门店管理员查看本店全部已生成合同，并微信转发给家属（2026-11-13 取消认领码）
// 2026-11-11 修复：转发按钮改到卡片级，不再依赖详情弹层状态；
// 已指定签署方的合同给出明确提示与可复制的转发文案。
const api = require('../../utils/api');

const STATUS_MAP = {
  draft: '待发送', pending: '待签署', signed: '已签署', canceled: '已作废', expired: '已过期', deleted: '已删除',
};
const APP_NAME = '银龄守望者';

Page({
  // 空函数：弹窗面板阻止点击冒泡到遮罩层（2026-11-28 修复弹窗误触关闭）
  noop() {},

  data: {
    loading: true,
    statusTab: 'all',       // all / pending / signed / claim
    list: [],
    detail: null,           // 弹层详情
    staffInfo: null,
  },

  onLoad() {
    if (!api.requireStaffLogin('staff-contracts')) return;
    const staffInfo = api.getStaffInfo ? api.getStaffInfo() : null;
    this.setData({ staffInfo });
    this._forwardId = null;
    // 显式开启转发菜单：部分基础库/开发者工具里不显式声明会出现点了没反应
    if (wx.showShareMenu) {
      wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage'] });
    }
    this.loadList();
  },

  onShow() {
    if (this.data.loading) return;
    this.loadList();
  },

  onPullDownRefresh() {
    this.loadList(() => wx.stopPullDownRefresh());
  },

  switchTab(e) {
    const statusTab = e.currentTarget.dataset.tab;
    if (statusTab === this.data.statusTab) return;
    this.setData({ statusTab, loading: true });
    this.loadList();
  },

  async loadList(done) {
    try {
      const t = this.data.statusTab;
      // 2026-11-11：待签 = 草稿(draft，尚未发送) + 待签署(pending)。
      // 后端新建合同默认 draft，须「发送」才转 pending；只按 pending 过滤会把
      // 刚发起、还没发送的合同漏掉，员工以为没生成。
      const status = (t === 'all' || t === 'claim' || t === 'pending') ? '' : t;
      let list = await api.getStaffContracts(status);
      list = Array.isArray(list) ? list : [];
      if (t === 'pending') list = list.filter(c => c.status === 'pending' || c.status === 'draft');
      list.forEach(c => {
        c.status_label = STATUS_MAP[c.status] || c.status;
        c.claimable = !!(c.claim_code && c.status !== 'signed' && c.status !== 'canceled' && c.status !== 'deleted');
        c.canForward = c.status === 'pending' || c.status === 'draft';
      });
      if (t === 'claim') list = list.filter(c => c.claimable);
      this.setData({ list, loading: false });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
    if (done) done();
  },

  _find(id) {
    if (id === undefined || id === null || id === '') return null;
    return this.data.list.find(x => String(x.id) === String(id)) || null;
  },

  // 打开详情弹层
  openDetail(e) {
    const id = e.currentTarget.dataset.id;
    const c = this._find(id);
    if (!c) return;
    const content = (c.content_snapshot || '')
      .replace(/\{\{[^}]*\}\}/g, '＿＿＿')
      .replace(/#{2,}[^#\n]*#{2,}/g, '');
    this.setData({
      detail: {
        id: c.id, contract_no: c.contract_no, title: c.title || '合同',
        elder_name: c.elder_name || '', signer_name: c.signer_name || '',
        claim_code: c.claim_code || '', status: c.status, status_label: c.status_label,
        created_at: (c.created_at || '').slice(0, 10),
        expire_at: (c.expire_at || '').slice(0, 10),
        signed_at: (c.signed_at || '').slice(0, 10),
        claimable: c.claimable,
        canForward: c.canForward,
        forwardTip: c.claimable
          ? '未登记家属：点「微信转发」把合同卡片发给他，他点开即可签署（无需任何码）'
          : (c.signer_name
              ? `已指定签署方「${c.signer_name}」，转发后由 TA 用家属账号登录查看`
              : '该合同未绑定家属且无可转发的签署链接，请到后台重新发起'),
        content: content.slice(0, 1200),
      },
    });
  },

  closeDetail() {
    this.setData({ detail: null });
  },

  // 卡片/弹层上的转发按钮点击：记录本合同 id，供 onShareAppMessage 取用。
  // 用 catchtap 阻止冒泡到卡片的 openDetail；open-type="share" 由微信自行处理。
  onForwardTap(e) {
    const id = e && e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.id : null;
    this._forwardId = id || (this.data.detail && this.data.detail.id) || null;
    const c = this._find(this._forwardId);
    if (c && !c.claimable) {
      wx.showToast({ title: '已指定签署方，家属登录后即可查看', icon: 'none', duration: 2000 });
    }
  },

  _shareTarget(res) {
    const id = (res && res.target && res.target.dataset && res.target.dataset.id)
      || this._forwardId
      || (this.data.detail && this.data.detail.id)
      || null;
    return this._find(id) || this.data.detail;
  },

  // 微信转发：页面级唯一入口，优先取按钮 dataset，其次当前详情。
  onShareAppMessage(res) {
    const c = this._shareTarget(res);
    this._forwardId = null;
    const storeName = (this.data.staffInfo && this.data.staffInfo.storeName) || APP_NAME;
    if (!c) return { title: `${storeName} · 合同管理`, path: '/pages/staff-home/staff-home' };
    const elder = c.elder_name || '长者';
    if (c.claim_code && c.status !== 'signed' && c.status !== 'canceled' && c.status !== 'deleted') {
      return {
        title: `【${storeName}】${elder}的服务合同待您签署`,
        path: `/pages/contracts/claim/claim?code=${encodeURIComponent(c.claim_code)}&no=${encodeURIComponent(c.contract_no || '')}`,
      };
    }
    return {
      title: `【${storeName}】${elder}的服务合同待您查看签署`,
      path: `/pages/contracts/detail/detail?id=${c.id}`,
    };
  },

  // 复制转发文字：不含任何码，只说明「点开我发的卡片即可签署」
  copyForwardText(e) {
    const id = (e && e.currentTarget && e.currentTarget.dataset) ? e.currentTarget.dataset.id : null;
    const c = this._find(id) || this.data.detail;
    if (!c) return;
    const elder = c.elder_name || '';
    const text = c.claimable
      ? `【${APP_NAME}】${elder}的服务合同待您签署（合同号 ${c.contract_no}）。\n`
        + '请点开我随后发给您的小程序卡片，按提示登记后手写签名即可，无需输入任何码。'
      : `【${APP_NAME}】${elder}的服务合同（合同号 ${c.contract_no}）`
        + (c.signer_name ? `已指定签署方「${c.signer_name}」` : '')
        + `，请用家属账号登录「${APP_NAME}」小程序，在「我的电子合同」中查看并签署。`;
    wx.setClipboardData({
      data: text,
      success: () => wx.showToast({ title: '转发文字已复制，粘贴发微信即可', icon: 'none', duration: 2000 }),
      fail: () => wx.showToast({ title: '复制失败，请重试', icon: 'none' }),
    });
  },

  // ===== 2026-11-15 现场代签：家属人在现场，把员工手机递给家属当场手写签名 =====
  // 家属操作不落任何登录态（凭证一次性 15 分钟有效），签完返回本页，员工身份不受影响。
  goOnSiteSign(e) {
    const id = (e && e.currentTarget && e.currentTarget.dataset) ? e.currentTarget.dataset.id : null;
    const c = this._find(id) || this.data.detail;
    if (!c) return;
    if (c.status === 'signed') {
      wx.showToast({ title: '该合同已签署，无需重复签字', icon: 'none' });
      return;
    }
    const hasSigner = c.signer_name ? 1 : 0;
    const q = [
      'id=' + c.id,
      'hasSigner=' + hasSigner,
      'signer=' + encodeURIComponent(c.signer_name || ''),
      'elder=' + encodeURIComponent(c.elder_name || ''),
      'no=' + encodeURIComponent(c.contract_no || ''),
    ].join('&');
    wx.navigateTo({ url: '/pages/staff-contracts/on-site-sign/on-site-sign?' + q });
  },

  // 出示小程序码：家属自己手机扫码，免登记直接进签署流程（仅未指定签署方的合同有码）
  async showQrcode(e) {
    const id = (e && e.currentTarget && e.currentTarget.dataset) ? e.currentTarget.dataset.id : null;
    const c = this._find(id) || this.data.detail;
    if (!c) return;
    if (!c.claimable) {
      wx.showToast({ title: '已指定签署方，家属登录后即可查看签署', icon: 'none', duration: 2000 });
      return;
    }
    wx.showLoading({ title: '生成中...' });
    try {
      const res = await api.getStaffContractQrcode(c.id);
      wx.hideLoading();
      const d = this.data.detail;
      if (d && String(d.id) === String(c.id)) {
        this.setData({ detail: Object.assign({}, d, {
          qrcode: (res && res.qrcode) || '',
          qrNote: (res && res.note) || (res && res.qrcode ? '家属用微信扫码，按提示登记后手写签名即可' : ''),
        }) });
      } else {
        // 详情弹层没开：直接扫一屏展示（弹层内展示体验更好，这里兜底用图片预览）
        if (res && res.qrcode) {
          const match = res.qrcode.match(/^data:image\/png;base64,(.+)$/);
          const fs = wx.getFileSystemManager();
          const filePath = `${wx.env.USER_DATA_PATH}/contract_qr_${c.id}.png`;
          fs.writeFile({ filePath, data: match ? match[1] : '', encoding: 'base64',
            success: () => wx.previewImage({ urls: [filePath] }),
            fail: () => wx.showToast({ title: '小程序码生成失败', icon: 'none' }),
          });
        } else {
          wx.showToast({ title: (res && res.note) || '小程序码暂不可用，请用「微信转发」', icon: 'none', duration: 2500 });
        }
      }
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: (err && err.message) || '小程序码获取失败', icon: 'none' });
    }
  },
});
