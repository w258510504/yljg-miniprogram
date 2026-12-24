// pages/my-orders/my-orders.js
const api = require('../../utils/api');
const identity = require('../../utils/identity');

Page({
  data: {
    // 2026-11-27：两种视图——我的订单（原逻辑）/ 服务进展（家属跟踪所有服务人员订单）
    viewMode: 'orders',
    progressList: [],
    progressLoading: false,
    // 2026-12-25 AI 接力：source=appointment 时进入「我的预约」视图，并按 query 条件筛选
    // （AI 回复里说「本周有 1 条预约」，落地页就必须只显示本周的预约，不能列全部历史订单）
    apptMode: false,
    appts: [],
    apptFilterLabel: '',
    apptLoading: false,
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

  onLoad(options) {
    const opts = options || {};
    const safeDecode = (v) => {
      if (!v) return '';
      try { return decodeURIComponent(v); } catch (e) { return v; }
    };
    this._apptQuery = {
      source: opts.source || '',
      ranges: safeDecode(opts.ranges),
      time: safeDecode(opts.time),
      status: safeDecode(opts.status),
      label: safeDecode(opts.label)
    };
    if (this._apptQuery.source === 'appointment') {
      this.setData({
        apptMode: true,
        apptFilterLabel: this._apptQuery.label || '全部预约',
        loading: false,
        apptLoading: true
      });
      this.loadAppointments();
    } else {
      this.loadOrders();
    }
  },

  onShow() {
    if (this.data.apptMode) this.loadAppointments();
    else this.loadOrders();
  },

  onPullDownRefresh() {
    let done;
    if (this.data.apptMode) done = this.loadAppointments();
    else if (this.data.viewMode === 'progress') done = this.loadProgress();
    else done = this.loadOrders();
    Promise.resolve(done).then(() => {
      wx.stopPullDownRefresh();
    });
  },

  // ===== AI 接力：按条件加载「我的预约」（与 getMyAppointments 同源同条件） =====
  async loadAppointments() {
    const q = this._apptQuery || {};
    this.setData({ apptLoading: true });
    try {
      // ranges 形如 2026-12-22:2026-12-28,2026-12-29:2027-01-04；为空则查全部预约
      const rangeList = String(q.ranges || '').split(',').map(s => s.trim()).filter(Boolean);
      const queries = rangeList.length ? rangeList : [''];
      const seen = {};
      let all = [];
      for (let i = 0; i < queries.length; i++) {
        const [from, to] = queries[i] ? queries[i].split(':') : ['', ''];
        let url = '/api/appointments?page=1&pageSize=50';
        if (from && to) url += `&date_from=${from}&date_to=${to}`;
        if (q.time) url += `&time_from=${encodeURIComponent(q.time)}&time_to=${encodeURIComponent(q.time)}`;
        if (q.status) url += `&status=${encodeURIComponent(q.status)}`;
        const res = await api.request({ url, method: 'GET' });
        const list = (res && (res.list || res.appointments)) || (Array.isArray(res) ? res : []);
        list.forEach((a) => {
          if (!a || seen[a.id]) return;
          seen[a.id] = true;
          all.push({
            id: a.id,
            serviceName: a.service_name || a.serviceName || '养老服务',
            date: String(a.service_date || a.date || '').slice(0, 10),
            time: String(a.service_time || a.time || '').slice(0, 5),
            storeName: a.store_name || a.storeName || '',
            status: a.status || '',
            statusText: a.statusText || ({ pending: '待确认', confirmed: '已确认', completed: '已完成', cancelled: '已取消' }[a.status] || a.status || '')
          });
        });
      }
      // 按日期时间倒序，和接口一致
      all.sort((x, y) => (String(y.date) + String(y.time)).localeCompare(String(x.date) + String(x.time)));
      this.setData({ appts: all, apptLoading: false });
      if (!q.label) {
        const label = rangeList.length
          ? rangeList.map(r => r.replace(':', ' 至 ')).join('、') : '全部预约';
        this.setData({ apptFilterLabel: label });
      }
    } catch (err) {
      console.error('加载预约失败:', err);
      this.setData({ appts: [], apptLoading: false });
      wx.showToast({ title: '预约加载失败，请稍后重试', icon: 'none' });
    }
  },

  // ===== 加载订单列表 =====
  async loadOrders() {
    this.setData({ loading: true });
    try {
      const status = this.data.currentTab === 'all' ? '' : this.data.currentTab;
      // 2026-11-15 修复：两条家属入口不能串到长者 token。
      // ① 家属签署端（guardian_token + account_type=family）→ 带 guardianToken
      // ② 登录 Tab（careToken + user_type=child）→ 带 careToken
      // ③ 都不匹配才是长者本人，用默认 token
      const care = api.getCareInfo();
      const family = api.getFamilyIdentity();
      const opts = { url: `/api/order/list?status=${status}`, method: 'GET' };
      const hasGuardianToken = !!wx.getStorageSync('guardian_token');
      if (family && hasGuardianToken) {
        opts.guardianToken = true;
      } else if (api.checkCareLogin() && care && care.user_type === 'child') {
        opts.careToken = true;
      }
      const res = await api.request(opts);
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
      // 2026-11-15：接口异常一律显示空态，不再灌演示订单冒充真实订单。
      // 旧逻辑只有家属身份走空态，其余身份遇到 500 会启用演示订单降级，
      // 造出「上门助洁 / 家政保洁」等 4 条假订单，审核与对账都有风险。
      this.setData({ orders: [], loading: false });
      wx.showToast({ title: '订单暂时加载失败，请稍后重试', icon: 'none' });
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

  // ===== 视图切换：我的订单 / 服务进展 =====
  onSwitchView(e) {
    const mode = e.currentTarget.dataset.mode;
    if (mode === this.data.viewMode) return;
    this.setData({ viewMode: mode });
    if (mode === 'progress') this.loadProgress();
    else this.loadOrders();
  },

  // ===== 服务进展：聚合门店员工打卡 + 守望者服务订单 =====
  async loadProgress() {
    this.setData({ progressLoading: true });
    try {
      // 与订单列表同口径按身份选 token：家属 guardian_token / careToken / 长者默认
      const family = api.getFamilyIdentity();
      const care = api.getCareInfo();
      const opts = { url: '/api/guardian/family-progress?limit=50', method: 'GET' };
      const hasGuardianToken = !!wx.getStorageSync('guardian_token');
      if (family && hasGuardianToken) opts.guardianToken = true;
      else if (api.checkCareLogin() && care && (care.user_type === 'child' || care.user_type === 'elder')) opts.careToken = true;
      const res = await api.request(opts);
      const list = (res && res.list) || [];
      const srcLabel = { staff: '门店上门服务', guardian: '守望者服务' };
      const progressList = list.map((o) => {
        const checkIn = o.check_in_at ? this.formatTime(o.check_in_at) : '';
        const checkOut = o.check_out_at ? this.formatTime(o.check_out_at) : '';
        const planned = o.scheduled_at ? this.formatTime(o.scheduled_at) : '';
        const steps = [];
        steps.push({ label: '服务安排', time: planned || this.formatTime(o.created_at), done: !!planned || !!o.created_at });
        steps.push({ label: '上门签到', time: checkIn, done: !!o.check_in_at });
        steps.push({ label: '服务签退', time: checkOut, done: !!o.check_out_at });
        const isDone = ['done', 'completed', 'verified', 'pending_check'].includes(String(o.status || '').toLowerCase());
        steps.push({ label: isDone ? '服务完成' : '进行中', time: '', done: isDone });
        const statusText = {
          pending: '待服务', accepted: '已接单', serving: '服务中', done: '已完成',
          service_assigned: '已派单', service_start: '服务中', pending_check: '待验收', completed: '已完成', cancelled: '已取消',
        }[o.status] || (o.status || '进行中');
        return Object.assign({}, o, {
          srcLabel: srcLabel[o.source] || '服务订单',
          statusText,
          steps,
          serviceName: o.service_name || '服务订单',
          orderNo: o.order_no || '',
          serviceItemsText: Array.isArray(o.service_items) ? o.service_items.join('、') : (o.service_items ? String(o.service_items) : ''),
          timeText: checkIn || planned || this.formatTime(o.created_at),
        });
      });
      this.setData({ progressList, progressLoading: false });
    } catch (err) {
      console.error('加载服务进展失败:', err);
      this.setData({ progressList: [], progressLoading: false });
      wx.showToast({ title: '服务进展暂时加载失败', icon: 'none' });
    }
  },

  // ===== 切换Tab =====
  onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    this.setData({ currentTab: tab, loading: true });
    this.loadOrders();
  },

  goBack() {
    wx.navigateBack({ delta: 1, fail: () => identity.safeBack(1) });
  },

  // ===== 查看守望者服务详情（服务进展卡片） =====
  goProgressDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: '/pages/guardian-order-detail/guardian-order-detail?id=' + id });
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
      // 2026-11-17 修复 F：列表已按家属/长者身份选 token，取消操作此前写死默认长者 token，
      // 家属点取消必 401。改为与列表一致，按当前身份选 token。
      await api.request(Object.assign({
        url: `/api/order/${orderId}/cancel`,
        method: 'POST'
      }, api.pickToken()));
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
      // 长者回首页，其他身份回「我的」，避免非长者被丢到长者首页
      wx.switchTab({ url: identity.homeTabForRole() });
    }, 500);
  },
});
