// pages/viral/center - 积分裂变中心（说明书 V1.0）
const api = require('../../../utils/api');
const rewardConfig = require('../../../utils/reward-config');
const invitePoster = require('../../../utils/invite-poster');

const PENDING_SHARE = 'viralPendingShare';

Page({
  data: {
    loading: true,
    needLogin: false,
    points: {},
    invite: {},
    shares: {},
    rules: {},
    shareChannel: 'group',
    sharePath: '',
    shareId: '',
    posterPath: '',
    posterPreview: '',
    posterReady: false,
    saving: false,
    claiming: false,
  },

  onLoad() {
    try { wx.showShareMenu({ withShareTicket: true }); } catch (e) {}
  },

  onShow() {
    this.loadCenter();
    this.tryShareReturn();
  },

  onPullDownRefresh() {
    this.loadCenter().then(() => wx.stopPullDownRefresh()).catch(() => wx.stopPullDownRefresh());
  },

  async loadCenter() {
    if (!api.checkLogin()) {
      this.setData({ loading: false, needLogin: true });
      return;
    }
    try {
      const d = await api.viralCenter();
      this.setData({
        loading: false,
        needLogin: false,
        points: d.points || {},
        invite: d.invite || {},
        shares: d.shares || {},
        rules: d.rules || {},
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: (e && e.message) || '加载失败', icon: 'none' });
    }
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login?from=viral' });
  },

  copyCode() {
    const code = this.data.invite.inviteCode || '';
    if (!code) return;
    wx.setClipboardData({ data: code, success: () => wx.showToast({ title: '邀请码已复制', icon: 'none' }) });
  },

  setShareChannel(e) {
    const ch = (e.currentTarget.dataset.channel || 'group');
    this.setData({ shareChannel: ch });
  },

  // 发到群：先登记分享事件，回到小程序再领5分（冻结24小时）
  onShareAppMessage() {
    const ch = this.data.shareChannel === 'moments' ? 'moments' : 'group';
    const fallback = ch === 'moments'
      ? this.data.invite.momentsPath
      : this.data.invite.sharePath;
    this.prepareShare(ch, fallback);
    const reg = Number((this.data.rules && this.data.rules.inviteRegisterPoints) || 60);
    return {
      title: '父母签到我收到，遇事一键能求助 · 点链接注册咱俩各得' + reg + '分',
      path: fallback || '/pages/viral/landing/landing',
      imageUrl: '/images/icons/xiaonuan_round.png',
    };
  },

  onShareTimeline() {
    const path = this.data.invite.momentsPath || this.data.invite.sharePath || '/pages/viral/landing/landing';
    const reg = Number((this.data.rules && this.data.rules.inviteRegisterPoints) || 60);
    return {
      title: '父母签到我收到，遇事一键能求助 · 点链接注册咱俩各得' + reg + '分',
      query: path.indexOf('?') >= 0 ? path.split('?')[1] : '',
      imageUrl: '/images/icons/xiaonuan_round.png',
    };
  },

  async prepareShare(channel, fallbackPath) {
    try {
      const d = await api.viralShareStart(channel);
      this.setData({ shareId: d.shareId || '', sharePath: d.path || fallbackPath || '' });
      if (d.shareId) {
        try { wx.setStorageSync(PENDING_SHARE, d.shareId); } catch (e) {}
      }
    } catch (e) {
      console.error('[viral] 分享登记失败', e);
    }
  },

  async tryShareReturn() {
    let shareId = '';
    try { shareId = wx.getStorageSync(PENDING_SHARE) || ''; } catch (e) {}
    if (!shareId) return;
    try { wx.removeStorageSync(PENDING_SHARE); } catch (e) {}
    try {
      const d = await api.viralShareReturn(shareId);
      wx.showToast({ title: d && d.awarded ? '已领5积分' : ((d && d.message) || '未计分'), icon: 'none' });
      this.loadCenter();
    } catch (e) {
      wx.showToast({ title: (e && e.message) || '分享积分领取失败', icon: 'none' });
    }
  },

  // 朋友圈：生成专属码 → 画完整海报 → 直接产出图片 → 保存/长按
  // 2026-12-17：原版只有文字+二维码，且保存时重新取画布常失败；改为生成后即缓存图片路径。
  async makePoster() {
    if (this.data.claiming) return;
    this.setData({ claiming: true, posterReady: false, posterPreview: '' });
    try {
      const d = await api.viralShareStart('moments');
      this.setData({ sharePath: d.path || '' });
      const qrPath = await this.downloadQrcode();
      const cfg = await rewardConfig.getConfig();
      const tempPath = await this.drawPoster(qrPath, cfg);
      this.setData({ posterPath: tempPath, posterPreview: tempPath });
      wx.showToast({ title: '海报已生成，可保存或长按图片', icon: 'none' });
    } catch (e) {
      wx.showToast({ title: (e && e.message) || '海报生成失败', icon: 'none' });
    } finally {
      this.setData({ claiming: false });
    }
  },

  downloadQrcode() {
    return new Promise((resolve, reject) => {
      wx.downloadFile({
        url: api.baseUrl + '/api/viral/poster?channel=moments',
        header: { Authorization: 'Bearer ' + (wx.getStorageSync('token') || '') },
        success(res) {
          if (res.statusCode === 200 && res.tempFilePath) resolve(res.tempFilePath);
          else reject({ message: '小程序码下载失败' });
        },
        fail() { reject({ message: '小程序码下载失败' }); },
      });
    });
  },

  // 统一画布：只负责按实际尺寸初始化，内容和图片导出交给 utils/invite-poster.js
  drawPoster(qrPath, cfg) {
    return new Promise((resolve, reject) => {
      const query = wx.createSelectorQuery().in(this);
      query.select('#posterCanvas').fields({ node: true, size: true }).exec((res) => {
        if (!res || !res[0] || !res[0].node) { reject({ message: '画布不可用' }); return; }
        const canvas = res[0].node;
        const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || wx.getSystemInfoSync().pixelRatio || 2;
        canvas.width = Math.round(res[0].width * dpr);
        canvas.height = Math.round(res[0].height * dpr);
        canvas.getContext('2d').scale(dpr, dpr);
        this._posterCanvas = canvas;
        invitePoster.createPoster({ canvas, qrcode: qrPath, config: cfg })
          .then(resolve)
          .catch(reject);
      });
    });
  },

  // 保存已生成好的海报图片，不再重新取画布：iOS 上重复取画布节点常导致"保存失败"
  savePoster() {
    const path = this.data.posterPath;
    if (!path) { wx.showToast({ title: '请先生成海报', icon: 'none' }); return; }
    if (this.data.saving) return;
    this.setData({ saving: true });
    const auth = require('../../../utils/authorize');
    auth.ensureAlbum({ interactive: true }).then((ok) => {
      if (!ok) {
        this.setData({ saving: false });
        wx.showToast({ title: '未开启保存到相册权限', icon: 'none' });
        return;
      }
      wx.saveImageToPhotosAlbum({
        filePath: path,
        success: () => {
          this.setData({ posterReady: true, saving: false });
          wx.showToast({ title: '已保存到相册', icon: 'success' });
        },
        fail: (err) => {
          this.setData({ saving: false });
          const msg = (err && err.errMsg || '').indexOf('deny') >= 0 ? '相册权限未开启' : '保存失败，请重试';
          wx.showToast({ title: msg, icon: 'none' });
        },
      });
    });
  },

  async claimMoments() {
    if (!this.data.posterReady) {
      wx.showToast({ title: '请先保存海报再领积分', icon: 'none' });
      return;
    }
    try {
      const d = await api.viralMomentsConfirm();
      wx.showToast({ title: d && d.awarded ? '已领5积分' : ((d && d.message) || '未计分'), icon: 'none' });
      this.setData({ posterReady: false });
      this.loadCenter();
    } catch (e) {
      wx.showToast({ title: (e && e.message) || '领取失败', icon: 'none' });
    }
  },

  goRecords() {
    wx.navigateTo({ url: '/pages/time-passbook/time-passbook' });
  },

  goRedeem() {
    wx.navigateTo({ url: '/pages/market/market' });
  },
});
