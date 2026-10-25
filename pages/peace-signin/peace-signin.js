// pages/peace-signin/peace-signin.js
// 每日平安签到（复刻「在吗在吗」报平安钩子）：一键报平安 → 得积分 → 商城兑换
const api = require('../../utils/api');

Page({
  data: {
    signedToday: false,
    continuousDays: 0,
    points: 0,
    totalPoints: 0,
    calendar: [],
    loading: true,
    signing: false
  },

  onShow() {
    this.loadStatus();
  },

  async loadStatus() {
    this.setData({ loading: true });
    try {
      const [status, cal] = await Promise.all([
        api.getPeaceSigninStatus(),
        api.getPeaceSigninCalendar(7)
      ]);
      this.setData({
        signedToday: !!status.signedToday,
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
      wx.showToast({ title: '今天已经报平安啦', icon: 'none' });
      return;
    }
    if (this.data.signing) return;
    this.setData({ signing: true });
    try {
      const res = await api.peaceSignin({});
      wx.showToast({ title: (res && res.message) || '报平安成功', icon: 'success' });
      this.loadStatus();
      this.trySubscribe(); // 签到后引导授权（攒订阅次数）
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '签到失败，请稍后再试', icon: 'none' });
    } finally {
      this.setData({ signing: false });
    }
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
