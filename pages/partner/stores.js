// pages/partner/stores.js - 合作商家线下门店地图
const api = require('../../../utils/api');

Page({
  data: {
    businessName: '合作商家',
    stores: [],
    markers: [],
    centerLat: 33.618,
    centerLng: 115.198,
    loading: true,
    errorMsg: ''
  },

  onLoad(options) {
    let name = '合作商家';
    try { name = decodeURIComponent(options.name || '') || '合作商家'; } catch (e) {}
    this.setData({ businessName: name });
    this.load(options.business_id);
  },

  load(businessId) {
    if (!businessId) { this.setData({ loading: false, errorMsg: '缺少商家标识' }); return; }
    api.request({
      url: '/api/local-business/public/stores',
      data: { business_id: businessId },
      noToken: true
    }).then(data => {
      const list = (data && data.list) || [];
      this.apply(list);
    }).catch(() => {
      this.setData({ loading: false, errorMsg: '门店加载失败，请下拉重试' });
    });
  },

  onPullDownRefresh() {
    this.load(this.options.business_id);
    wx.stopPullDownRefresh();
  },

  apply(list) {
    const located = list.filter(s => s.latitude != null && s.longitude != null &&
      !isNaN(Number(s.latitude)) && !isNaN(Number(s.longitude)));
    const markers = located.map((s, i) => ({
      id: i + 1,
      latitude: Number(s.latitude),
      longitude: Number(s.longitude),
      name: s.name,
      callout: {
        content: s.name,
        color: '#0f2d52',
        fontSize: 12,
        borderRadius: 8,
        padding: 6,
        display: 'ALWAYS'
      }
    }));
    this.setData({
      stores: list,
      markers,
      centerLat: located.length ? Number(located[0].latitude) : this.data.centerLat,
      centerLng: located.length ? Number(located[0].longitude) : this.data.centerLng,
      loading: false,
      errorMsg: list.length ? '' : '这家商家还没有上架门店'
    });
  },

  onMarkerTap(e) {
    const index = e.markerId - 1;
    const s = this.data.stores.filter(x => x.latitude != null && x.longitude != null)[index];
    if (s) this.openNav({ currentTarget: { dataset: { index: this.data.stores.indexOf(s) } } });
  },

  openNav(e) {
    const s = this.data.stores[parseInt(e.currentTarget.dataset.index)];
    if (!s || s.latitude == null || s.longitude == null) {
      wx.showToast({ icon: 'none', title: '该门店暂未标注位置' });
      return;
    }
    wx.openLocation({
      latitude: Number(s.latitude),
      longitude: Number(s.longitude),
      name: s.name,
      address: s.address || '',
      scale: 15
    });
  },

  callStore(e) {
    const phone = e.currentTarget.dataset.phone;
    if (phone) wx.makePhoneCall({ phoneNumber: String(phone) });
    else wx.showToast({ icon: 'none', title: '暂无联系电话' });
  }
});
