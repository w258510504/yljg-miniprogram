// pages/points-dynamic/points-dynamic.js
const api = require('../../utils/api');
const identity = require('../../utils/identity');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "积分动态",
    storeName: '',
    storeId: '',
    todayRecords: [],
    todayPoints: 0,
    todayActivities: 0,
    displayRecords: [],
    marqueeDuration: 20,
  },

  onLoad(opts) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    const { storeName, storeId } = opts;
    this.setData({
      storeName: decodeURIComponent(storeName || '银龄守望者'),
      storeId: storeId || '',
    });
    this.loadData();
  },

  onShow() {
    this.loadData();
  },

  // 自动刷新
  onPullDownRefresh() {
    this.loadData().finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  loadData() {
    // 加载积分记录
    // 2026-11-17 修复 E：本页被店长/志愿者/社区共用，写死长者 token 会让非长者账号 401。
    return api.request(Object.assign({
      url: '/api/time-bank/records?page=1&pageSize=50',
      method: 'GET'
    }, api.pickToken())).then(res => {
      const records = res.list || res || [];
      // 2026-11-15 修复：原用纯 UTC 日期 new Date().toISOString()，凌晨 0-8 点
      // UTC 仍是前一天，导致大屏公示"今日积分"错。改用北京时间(+8h)。
      const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
      const todayRecords = records.filter(r => {
        const d = (r.created_at || '').split(' ')[0];
        return d === today;
      });
      const todayPoints = todayRecords.reduce((sum, r) => sum + (parseInt(r.points) || 0), 0);
      // 2026-11-15：进行中活动原恒为 0（只初始化未赋值）。用今日活动类记录数作为
      // 有意义的真实指标（避免展示写死的 0 误导公示）。
      const todayActivities = todayRecords.filter(r => r.type === 'activity' || r.title === '参加活动').length;

      // 填充展示字段
      const displayRecords = records.slice(0, 20).map(r => ({
        ...r,
        user_name: r.user_name || this.maskName(r.user_name || '用户'),
        action_text: r.title ? '' : this.getActionText(r.type),
        icon: this.getIcon(r.type),
        // 2026-12-04 裂变第4步：每笔标注来源线（签到/邀请/活动/义工），一眼看清分从哪来
        sourceLine: this.getSourceLine(r),
      }));
      const taggedToday = todayRecords.map(r => Object.assign({}, r, {
        sourceLine: this.getSourceLine(r),
        action_text: r.title ? '' : this.getActionText(r.type),
        icon: this.getIcon(r.type),
      }));

      this.setData({
        todayRecords,
        todayPoints,
        todayActivities,
        displayRecords,
        taggedToday,
        marqueeDuration: Math.max(15, records.length * 2),
      });
    }).catch(() => {
      // 无数据时显示空状态
      this.setData({ todayRecords: [], displayRecords: [], todayPoints: 0, todayActivities: 0 });
    });
  },

  // 2026-12-04：来源线归类，前端只做展示映射，不改任何分值
  getSourceLine(r) {
    const raw = String((r && (r.source || r.type || r.title)) || '').toLowerCase();
    if (/viral|referral|invite|邀请|推荐/.test(raw)) return '邀请线';
    if (/activity|活动/.test(raw)) return '活动线';
    if (/volunteer|义工|志愿服务|service_hour/.test(raw)) return '义工线';
    if (/signin|checkin|签到|peace/.test(raw)) return '签到线';
    if (/order|签单|成交/.test(raw)) return '签单线';
    return '其他';
  },

  getActionText(type) {
    const map = {
      checkin: '签到获得',
      signup: '注册获得',
      referral: '推荐获得',
      activity: '参加活动获得',
      volunteer: '志愿服务获得',
      manual: '管理发放',
    };
    return map[type] || '获得';
  },

  getIcon(type) {
    const map = {
      checkin: '✅',
      signup: '🎉',
      referral: '👥',
      activity: '🎪',
      volunteer: '🤝',
      manual: '⭐',
    };
    return map[type] || '💰';
  },

  maskName(name) {
    if (!name) return '用户';
    if (name.length <= 2) return name + '**';
    return name[0] + '**' + name[name.length - 1];
  },

  goBack() {
    // 返回：长者回首页，其他身份回「我的」，避免非长者被丢到长者首页
    identity.safeBack(1);
  },
});
