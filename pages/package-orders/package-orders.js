/** 我的套餐订单：平台统一在线下单记录 */
const STORE = require('../../utils/package-store');
const { wxPay } = require('../../utils/payment');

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
        const pay = o.pay_status || 'unpaid';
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
          payStatus: pay,
          payStatusText: pay === 'paid' ? '已支付' : (pay === 'refunded' ? '已退款' : '待支付'),
          showPayBtn: pay === 'unpaid',
          createdAt: String(o.created_at || '').replace('T', ' ').slice(0, 16)
        };
      });
      self.setData({ orders: orders, loading: false });
    });
  },

  // 续付：取消支付 / 支付失败的订单，从这里再次发起微信支付
  goPay: function (e) {
    const no = e.currentTarget.dataset.no;
    const price = Number(e.currentTarget.dataset.price) || 0;
    const qty = Number(e.currentTarget.dataset.qty) || 1;
    const amount = price * qty;
    const self = this;
    if (!no) return;
    wx.showLoading({ title: '发起支付...' });
    wxPay({ amount: amount, order_no: no, body: '银龄时光增辉-套餐服务', source: 'saas' })
      .then(function () {
        wx.hideLoading();
        wx.showToast({ title: '支付成功', icon: 'success' });
        // 等回调写库生效后再刷新列表
        setTimeout(function () { self.load(); }, 1500);
      })
      .catch(function (err) {
        wx.hideLoading();
        const msg = (err && err.message) || '支付失败';
        if (msg.indexOf('取消') >= 0) wx.showToast({ title: '已取消支付', icon: 'none' });
        else wx.showToast({ title: msg, icon: 'none' });
      });
  },

  goPackages: function () {
    wx.navigateTo({ url: '/pages/packages/packages' });
  }
});
