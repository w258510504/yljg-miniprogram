// pages/points-dynamic/points-dynamic.js
const api = require('../../utils/api');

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
      storeName: decodeURIComponent(storeName || '银龄时光'),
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
    return api.request({
      url: '/api/time-bank/records?page=1&pageSize=50',
      method: 'GET',
    }).then(res => {
      const records = res.list || res || [];
      // 计算今日积分
      const today = new Date().toISOString().split('T')[0];
      const todayRecords = records.filter(r => {
        const d = (r.created_at || '').split(' ')[0];
        return d === today;
      });
      const todayPoints = todayRecords.reduce((sum, r) => sum + (parseInt(r.points) || 0), 0);

      // 填充展示字段
      const displayRecords = records.slice(0, 20).map(r => ({
        ...r,
        user_name: r.user_name || this.maskName(r.user_name || '用户'),
        action_text: r.title ? '' : this.getActionText(r.type),
        icon: this.getIcon(r.type),
      }));

      this.setData({
        todayRecords,
        todayPoints,
        displayRecords,
        marqueeDuration: Math.max(15, records.length * 2),
      });
    }).catch(() => {
      // 无数据时显示空状态
      this.setData({ todayRecords: [], displayRecords: [], todayPoints: 0 });
    });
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
    wx.switchTab({ url: '/pages/home/home' });
  },
});
