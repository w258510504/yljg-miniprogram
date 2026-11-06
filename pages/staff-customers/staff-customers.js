// pages/staff-customers/staff-customers.js
const { staffGetCustomers } = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "客户管理",
    keyword: '',
    customers: [],
    // 2026-11-05：去掉写死的 128/86/12 假统计，只展示真实已加载条数
    loadedCount: 0,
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
      // WXML 不支持 ?.slice()，预计算姓名首字
      const list = rawList.map(c => ({
        ...c,
        avatarText: (c.name || '?')[0] || '?',
      }));
      const customers = page === 1 ? list : [...this.data.customers, ...list];
      this.setData({
        customers,
        loadedCount: customers.length,
        hasMore: list.length >= pageSize
      });
    } catch (err) {
      console.error('加载客户失败:', err);
      // 2026-11-05：绝不用编造的客户数据降级，避免员工看到不存在的客户
      this.setData({ customers: [], loadedCount: 0, hasMore: false });
      wx.showToast({ title: '客户信息加载失败，请稍后重试', icon: 'none' });
    } finally {
      this.setData({ loading: false });
    }
  },

  // 加载更多
  loadMore() {
    if (!this.data.hasMore) return;
    this.setData({ page: this.data.page + 1 });
    this.loadCustomers();
  },

  // 显示详情（展示真实客户数据，不再弹「功能开发中」）
  showDetail(e) {
    const { id } = e.currentTarget.dataset;
    const c = (this.data.customers || []).find(x => String(x.id) === String(id));
    if (!c) {
      wx.showToast({ title: '未找到该客户信息', icon: 'none' });
      return;
    }
    wx.showModal({
      title: c.name || '客户详情',
      content: `联系电话：${c.phone || '未留存'}\n累计积分：${c.totalPoints || 0} 积分\n兑换次数：${c.exchangeCount || 0} 次`,
      showCancel: false,
      confirmText: '知道了'
    });
  },

  goBack() {
    wx.navigateBack();
  }
});
