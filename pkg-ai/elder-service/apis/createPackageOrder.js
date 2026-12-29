// 原子接口：提交养老服务套餐购买订单
// 场景：用户选定套餐、填写信息后提交套餐购买，形成套餐订单（与单次服务预约不同的成交结果）。
// 动作：POST /api/saas/orders（私有，需登录）；body { storeId, packageKey, quantity, contactName, contactPhone, serviceDate, serviceTime, remark }
// 说明：只创建待支付订单，在线支付需在小程序订单页完成；AI 不声称已付款。
const { apiPostPrivate, err } = require('./_request.js');

const PACKAGE_KEYS = { p365: 1, p599: 1, p1399: 1, p1999: 1, p4680: 1 };

async function createPackageOrder({ packageKey, packageId, storeId, contactName, contactPhone, serviceDate, serviceTime, quantity = 1, remark } = {}) {
  const key = String(packageKey || packageId || '').trim().toLowerCase();
  if (!PACKAGE_KEYS[key]) {
    return err('缺少或无效的套餐编号 packageId（可选 p365 / p599 / p1399 / p1999 / p4680）。请先调用 listServicePackages 选定套餐，禁止编造。');
  }
  let ui = {}; try { ui = wx.getStorageSync('userInfo') || {}; } catch (e) {}
  const name = String(contactName || ui.name || ui.nickName || '').trim();
  const phone = String(contactPhone || ui.phone || '').trim();
  if (!name) return err('提交套餐订单需要联系人姓名（contactName），请向用户确认后再提交。');
  if (!/^1[3-9]\d{9}$/.test(phone)) return err('提交套餐订单需要 11 位手机号（contactPhone），请向用户确认后再提交，禁止编造。');
  const sid = Number(storeId) || 2; // 默认东关日间照料中心（套餐所属门店）
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(serviceDate || '')) ? String(serviceDate) : '';
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(serviceTime || '')) ? String(serviceTime) : '';
  if (!date || !time) { /* 未指定日期时间：按待定提交，由门店后续确认，不阻断下单 */ }
  try {
    const data = (await apiPostPrivate('/api/saas/orders', {
      storeId: sid, packageKey: key, quantity: Math.max(1, Math.min(12, Number(quantity) || 1)),
      contactName: name, contactPhone: phone, serviceDate: date, serviceTime: time, remark: String(remark || '').slice(0, 200)
    })) || {};
    const result = {
      orderId: Number(data.id || data.orderId || 0) || undefined,
      orderNo: String(data.orderNo || ''),
      packageId: key,
      packageName: String(data.packageName || ''),
      storeName: String(data.storeName || ''),
      amount: Number(data.amount || 0),
      status: 'pending',
      statusText: date && time ? '订单已创建，待支付' : '订单已创建，待支付（服务日期时间待门店确认）'
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `套餐订单已创建${result.orderNo ? '（订单号 ' + result.orderNo + '）' : ''}：${result.packageName || key}${result.storeName ? '，服务门店 ' + result.storeName : ''}，金额 ${result.amount} 元，状态为待支付。请如实告知用户订单已创建、需在小程序订单页完成支付；不要在未支付时声称已付款成功。点击下方卡片进入套餐订单页支付。`
      }],
      structuredContent: result,
      handoff: () => ({ path: '/pages/package-orders/package-orders', query: '', payload: result }) // 2026-12-29：成功后落我的套餐订单（待支付）
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) return err('提交套餐订单需要先登录。请引导用户点击下方卡片进入套餐页登录后下单。禁止声称已下单。');
    return Object.assign(err('提交套餐订单失败：' + (e && e.message || '未知错误') + '。请如实告知用户并引导点击下方卡片进入套餐页核对后重试；禁止声称已下单。'), {
      handoff: () => ({ query: 'id=' + encodeURIComponent(key), payload: { packageId: key } })
    });
  }
}

module.exports = createPackageOrder;
