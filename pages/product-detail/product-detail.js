// pages/product-detail/product-detail.js
const api = require('../../utils/api');
const { wxPay } = require('../../utils/payment');
const { SERVICE_PHONE } = require('../../utils/constants');
const rewardConfig = require('../../utils/reward-config');

Page({
  data: {
    productId: null,
    product: null,
    myPoints: 0,
    loading: true,
    // 2026-12-10 混合结算：积分全抵 + 现金补差（10积分=1元）
    checkoutPointsUsed: 0,
    checkoutCashDue: 0,
    checkoutCashDueText: '0.00',
    // 2026-12-04 裂变第4步：还差X分，邀N位好友即可
    gapPoints: 0,
    gapInviteN: 0,
  },

  onLoad(options) {
    // 优先从导航参数读取商品数据（避免重复请求）
    if (options.product) {
      try {
        const product = JSON.parse(decodeURIComponent(options.product));
        this.initProduct(product);
      } catch (e) {
        // 解析失败，走 ID 请求
        this.fetchById(options.id || options.productId);
      }
    } else {
      this.fetchById(options.id || options.productId);
    }
    this.loadPoints();
  },

  fetchById(id) {
    if (!id) {
      wx.showToast({ title: '商品不存在', icon: 'none' });
      wx.navigateBack();
      return;
    }
    this.setData({ productId: id });
    this.loadDetail();
  },

  initProduct(product) {
    const BASE_URL = 'https://api.ysjbj.cn';
    const imgRaw = product.cover_image || product.main_image || product.image_url || '';
    product.cover_image_full = imgRaw
      ? (imgRaw.startsWith('http') ? imgRaw : BASE_URL + imgRaw)
      : '';
    product.price_cash = parseFloat(product.price_cash || product.price || 0);
    // 2026-12-10：积分价兜底——price_points 缺失时按现金价×10（项目统一 10分=1元）
    product.price_points = parseInt(product.price_points || 0) || Math.round(product.price_cash * 10);
    product.inventory = parseInt(product.inventory || product.stock || 0);
    this.setData({ product, loading: false }, () => this.calcCheckout());
  },

  // 2026-12-10 混合结算试算：积分有多少抵多少（前期不设上限），不足按 10分=1元 现金补差
  calcCheckout() {
    const { product, myPoints } = this.data;
    if (!product) return;
    const POINTS_PER_YUAN = 10;
    const totalPoints = Number(product.price_points) || 0;
    const pointsUsed = Math.min(Math.max(0, Number(myPoints) || 0), totalPoints);
    const cashDue = Math.round(((totalPoints - pointsUsed) / POINTS_PER_YUAN) * 100) / 100;
    this.setData({
      checkoutPointsUsed: pointsUsed,
      checkoutCashDue: cashDue,
      checkoutCashDueText: cashDue.toFixed(2)
    });
  },

  // 图片加载失败时显示占位 emoji
  onImgError(e) {
    if (!this.data.product) return;
    this.setData({
      'product.cover_image_full': ''
    });
  },

  async loadDetail() {
    try {
      // 先用公开接口（无 token）获取商品列表，从中找目标商品
      const data = await api.request({ url: '/api/product/list/pre?page=1&pageSize=50', noToken: true });
      const list = (data && data.list) || [];
      const product = list.find(p => String(p.id) === String(this.data.productId));

      if (product) {
        this.initProduct(product);
      } else {
        // 公开接口找不到，再用需认证的详情接口
        const detail = await api.getProductDetail(this.data.productId);
        if (detail) {
          this.initProduct(detail);
        } else {
          wx.showToast({ title: '商品不存在', icon: 'none' });
          this.setData({ loading: false });
        }
      }
    } catch (e) {
      console.error('加载商品详情失败', e);
      wx.showToast({ title: '加载失败', icon: 'none' });
      this.setData({ loading: false });
    }
  },

  async loadPoints() {
    try {
      const data = await api.getPointsBalance();
      const bal = Number(data.balance || 0);
      const need = Number((this.data.product && this.data.product.price_points) || 0);
      let gap = Math.max(0, need - bal);
      let n = 0;
      if (gap) {
        const c = await rewardConfig.getConfig();
        n = Math.max(1, Math.ceil(gap / (Number(c.new_user && c.new_user.register) || 60)));
      }
      this.setData({ myPoints: bal, gapPoints: gap, gapInviteN: n }, () => this.calcCheckout());
    } catch (e) {
      this.setData({ myPoints: 0 }, () => this.calcCheckout());
    }
  },

  goInvite() {
    wx.navigateTo({ url: '/pages/referral/neighbor' });
  },

  // 现金购买
  // 2026-12-10 统一混合结算入口：积分全抵 + 现金补差（保留旧方法兼容其它入口）
  async onCheckout() {
    if (this._submitting) return;
    const { product } = this.data;
    if (!product) return;
    this._submitting = true;

    // 实时积分，避免缓存过期算错抵扣
    let myPoints = this.data.myPoints || 0;
    try {
      const bal = await api.getPointsBalance();
      if (bal && bal.balance !== undefined) myPoints = Number(bal.balance) || 0;
    } catch (e) { /* 拉不到沿用缓存 */ }
    this.setData({ myPoints });
    this.calcCheckout();

    const POINTS_PER_YUAN = 10;
    const totalPoints = Number(product.price_points) || 0;
    const pointsUsed = Math.min(myPoints, totalPoints);
    const cashDue = Math.round(((totalPoints - pointsUsed) / POINTS_PER_YUAN) * 100) / 100;
    const totalCash = Number(product.price_cash || 0);

    // 纯积分（含全额抵扣）
    if (cashDue <= 0 && totalPoints > 0) {
      this._submitting = false;
      wx.showModal({
        title: '确认兑换',
        content: `「${product.name}」\n全额积分抵扣 ${totalPoints} 积分（约¥${totalCash.toFixed(2)}），无需现金\n\n确认兑换？`,
        confirmText: '确认兑换', cancelText: '取消',
        success: (r) => { if (r.confirm) this.doMixedOrder(0); }
      });
      return;
    }

    // 混合：积分不够，现金补差
    this._submitting = false;
    wx.showModal({
      title: '积分 + 现金结算',
      content: `「${product.name}」需 ${totalPoints} 积分（约¥${totalCash.toFixed(2)}）\n` +
        `积分抵扣：${pointsUsed} 分（¥${(pointsUsed / POINTS_PER_YUAN).toFixed(2)}）\n` +
        `现金补差：¥${cashDue.toFixed(2)}\n\n确认后拉起微信支付`,
      confirmText: '去支付', cancelText: '取消',
      success: (r) => { if (r.confirm) this.doMixedOrder(1); }
    });
  },

  // 执行混合下单（requestId 幂等，防重复提交/重复扣积分）
  async doMixedOrder(payCash) {
    if (this._submitting) return;
    this._submitting = true;
    const { product } = this.data;
    const requestId = 'mallmix_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    wx.showLoading({ title: '提交中...', mask: true });
    try {
      const result = await api.request({
        url: '/api/mall/order/mixed',
        method: 'POST',
        data: { product_id: product.id, quantity: 1, requestId }
      });
      const d = (result && result.data) || result || {};

      // 全额积分抵扣成功：直接显示核销码
      if (d.status === 'paid' || (!d.cashDue && d.redemptionCode)) {
        wx.hideLoading();
        wx.showModal({
          title: '兑换成功',
          content: d.redemptionCode
            ? `核销码：${d.redemptionCode}\n\n请到门店出示此码核销`
            : '兑换成功，请在订单中查看核销码',
          showCancel: false, confirmText: '知道了',
          success: () => wx.navigateTo({ url: `/pages/order-detail/order-detail?id=${d.orderId}` })
        });
        return;
      }

      // 积分不足：拉起微信支付补差
      if (d.status === 'pending' && d.cashDue > 0) {
        wx.hideLoading();
        wx.showLoading({ title: '调起支付...' });
        await wxPay({
          amount: d.cashDue,
          order_no: d.payOrderNo || d.orderNo,
          source: 'mall',
          body: `银龄时光增辉-${product.name}`
        });
        wx.hideLoading();
        wx.showToast({ title: '支付成功', icon: 'success' });
        setTimeout(() => {
          wx.navigateTo({ url: `/pages/order-detail/order-detail?id=${d.orderId}` });
        }, 1200);
        return;
      }

      throw new Error(d.message || '下单失败');
    } catch (err) {
      wx.hideLoading();
      console.error('混合结算失败:', err);
      if (err && err.message && err.message.indexOf('取消') >= 0) return;
      wx.showModal({ title: '结算失败', content: (err && err.message) || '请稍后重试', showCancel: false });
    } finally {
      this._submitting = false;
    }
  },

  async buyWithCash() {
    const { product } = this.data;
    if (!product || product.price_cash <= 0) {
      wx.showToast({ title: '该商品暂不支持现金购买', icon: 'none' });
      return;
    }

    // 先检查是否有默认地址
    wx.showLoading({ title: '检查收货地址...' });
    let defaultAddr = null;
    try {
      const addresses = await api.request({ url: '/api/mall/addresses' });
      const addrList = Array.isArray(addresses) ? addresses : (addresses.list || []);
      defaultAddr = addrList.find(a => a.is_default) || addrList[0];
    } catch (e) {
      console.log('获取地址失败，可能无地址接口:', e);
    }

    // 如果没有地址，使用虚拟地址（门店自提模式）
    if (!defaultAddr) {
      console.log('无收货地址，使用门店自提模式');
      defaultAddr = {
        id: 0,
        consignee: '门店自提',
        phone: SERVICE_PHONE,
        province: '河南省',
        city: '周口市',
        district: '鹿邑县',
        address: '门店自提（请联系客服确认门店）',
        is_default: 1
      };
    }

    wx.hideLoading();

    wx.showModal({
        title: '确认购买',
        content: `使用微信支付 ¥${product.price_cash} 购买「${product.name}」？${defaultAddr.id === 0 ? '\n\n（门店自提模式）' : ''}`,
        confirmText: '立即支付',
        cancelText: '取消',
        success: async (res) => {
          if (!res.confirm) return;

          wx.showLoading({ title: '创建订单...' });
          try {
            // 1. 创建商城订单（适配后端接口格式）
            const orderResult = await api.request({
              url: '/api/mall/order/create',
              method: 'POST',
              data: {
                items: [{
                  productId: product.id,
                  quantity: 1,
                  skuIndex: 0
                }],
                addressId: defaultAddr.id,
                pointsToUse: 0,
                userRemark: ''
              }
            });

            if (!orderResult || !orderResult.orderId) {
              throw new Error('创建订单失败');
            }

            const orderId = orderResult.orderId;
            const orderNo = orderResult.orderNo || String(orderId);
            const actualCash = orderResult.totalCash || product.price_cash;

            // 如果实际支付金额为0（全额积分抵扣），直接成功
            if (actualCash <= 0) {
              wx.hideLoading();
              wx.showToast({ title: '兑换成功', icon: 'success' });
              setTimeout(() => {
                wx.navigateTo({ url: `/pages/order-detail/order-detail?id=${orderId}` });
              }, 1500);
              return;
            }

            wx.hideLoading();
            wx.showLoading({ title: '调起支付...' });

            // 2. 调起微信支付
            await wxPay({
              amount: actualCash,
              body: `银龄时光增辉-${product.name}`,
              order_no: orderNo
            });

            wx.hideLoading();
            wx.showToast({ title: '支付成功', icon: 'success' });

            // 3. 跳转到订单详情页
            setTimeout(() => {
              wx.navigateTo({ url: `/pages/order-detail/order-detail?id=${orderId}` });
            }, 1500);

          } catch (err) {
            wx.hideLoading();
            console.error('现金购买失败:', err);

            if (err.message && err.message.includes('取消')) {
              return;
            }

            wx.showModal({
              title: '支付失败',
              content: err.message || '请稍后重试',
              showCancel: false,
              confirmText: '知道了'
            });
          }
        }
      });
  },

  // 积分兑换
  redeemWithPoints() {
    const { product, myPoints } = this.data;
    if (!product) {
      wx.showToast({ title: '商品信息加载中，请稍候', icon: 'none' });
      return;
    }
    const needPoints = product.price_points;

    if (needPoints > 0 && myPoints < needPoints) {
      const hasCashPrice = Number(product.price_cash) > 0;
      wx.showModal({
        title: '积分不足',
        content: hasCashPrice
          ? `兑换此商品需要 ${needPoints} 积分，您当前有 ${myPoints} 积分\n\n可直接使用现金购买（¥${product.price_cash}），或前往「我的 → 积分任务」获取更多积分`
          : `兑换此商品需要 ${needPoints} 积分，您当前有 ${myPoints} 积分\n\n可联系客服购买，或前往「我的 → 积分任务」获取更多积分`,
        confirmText: hasCashPrice ? '现金购买' : '联系客服',
        cancelText: '取消',
        success: (r) => {
          if (r.confirm) {
            // 2026-11-19 老吴拍板：积分不够可直接付现金（复用商城现金购买链路）
            if (hasCashPrice) {
              this.buyWithCash();
            } else {
              this.contactService();
            }
          }
        }
      });
      return;
    }

    wx.showModal({
      title: '确认兑换',
      content: `使用 ${needPoints} 积分兑换「${product.name}」？\n\n兑换码将在兑换成功后展示，凭码到门店核销`,
      confirmText: '确认兑换',
      cancelText: '取消',
      success: async (res) => {
        if (!res.confirm) return;
        wx.showLoading({ title: '兑换中...' });
        try {
          const result = await api.redeemProduct(product.id);
          wx.hideLoading();
          wx.showModal({
            title: '🎉 兑换成功',
            content: `核销码：${result.code}\n\n请到门店出示此码进行核销`,
            showCancel: false,
            confirmText: '知道了'
          });
        } catch (err) {
          wx.hideLoading();
          wx.showToast({ title: err.message || '兑换失败', icon: 'none' });
        }
      }
    });
  },

  // 联系客服（直接可拨，不再只弹一个号码 toast）
  contactService() {
    wx.makePhoneCall({
      phoneNumber: SERVICE_PHONE,
      fail: () => wx.showToast({ title: `客服电话：${SERVICE_PHONE}`, icon: 'none', duration: 3000 })
    });
  }
});
