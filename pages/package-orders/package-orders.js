/** 我的套餐订单：平台统一在线下单记录 */
const STORE = require('../../utils/package-store');

const STATUS = {
  pending: { text: '待门店接单', cls: 'pending' },
  accepted: { text: '门店已接单', cls: 'accepted' },
  completed: { text: '服务已完成', cls: 'done' },
  cancelled: { text: '已取消', cls: 'muted' }
};

Page({
  data: { orders: [], loading: true },

  onLoad: function () { this.load(); },
  onShow: function () { if (this._loaded) this.load(); this._loaded = true; },

  onPullDownRefresh: function () {
    const self = this;
    this.load().then(function () { wx.stopPullDownRefresh(); self._loaded = true; });
  },

  load: function () {
    const self = this;
    return STORE.getMyOrders().then(function (list) {
      const orders = (list || []).map(function (o) {
        const s = STATUS[o.status] || { text: o.status || '处理中', cls: 'pending' };
        return {
          id: o.id,
          orderNo: o.order_no || '',
          storeName: o.store_name || ('门店 #' + o.store_id),
          packageName: o.package_name || '',
          price: o.price,
          priceUnit: o.price_unit || '',
          quantity: o.quantity || 1,
          serviceDate: o.service_date || '',
          serviceTime: o.service_time || '',
          statusText: s.text,
          statusCls: s.cls,
          createdAt: String(o.created_at || '').replace('T', ' ').slice(0, 16)
        };
      });
      self.setData({ orders: orders, loading: false });
    });
  },

  goPackages: function () {
    wx.navigateTo({ url: '/pages/packages/packages' });
  }
});
