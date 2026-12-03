// pages/staff-orders/staff-orders.js
const api = require('../../utils/api');
const { formatDate } = require('../../utils/util');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "订单管理",
    selectedDate: '',
    orders: [],
    totalCount: 0,
    totalPoints: 0
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    const today = formatDate(new Date());
    this.setData({ selectedDate: today });
    this.loadOrders(today);
  },

  onShow() {
    this.loadOrders(this.data.selectedDate);
  },

  // 日期选择
  onDateChange(e) {
    const date = e.detail.value;
    this.setData({ selectedDate: date });
    this.loadOrders(date);
  },

  // 回到今天
  goToday() {
    const today = formatDate(new Date());
    this.setData({ selectedDate: today });
    this.loadOrders(today);
  },

  // 加载订单
  async loadOrders(date) {
    try {
      wx.showLoading({ title: '加载中...' });
      // 2026-11-15 修复：原写死 staffGetVerifyHistory(1,100)，date=1 恒不变，切日期无效。
      // 该函数只收一个 date 参数，第二个参数本来就被忽略。
      const res = await api.staffGetVerifyHistory(date);
      // api.request 已解包：res 是数组，或 { list: [...] }
      const orders = Array.isArray(res) ? res : ((res && (res.list || res.data)) || []);
      const totalCount = orders.length;
      const totalPoints = orders.reduce((sum, order) => sum + (order.points || 0), 0);

      this.setData({
        orders: orders.map(order => ({
          ...order,
          verifyTime: this.formatTime(order.verifyTime)
        })),
        totalCount,
        totalPoints
      });
    } catch (err) {
      console.error('加载订单失败:', err);
      wx.showToast({ title: '网络错误', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },

  // 格式化时间
  formatTime(timeStr) {
    if (!timeStr) return '';
    const d = new Date(timeStr);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
  },

  goBack() {
    wx.navigateBack();
  }

});
