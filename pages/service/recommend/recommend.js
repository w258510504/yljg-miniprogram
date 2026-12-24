// pages/service/recommend/recommend.js
// 颐养到家 - 服务分类列表页 v3.0 (2026-07-22 恢复版)
const api = require('../../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    categories: [],        // 8个服务分类
    services: [],          // 服务列表（按关键词筛选后的结果）
    allServices: [],       // 全量服务（分类切换用）
    loading: false,
    selectedCategoryId: null,  // 当前选中的分类ID
    keyword: '',           // AI 卡片接力带来的搜索关键词
  },

  onLoad(options) {
    const systemInfo = wx.getSystemInfoSync();
    this.setData({ statusBarHeight: (systemInfo.statusInfo && systemInfo.statusBarHeight) || systemInfo.statusBarHeight || 20 });
    // 2026-12-21 评测扣分修复：AI 卡片 query 带 keyword=陪诊 进来，落地页必须按关键词筛选，
    // 否则「问陪诊、开页全是服务项目」→ 文字和页面关联性差（35 条扣分主因）。
    const kw = (options && options.keyword) ? decodeURIComponent(options.keyword) : '';
    this.setData({ keyword: kw });
    this.loadData();
  },

  onShow() {
    // 每次显示页面时刷新数据
  },

  // 下拉刷新
  onPullDownRefresh() {
    this.loadData().then(() => {
      wx.stopPullDownRefresh();
    });
  },

  // 多门店同款去重：同名只留一条（保留价格最低），避免窗帘清洗出现19条一样的
  dedupeByName(list) {
    const map = new Map();
    list.forEach(function (s) {
      const key = String(s.name || s.title || '').trim();
      if (!key) return;
      const price = s.price != null && !isNaN(Number(s.price)) ? Number(s.price) : Infinity;
      const prev = map.get(key);
      if (!prev) { map.set(key, s); return; }
      const prevPrice = prev.price != null && !isNaN(Number(prev.price)) ? Number(prev.price) : Infinity;
      if (price < prevPrice) map.set(key, s);
    });
    return Array.from(map.values());
  },

  // 分页拉取全部服务（公开接口免登录，单页 200 条，最多 6 页 = 1200 条上限）
  // 2026-12-21 性能：并发拉第2~6页替代串行，响应从 N 个 RTT 压到 1 个
  async fetchAllServices() {
    const pageSize = 200;
    const fetchPage = (page) => api.request({
      url: '/api/service/list',
      data: { page: page, pageSize: pageSize },
      noToken: true,
    }).then(res => Array.isArray(res) ? res : ((res && (res.list || res.items || res.data)) || []))
      .catch(() => []);

    const first = await fetchPage(1);
    const all = first.slice();
    if (first.length < pageSize) return all;

    const rest = await Promise.all([2, 3, 4, 5, 6].map(fetchPage));
    for (const batch of rest) {
      all.push.apply(all, batch);
      if (batch.length < pageSize) break;
    }
    return all;
  },

  // 加载数据
  async loadData() {
    this.setData({ loading: true });
    try {
      // 并行加载分类和服务列表
      // 2026-12-21：服务库 1200+ 条按时间倒序，只取第一页会漏掉助餐等老服务，
      // 这里分页拉全量（上限 10 页兜底）再按关键词筛，人工点进来也看得到。
      const [typesRes, listRes] = await Promise.allSettled([
        api.request({ url: '/api/service/types', noToken: true }),
        this.fetchAllServices(),
      ]);

      // 处理分类数据
      let categories = [];
      if (typesRes.status === 'fulfilled' && typesRes.value) {
        const data = typesRes.value;
        categories = Array.isArray(data) ? data : (data.data || data.list || []);
      }

      // 处理服务列表数据
      let services = [];
      if (listRes.status === 'fulfilled' && listRes.value) {
        const data = listRes.value;
        services = Array.isArray(data) ? data : (data.data || data.list || []);
      }

      // 多门店同款服务去重（窗帘清洗19条→1条），AI 与落地页口径一致
      const dedupedAll = this.dedupeByName(services);
      const kw = (this.data.keyword || '').trim();
      let deduped = dedupedAll;

      // 2026-12-25 AI 评测修复：带关键词进来时改走后端 /api/service/match（同义词+词序模糊+多词分别命中），
      // 与 AI 原子接口 searchServices 用同一套匹配结果，杜绝「AI 说查到了、页面却空的/推错」；
      // 请求失败时退回原来的本地子串筛选。
      if (kw) {
        try {
          const m = await api.request({
            url: '/api/service/match?keyword=' + encodeURIComponent(kw) + '&limit=60',
            noToken: true
          });
          const list = (m && m.list) || [];
          deduped = this.dedupeByName(list);
        } catch (e) {
          const key = kw.toLowerCase();
          deduped = this.dedupeByName(services.filter(function (s) {
            const text = [s.name, s.title, s.description, s.desc, s.category, s.categoryName]
              .filter(Boolean).join(' ').toLowerCase();
            return text.indexOf(key) >= 0;
          }));
        }
      }

      this.setData({
        categories,
        allServices: dedupedAll,
        services: deduped,
        loading: false,
      });

      console.log('[颐养到家] 加载完成: 分类', categories.length, '个, 服务', services.length, '条, 关键词', kw, '命中', deduped.length, '条');

    } catch (err) {
      console.error('[颐养到家] 加载失败:', err);
      wx.showToast({ title: '加载失败，请下拉刷新', icon: 'none' });
      this.setData({ loading: false });
    }
  },

  // 选择分类（在当前关键词结果里再筛）
  selectCategory(e) {
    const categoryId = e.currentTarget.dataset.id;
    this.setData({ selectedCategoryId: categoryId });
  },

  // 显示全部
  showAll() {
    this.setData({ selectedCategoryId: null });
  },

  // 清除 AI 带来的关键词，回到全部服务
  clearKeyword() {
    this.setData({ keyword: '', selectedCategoryId: null, services: this.data.allServices || [] });
  },

  // 跳转到服务详情
  goServiceDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (id) {
      wx.navigateTo({
        url: `/pages/service-detail/service-detail?id=${id}`
      });
    }
  },

  // 跳转到预约
  goAppointment(e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name;
    wx.navigateTo({
      url: `/pages/appointment/appointment?serviceId=${id}&serviceName=${encodeURIComponent(name)}`
    });
  },

  // 返回
  goBack() {
    wx.navigateBack();
  }
});
