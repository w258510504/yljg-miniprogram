// pages/referral/neighbor - 邀请页（2026-12-04 封版：拆两个入口）
// 两种模式：
//   1) 不带 code 进入 → 我的邀请页，两个独立入口：
//      ① 邀请街坊注册（新用户线 60/20/40）—— 走 viral 邀请码 + landing 转发链接
//      ② 介绍客户到店（客户线 100/300）—— 走 referral 邀请码 + neighbor 落地页
//   2) 带 code 进入   → 客户线索落地页：展示邀请人与门店，点「加入」完成绑定
// 合规：只算直接邀请一层、积分不可提现/跨店；分享自愿，不分享不影响签到兑换。
const api = require('../../utils/api');
const rewardConfig = require('../../utils/reward-config');
const analytics = require('../../utils/analytics');

const PENDING_KEY = 'neighborPendingCode';   // 客户线索待绑定邀请码
const VIRAL_KEY = 'viralPendingInvite';      // 新用户线待绑定邀请

Page({
  data: {
    mode: 'mine',          // mine 我的邀请 / join 好友邀请我
    loading: true,
    needLogin: false,
    activeTab: 'friend',   // friend 邀街坊注册 / lead 介绍客户到店（2026-12-04 拆两入口）

    // 统一口径（后端下发，前端不写死）
    p: rewardConfig.getFallback(),

    // 入口① 邀请街坊注册（viral 码，注册60/激活20/首单40）
    viralCode: '',
    viralSharePath: '',
    viralInvited: 0,

    // 入口② 介绍客户到店（referral 码，到店100/签单300）
    inviteCode: '',
    storeName: '',
    needStore: false,
    invitedCount: 0,
    totalReward: 0,
    totalOrderReward: 0,
    list: [],

    // 落地页
    joinCode: '',
    joinValid: false,
    joinReason: '',
    joinInviter: '',
    joinStore: '',
    joinReward: 0,
    joinOrderReward: 0,
    joined: false,
    joining: false,
  },

  onLoad(query) {
    const code = (query && query.code) ? String(query.code).trim().toUpperCase() : '';
    if (code) {
      this.setData({ mode: 'join', joinCode: code });
      try { wx.setStorageSync(PENDING_KEY, code); } catch (e) {}
      this.loadJoinInfo(code);
    } else {
      this.setData({ mode: 'mine' });
      rewardConfig.getConfig().then((c) => this.setData({ p: c }));
      this.loadMine();
    }
  },

  onShow() {
    // 从登录页/注册页回来：若已登录就把邀请关系补上
    if (this.data.mode === 'join' && !this.data.joined) {
      this.tryBind();
    } else if (this.data.mode === 'mine' && !this.data.loading) {
      this.loadMine();
    }
  },

  switchTab(e) {
    const tab = (e.currentTarget.dataset.tab === 'lead') ? 'lead' : 'friend';
    this.setData({ activeTab: tab });
  },

  // ===== 我的邀请（两个入口的码一起拉，切换不等待）=====
  async loadMine() {
    if (!api.checkLogin()) {
      this.setData({ loading: false, needLogin: true });
      return;
    }
    // 入口①：viral 邀请码（/points/center 会自动补建，最可靠的码源）
    const viralTask = api.viralCenter().then((d) => {
      const inv = (d && d.invite) || {};
      const code = inv.inviteCode || '';
      let path = inv.sharePath || '';
      if (code && !path) path = '/pages/viral/landing/landing?uid=' + encodeURIComponent(code) + '&ch=group';
      if (code) { try { wx.setStorageSync('viralMyInviteCode', code); } catch (e) {} }
      this.setData({
        viralCode: code,
        viralSharePath: path,
        viralInvited: Number(inv.totalInvited) || 0,
      });
    }).catch((e) => {
      console.warn('[neighbor] viral 邀请码加载失败:', e && e.message);
    });

    // 入口②：客户线索邀请码（后端 /mine 已补建，前端再兜一层 create）
    const leadTask = (async () => {
      let d = await api.referralNeighborMine();
      if (!d || !d.inviteCode) {
        try {
          const c = await api.referralNeighborCreate();
          if (c && c.inviteCode) {
            d = Object.assign({}, d || {}, {
              inviteCode: c.inviteCode,
              storeName: (c && c.storeName) || (d && d.storeName) || '',
              needStore: !!(c && c.needStore),
            });
          }
        } catch (e2) {
          console.warn('[neighbor] 生成邀请码失败:', e2 && e2.message);
        }
      }
      const code = (d && d.inviteCode) || '';
      if (code) { try { wx.setStorageSync('neighborInviteCode', code); } catch (e3) {} }
      this.setData({
        needLogin: false,
        inviteCode: code,
        storeName: (d && d.storeName) || '',
        needStore: !!(d && d.needStore),
        invitedCount: (d && d.invitedCount) || 0,
        totalReward: (d && d.totalReward) || 0,
        totalOrderReward: (d && d.totalOrderReward) || 0,
        list: (d && d.list) || [],
      });
    })().catch((e) => {
      wx.showToast({ title: (e && e.message) || '加载失败', icon: 'none' });
    });

    this.setData({ loading: true });
    await Promise.allSettled([viralTask, leadTask]);
    this.setData({ loading: false });
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login?from=neighbor' });
  },

  // 当前入口的邀请码与转发路径
  currentInvite() {
    if (this.data.activeTab === 'friend') {
      return { code: this.data.viralCode, path: this.data.viralSharePath, kind: 'friend' };
    }
    const code = this.data.inviteCode || '';
    return { code, path: code ? ('/pages/referral/neighbor?code=' + encodeURIComponent(code)) : '', kind: 'lead' };
  },

  copyCode() {
    const inv = this.currentInvite();
    if (!inv.code) {
      wx.showToast({ title: '邀请码还没生成，稍后再试', icon: 'none' });
      return;
    }
    wx.setClipboardData({ data: inv.code, success: () => wx.showToast({ title: '邀请码已复制', icon: 'none' }) });
  },

  // 复制可转发的完整文字（邀请码 + 进入方式），方便直接粘到微信群
  copyInviteText() {
    const inv = this.currentInvite();
    if (!inv.code) {
      wx.showToast({ title: '邀请码还没生成，稍后再试', icon: 'none' });
      return;
    }
    const p = this.data.p || {};
    const reg = Number(p.new_user && p.new_user.register) || 60;
    const act = Number(p.new_user && p.new_user.activate) || 20;
    const visit = Number(p.lead && p.lead.visit) || 100;
    const deal = Number(p.lead && p.lead.deal) || 300;
    const txt = inv.kind === 'friend'
      ? ('我在「银龄时光增辉」每天签到报平安，一次+5分。你点我发的小程序卡片进来注册绑手机号，咱俩各得' + reg + '分；' + reg + '分能换一次泡脚或艾灸。\n不用手输码，链接进来自动绑定，只算这一层。')
      : ('我在「银龄时光增辉」这边参加社区活动。你点我发的小程序卡片进来，到店里坐坐、测个血压，记' + visit + '分；后来签了服务再记' + deal + '分。\n不用手输码，链接进来自动归到我这家门店。');
    wx.setClipboardData({ data: txt, success: () => wx.showToast({ title: '邀请文案已复制，发给街坊吧', icon: 'none' }) });
  },

  // 转发给微信好友（自愿分享，不强制、不给分享分）
  onShareAppMessage() {
    analytics.track('invite_share', { entry: this.data.activeTab });
    let inv = this.currentInvite();
    if (!inv.code) {
      try {
        const fallback = inv.kind === 'friend'
          ? wx.getStorageSync('viralMyInviteCode')
          : wx.getStorageSync('neighborInviteCode');
        if (fallback) {
          inv.code = fallback;
          inv.path = inv.kind === 'friend'
            ? '/pages/viral/landing/landing?uid=' + encodeURIComponent(fallback) + '&ch=group'
            : '/pages/referral/neighbor?code=' + encodeURIComponent(fallback);
        }
      } catch (e) {}
    }
    const p = this.data.p || {};
    const reg = Number(p.new_user && p.new_user.register) || 60;
    const title = inv.kind === 'friend'
      ? ('父母签到我收到，遇事一键能求助 · 点链接注册咱俩各得' + reg + '分')
      : '银龄时光增辉 · 社区养老服务，欢迎来坐坐';
    return {
      title,
      path: inv.path || '/pages/referral/neighbor',
      imageUrl: '/images/icons/xiaonuan_round.png',
    };
  },

  goViralCenter() {
    wx.navigateTo({ url: '/pages/viral/center/center' });
  },

  goStores() {
    wx.navigateTo({ url: '/pages/stores/stores' });
  },

  // ===== 落地页：好友邀请我（客户线）=====
  async loadJoinInfo(code) {
    this.setData({ loading: true });
    try {
      const d = await api.referralNeighborInfo(code);
      if (d && d.valid) {
        const p = this.data.p || {};
        this.setData({
          loading: false,
          joinValid: true,
          joinInviter: d.inviterName || '一位街坊',
          joinStore: d.storeName || '',
          joinReward: Number(p.lead && p.lead.visit) || d.rewardPoints || 100,
          joinOrderReward: Number(p.lead && p.lead.deal) || d.orderRewardPoints || 300,
        });
      } else {
        const reason = (d && d.reason) || '邀请链接不可用';
        this.setData({
          loading: false,
          joinValid: false,
          joinReason: reason.indexOf('邀请码') >= 0 ? '邀请链接已失效，请让好友重新转发' : reason,
        });
      }
    } catch (e) {
      this.setData({ loading: false, joinValid: false, joinReason: '网络异常，请稍后再试' });
    }
  },

  // 点「加入」：已登录直接绑定，未登录先去登录
  onJoin() {
    if (!this.data.joinValid || this.data.joined || this.data.joining) return;
    if (!api.checkLogin()) {
      try { wx.setStorageSync(PENDING_KEY, this.data.joinCode); } catch (e) {}
      this.setData({ needLogin: true });
      wx.navigateTo({ url: '/pages/login/login?from=neighbor' });
      return;
    }
    this.doBind();
  },

  // 登录后自动补绑定（不打扰用户）
  async tryBind() {
    if (!api.checkLogin()) return;
    const code = this.data.joinCode || '';
    if (!code) return;
    await this.doBind(true);
  },

  async doBind(silent) {
    const code = this.data.joinCode || '';
    if (!code || this.data.joining) return;
    this.setData({ joining: true });
    try {
      const d = await api.referralNeighborBind(code);
      analytics.track('invite_register', { entry: 'lead' });
      try { wx.removeStorageSync(PENDING_KEY); } catch (e) {}
      this.setData({ joined: true, joining: false, joinReward: (d && d.rewardPoints) || this.data.joinReward });
      if (!silent) {
        wx.showToast({ title: '已加入，积分到账', icon: 'success' });
      }
    } catch (e) {
      this.setData({ joining: false });
      if (!silent) {
        wx.showToast({ title: (e && e.message) || '加入失败，请稍后再试', icon: 'none' });
      }
    }
  },

  // 已加入后回首页
  goHome() {
    wx.switchTab({ url: '/pages/home/home' });
  },
});
