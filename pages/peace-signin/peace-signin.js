// pages/peace-signin/peace-signin.js
// 每日平安签到（复刻「在吗在吗」报平安钩子）：一键报平安 → 得积分 → 商城兑换
const api = require('../../utils/api');
const dailyCheckin = require('../../utils/daily-checkin');
const analytics = require('../../utils/analytics');
const cache = require('../../utils/cache');
const app = getApp();

Page({
  // 空函数：弹窗面板阻止点击冒泡到遮罩层（2026-11-28 修复弹窗误触关闭）
  noop() {},

  data: {
    signedToday: false,
    continuousDays: 0,
    points: 0,
    totalPoints: 0,
    calendar: [],
    loading: true,
    signing: false,
    signedSource: '',
    // 统一签到结果弹窗（2026-12-04 裂变第2步，替换原 award 弹窗）
    showSignResult: false,
    srGot: 5,
    srTotal: 0,
    srDays: 0,
    srAlready: false,
    // 2026-12-07 平安卡碰一碰/扫码落地：卡片校验结果提示
    cardTip: ''
  },

  // 平安卡碰一碰（NFC Scheme query=token）或扫码（小程序码 scene=token）进页
  onLoad(options) {
    const raw = (options && (options.token || options.scene)) || '';
    let token = '';
    try { token = decodeURIComponent(raw); } catch (e) { token = raw; }
    if (!token) return;
    api.peaceCardTap(token).then((card) => {
      if (!card || !card.cardNo) return;
      const who = card.userName ? (' · ' + card.userName) : '';
      const where = card.community ? (' · ' + card.community) : '';
      this.setData({
        cardTip: '平安卡 ' + card.cardNo + who + where + (card.bound ? ' · 已绑定' : ' · 待绑定老人')
      });
    }).catch(() => { /* 卡片校验失败不阻断报平安主流程 */ });
  },

  onShow() {
    this.loadStatus();
  },

  async loadStatus() {
    this.setData({ loading: true });
    try {
      const [status, cal, today] = await Promise.all([
        api.getPeaceSigninStatus(),
        api.getPeaceSigninCalendar(7),
        dailyCheckin.getTodayStatus()
      ]);
      this.setData({
        // 2026-11-05 签到收敛：两个入口共用同一个「今日已签到」事实
        signedToday: today.signed || !!status.signedToday,
        signedSource: today.source || '',
        continuousDays: status.continuousDays || 0,
        points: status.points || 0,
        totalPoints: status.totalPoints || 0,
        calendar: this.buildCalendar(cal.signedDates || []),
        loading: false
      });
    } catch (err) {
      // 未登录 / 网络异常时静默降级，不打扰长者
      this.setData({ loading: false });
    }
  },

  // 生成最近 7 天日历（含今天）
  buildCalendar(signedDates) {
    const set = new Set(signedDates);
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    const list = [];
    const today = this.todayStr();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() + 8 * 3600 * 1000 - i * 86400000);
      const ds = d.toISOString().slice(0, 10);
      list.push({
        date: ds,
        day: String(d.getUTCDate()).padStart(2, '0'),
        weekday: weekdays[d.getUTCDay()],
        signed: set.has(ds),
        isToday: ds === today
      });
    }
    return list;
  },

  todayStr() {
    return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  },

  // 一键报平安
  async doSignin() {
    // 2026-12-04 已签过不再只弹 toast：引导邀 1 位街坊 = 60 分
    if (this.data.signedToday) {
      this.setData({ showSignResult: true, srAlready: true, srTotal: Number(this.data.totalPoints) || 0, srDays: Number(this.data.continuousDays) || 0 });
      return;
    }
    if (this.data.signing) return;
    this.setData({ signing: true });
    try {
      // 2026-11-05 收敛：提交前复查，防止页面停留期间在「时间存折」已签过
      const today = await dailyCheckin.getTodayStatus();
      if (today.signed) {
        this.setData({ signedToday: true, signedSource: today.source, showSignResult: true, srAlready: true, srTotal: Number(this.data.totalPoints) || 0, srDays: Number(this.data.continuousDays) || 0 });
        return;
      }
      const res = await api.peaceSignin({});
      // 2026-12-04 埋点：被邀请人首次签到 = 邀请激活
      analytics.track('invite_first_signin', {});
      const got = Number((res && res.points) || 5);
      // 2026-12-04 统一结果弹窗：+5 → 目标差多少 → 邀请 or 商城（不再只引去时间存折）
      this.setData({
        showSignResult: true,
        srAlready: false,
        srGot: got,
        srTotal: Number((res && res.balance) || 0) || Number(this.data.totalPoints) + got,
        srDays: Number(this.data.continuousDays) || 1,
      });
      this.loadStatus();
      this.trySubscribe(); // 签到后引导授权（攒订阅次数）
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '签到失败，请稍后再试', icon: 'none' });
    } finally {
      this.setData({ signing: false });
    }
  },

  // ===== 统一签到结果弹窗（2026-12-04）=====
  onSRInvite() {
    this.setData({ showSignResult: false });
    wx.navigateTo({ url: '/pages/referral/neighbor' });
  },

  onSRRedeem() {
    this.setData({ showSignResult: false });
    wx.switchTab({ url: '/pages/market/market' });
  },

  onSRClose() {
    this.setData({ showSignResult: false });
  },

  // 引导订阅（签到后弹授权，一次性订阅攒发送次数）
  // 2026-12-04：全局只问一次；问过（含拒绝）就写缓存，不再反复打扰
  async trySubscribe() {
    if (cache.get('subscribe_asked_once', { default: false }) === true) return;
    cache.set('subscribe_asked_once', true, { version: 1 });
    try {
      const res = await api.getWxTemplates();
      const list = (res && res.list) || [];
      const tmplIds = list.map(t => t.templateId).filter(Boolean);
      if (!tmplIds.length) return;
      const authRes = await api.subscribeMessage(tmplIds);
      const accepted = tmplIds.filter(tid => authRes[tid] === 'accept');
      if (accepted.length) {
        await api.reportSubscribe(accepted);
      }
    } catch (e) {
      console.error('订阅引导失败:', e);
    }
  },

  // 去商城兑换
  goMarket() {
    wx.switchTab({ url: '/pages/market/market' });
  },

  // 分享给家人：统一口号，和首页/求助页一致
  onShareAppMessage() {
    const u = (app.globalData && app.globalData.userInfo) || {};
    return {
      title: '父母签到我收到，遇事一键能求助',
      path: `/pages/family-bind/family-bind?elderId=${u.id || ''}&elderName=${encodeURIComponent(u.name || '')}`,
    };
  },

  // 紧急求助
  goSOS() {
    wx.navigateTo({ url: '/pages/emergency/sos/sos' });
  }
});
