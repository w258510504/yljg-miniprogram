// pages/order-detail/order-detail.js
const api = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "订单详情",
    orderId: null,
    order: null,
    store: null,
    timeline: [],
    review: null,
    reviewStars: ['', '', '', '', ''], // 2026-11-15：WXML 不支持调用方法，预计算星级 class
    loading: true,
  },

  // 保留兼容，WXML 不再依赖
  getStarClass(item, rating) {
    return item <= rating ? 'star-active' : '';
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    this.setData({ orderId: options.id });
    this.loadDetail(options.id);
  },

  async loadDetail(orderId) {
    this.setData({ loading: true });
    try {
      const data = await api.getOrderDetail(orderId);
      // 处理时间线状态文字和图标
      const timeline = (data.timeline || []).map(item => ({
        ...item,
        timeText: this.formatTime(item.time),
        iconType: this.getIconType(item.status),
        isLast: false,
      }));
      if (timeline.length > 0) timeline[timeline.length - 1].isLast = true;

      // 处理订单状态文字
      const order = data.order || {};
      order.statusText = this.getStatusText(order.status);
      order.createTimeText = this.formatTime(order.created_at);

      const rating = (data.review && data.review.rating) || 0;
      const reviewStars = [1, 2, 3, 4, 5].map(n => n <= rating ? 'star-active' : '');
      this.setData({
        order,
        store: data.store,
        timeline,
        review: data.review,
        reviewStars,
        loading: false,
      });
    } catch (err) {
      console.error('获取订单详情失败:', err);
      wx.showToast({ title: '加载失败', icon: 'none' });
      this.setData({ loading: false });
    }
  },

  getStatusText(status) {
    const map = {
      'pending': '待处理',
      'paid': '已支付',
      'completed': '已完成',
      'verified': '已核销',
      'cancelled': '已取消',
      'refunded': '已退款',
    };
    return map[status] || status || '未知';
  },

  getIconType(status) {
    const map = {
      'pending': 'clock',
      'paid': 'success',
      'completed': 'success',
      'verified': 'success',
      'cancelled': 'close',
      'refunded': 'close',
    };
    return map[status] || 'clock';
  },

  // 取消订单
  cancelOrder() {
    wx.showModal({
      title: '确认取消',
      content: '取消后积分将返还到账户，确定取消吗？',
      success: async (res) => {
        if (res.confirm) {
          try {
            await api.cancelOrder(this.data.orderId);
            wx.showToast({ title: '已取消', icon: 'success' });
            this.loadDetail(this.data.orderId);
          } catch (err) {
            wx.showToast({ title: err.message || '取消失败', icon: 'none' });
          }
        }
      }
    });
  },

  // 确认完成
  confirmOrder() {
    wx.showModal({
      title: '确认完成',
      content: '确认服务已完成？',
      success: async (res) => {
        if (res.confirm) {
          try {
            await api.confirmOrder(this.data.orderId);
            wx.showToast({ title: '已确认', icon: 'success' });
            this.loadDetail(this.data.orderId);
          } catch (err) {
            wx.showToast({ title: err.message || '确认失败', icon: 'none' });
          }
        }
      }
    });
  },

  // 去评价
  goReview() {
    wx.navigateTo({ url: `/pages/review/review?orderId=${this.data.orderId}` });
  },

  // 查看评价
  viewReview() {
    wx.navigateTo({ url: `/pages/review/review?orderId=${this.data.orderId}&readonly=true` });
  },

  // 拨打门店电话
  callStore() {
    if (this.data.store && this.data.store.phone) {
      wx.makePhoneCall({ phoneNumber: this.data.store.phone });
    }
  },

  formatTime(dateStr) {
    if (!dateStr) return '--';
    const d = new Date(dateStr);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
  },

  goBack() {
    wx.navigateBack();
  }

});
