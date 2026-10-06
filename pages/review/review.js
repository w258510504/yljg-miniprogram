// pages/review/review.js
const api = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "评价服务",
    orderId: null,
    readonly: false,
    rating: 5,
    content: '',
    submitting: false,
    review: null,
    hoverRating: 0,
  },

  // 替换 WXML 里的 item <= rating 避免 XML 解析器把 > 当成标签闭合
  getStarClass(item, ratingOrHover, hoverRating) {
    const threshold = hoverRating || ratingOrHover;
    return item <= threshold ? 'star-active' : '';
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    const orderId = options.orderId;
    const readonly = options.readonly === 'true';
    this.setData({ orderId, readonly });

    if (readonly) {
      this.loadReview(orderId);
    }
  },

  async loadReview(orderId) {
    try {
      const data = await api.getOrderReview(orderId);
      if (data) {
        this.setData({ review: data, rating: data.rating || 5, content: data.content || '' });
      }
    } catch (err) {
      console.error('获取评价失败:', err);
    }
  },

  // 设置评分
  setRating(e) {
    if (this.data.readonly) return;
    this.setData({ rating: e.currentTarget.dataset.star });
  },

  hoverRating(e) {
    if (this.data.readonly) return;
    this.setData({ hoverRating: e.currentTarget.dataset.star });
  },

  leaveRating() {
    if (this.data.readonly) return;
    this.setData({ hoverRating: 0 });
  },

  // 输入评价内容
  onInput(e) {
    this.setData({ content: e.detail.value });
  },

  // 提交评价
  async submitReview() {
    if (this.data.submitting) return;

    const { orderId, rating, content } = this.data;
    if (!rating) {
      wx.showToast({ title: '请选择评分', icon: 'none' });
      return;
    }
    if (!content.trim()) {
      wx.showToast({ title: '请填写评价内容', icon: 'none' });
      return;
    }

    this.setData({ submitting: true });
    try {
      await api.createReview({ order_id: orderId, rating, content });
      wx.showToast({ title: '评价成功', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 1500);
    } catch (err) {
      wx.showToast({ title: err.message || '评价失败', icon: 'none' });
    } finally {
      this.setData({ submitting: false });
    }
  },

  goBack() {
    wx.navigateBack();
  }

});
