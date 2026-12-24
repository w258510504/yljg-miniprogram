// pages/stores/stores.js
// 2026-12-25 AI 评测修复：
//   1) 接收 handoff 参数 keyword（地名/区域）、service（服务）、lat/lng（用户坐标），
//      与 AI 回复同样的条件查门店，不再出现「问亳州网点、页面列全国门店」；
//   2) 展示距离（有坐标时）、最近标记、门店可提供的服务标签、导航按钮（wx.openLocation 打开地图路线）；
//   3) 条件查无结果时显示「没有符合条件的门店」，不拿外地门店凑数。
const api = require('../../utils/api');
const app = getApp();

function safeDecode(v) {
  if (!v) return '';
  try { return decodeURIComponent(v); } catch (e) { return v; }
}
function fmtDistance(d) {
  if (d == null || isNaN(Number(d))) return '';
  const n = Number(d);
  if (n < 1000) return n + ' 米';
  return (n / 1000).toFixed(1) + ' 公里';
}

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "门店列表",
    stores: [],
    loading: true,
    myStoreId: null,
    keyword: '',
    service: '',
    filterLabel: '',
    hasCoord: false
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    const opts = options || {};
    const keyword = safeDecode(opts.keyword);
    const service = safeDecode(opts.service);
    const lat = safeDecode(opts.lat);
    const lng = safeDecode(opts.lng);
    const hasCoord = !!(lat && lng && isFinite(Number(lat)) && isFinite(Number(lng)));
    this._geo = hasCoord ? { lat, lng } : null;
    const labelParts = [];
    if (keyword) labelParts.push('「' + keyword + '」');
    if (service) labelParts.push('能提供「' + service + '」');
    if (hasCoord) labelParts.push('按当前位置距离排序');
    this.setData({
      myStoreId: (app.globalData.userInfo || {}).storeId || (app.globalData.userInfo || {}).store_id,
      keyword: keyword,
      service: service,
      hasCoord: hasCoord,
      filterLabel: labelParts.join(' · ')
    });
    this.loadStores();
  },

  async loadStores() {
    this.setData({ loading: true });
    try {
      const params = { page: 1, pageSize: 50 };
      if (this.data.keyword) params.keyword = this.data.keyword;
      if (this.data.service) params.service = this.data.service;
      if (this._geo) { params.lat = this._geo.lat; params.lng = this._geo.lng; }
      const res = await api.nearbyStores(params);
      const rawList = Array.isArray(res) ? res : ((res && (res.data || res.list)) || []);
      const stores = rawList.map((s) => {
        const tags = Array.isArray(s.services) ? s.services : [];
        const noPhone = Number(s.phone_public) === 0;
        return Object.assign({}, s, {
          contact_phone: noPhone ? '' : (s.phone || s.contact_phone || ''),
          distanceText: fmtDistance(s.distance),
          distanceNum: s.distance != null && !isNaN(Number(s.distance)) ? Number(s.distance) : null,
          serviceTags: tags.slice(0, 6),
          serviceMore: Math.max(0, tags.length - 6),
          isNearest: false
        });
      });
      // 最近标记：有距离的门店里最小的一个
      let minIdx = -1, minD = Infinity;
      stores.forEach((s, i) => {
        if (s.distanceNum != null && s.distanceNum < minD) { minD = s.distanceNum; minIdx = i; }
      });
      if (minIdx >= 0) stores[minIdx].isNearest = true;
      this.setData({ stores: stores, loading: false });
    } catch (err) {
      console.error('门店列表加载失败:', err);
      this.setData({ stores: [], loading: false });
      wx.showToast({ title: '门店列表加载失败，请稍后重试', icon: 'none' });
    }
  },

  // 打开地图导航（路线由微信内置地图/腾讯地图打开）
  navigate(e) {
    const ds = e.currentTarget.dataset || {};
    const lat = Number(ds.lat), lng = Number(ds.lng);
    if (!isFinite(lat) || !isFinite(lng)) {
      wx.showToast({ title: '该门店暂未标注位置', icon: 'none' });
      return;
    }
    wx.openLocation({
      latitude: lat,
      longitude: lng,
      name: ds.name || '门店',
      address: ds.address || '',
      scale: 16
    });
  },

  async enterStore(e) {
    const storeId = e.currentTarget.dataset.id;
    const storeName = e.currentTarget.dataset.name;
    // 长者端：自由切换店铺，不用绑定，直接进入
    const userInfo = { ...app.globalData.userInfo, storeId, store_name: storeName };
    app.globalData.userInfo = userInfo;
    wx.setStorageSync(api.USER_KEY, userInfo);
    wx.showToast({ title: `已进入${storeName}`, icon: 'none' });
    setTimeout(() => wx.switchTab({ url: '/pages/tasks/tasks' }), 600);
  },

  callStore(e) {
    const phone = e.currentTarget.dataset.phone;
    if (phone) {
      wx.makePhoneCall({ phoneNumber: phone });
    } else {
      wx.showToast({ title: '暂无联系电话', icon: 'none' });
    }
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({ delta: 1 });
  },
});
