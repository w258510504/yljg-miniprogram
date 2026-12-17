// pages/orders/orders.js
const api = require('../../utils/api');

Page({
  data: {
    orders: [],
    loading: true,
    currentTab: 'all',
  },

  onLoad() {
    this.loadOrders();
  },

  onShow() {
    this.loadOrders();
  },

  async loadOrders() {
    this.setData({ loading: true });
    try {
      const status = this.data.currentTab === 'all' ? '' : this.data.currentTab;
      const data = await api.getMyOrders(status);
      const rawList = (data && data.list) || data || [];
      const orders = rawList.map(o => ({
        id: o.id,
        storeName: o.store_name || '银龄守望者',
        goodsName: o.product_name || o.productName || '',
        product_name: o.product_name || '',
        product_image: o.product_image || '',
        points: o.total_points || o.points || 0,
        status: o.status,
        statusText: o.status === 'pending' ? '待处理' : o.status === 'paid' ? '已支付' : o.status === 'completed' ? '已完成' : o.status === 'verified' ? '已核销' : o.status === 'cancelled' ? '已取消' : o.status === 'refunded' ? '已退款' : '未知',
        createTime: this.formatTime(o.created_at),
        code: o.verify_code || o.code || '',
        reviewed: o.reviewed || false,
      }));
      this.setData({ orders, loading: false });
    } catch (err) {
      this.setData({ orders: [], loading: false });
    }
  },

  switchTab(e) {
    this.setData({ currentTab: e.currentTarget.dataset.tab });
    this.loadOrders();
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/order-detail/order-detail?id=${id}` });
  },

  formatTime(dateStr) {
    if (!dateStr) return '--';
    const d = new Date(dateStr);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  },

  onPullDownRefresh() {
    this.loadOrders().then(() => wx.stopPullDownRefresh());
  },
});
