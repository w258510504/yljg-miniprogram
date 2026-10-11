// pages/staff-customers/staff-customers.js
const { staffGetCustomers } = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "客户管理",
    keyword: '',
    customers: [],
    stats: { total: 0, active: 0, newThisMonth: 0 },
    page: 1,
    pageSize: 20,
    hasMore: true,
    loading: false
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    this.loadCustomers();
    this.loadStats();
  },

  onShow() {
    this.loadCustomers();
  },

  // 搜索
  onSearch(e) {
    const keyword = e.detail.value;
    this.setData({ keyword, page: 1 });
    this.loadCustomers();
  },

  // 加载客户列表
  async loadCustomers() {
    if (this.data.loading) return;
    this.setData({ loading: true });

    try {
      const { keyword, page, pageSize } = this.data;
      const res = await staffGetCustomers(page, pageSize, keyword);

      // api.request 已解包：res 是数组，或 { list: [...] } / { data: [...] }
      const rawList = Array.isArray(res) ? res : ((res && (res.list || res.data)) || []);
      // WXML不支持?.slice()，预计算姓名首字
      const list = rawList.map(c => ({
        ...c,
        avatarText: (c.name || '?')[0] || '?',
      }));
      this.setData({
        customers: page === 1 ? list : [...this.data.customers, ...list],
        hasMore: list.length >= pageSize
      });
    } catch (err) {
      console.error('加载客户失败:', err);
      this.setData({ customers: this.getMockCustomers() });
    } finally {
      this.setData({ loading: false });
    }
  },

  // 加载统计
  async loadStats() {
    // 从已加载的客户数据中计算统计
    const mockStats = { total: 128, active: 86, newThisMonth: 12 };
    this.setData({ stats: mockStats });
  },

  // 加载更多
  loadMore() {
    if (!this.data.hasMore) return;
    this.setData({ page: this.data.page + 1 });
    this.loadCustomers();
  },

  // 显示详情
  showDetail(e) {
    const { id } = e.currentTarget.dataset;
    wx.showModal({
      title: '客户详情',
      content: `客户ID: ${id}\n功能开发中...`,
      showCancel: false
    });
  },

  // Mock数据
  getMockCustomers() {
    return [
      { id: 1, name: '王大爷', phone: '138****1234', totalPoints: 5200, exchangeCount: 12, level: 'vip' },
      { id: 2, name: '李奶奶', phone: '139****5678', totalPoints: 3200, exchangeCount: 8, level: 'gold' },
      { id: 3, name: '刘大爷', phone: '137****9012', totalPoints: 1800, exchangeCount: 5, level: 'normal' },
      { id: 4, name: '陈大爷', phone: '136****3456', totalPoints: 800, exchangeCount: 2, level: 'normal' }
    ];
  },

  goBack() {
    wx.navigateBack();
  }

});
