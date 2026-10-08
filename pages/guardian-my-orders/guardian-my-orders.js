// pages/guardian-my-orders/guardian-my-orders.js
// 用户端：我的陪诊 / 守望服务订单列表
const api = require('../../utils/api');

// 订单状态字典（与后端 guardian_orders.status 一一对应）
const STATUS_MAP = {
  pending_pay:      { text: '待确认', color: '#f59e0b', tip: '订单已提交，等待客服确认' },
  pending_assign:   { text: '待派单', color: '#f59e0b', tip: '正在为您匹配陪诊师' },
  pending_grab:     { text: '待接单', color: '#f59e0b', tip: '已发布，等待陪诊师接单' },
  service_assigned: { text: '已接单', color: '#3b82f6', tip: '陪诊师已接单，将按约定时间到位' },
  service_start:    { text: '服务中', color: '#10b981', tip: '陪诊师已签到，服务进行中' },
  pending_check:    { text: '待确认完成', color: '#8b5cf6', tip: '陪诊师已签退，等待总部核验' },
  check_rejected:   { text: '待处理', color: '#ef4444', tip: '服务核验未通过，客服将联系您' },
  completed:        { text: '已完成', color: '#16a34a', tip: '服务已完成，欢迎评价' },
  cancelled:        { text: '已取消', color: '#9ca3af', tip: '订单已取消' },
};

// 服务开始前可自行取消
const CANCELABLE = ['pending_pay', 'pending_assign', 'pending_grab', 'service_assigned'];
// 进行中（未结束）的状态
const ONGOING = ['pending_pay', 'pending_assign', 'pending_grab', 'service_assigned', 'service_start', 'pending_check', 'check_rejected'];

Page({
  data: {
    tabs: [
      { key: 'all', label: '全部' },
      { key: 'ongoing', label: '进行中' },
      { key: 'completed', label: '已完成' },
      { key: 'cancelled', label: '已取消' },
    ],
    currentTab: 'all',
    orders: [],
    shown: [],
    loading: true,
  },

  onLoad() {
    this.loadOrders();
  },

  onShow() {
    this.loadOrders();
  },

  onPullDownRefresh() {
    this.loadOrders().then(() => wx.stopPullDownRefresh());
  },

  // ===== 拉取订单 =====
  async loadOrders() {
    this.setData({ loading: true });
    try {
      const res = await api.guardianMyBookings(1, 50);
      const list = (res && res.list) || (Array.isArray(res) ? res : []);
      const orders = list.map(o => this.decorate(o));
      this.setData({ orders, loading: false });
      this.applyFilter();
    } catch (err) {
      console.error('加载陪诊订单失败:', err);
      this.setData({ orders: [], shown: [], loading: false });
      if (err && err.code === 401) {
        wx.showToast({ title: '请先登录后查看', icon: 'none' });
      }
    }
  },

  // ===== 把后端字段加工成页面可用结构 =====
  decorate(o) {
    const st = STATUS_MAP[o.status] || { text: o.status || '未知', color: '#9ca3af', tip: '' };
    // 预约时间：优先用后端合并好的 scheduled_at，其次用 health_data 里的日期时间
    let scheduledText = '待确认';
    if (o.scheduled_at) {
      scheduledText = this.fmtDateTime(o.scheduled_at);
    } else if (o.appointment_date) {
      scheduledText = `${o.appointment_date} ${o.appointment_time || ''}`.trim();
    }
    const price = (o.final_price === 0 || o.final_price) ? `¥${parseFloat(o.final_price).toFixed(2)}` : '';
    return {
      id: o.id,
      orderNo: o.order_no || '',
      serviceName: o.service_name || '陪诊服务',
      status: o.status,
      statusText: st.text,
      statusColor: st.color,
      statusTip: st.tip,
      patientName: o.patient_name || '',
      hospital: o.hospital_name || '',
      department: o.department || '',
      address: o.service_address || '',
      phone: o.elder_phone || '',
      scheduledText,
      price,
      guardianName: o.guardian_name || '',
      guardianPhone: o.guardian_phone || '',
      rating: o.elder_rating || 0,
      rated: !!o.elder_rating,
      canCancel: CANCELABLE.indexOf(o.status) >= 0,
      canReview: o.status === 'completed' && !o.elder_rating,
      createTime: this.fmtDateTime(o.created_at),
    };
  },

  fmtDateTime(v) {
    if (!v) return '';
    const d = new Date(v);
    if (isNaN(d.getTime())) return String(v).slice(0, 16).replace('T', ' ');
    const p = n => (n < 10 ? '0' + n : '' + n);
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  // ===== Tab 切换 =====
  switchTab(e) {
    this.setData({ currentTab: e.currentTarget.dataset.key }, () => this.applyFilter());
  },

  applyFilter() {
    const tab = this.data.currentTab;
    let shown = this.data.orders;
    if (tab === 'ongoing') {
      shown = shown.filter(o => ONGOING.indexOf(o.status) >= 0);
    } else if (tab === 'completed') {
      shown = shown.filter(o => o.status === 'completed');
    } else if (tab === 'cancelled') {
      shown = shown.filter(o => o.status === 'cancelled');
    }
    this.setData({ shown });
  },

  // ===== 交互 =====
  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/guardian-order-detail/guardian-order-detail?id=${id}` });
  },

  goReview(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/guardian-order-detail/guardian-order-detail?id=${id}&review=1` });
  },

  async cancelOrder(e) {
    const id = e.currentTarget.dataset.id;
    const order = this.data.orders.find(o => String(o.id) === String(id));
    const confirm = await new Promise(resolve => {
      wx.showModal({
        title: '取消预约',
        content: `确定要取消「${(order && order.serviceName) || '该服务'}」的预约吗？`,
        confirmText: '确定取消',
        cancelText: '再想想',
        success: res => resolve(res.confirm),
        fail: () => resolve(false),
      });
    });
    if (!confirm) return;

    wx.showLoading({ title: '处理中', mask: true });
    try {
      await api.cancelGuardianBooking(id, '用户主动取消');
      wx.hideLoading();
      wx.showToast({ title: '已取消', icon: 'success' });
      this.loadOrders();
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: (err && err.message) || '取消失败', icon: 'none' });
    }
  },

  callGuardian(e) {
    const phone = e.currentTarget.dataset.phone;
    if (phone) wx.makePhoneCall({ phoneNumber: String(phone) });
  },

  goBooking() {
    wx.navigateTo({ url: '/pages/guardian/guardian/guardian' });
  },
});
