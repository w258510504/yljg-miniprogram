/**
 * SaaS 套餐门店配置 / 统一在线下单 接口层
 *
 * 铁律：
 * 1. 门店名称、地址、营业时间、套餐价格全部来自后端，不在小程序里写死；
 * 2. 公共接口不返回门店电话 / 二维码，页面也不提供拨号、复制微信号；
 * 3. 后端接口未部署或断网时，静默回落到平台默认模板，页面照常可用。
 */
const api = require('./api');
const PKG = require('./package-data');

let cachedStoreId = null;

/** 当前选中的门店：优先用户资料，其次台账子门店选择 */
function currentStoreId() {
  try {
    const app = getApp();
    const u = (app && app.globalData && app.globalData.userInfo) || wx.getStorageSync('userInfo') || {};
    if (u.storeId) return Number(u.storeId) || 0;
    if (u.store_id) return Number(u.store_id) || 0;
    const s = wx.getStorageSync('ledgerCurrentSubStore');
    if (s && s.id) return Number(s.id) || 0;
  } catch (e) {}
  return 0;
}

/** 记住用户选择的门店，供套餐页与下单页共用 */
function setCurrentStore(id, name) {
  const sid = Number(id) || 0;
  try {
    const app = getApp();
    const base = (app && app.globalData && app.globalData.userInfo) || wx.getStorageSync('userInfo') || {};
    const u = Object.assign({}, base, { storeId: sid, store_name: name || '' });
    if (app && app.globalData) app.globalData.userInfo = u;
    wx.setStorageSync('userInfo', u);
    let sub = {};
    try { sub = wx.getStorageSync('ledgerCurrentSubStore') || {}; } catch (e) {}
    wx.setStorageSync('ledgerCurrentSubStore', Object.assign({}, sub, { id: sid, name: name || '' }));
  } catch (e) {}
  invalidate();
}

function loadConfig(storeId) {
  return api.request({
    url: '/api/saas/public/config?storeId=' + (Number(storeId) || 0),
    noToken: true
  }).then(function (d) {
    return (d && (d.store || d.packages || d.notes)) ? d : null;
  });
}

function loadStores() {
  return api.request({ url: '/api/saas/public/stores', noToken: true })
    .then(function (d) { return (d && d.stores) || []; })
    .catch(function () { return []; });
}

/** 拉取并合并门店配置；失败静默回落平台默认模板 */
function ensure(storeId) {
  const sid = storeId === undefined || storeId === null ? currentStoreId() : (Number(storeId) || 0);
  if (cachedStoreId === sid && PKG.hasStore()) return Promise.resolve(PKG.getStoreInfo());
  return loadConfig(sid).then(function (cfg) {
    if (cfg) PKG.applyStoreConfig(cfg);
    else PKG.resetStoreConfig();
    cachedStoreId = sid;
    return PKG.getStoreInfo();
  }).catch(function () {
    PKG.resetStoreConfig();
    cachedStoreId = null;
    return null;
  });
}

function invalidate() { cachedStoreId = null; }

/** 统一在线下单：金额由服务端按门店配置计算，前端不传价格 */
function createOrder(data) {
  return api.request({ url: '/api/saas/orders', method: 'POST', data: data });
}

function getMyOrders() {
  return api.request({ url: '/api/saas/orders/my' })
    .then(function (d) { return (d && d.orders) || []; })
    .catch(function () { return []; });
}

module.exports = {
  currentStoreId: currentStoreId,
  setCurrentStore: setCurrentStore,
  loadConfig: loadConfig,
  loadStores: loadStores,
  ensure: ensure,
  invalidate: invalidate,
  createOrder: createOrder,
  getMyOrders: getMyOrders
};
