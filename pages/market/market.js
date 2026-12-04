// miniprogram/pages/market/market.js
const api = require('../../utils/api');
const identity = require('../../utils/identity');
const rewardConfig = require('../../utils/reward-config');
const analytics = require('../../utils/analytics');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "积分商城",
    categories: [],
    currentCategory: 'all',   // 'all' 或数字 category_id
    allGoods: [],
    displayGoods: [],
    pointsGoods: [],
    myPoints: 0,
    loading: false,
    // 2026-12-04 裂变第4步：三档权益置顶 + 每个商品「还差X分」
    rewardConfig: rewardConfig.getFallback(),
    topRewards: [],
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    rewardConfig.getConfig().then((c) => this.setData({ rewardConfig: c }));
    const app = getApp();
    // 先确保登录（拿到token），再加载数据
    app.getUserInfo().catch(() => {}).then(() => {
      this.loadData();
    });
  },

  onShow() {
    if (identity && identity.noteBoardVisit) identity.noteBoardVisit('/pages/market/market');
    // 每次显示时刷新积分（静默失败，不阻塞页面）
    this.loadPoints().catch(() => {});
  },

  async loadData() {
    this.setData({ loading: true });
    try {
      await Promise.all([
        this.loadCategories(),
        this.loadProducts(),
        this.loadPoints()
      ]);
    } catch (e) {
      console.error('加载数据失败', e);
    }
    this.setData({ loading: false });
  },

  // 从后端 API 动态加载分类（同步 HQ 分类配置）
  async loadCategories() {
    try {
      // 调用公开的商城分类接口（返回 id/name/icon/status）
      const data = await wxAxios({ url: '/api/mall/categories/list' }).catch(() => null);
      if (data && data.code === 0 && Array.isArray(data.data) && data.data.length > 0) {
        // 过滤掉 status=0 的禁用分类
        const cats = data.data.filter(c => c.status === 1).map(c => ({
          key: c.id,      // 用数字 id 作为 key
          name: c.name,
          icon: c.icon
        }));
        const allOption = { key: 'all', name: '全部' };
        this.setData({ categories: [allOption, ...cats] });
        return;
      }
    } catch (e) {
      console.error('加载分类失败', e);
    }
    // 兜底空分类（避免页面空白）
    this.setData({ categories: [{ key: 'all', name: '全部' }] });
  },

  async loadProducts() {
    try {
      const data = await api.getProducts();
      const goods = Array.isArray(data) ? data : (data.list || []);
      const BASE_URL = 'https://api.ysjbj.cn';
      const goodsWithEmoji = goods.map(g => {
        const imgPath = g.cover_image || g.image_url || g.main_image || g.image || '';
        const fullImageUrl = imgPath ? (imgPath.startsWith('http') ? imgPath : BASE_URL + imgPath) : '';
        const points = g.points || g.points_cost || g.price_points || 0;
        const priceCash = g.price_cash || g.price || 0;
        return {
          ...g,
          points: points,
          points_cost: points,
          price_points: g.price_points || points,
          price_cash: priceCash,
          // 分类：优先用 category_id（数字），兜底 category（字符串）
          _catId: g.category_id != null ? g.category_id : g.category,
          fullImageUrl: fullImageUrl
        };
      });
      // 积分专区：筛选有积分价的商品（前 8 个）
      const pointsGoods = goodsWithEmoji.filter(g => (g.price_points || g.points || 0) > 0).slice(0, 8);
      this.setData({
        allGoods: goodsWithEmoji,
        displayGoods: goodsWithEmoji,
        pointsGoods: pointsGoods
      });
    } catch (e) {
      console.error('加载商品失败', e);
      wx.showToast({ title: '加载商品失败', icon: 'none' });
    }
  },

  async loadPoints() {
    try {
      const data = await api.getPointsBalance();
      const bal = Number(data.balance || 0);
      const rising = !this._numRisen && bal > 0;
      if (rising) this._numRisen = true;
      const cfg = this.data.rewardConfig || rewardConfig.getFallback();
      const per = Number(cfg.new_user && cfg.new_user.register) || 60;
      // 三档权益置顶：泡脚50（邀1人即可）/ 艾灸50 / 会员卡450
      const redeem = cfg.redeem || {};
      const topRewards = [
        { name: '泡脚一次', points: Number(redeem.footbath) || 50, icon: '🦶' },
        { name: '艾灸一次', points: Number(redeem.moxa) || 50, icon: '🔥' },
        { name: '门店会员卡（月卡）', points: Number(redeem.member_month) || 450, icon: '💳' },
      ].map(r => Object.assign({}, r, {
        gap: Math.max(0, r.points - bal),
        inviteN: Math.max(1, Math.ceil(Math.max(0, r.points - bal) / per)),
      }));
      // 每个商品也标「还差X分 → 邀N位」
      const withGap = (list) => (list || []).map(g => {
        const need = Number(g.price_points || g.points || 0);
        const gap = Math.max(0, need - bal);
        return Object.assign({}, g, {
          gapPoints: gap,
          gapInviteN: gap ? Math.max(1, Math.ceil(gap / per)) : 0,
        });
      });
      this.setData({
        myPoints: bal,
        numRising: rising,
        topRewards,
        pointsGoods: withGap(this.data.pointsGoods),
        displayGoods: withGap(this.data.displayGoods),
      });
      if (rising) setTimeout(() => this.setData({ numRising: false }), 700);
    } catch (e) {
      console.error('加载积分失败', e);
      this.setData({ myPoints: 0 });
    }
  },

  // 切换分类 tab
  switchCategory(e) {
    const key = e.currentTarget.dataset.key;
    const currentCat = this.data.currentCategory;

    this.setData({ currentCategory: key });

    if (key === 'all' || key === 0) {
      // 全部：显示所有
      this.setData({ displayGoods: this.data.allGoods });
    } else {
      // 按 category_id（数字）过滤
      const catId = parseInt(key);
      this.setData({
        displayGoods: this.data.allGoods.filter(g => {
          const gCat = g._catId != null ? parseInt(g._catId) : g.category;
          return gCat === catId;
        })
      });
    }
  },

  // 点击商品卡片 → 跳转商品详情页（带上商品数据，避免详情页重复请求）
  goProductDetail(e) {
    const id = e.currentTarget.dataset.id;
    const goods = this.data.allGoods.find(g => g.id == id);
    if (goods) {
      const encoded = encodeURIComponent(JSON.stringify(goods));
      wx.navigateTo({ url: '/pages/product-detail/product-detail?product=' + encoded });
    } else {
      wx.navigateTo({ url: '/pages/product-detail/product-detail?id=' + id });
    }
  },

  // 图片加载失败时清除 URL，显示 emoji 占位
  onImgError(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    const allGoods = this.data.allGoods.map(g => {
      if (g.id == id) return { ...g, fullImageUrl: '' };
      return g;
    });
    const displayGoods = this.data.displayGoods.map(g => {
      if (g.id == id) return { ...g, fullImageUrl: '' };
      return g;
    });
    this.setData({ allGoods, displayGoods });
  },

  // 兼容旧代码：积分专区点击也跳详情页
  exchange(e) {
    this.goProductDetail(e);
  },

  // 下拉刷新
  onPullDownRefresh() {
    this.loadData().then(() => {
      wx.stopPullDownRefresh();
    });
  },

  goTimePassbook() {
    wx.navigateTo({ url: '/pages/time-passbook/time-passbook' });
  },

  // 2026-12-04 裂变第4步：「还差X分 → 去邀人」统一跳邀请页
  goInvite() {
    analytics.track('market_gap_click', { points: this.data.myPoints });
    wx.navigateTo({ url: '/pages/referral/neighbor' });
  },

  goBack() {
    // 返回：长者回首页，其他身份回「我的」，避免非长者被丢到长者首页
    identity.safeBack(1);
  },

  // 兼容旧代码：分类 emoji
  getCategoryEmoji(cat) {
    const map = {
      'service': '👨‍⚕️',
      'health': '💊',
      'daily': '🏠',
      'renovation': '🔧',
      'elderly': '👴',
      'device': '📱',
      'medicine': '💊',
      'food': '🍚',
      'clothing': '👕',
      'housekeeping': '🧹',
      'default': '🎁'
    };
    return map[cat] || map.default;
  }
});

// 简化 wx.request 封装（用于无需 token 的分类接口）
function wxAxios({ url, method = 'GET', data }) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: 'https://api.ysjbj.cn' + url,
      method,
      data,
      header: { 'Content-Type': 'application/json' },
      success: (res) => {
        if (res.statusCode === 200 && res.data) {
          resolve(res.data);
        } else {
          reject(new Error(res.data && res.data.message || '请求失败'));
        }
      },
      fail: reject
    });
  });
}
