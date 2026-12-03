// miniprogram/utils/payment.js
const { request } = require('./api');

/**
 * 获取当前用户的 openid
 * 优先从 app.globalData.userInfo 读取，其次从本地缓存读取
 */
function getOpenId() {
  const app = getApp();
  // 优先从 globalData 读取（登录时已写入）
  const gd = app.globalData || {};
  const gdUser = gd.userInfo || {};
  if (gdUser.openid) return gdUser.openid;
  // 其次从 userInfo 缓存读取
  const cached = wx.getStorageSync('userInfo') || {};
  if (cached.openid) return cached.openid;
  // 兜底：尝试从 /api/auth/me 获取
  return null;
}

/**
 * 异步获取 openid（含网络兜底）
 * 如果缓存中没有，则重新 wx.login 获取 code 再调后端换 openid
 */
async function getOpenIdAsync() {
  const cached = getOpenId();
  if (cached) return cached;
  // 缓存没有 → 重新调 wx.login 拿 code → 调后端获取 openid
  try {
    const code = await new Promise((resolve, reject) => {
      wx.login({ success: r => resolve(r.code), fail: reject });
    });
    if (!code) return null;
    const result = await request({
      url: '/api/auth/get-openid',
      method: 'POST',
      data: { code },
    });
    if (result && result.openid) {
      // 写入缓存，后续直接用
      const userInfo = wx.getStorageSync('userInfo') || {};
      userInfo.openid = result.openid;
      wx.setStorageSync('userInfo', userInfo);
      const app = getApp();
      if (app.globalData.userInfo) {
        app.globalData.userInfo.openid = result.openid;
      }
      return result.openid;
    }
  } catch (e) {
    console.error('[payment] getOpenIdAsync failed:', e);
  }
  return null;
}

/**
 * 调用微信支付（JSAPI）
 * @param {Object} options
 * @param {number|string} options.amount - 支付金额（元，会自动转分）
 * @param {string} options.body - 商品描述，默认"银龄时光增辉-服务费用"
 * @param {string} [options.orderNo] - 商户订单号（可选，后端自动生成）
 * @param {string} [options.openid] - 微信openid（可选，不传则自动获取）
 */
async function wxPay(options) {
  if (!options || !options.amount) {
    throw { message: '缺少支付金额' };
  }

  // 获取 openid
  let openid = options.openid;
  if (!openid) {
    openid = getOpenId();
  }
  if (!openid) {
    // 缓存没有，异步获取
    openid = await getOpenIdAsync();
  }
  if (!openid) {
    throw { message: '获取用户身份失败，请重新登录' };
  }

  // 金额：元 → 分（微信支付最小单位1分）
  const total_fee = Math.round(parseFloat(options.amount) * 100);
  if (total_fee < 1) {
    throw { message: '支付金额最小0.01元' };
  }

  // 调用后端统一下单接口
  const result = await request({
    url: '/api/payment/precreate',
    method: 'POST',
    data: {
      openid,
      out_trade_no: options.order_no || String(Date.now()),
      total_fee,
      body: options.body || '银龄时光增辉-服务费用',
      trade_type: 'JSAPI',
      source: options.source || ''  // saas 订单回查标记，供后端按订单取金额与单号
    },
  });
  // result 已是 res.data.data（request 内部做了 code===0 判断）
  const payParams = result;

  // 调起微信支付
  return new Promise((resolve, reject) => {
    wx.requestPayment({
      timeStamp: payParams.timeStamp,
      nonceStr: payParams.nonceStr,
      package: payParams.package,
      signType: payParams.signType || 'MD5',
      paySign: payParams.paySign,
      success: () => {
        resolve({
          success: true,
          orderNo: payParams.out_trade_no || '',
        });
      },
      fail: (err) => {
        if (err.errMsg && err.errMsg.includes('cancel')) {
          reject({ message: '用户取消支付' });
        } else {
          reject({ message: err.errMsg || '支付失败' });
        }
      },
    });
  });
}

/**
 * 查询支付结果
 * @param {string} orderNo - 商户订单号
 */
function queryOrder(orderNo) {
  if (!orderNo) return Promise.reject({ message: '缺少订单号' });
  return request({
    url: `/api/payment/query?order_no=${orderNo}`,
    method: 'GET',
  });
}

/**
 * 获取支付记录列表（后端未实现时返回空数组）
 */
function getPaymentRecords(page = 1, pageSize = 20) {
  return request({
    url: `/api/payment/records?page=${page}&pageSize=${pageSize}`,
    method: 'GET',
  }).catch(() => ({ list: [], total: 0 }));
}

module.exports = { wxPay, queryOrder, getPaymentRecords };
