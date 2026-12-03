// pages/review/review.js
const api = require('../../utils/api');

// 2026-11-15 修复：WXML 不支持调用 Page 方法 getStarClass()，故星级恒全灰。
// 改为预计算每颗星的 class 数组供 WXML 直接按下标读取。
function starClasses(rating) {
  const t = Number(rating) || 0;
  return [1, 2, 3, 4, 5].map(n => n <= t ? 'star-active' : '');
}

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
    displayStars: ['', '', '', '', ''], // 只读模式星标 class
    inputStars: ['star-active', 'star-active', 'star-active', 'star-active', 'star-active'], // 编辑模式
  },

  // 保留兼容：仍可被 JS 内部调用，但 WXML 不再依赖它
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
        this.setData({
          review: data,
          rating: data.rating || 5,
          content: data.content || '',
          displayStars: starClasses(data.rating || 5),
        });
      }
    } catch (err) {
      console.error('获取评价失败:', err);
    }
  },

  // 设置评分
  setRating(e) {
    if (this.data.readonly) return;
    const rating = Number(e.currentTarget.dataset.star);
    this.setData({ rating, inputStars: starClasses(rating) });
  },

  hoverRating(e) {
    if (this.data.readonly) return;
    const hover = Number(e.currentTarget.dataset.star);
    this.setData({ hoverRating: hover, inputStars: starClasses(hover || this.data.rating) });
  },

  leaveRating() {
    if (this.data.readonly) return;
    this.setData({ hoverRating: 0, inputStars: starClasses(this.data.rating) });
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
