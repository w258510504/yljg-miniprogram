// pages/referral/neighbor - 邀请街坊（同店裂变，一级）
// 两种模式：
//   1) 不带 code 进入 → 我的邀请页：生成邀请码、转发给微信好友、看已邀请记录
//   2) 带 code 进入   → 落地页：展示邀请人与门店，点「加入」完成绑定并拿积分
// 合规：奖励只跟"真实注册绑定"挂钩，点了分享不给分；不做分享任务墙、不做多级。
const api = require('../../utils/api');

const PENDING_KEY = 'neighborPendingCode';   // 待绑定的邀请码（登录/注册后回来自动完成）

Page({
  data: {
    mode: 'mine',          // mine 我的邀请 / join 好友邀请我
    loading: true,
    needLogin: false,

    // 我的邀请
    inviteCode: '',
    storeName: '',
    needStore: false,       // 还没绑定门店 → 提示去【我的店铺】选一家，街坊才能自动归到同一家
    invitedCount: 0,
    totalReward: 0,
    rewardPoints: 100,        // 基础奖励：街坊注册绑定成功（后台可调）
    totalOrderReward: 0,      // 签单奖励累计
    orderRewardPoints: 300,   // 签单奖励：街坊签约成交（后台可调）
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

  // ===== 我的邀请 =====
  async loadMine() {
    if (!api.checkLogin()) {
      this.setData({ loading: false, needLogin: true });
      return;
    }
    try {
      let d = await api.referralNeighborMine();
      // 2026-12-03 老吴：「邀请码生成不出来」。
      // 根因：/mine 只查表不建码 —— 从没邀请过的人表里没记录 → inviteCode 为空 → 永远卡「生成中...」。
      // 现在后端 /mine 已会自动补建；这里再兜一层：万一仍为空，主动调 create。
      if (!d || !d.inviteCode) {
        try {
          const c = await api.referralNeighborCreate();
          if (c && c.inviteCode) {
            d = Object.assign({}, d || {}, {
              inviteCode: c.inviteCode,
              storeName: (c && c.storeName) || (d && d.storeName) || '',
              needStore: (c && c.needStore) || false,
            });
          }
        } catch (e2) {
          console.warn('[neighbor] 生成邀请码失败:', e2 && e2.message);
        }
      }
      // 邀请码缓存到本地：分享卡片、海报、复制都用它，页面再开也能直接显示
      const code = (d && d.inviteCode) || '';
      if (code) { try { wx.setStorageSync('neighborInviteCode', code); } catch (e3) {} }
      this.setData({
        loading: false,
        needLogin: false,
        inviteCode: code,
        storeName: (d && d.storeName) || '',
        needStore: !!(d && d.needStore),
        invitedCount: (d && d.invitedCount) || 0,
        totalReward: (d && d.totalReward) || 0,
        rewardPoints: (d && d.rewardPoints) || 100,
        totalOrderReward: (d && d.totalOrderReward) || 0,
        orderRewardPoints: (d && d.orderRewardPoints) || 300,
        list: (d && d.list) || [],
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: (e && e.message) || '加载失败', icon: 'none' });
    }
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login?from=neighbor' });
  },

  copyCode() {
    if (!this.data.inviteCode) return;
    wx.setClipboardData({
      data: this.data.inviteCode,
      success: () => wx.showToast({ title: '邀请码已复制', icon: 'none' }),
    });
  },

  // 转发给微信好友（只转发，不强制、不给分）
  onShareAppMessage() {
    // 2026-12-03：码可能还没加载完 → 用本地缓存兜底，避免分享出去是空链接
    let code = this.data.inviteCode || '';
    if (!code) { try { code = wx.getStorageSync('neighborInviteCode') || ''; } catch (e) {} }
    const pts = this.data.rewardPoints || 100;
    const oPts = this.data.orderRewardPoints || 300;
    return {
      title: '我在银龄时光增辉养老社区，想请你一起来（你我各得' + pts + '积分）',
      path: '/pages/referral/neighbor?code=' + encodeURIComponent(code),
      imageUrl: '/images/icons/xiaonuan_round.png',
    };
  },

  // ===== 落地页：好友邀请我 =====
  async loadJoinInfo(code) {
    this.setData({ loading: true });
    try {
      const d = await api.referralNeighborInfo(code);
      if (d && d.valid) {
        this.setData({
          loading: false,
          joinValid: true,
          joinInviter: d.inviterName || '一位街坊',
          joinStore: d.storeName || '',
          joinReward: d.rewardPoints || 100,
          joinOrderReward: d.orderRewardPoints || 300,
        });
      } else {
        this.setData({ loading: false, joinValid: false, joinReason: (d && d.reason) || '邀请码不可用' });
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
