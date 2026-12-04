// pages/viral/center - 积分裂变中心（说明书 V1.0）
const api = require('../../../utils/api');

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

  // 朋友圈：生成专属码 → 画海报 → 保存 → 回小程序确认，平台不承诺校验是否真的发圈
  async makePoster() {
    if (this.data.claiming) return;
    this.setData({ claiming: true, posterReady: false });
    try {
      const d = await api.viralShareStart('moments');
      this.setData({ sharePath: d.path || '' });
      const qrPath = await this.downloadQrcode();
      this.setData({ posterPath: qrPath });
      await this.drawPoster(qrPath);
      wx.showToast({ title: '海报已生成，请长按保存', icon: 'none' });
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

  drawPoster(qrPath) {
    return new Promise((resolve, reject) => {
      const query = wx.createSelectorQuery().in(this);
      query.select('#posterCanvas').fields({ node: true, size: true }).exec((res) => {
        if (!res || !res[0] || !res[0].node) { reject({ message: '画布不可用' }); return; }
        const canvas = res[0].node;
        const ctx = canvas.getContext('2d');
        const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || wx.getSystemInfoSync().pixelRatio || 2;
        const w = res[0].width;
        const h = res[0].height;
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        ctx.scale(dpr, dpr);
        this._posterCanvas = canvas;

        ctx.fillStyle = '#FFF7ED';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#C9462B';
        ctx.fillRect(0, 0, w, 10);
        ctx.fillStyle = '#2B2B2B';
        ctx.font = 'bold 20px sans-serif';
        ctx.fillText('父母签到我收到，遇事一键能求助', 24, 50);
        ctx.font = 'bold 22px sans-serif';
        ctx.fillStyle = '#C9462B';
        ctx.fillText('扫码或点链接，注册就得分', 24, 88);
        ctx.fillStyle = '#4A4A4A';
        ctx.font = '18px sans-serif';
        ctx.fillText('银龄时光增辉 · 社区平安服务站', 24, 120);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(24, 136, w - 48, 56);
        ctx.fillStyle = '#C9462B';
        ctx.font = 'bold 18px sans-serif';
        ctx.fillText('无需手输码 · 扫码自动绑定', 38, 172);
        ctx.fillStyle = '#4A4A4A';
        ctx.font = '18px sans-serif';
        // 2026-12-04 封版：注册双方各60，首次签到推荐人再+20（原写死50已作废）
        const rp = Number((this.data.rules && this.data.rules.inviteRegisterPoints) || 60);
        const qp = Number((this.data.rules && this.data.rules.inviteQualifyPoints) || 20);
        ctx.fillText('注册各得' + rp + '分，首次签到邀请人再得' + qp + '分', 24, 218);

        const img = canvas.createImage();
        img.onload = () => {
          // 画布 900rpx≈450px：二维码 180px 从 y=232 画到 y=412，底部说明留足空间，避免被裁切
          const size = Math.min(w - 80, 180);
          ctx.drawImage(img, (w - size) / 2, 232, size, size);
          ctx.fillStyle = '#7A7A7A';
          ctx.font = '18px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('长按识别二维码', w / 2, 434);
          ctx.textAlign = 'left';
          resolve();
        };
        img.onerror = () => reject({ message: '二维码绘制失败' });
        img.src = qrPath;
      });
    });
  },

  savePoster() {
    if (!this._posterCanvas || this.data.saving) return;
    this.setData({ saving: true });
    const auth = require('../../utils/authorize');
    const doSave = (tempFilePath) => {
      wx.saveImageToPhotosAlbum({
        filePath: tempFilePath,
        success: () => {
          this.setData({ posterReady: true, saving: false });
          wx.showToast({ title: '已保存到相册', icon: 'success' });
        },
        fail: () => {
          this.setData({ saving: false });
          wx.showToast({ title: '保存失败，请重试', icon: 'none' });
        },
      });
    };
    // 2026-11-28 改走统一授权工具：被拒过会四级引导（弹窗→设置页→手机系统设置），开完自动续存
    wx.canvasToTempFilePath({
      canvas: this._posterCanvas,
      success: (res) => {
        auth.ensureAlbum({ interactive: true }).then((ok) => {
          if (!ok) { this.setData({ saving: false }); return; }
          doSave(res.tempFilePath);
        });
      },
      fail: () => { this.setData({ saving: false }); wx.showToast({ title: '海报生成失败', icon: 'none' }); },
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
