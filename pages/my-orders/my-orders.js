// pages/my-orders/my-orders.js
const api = require('../../utils/api');

Page({
  data: {
    currentTab: 'all',
    tabs: [
      { key: 'all', label: '全部' },
      { key: 'pending', label: '待服务' },
      { key: 'review', label: '待评价' },
      { key: 'completed', label: '已完成' },
    ],
    orders: [],
    loading: true,
  },

  onLoad() {
    this.loadOrders();
  },

  onShow() {
    this.loadOrders();
  },

  onPullDownRefresh() {
    this.loadOrders().then(() => {
      wx.stopPullDownRefresh();
    });
  },

  // ===== 加载订单列表 =====
  async loadOrders() {
    this.setData({ loading: true });
    try {
      const status = this.data.currentTab === 'all' ? '' : this.data.currentTab;
      const res = await api.request({ url: `/api/order/list?status=${status}`, method: 'GET' });
      const list = (res && res.list) || (res && res.orders) || res || [];
      const orders = list.map(o => ({
        id: o.id,
        orderNo: o.order_no || o.orderNo || '',
        serviceName: o.service_name || o.serviceName || o.product_name || '养老服务',
        serviceDesc: o.service_desc || o.serviceDesc || o.remark || '',
        serviceIcon: this.getServiceIcon(o.service_name || o.serviceName || o.type),
        amount: o.amount ? `¥${parseFloat(o.amount).toFixed(2)}` : '',
        points: o.points || o.total_points || 0,
        status: o.status,
        statusText: this.getStatusText(o.status),
        createTime: this.formatTime(o.created_at || o.createTime || o.create_time),
        reviewed: o.reviewed || false,
        canCancel: o.status === 'pending' || o.status === 'pending_service',
      }));
      // 非全部Tab时前端筛选（后端可能不支持全部返回）
      const filtered = this.filterOrders(orders, this.data.currentTab);
      this.setData({ orders: filtered, loading: false });
    } catch (err) {
      console.error('加载订单失败:', err);
      this.loadFallbackData();
    }
  },

  // ===== 前端按状态筛选 =====
  filterOrders(orders, tab) {
    if (tab === 'all') return orders;
    if (tab === 'review') {
      // "待评价"：已完成但未评价
      return orders.filter(o => o.status === 'completed' && !o.reviewed);
    }
    return orders.filter(o => o.status === tab);
  },

  // ===== 状态文本映射 =====
  getStatusText(status) {
    const map = {
      'pending': '待服务',
      'pending_service': '待服务',
      'confirmed': '已确认',
      'in_progress': '服务中',
      'completed': '已完成',
      'cancelled': '已取消',
      'refunded': '已退款',
    };
    return map[status] || '未知';
  },

  // ===== 服务图标 =====
  getServiceIcon(name) {
    const type = (name || '').toLowerCase();
    if (type.includes('保洁') || type.includes('清洁') || type.includes('打扫')) return '🧹';
    if (type.includes('家政') || type.includes('保洁')) return '💓';
    if (type.includes('陪聊') || type.includes('陪伴') || type.includes('兴趣')) return '💆';
    if (type.includes('洗衣') || type.includes('整理')) return '🚿';
    if (type.includes('配餐') || type.includes('送餐') || type.includes('做饭') || type.includes('餐饮')) return '🍱';
    if (type.includes('陪同') || type.includes('出行')) return '🏥';
    if (type.includes('陪伴') || type.includes('聊天') || type.includes('陪护')) return '💬';
    if (type.includes('代办') || type.includes('跑腿') || type.includes('购物')) return '🏃';
    return '📋';
  },

  // ===== 格式化时间 =====
  formatTime(dateStr) {
    if (!dateStr) return '--';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  },

  // ===== 降级数据 =====
  loadFallbackData() {
    const orders = [
      {
        id: '1', orderNo: 'DD20260627001', serviceName: '上门助洁服务',
        serviceDesc: '专业保洁人员上门打扫', serviceIcon: '🧹',
        amount: '¥68.00', points: 680, status: 'pending', statusText: '待服务',
        createTime: '2026-06-27 10:30', reviewed: false, canCancel: true,
      },
      {
        id: '3', orderNo: 'DD20260620003', serviceName: '家政保洁服务',
        serviceDesc: '深度打扫，3小时', serviceIcon: '🧹',
        amount: '¥128.00', points: 1280, status: 'completed', statusText: '已完成',
        createTime: '2026-06-20 09:00', reviewed: false, canCancel: false,
      },
      {
        id: '4', orderNo: 'DD20260618004', serviceName: '爱心陪伴服务',
        serviceDesc: '志愿者上门陪伴聊天', serviceIcon: '💬',
        amount: '¥0.00', points: 0, status: 'completed', statusText: '已完成',
        createTime: '2026-06-18 15:00', reviewed: true, canCancel: false,
      },
      {
        id: '5', orderNo: 'DD20260615005', serviceName: '营养配餐服务',
        serviceDesc: '午餐配送+营养搭配', serviceIcon: '🍱',
        amount: '¥38.00', points: 380, status: 'cancelled', statusText: '已取消',
        createTime: '2026-06-15 11:00', reviewed: false, canCancel: false,
      },
    ];
    const filtered = this.filterOrders(orders, this.data.currentTab);
    this.setData({ orders: filtered, loading: false });
  },

  // ===== 切换Tab =====
  onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    this.setData({ currentTab: tab, loading: true });
    this.loadOrders();
  },

  goBack() {
    wx.navigateBack({ delta: 1, fail: () => wx.switchTab({ url: '/pages/home/home' }) });
  },

  // ===== 查看订单详情 =====
  goOrderDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/order-detail/order-detail?id=${id}` });
  },

  // ===== 取消订单 =====
  onCancelOrder(e) {
    const { id, no } = e.currentTarget.dataset;
    wx.showModal({
      title: '确认取消',
      content: `确定要取消订单 ${no || ''} 吗？`,
      confirmText: '确认取消',
      confirmColor: '#ff3b30',
      success: (res) => {
        if (res.confirm) {
          this.doCancelOrder(id);
        }
      },
    });
  },

  async doCancelOrder(orderId) {
    wx.showLoading({ title: '取消中...' });
    try {
      await api.request({
        url: `/api/order/${orderId}/cancel`,
        method: 'POST'
      });
      wx.hideLoading();
      wx.showToast({ title: '订单已取消', icon: 'success' });
      this.loadOrders();
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: err.message || '取消失败', icon: 'none' });
    }
  },

  // ===== 去评价 =====
  onRateOrder(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/review/review?orderId=${id}&from=my-orders` });
  },

  // ===== 再次预约 =====
  onReOrder(e) {
    wx.showToast({ title: '正在跳转...', icon: 'none' });
    setTimeout(() => {
      wx.switchTab({ url: '/pages/home/home' });
    }, 500);
  },
});
