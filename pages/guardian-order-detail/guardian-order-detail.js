// pages/guardian-order-detail/guardian-order-detail.js
// 用户端：陪诊/守望服务订单详情 + 评价
const api = require('../../utils/api');

const STATUS_MAP = {
  pending_pay:      { text: '待确认', color: '#f59e0b', tip: '订单已提交，等待客服确认' },
  pending_assign:   { text: '待派单', color: '#f59e0b', tip: '正在为您匹配陪诊师' },
  pending_grab:     { text: '待接单', color: '#f59e0b', tip: '已发布，等待陪诊师接单' },
  service_assigned: { text: '已接单', color: '#3b82f6', tip: '陪诊师已接单，请保持电话畅通' },
  service_start:    { text: '服务中', color: '#10b981', tip: '陪诊师已签到，服务进行中' },
  pending_check:    { text: '待确认完成', color: '#8b5cf6', tip: '陪诊师已签退，等待总部核验' },
  check_rejected:   { text: '待处理', color: '#ef4444', tip: '服务核验未通过，客服将联系您' },
  completed:        { text: '已完成', color: '#16a34a', tip: '服务已完成，感谢您的信任' },
  cancelled:        { text: '已取消', color: '#9ca3af', tip: '订单已取消' },
};

const CANCELABLE = ['pending_pay', 'pending_assign', 'pending_grab', 'service_assigned'];

Page({
  data: {
    id: 0,
    loading: true,
    order: null,
    // 进度时间轴
    steps: [],
    // 评价
    showReview: false,
    rating: 5,
    ratingText: '非常满意',
    comment: '',
    submitting: false,
    starList: [1, 2, 3, 4, 5],
  },

  onLoad(options) {
    const id = parseInt(options.id || 0);
    this.setData({ id });
    if (!id) {
      wx.showToast({ title: '订单不存在', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 1200);
      return;
    }
    this.loadDetail().then(() => {
      if (options.review === '1') this.openReview();
    });
  },

  onPullDownRefresh() {
    this.loadDetail().then(() => wx.stopPullDownRefresh());
  },

  // ===== 加载详情 =====
  async loadDetail() {
    try {
      const res = await api.guardianBookingDetail(this.data.id);
      const order = this.buildOrder(res || {});
      this.setData({ order, loading: false, steps: this.buildSteps(res || {}) });
    } catch (err) {
      console.error('加载订单详情失败:', err);
      this.setData({ loading: false });
      wx.showToast({ title: (err && err.message) || '加载失败', icon: 'none' });
    }
  },

  buildOrder(o) {
    const st = STATUS_MAP[o.status] || { text: o.status || '未知', color: '#9ca3af', tip: '' };
    return {
      id: o.id,
      orderNo: o.order_no || '',
      serviceName: o.service_name || '陪诊服务',
      serviceCategory: o.service_category || '',
      durationMinutes: o.duration_minutes || '',
      status: o.status,
      statusText: st.text,
      statusColor: st.color,
      statusTip: st.tip,
      patientName: o.patient_name || '',
      patientPhone: o.elder_phone || '',
      hospital: o.hospital_name || '',
      department: o.department || '',
      address: o.service_address || '',
      scheduledText: o.scheduled_at
        ? this.fmtDateTime(o.scheduled_at)
        : (`${o.appointment_date || ''} ${o.appointment_time || ''}`.trim() || '待确认'),
      remarks: o.remarks || '',
      guardianName: o.guardian_name || '',
      guardianPhone: o.guardian_phone || '',
      guardianAvatar: o.guardian_avatar || '',
      serviceReport: o.service_report || '',
      price: (o.final_price === 0 || o.final_price) ? `¥${parseFloat(o.final_price).toFixed(2)}` : '',
      createTime: this.fmtDateTime(o.created_at),
      rating: o.elder_rating || 0,
      comment: o.elder_comment || '',
      rated: !!o.elder_rating,
      canCancel: CANCELABLE.indexOf(o.status) >= 0,
      canReview: o.status === 'completed' && !o.elder_rating,
    };
  },

  // ===== 服务进度时间轴 =====
  buildSteps(o) {
    const mk = (label, time, fallback) => ({ label, time: time ? this.fmtDateTime(time) : '', done: !!time, hint: fallback || '' });
    const steps = [
      mk('提交预约', o.created_at),
    ];
    // 接单时间：优先 grabbed_at（抢单）/ assigned_at（派单）
    const acceptedAt = o.grabbed_at || o.assigned_at;
    steps.push(mk('陪诊师接单', acceptedAt, o.guardian_name ? `陪诊师：${o.guardian_name}` : ''));
    steps.push(mk('上门签到', o.check_in_at));
    steps.push(mk('服务完成签退', o.check_out_at));
    steps.push(mk('订单完成', o.completed_at));
    if (o.status === 'cancelled') {
      steps.push({ label: '订单已取消', time: '', done: true, hint: o.cancel_reason || '' });
    }
    return steps;
  },

  fmtDateTime(v) {
    if (!v) return '';
    const d = new Date(v);
    if (isNaN(d.getTime())) return String(v).slice(0, 16).replace('T', ' ');
    const p = n => (n < 10 ? '0' + n : '' + n);
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  // ===== 操作 =====
  async cancelOrder() {
    const confirm = await new Promise(resolve => {
      wx.showModal({
        title: '取消预约',
        content: '确定要取消这次预约吗？取消后需要重新下单。',
        confirmText: '确定取消',
        cancelText: '再想想',
        success: res => resolve(res.confirm),
        fail: () => resolve(false),
      });
    });
    if (!confirm) return;

    wx.showLoading({ title: '处理中', mask: true });
    try {
      await api.cancelGuardianBooking(this.data.id, '用户主动取消');
      wx.hideLoading();
      wx.showToast({ title: '已取消', icon: 'success' });
      this.loadDetail();
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: (err && err.message) || '取消失败', icon: 'none' });
    }
  },

  callGuardian() {
    const phone = this.data.order && this.data.order.guardianPhone;
    if (phone) wx.makePhoneCall({ phoneNumber: String(phone) });
  },

  contactService() {
    wx.navigateTo({ url: '/pages/contact-us/contact-us' });
  },

  copyOrderNo() {
    const no = this.data.order && this.data.order.orderNo;
    if (!no) return;
    wx.setClipboardData({ data: no });
  },

  // ===== 评价 =====
  openReview() {
    const o = this.data.order;
    if (!o) return;
    if (!o.canReview) {
      if (o.rated) wx.showToast({ title: '该订单已评价', icon: 'none' });
      else wx.showToast({ title: '服务完成后才能评价', icon: 'none' });
      return;
    }
    this.setData({ showReview: true, rating: 5, ratingText: this.ratingLabel(5), comment: '' });
  },

  closeReview() {
    this.setData({ showReview: false });
  },

  setRating(e) {
    const rating = parseInt(e.currentTarget.dataset.value);
    this.setData({ rating, ratingText: this.ratingLabel(rating) });
  },

  ratingLabel(n) {
    return { 1: '很不满意', 2: '不太满意', 3: '一般', 4: '满意', 5: '非常满意' }[n] || '';
  },

  onCommentInput(e) {
    this.setData({ comment: e.detail.value });
  },

  async submitReview() {
    if (this.data.submitting) return;
    this.setData({ submitting: true });
    try {
      await api.reviewGuardianBooking(this.data.id, {
        rating: this.data.rating,
        comment: this.data.comment,
      });
      wx.showToast({ title: '评价成功，谢谢您', icon: 'success' });
      this.setData({ showReview: false, submitting: false });
      this.loadDetail();
    } catch (err) {
      this.setData({ submitting: false });
      wx.showToast({ title: (err && err.message) || '评价失败', icon: 'none' });
    }
  },
});
