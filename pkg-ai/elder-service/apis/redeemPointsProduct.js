// 原子接口：提交积分兑换订单（选定商品后用积分兑换）
// 场景：用户选定适老商品并确认后提交积分兑换，形成兑换订单。
// 动作：POST /api/mall/order/create（私有，需登录）。需要收货地址：未传 addressId 时
// 自动取用户默认收货地址；没有地址则引导进商品页填写地址后再提交。
const { apiGetPrivate, apiPostPrivate, err, notice } = require('./_request.js');

async function redeemPointsProduct({ productId, quantity = 1, addressId, remark } = {}) {
  const pid = Number(productId);
  if (!productId || !isFinite(pid) || pid <= 0) {
    return err('缺少商品编号 productId。请先调用 browsePointsMall 选定商品并拿到 products[].productId 原值，禁止编造。');
  }
  const qty = Math.max(1, Math.min(20, Number(quantity) || 1));
  try {
    let addrId = Number(addressId) || 0;
    if (!addrId) {
      try {
        const data = await apiGetPrivate('/api/mall/addresses');
        const list = (data && (data.list || data.addresses || data.items)) || (Array.isArray(data) ? data : []);
        const def = (Array.isArray(list) ? list : []).find(function (a) { return a.is_default || a.isDefault; }) || (Array.isArray(list) ? list[0] : null);
        if (def) addrId = Number(def.id) || 0;
      } catch (e) { /* 地址取不到就走引导 */ }
    }
    if (!addrId) {
      return Object.assign(notice('未能提交积分兑换：当前账号还没有收货地址，需要先填写收货地址（本次未下单，积分未扣）。请如实告知用户，并引导点击下方卡片进入商品详情页填写收货地址后再确认兑换（助手不能代填地址，也不要声称已兑换）。'), {
        handoff: () => ({ query: 'productId=' + pid, payload: { productId: pid, needAddress: true } })
      });
    }
    const data = (await apiPostPrivate('/api/mall/order/create', {
      items: [{ productId: pid, quantity: qty }],
      addressId: addrId,
      userRemark: String(remark || '').slice(0, 200)
    })) || {};
    const result = {
      orderId: Number(data.orderId || data.order_id || data.id || 0) || undefined,
      orderNo: String(data.orderNo || data.order_no || ''),
      pointsUsed: Number(data.totalPoints || data.total_points || data.pointsUsed || 0) || undefined,
      cashDue: data.totalCash != null ? Number(data.totalCash) : (data.cashDue != null ? Number(data.cashDue) : undefined),
      status: String(data.status || 'created'),
      statusText: '兑换订单已提交'
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `积分兑换订单已提交（商品编号 ${pid} × ${qty}）${result.orderNo ? '，订单号 ' + result.orderNo : ''}${result.pointsUsed != null ? '，使用积分 ' + result.pointsUsed : ''}${result.cashDue ? '，需补现金 ' + result.cashDue + ' 元' : ''}。请如实告知用户订单已提交，并引导点击下方卡片查看商品与订单状态；如提示需支付/补差，请在页面内完成。`
      }],
      structuredContent: result,
      handoff: () => ({ query: 'productId=' + pid, payload: result })
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) return err('提交积分兑换需要先登录。请引导用户点击下方卡片进入商品页登录后提交兑换。禁止声称已兑换。');
    return Object.assign(err('提交积分兑换失败：' + (e && e.message || '未知错误') + '。请如实告知用户并引导点击下方卡片进入商品页核对后重试；禁止声称已兑换。'), {
      handoff: () => ({ query: 'productId=' + pid, payload: { productId: pid } })
    });
  }
}

module.exports = redeemPointsProduct;
