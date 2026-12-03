// pages/peace-signin/peace-signin.js
// 每日平安签到（复刻「在吗在吗」报平安钩子）：一键报平安 → 得积分 → 商城兑换
const api = require('../../utils/api');
const dailyCheckin = require('../../utils/daily-checkin');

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
    showAward: false,
    awardPoints: 0,
    awardTotal: 0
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
    if (this.data.signedToday) {
      wx.showToast({ title: dailyCheckin.signedTip(this.data.signedSource), icon: 'none' });
      return;
    }
    if (this.data.signing) return;
    this.setData({ signing: true });
    try {
      // 2026-11-05 收敛：提交前复查，防止页面停留期间在「时间存折」已签过
      const today = await dailyCheckin.getTodayStatus();
      if (today.signed) {
        this.setData({ signedToday: true, signedSource: today.source });
        wx.showToast({ title: dailyCheckin.signedTip(today.source), icon: 'none' });
        return;
      }
      const res = await api.peaceSignin({});
      const got = (res && res.points) || 5;
      // 方案第一阶段：签到成功弹出积分到账动画（带数字）+ 去时间存折引导
      this.setData({ showAward: true, awardPoints: got, awardTotal: (res && res.balance) || this.data.totalPoints + got });
      this.loadStatus();
      this.trySubscribe(); // 签到后引导授权（攒订阅次数）
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '签到失败，请稍后再试', icon: 'none' });
    } finally {
      this.setData({ signing: false });
    }
  },

  // 关闭到账弹窗
  closeAward() {
    this.setData({ showAward: false });
  },

  // 到账弹窗 → 直达时间存折（方案：积分已存入时间银行，攒够可换上门服务）
  goPassbookFromAward() {
    this.setData({ showAward: false });
    wx.navigateTo({ url: '/pages/time-passbook/time-passbook' });
  },

  // 引导订阅（签到后弹授权，一次性订阅攒发送次数）
  async trySubscribe() {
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

  // 紧急求助
  goSOS() {
    wx.navigateTo({ url: '/pages/emergency/sos/sos' });
  }
});
