// miniprogram/utils/api.js
// 自动识别小程序环境，无需手动切换
const env = wx.getAccountInfoSync().miniProgram.envVersion;

// 三个环境均指向线上（如需区分开发/体验/正式，在此修改）
const API_BASE = 'https://api.ysjbj.cn';

// 本地存储 key
const TOKEN_KEY = 'token';
const USER_KEY = 'userInfo';
const STAFF_TOKEN_KEY = 'staffToken';
const STAFF_USER_KEY = 'staffInfo';
const GUARDIAN_TOKEN_KEY = 'guardian_token';
// 关爱端（志愿者/社区工作者/家属）独立 token，避免与长者 token 互相覆盖
const CARE_TOKEN_KEY = 'careToken';
const CARE_USER_KEY = 'careInfo';

/**
 * 封装请求方法
 */
function request(options, retryCount = 0) {
  return new Promise((resolve, reject) => {
    let tokenKey = TOKEN_KEY;
    if (options.staffToken) tokenKey = STAFF_TOKEN_KEY;
    else if (options.guardianToken) tokenKey = 'guardian_token';
    else if (options.careToken) tokenKey = CARE_TOKEN_KEY;
    const token = options.noToken ? '' : wx.getStorageSync(tokenKey);

    wx.request({
      url: API_BASE + options.url,
      method: options.method || 'GET',
      data: options.data,
      timeout: 10000,
      header: {
        'Content-Type': 'application/json',
        'Authorization': token ? `Bearer ${token}` : ''
      },
      success: (res) => {
        if (res.data.code === 0) {
          // 兜底（2026-10-25）：部分接口返回扁平结构 {code:0, token, orders,...} 没有 data 包裹，
          // 原来直接 resolve(res.data.data) 会得到 undefined，调用方读 res.token/res.orders 直接报错
          resolve(res.data.data !== undefined ? res.data.data : res.data);
        } else if (res.data.code === 401) {
          if (options.noToken) {
            reject({ code: 401, message: '登录失败，请检查手机号和密码' });
            return;
          }
          if (retryCount >= 1) {
            reject({ code: 401, message: '登录已过期，请重新进入小程序' });
            return;
          }
          wx.removeStorageSync(tokenKey);
          if (options.staffToken) {
            wx.removeStorageSync(STAFF_USER_KEY);
            reject({ code: 401, message: '员工登录已过期，请重新登录' });
            return;
          }
          if (options.guardianToken) {
            wx.removeStorageSync('guardian_info');
            reject({ code: 401, message: '守望者登录已过期，请重新登录' });
            return;
          }
          wx.removeStorageSync(USER_KEY);
          login().then(result => {
            if (result && result.type === 'logged_in') {
              request(options, retryCount + 1).then(resolve).catch(reject);
            } else if (result && result.type === 'bind_phone') {
              reject({ code: 401, message: '请先绑定手机号后重新进入' });
            } else {
              reject({ code: 401, message: '登录失败，请重新进入小程序' });
            }
          }).catch(() => {
            reject({ code: 401, message: '登录失败，请重新进入小程序' });
          });
        } else {
          reject(res.data);
        }
      },
      fail: () => reject({ message: '网络错误，请稍后重试' })
    });
  });
}

/**
 * 上传文件
 */
function uploadFile(options) {
  return new Promise((resolve, reject) => {
    const token = wx.getStorageSync('token') || '';
    wx.uploadFile({
      ...options,
      header: {
        ...(options.header || {}),
        'Authorization': token
      },
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            const data = JSON.parse(res.data);
            if (data.code === 0 || data.code === 200) {
              resolve(data.data || data.url || res.data);
            } else {
              reject(data);
            }
          } catch {
            resolve(res.data);
          }
        } else {
          reject({ message: '上传失败', statusCode: res.statusCode });
        }
      },
      fail: (err) => reject(err)
    });
  });
}

/**
 * 微信登录
 */
function login() {
  return new Promise((resolve, reject) => {
    wx.login({
      success: (res) => {
        if (!res.code) { reject({ message: '获取登录凭证失败' }); return; }
        const token = wx.getStorageSync(TOKEN_KEY);
        wx.request({
          url: API_BASE + '/api/auth/wx-login',
          method: 'POST',
          data: { code: res.code, role: 'elder' },
          header: { 'Content-Type': 'application/json', 'Authorization': token ? `Bearer ${token}` : '' },
          success: (httpRes) => {
            const data = httpRes.data;
            if (data.code === 0) {
              wx.setStorageSync(TOKEN_KEY, data.data.token);
              wx.setStorageSync(USER_KEY, data.data.user);
              resolve({ type: 'logged_in', user: data.data.user });
            } else if (data.code === 1) {
              resolve({ type: 'bind_phone', openid: data.data.openid, unionid: data.data.unionid });
            } else {
              reject({ message: data.message || '登录失败' });
            }
          },
          fail: () => reject({ message: '网络错误' })
        });
      },
      fail: () => reject({ message: '微信登录失败' })
    });
  });
}

function phoneLogin(phone, password) {
  return request({ url: '/api/auth/phone-login', method: 'POST', data: { phone, password } })
    .then(data => {
      wx.setStorageSync(TOKEN_KEY, data.token);
      wx.setStorageSync(USER_KEY, data.user);
      return data.user;
    });
}

function register(phone, password, name, code, store_id) {
  return request({ url: '/api/auth/register', method: 'POST', data: { phone, password, name, code, store_id } })
    .then(data => {
      wx.setStorageSync(TOKEN_KEY, data.token);
      wx.setStorageSync(USER_KEY, data.user);
      return data.user;
    });
}

function bindPhone(openid, phone, password, name, store_id) {
  return request({ url: '/api/auth/bind-phone', method: 'POST', data: { openid, phone, password, name, store_id } })
    .then(data => {
      wx.setStorageSync(TOKEN_KEY, data.token);
      wx.setStorageSync(USER_KEY, data.user);
      return data.user;
    });
}

function getWxCode() {
  return new Promise((resolve, reject) => { wx.login({ success: r => resolve(r.code), fail: reject }); });
}

/**
 * 修改 / 首次设置密码（需登录）
 * @param {string} newPassword 新密码（6-20位）
 * @param {string} [oldPassword] 原密码——已设过密码时必填
 */
function changePassword(newPassword, oldPassword) {
  const data = { newPassword };
  if (oldPassword) data.oldPassword = oldPassword;
  return request({ url: '/api/auth/change-password', method: 'POST', data });
}

/** 查询当前账号是否已设过密码（决定"修改密码"页是否显示原密码栏） */
function getPasswordStatus() {
  return request({ url: '/api/auth/password-status' });
}

function checkLogin() { return !!wx.getStorageSync(TOKEN_KEY); }
function getUserInfo() { return wx.getStorageSync(USER_KEY); }
function getMe() { return request({ url: '/api/auth/me' }); }
function getPointsBalance() { return request({ url: '/api/points/balance' }); }

function getPointsRecords(page = 1, pageSize = 20, type = 'all') {
  return request({ url: `/api/points/records?page=${page}&pageSize=${pageSize}&type=${type}` });
}

function getTimeRecords(page = 1, pageSize = 20) {
  return request({ url: `/api/user/time-records?page=${page}&pageSize=${pageSize}` });
}

function getMyOrders(status = '') {
  let url = '/api/order/my';
  if (status) url += `?status=${status}`;
  return request({ url });
}

function checkIn(storeId, latitude, longitude) {
  return request({ url: '/api/user/time-records', method: 'POST', data: { store_id: storeId, latitude, longitude } });
}

function checkOut(recordId) {
  return request({ url: `/api/user/time-records/${recordId}/checkout`, method: 'PUT', data: {} });
}

// 门店服务人员列表（小程序展示用，无需登录）
function getEmployees(storeId = 1, role = '') {
  let url = `/api/employee-public/list?store_id=${storeId}`;
  if (role) url += `&role=${encodeURIComponent(role)}`;
  return request({ url, noToken: true });
}

function getEmployeeDetail(id) { return request({ url: `/api/employee-public/${id}` }); }

// 读取小程序当前选中的门店 id（与 ledger-stores 页的 CURRENT_SUB_STORE_KEY 对应）
// 未选门店时返回 null，由后端回落到总部模板，保证空门店也能正常展示
function getCurrentStoreId() {
  try {
    const s = wx.getStorageSync('ledgerCurrentSubStore');
    if (s && s.id) return s.id;
  } catch (e) {}
  return null;
}

function getProducts(category = '', page = 1, pageSize = 20, storeId = null) {
  if (storeId === null) storeId = getCurrentStoreId();
  let url = `/api/product/list/pre?page=${page}&pageSize=${pageSize}`;
  if (category && category !== 'all') url += `&category=${encodeURIComponent(category)}`;
  if (storeId) url += `&storeId=${storeId}`;
  return request({ url, noToken: true });
}

function getProductDetail(id, storeId = null) {
  if (storeId === null) storeId = getCurrentStoreId();
  let url = `/api/mall/products/detail/${id}`;
  if (storeId) url += `?storeId=${storeId}`;
  return request({ url });
}

function redeemProduct(productId) {
  return request({ url: '/api/redemption/redeem', method: 'POST', data: { productId } });
}

function getMyCodes() { return request({ url: '/api/redemption/my-codes' }); }

function applyPoints(data) {
  return request({
    url: '/api/points/apply', method: 'POST',
    data: { rule_id: data.rule_id || data.ruleId, remark: data.remark || '', photo_url: data.photo_url || data.image || '' }
  });
}

function storeWxLogin() {
  console.warn('[API] storeWxLogin: 后端未实现 store-wx-login');
  return new Promise((resolve, reject) => {
    wx.login({ success: res => res.code ? resolve({ type: 'not_bound', openid: 'wx_' + res.code }) : reject({ message: '获取登录凭证失败' }), fail: reject });
  });
}

function storeLogin(username, password) {
  return request({ url: '/api/auth/store-login', method: 'POST', data: { username, password } })
    .then(data => {
      wx.setStorageSync(STAFF_TOKEN_KEY, data.token);
      wx.setStorageSync(STAFF_USER_KEY, data.user);
      return data.user;
    });
}

function bindStoreOpenid(username, password) {
  console.warn('[API] bindStoreOpenid: 后端未实现 bind-store-openid');
  return storeLogin(username, password);
}

function checkStaffLogin() { return !!wx.getStorageSync(STAFF_TOKEN_KEY); }
function getStaffInfo() { return wx.getStorageSync(STAFF_USER_KEY); }

// ============================================================
// 以下函数原本写在 module.exports 内部（ES6 简写语法），
// 改为独立 function 声明以避免前向引用 ReferenceError
// ============================================================

function getPointsRules() {
  return request({ url: '/api/points/rules' });
}

function createTaskWithLocation(data) {
  return request({ url: '/api/task/create-with-location', method: 'POST', data });
}

function getNearbyWorkers(lat, lng, radius = 5000) {
  return request({ url: `/api/task/nearby-workers?lat=${lat}&lng=${lng}&radius=${radius}` });
}

function getNearbyStores(lat, lng) {
  return request({ url: `/api/store/nearby?lat=${lat}&lng=${lng}` });
}

function sendEmergencyAlert(data) {
  return request({ url: '/api/emergency/alert', method: 'POST', data });
}

function getEmergencyList(status, page = 1) {
  let url = `/api/emergency/list?page=${page}`;
  if (status !== undefined) url += `&status=${status}`;
  return request({ url });
}

function handleEmergency(id, action, remark = '') {
  return request({ url: `/api/emergency/${id}/handle`, method: 'POST', data: { action, remark } });
}

function getEmergencyTracking(id) {
  return request({ url: `/api/emergency/${id}/tracking` });
}

// 上报追踪位置（POST，sos.js 实时追踪用）
function reportEmergencyTracking(id, data) {
  return request({ url: `/api/emergency/${id}/tracking`, method: 'POST', data });
}

function getEmergencyContacts() {
  return request({ url: '/api/emergency/contacts' });
}

function addEmergencyContact(data) {
  return request({ url: '/api/emergency/contacts', method: 'POST', data });
}

function deleteEmergencyContact(id) {
  return request({ url: `/api/emergency/contacts/${id}/delete`, method: 'POST' });
}

// ===== 微信订阅消息 =====
// 获取可订阅的模板列表（后端配置下发，公开）
function getWxTemplates() {
  return request({ url: '/api/wx/templates', noToken: true });
}

// 请求订阅授权（一次性订阅，返回 { [tmplId]: 'accept'|'reject'|'ban' }）
function subscribeMessage(templateIds) {
  return new Promise((resolve) => {
    if (!templateIds || !templateIds.length) return resolve({});
    wx.requestSubscribeMessage({
      tmplIds: templateIds,
      success: (res) => resolve(res || {}),
      fail: () => resolve({}),
    });
  });
}

// 上报订阅授权结果（accept 的模板）。options 可传 { careToken:true } 用于关爱端上报
function reportSubscribe(templateIds, options = {}) {
  return request({ url: '/api/wx/subscribe', method: 'POST', data: { templateIds }, ...options });
}

// 家属绑定长者（凭 code 换 openid，家属未登录时也需访问）
function bindFamily(code, elderId, name) {
  return request({ url: '/api/wx/bind-family', method: 'POST', data: { code, elderId, name }, noToken: true });
}

// 员工绑定微信（凭 code 换 openid，员工登录态）
function bindStaff(code) {
  return request({ url: '/api/wx/bind-staff', method: 'POST', data: { code }, staffToken: true });
}

// 老人端：上报微信运动加密数据（后端用 session_key 解密，支撑「无活动监测」）
function reportWeRun(encryptedData, iv) {
  return request({ url: '/api/elder-monitor/werun', method: 'POST', data: { encryptedData, iv } });
}

// ===== 关爱端（志愿者/社区工作者/家属）=====
// 关爱端手机号登录（志愿者/社区/家属，独立 careToken 存储）
function careLogin(phone, password) {
  return request({ url: '/api/auth/phone-login', method: 'POST', data: { phone, password }, noToken: true })
    .then(data => {
      wx.setStorageSync(CARE_TOKEN_KEY, data.token);
      wx.setStorageSync(CARE_USER_KEY, data.user);
      return data.user;
    });
}

// 关爱端注册（user_type: volunteer/community/child；家属可带 bind_elder_id）
function careRegister(payload) {
  return request({ url: '/api/auth/register', method: 'POST', data: payload, noToken: true })
    .then(data => {
      wx.setStorageSync(CARE_TOKEN_KEY, data.token);
      wx.setStorageSync(CARE_USER_KEY, data.user);
      return data.user;
    });
}

function checkCareLogin() { return !!wx.getStorageSync(CARE_TOKEN_KEY); }
function getCareInfo() { return wx.getStorageSync(CARE_USER_KEY) || null; }
function careLogout() {
  wx.removeStorageSync(CARE_TOKEN_KEY);
  wx.removeStorageSync(CARE_USER_KEY);
}

// 救援人员位置上报（员工/志愿者/社区工作者，用于 SOS 5公里就近通知）
// accountType: 'staff' | 'volunteer' | 'community'
function reportRescuerLocation(lat, lng, accountType) {
  const opts = { url: '/api/wx/report-location', method: 'POST', data: { lat, lng, accountType } };
  if (accountType === 'staff') opts.staffToken = true;
  else opts.careToken = true;
  return request(opts);
}

// 家属查询绑定的父母（长者）信息
function getMyElders() {
  return request({ url: '/api/wx/my-elders', careToken: true });
}

// 家属绑定父母（已登录家属，凭长者手机号定位长者）
function bindElderToFamily(payload) {
  return request({ url: '/api/wx/bind-elder', method: 'POST', data: payload, careToken: true });
}

function getTaskTrack(taskId) {
  return request({ url: `/api/task/${taskId}/track` });
}

function reportTaskLocation(taskId, data) {
  return request({ url: `/api/task/${taskId}/report-location`, method: 'POST', data });
}

function getNearbyRecommend(lat, lng, radius = 3000) {
  return request({ url: `/api/service/nearby-recommend?lat=${lat}&lng=${lng}&radius=${radius}` });
}

function searchService(keyword, lat, lng) {
  let url = `/api/service/search?keyword=${encodeURIComponent(keyword)}`;
  if (lat && lng) url += `&lat=${lat}&lng=${lng}`;
  return request({ url });
}

function updateUserLocation(lat, lng, accuracy) {
  return request({ url: '/api/user/location', method: 'POST', data: { latitude: lat, longitude: lng, accuracy } });
}

function staffVerifyCode(code) {
  return request({ url: '/api/store/verify-order', method: 'POST', data: { code }, staffToken: true });
}

function staffGetPendingPoints(page = 1, pageSize = 20) {
  const staffInfo = wx.getStorageSync(STAFF_USER_KEY) || {};
  return request({ url: `/api/points/pending?page=${page}&pageSize=${pageSize}&storeId=${staffInfo.storeId || ''}`, staffToken: true });
}

function staffAuditPoints(recordId, action, remark = '') {
  // 2026-11-05：后端 /api/points/approve 读的是 { recordId, approved, remark }，
  // 原先用 { id, action } 导致「存时间」审核永远报「记录不存在」。
  return request({ url: '/api/points/approve', method: 'POST', data: { recordId, approved: action === 'approve', remark }, staffToken: true });
}

// 员工端：积分申请列表（用户主动申请的积分）
function staffGetApplyList(status = 'pending', page = 1, pageSize = 20) {
  const staffInfo = wx.getStorageSync(STAFF_USER_KEY) || {};
  return request({ url: `/api/points/apply-list?status=${status}&page=${page}&pageSize=${pageSize}&storeId=${staffInfo.storeId || ''}`, staffToken: true });
}

// 员工端：审核积分申请
function staffAuditApply(recordId, approved, remark = '') {
  return request({ url: '/api/points/apply-audit', method: 'POST', data: { recordId, approved, remark }, staffToken: true });
}

function staffGetCustomers(page = 1, pageSize = 20) {
  const staffInfo = wx.getStorageSync(STAFF_USER_KEY) || {};
  return request({ url: `/api/store/customers?page=${page}&pageSize=${pageSize}&storeId=${staffInfo.storeId || ''}`, staffToken: true });
}

function guardianLogin(data) {
  return request({ url: '/api/guardian/public/login', method: 'POST', data, noToken: true });
}

function guardianRegister(data) {
  return request({ url: '/api/guardian/public/register', method: 'POST', data, noToken: true });
}

function guardianWxLogin(code) {
  return request({ url: '/api/guardian/public/login', method: 'POST', data: { code }, noToken: true });
}

function guardianProfile() {
  return request({ url: '/api/guardian/profile', guardianToken: true });
}

function guardianUpdateProfile(data) {
  return request({ url: '/api/guardian/profile', method: 'PUT', data, guardianToken: true });
}

function guardianWithdraw(data) {
  return request({ url: '/api/guardian/withdrawal', method: 'POST', data, guardianToken: true });
}

function guardianWithdrawals(page = 1, pageSize = 20) {
  return request({ url: `/api/guardian/withdrawals?page=${page}&pageSize=${pageSize}`, guardianToken: true });
}

function guardianMyOrders(page = 1, pageSize = 20, status = '') {
  let url = `/api/guardian/my-orders?page=${page}&pageSize=${pageSize}`;
  if (status) url += `&status=${status}`;
  return request({ url, guardianToken: true });
}

function getGuardianPackages(city) {
  let url = '/api/guardian/packages';
  if (city) url += `?city=${encodeURIComponent(city)}`;
  return request({ url });
}

function getGuardianPackageDetail(id) {
  return request({ url: `/api/guardian/packages/${id}` });
}

function getGuardianPatients() {
  return request({ url: '/api/guardian/patients' });
}

function addGuardianPatient(data) {
  return request({ url: '/api/guardian/patients', method: 'POST', data });
}

function getGuardianHospitals() {
  return request({ url: '/api/guardian/public/hospitals' });
}

function createGuardianOrder(data) {
  return request({ url: '/api/guardian/orders', method: 'POST', data });
}

// ===== 陪诊师（守望者）端：我的工单，必须用 guardian_token =====
function getGuardianOrders(page = 1, pageSize = 20, status = '') {
  let url = `/api/guardian/orders?page=${page}&pageSize=${pageSize}`;
  if (status) url += `&status=${status}`;
  return request({ url, guardianToken: true });
}

// ===== 用户端：我的陪诊订单（用普通用户 token，不是陪诊师 token）=====
function guardianMyBookings(page = 1, pageSize = 20, status = '') {
  let url = `/api/guardian/my-orders?page=${page}&pageSize=${pageSize}`;
  if (status) url += `&status=${status}`;
  return request({ url });
}

function guardianBookingDetail(id) {
  return request({ url: `/api/guardian/my-orders/${id}` });
}

function cancelGuardianBooking(id, reason = '') {
  return request({ url: `/api/guardian/my-orders/${id}/cancel`, method: 'POST', data: { reason } });
}

function reviewGuardianBooking(id, data) {
  return request({ url: `/api/guardian/my-orders/${id}/review`, method: 'POST', data });
}

function updateGuardianPatient(id, data) {
  return request({ url: `/api/guardian/patients/${id}`, method: 'PUT', data });
}

function deleteGuardianPatient(id) {
  return request({ url: `/api/guardian/patients/${id}`, method: 'DELETE' });
}

function staffGetTodayStats() {
  const staffInfo = wx.getStorageSync(STAFF_USER_KEY) || {};
  return request({ url: `/api/store/today-stats?storeId=${staffInfo.storeId || ''}`, staffToken: true });
}

function staffGetVerifyHistory(date) {
  return request({ url: '/api/store/verify-history?date=' + (date || ''), staffToken: true });
}

function nearbyStores(params = {}) {
  const { lat, lng, keyword, category, page = 1, pageSize = 20 } = params;
  let url = '/api/store/nearby?page=' + page + '&pageSize=' + pageSize;
  if (lat && lng) url += '&lat=' + lat + '&lng=' + lng;
  if (keyword) url += '&keyword=' + keyword;
  if (category) url += '&category=' + category;
  return request({ url, noToken: true });
}

function getStoreDetail(id) {
  return request({ url: '/api/store/detail/' + id, noToken: true });
}

// 2026-07-16: 服务项目详情（预约表单预选用）
// 注意：必须返回完整响应 {code, data}，因为 service-detail.js 要检查 code
function getServiceDetail(id) {
  return new Promise((resolve, reject) => {
    wx.request({
      url: API_BASE + '/api/service/detail/' + id,
      method: 'GET',
      timeout: 10000,
      header: { 'Content-Type': 'application/json' },
      success: (res) => {
        if (res.data && res.data.code === 0 && res.data.data) {
          resolve(res.data); // 返回完整 {code, data} 结构
        } else {
          reject({ code: (res.data && res.data.code) || 404, message: '服务不存在或已下架' });
        }
      },
      fail: () => reject({ code: -1, message: '网络错误' })
    });
  });
}

function createAppointment(params) {
  return request({ url: '/api/appointments', method: 'POST', data: params });
}

function getMyAppointments(params = {}) {
  const { status, page = 1, pageSize = 10 } = params;
  let url = '/api/appointments?page=' + page + '&pageSize=' + pageSize;
  if (status) url += '&status=' + status;
  return request({ url });
}

function cancelAppointment(id) {
  return request({ url: '/api/appointments/' + id + '/cancel', method: 'PUT' });
}

function getOrderDetail(orderId) {
  return request({ url: '/api/order/' + orderId });
}

function cancelOrder(orderId) {
  return request({ url: '/api/order/' + orderId + '/cancel', method: 'POST' });
}

function confirmOrder(orderId) {
  return request({ url: '/api/order/' + orderId + '/verify', method: 'POST' });
}

function createReview(data) {
  return request({ url: '/api/reviews/create', method: 'POST', data });
}

function getOrderReview(orderId) {
  return request({ url: '/api/reviews/order/' + orderId });
}

function getStoreReviews(storeId, page = 1, pageSize = 10) {
  return request({ url: `/api/reviews/store/${storeId}?page=${page}&pageSize=${pageSize}` });
}

function getMyReviews(page = 1, pageSize = 10) {
  return request({ url: `/api/reviews/my?page=${page}&pageSize=${pageSize}` });
}

function getTimeBankInfo() {
  return request({ url: '/api/time-bank/info' });
}

function timeBankCheckin() {
  return request({ url: '/api/time-bank/checkin', method: 'POST' });
}

function getTimeBankRecords(page = 1, pageSize = 20) {
  return request({ url: '/api/time-bank/records?page=' + page + '&pageSize=' + pageSize });
}

function getTimeBankActivities(page = 1, pageSize = 20) {
  return request({ url: '/api/time-bank/activities?page=' + page + '&pageSize=' + pageSize });
}

function signupTimeBankActivity(activityId) {
  return request({ url: '/api/time-bank/activities/' + activityId + '/signup', method: 'POST' });
}

function getTimeBankVolunteers(page = 1, pageSize = 20) {
  return request({ url: '/api/time-bank/volunteers?page=' + page + '&pageSize=' + pageSize });
}

function applyTimeBankVolunteer(data) {
  return request({ url: '/api/time-bank/volunteers', method: 'POST', data });
}

function getTimeBankRules() {
  return request({ url: '/api/time-bank/rules' });
}

// ===== 平安签到（复刻「在吗在吗」报平安钩子）=====
// 长者每日一键报平安 → 得积分 → 商城兑换；连续N天未签到触发失联预警
function peaceSignin(data) {
  return request({ url: '/api/peace-signin/signin', method: 'POST', data: data || {} });
}

function getPeaceSigninStatus() {
  return request({ url: '/api/peace-signin/status' });
}

function getPeaceSigninCalendar(days = 7) {
  return request({ url: `/api/peace-signin/calendar?days=${days}` });
}

function getPeaceSigninStats() {
  return request({ url: '/api/peace-signin/stats' });
}

// ============================================================
// module.exports - 所有函数已在上方定义为独立 function
// ============================================================
module.exports = {
  baseUrl: API_BASE,
  request,
  login,
  checkLogin,
  getWxCode,
  phoneLogin,
  register,
  bindPhone,
  changePassword,
  getPasswordStatus,
  getUserInfo,
  getMe,
  getPointsBalance,
  getPointsRecords,
  getTimeRecords,
  getMyOrders,
  checkIn,
  checkOut,
  applyPoints,
  uploadFile,
  getEmployees,
  getEmployeeDetail,
  getProducts,
  getProductDetail,
  createAppointment,
  getMyAppointments,
  cancelAppointment,
  redeemProduct,
  getMyCodes,
  TOKEN_KEY,
  USER_KEY,
  STAFF_TOKEN_KEY,
  STAFF_USER_KEY,
  CARE_TOKEN_KEY,
  CARE_USER_KEY,

  // 关爱端（志愿者/社区/家属）
  careLogin,
  careRegister,
  checkCareLogin,
  getCareInfo,
  careLogout,
  reportRescuerLocation,
  getMyElders,
  bindElderToFamily,

  // 积分规则
  getPointsRules,

  // 地图位置功能 API
  createTaskWithLocation,
  getNearbyWorkers,
  getNearbyStores,
  sendEmergencyAlert,
  getEmergencyList,
  handleEmergency,
  getEmergencyTracking,
  reportEmergencyTracking,
  getEmergencyContacts,
  addEmergencyContact,
  deleteEmergencyContact,

  // 微信订阅消息
  getWxTemplates,
  subscribeMessage,
  reportSubscribe,
  bindFamily,
  bindStaff,
  getTaskTrack,
  reportTaskLocation,
  getNearbyRecommend,
  searchService,
  updateUserLocation,

  // 员工端 API
  storeWxLogin,
  storeLogin,
  bindStoreOpenid,
  checkStaffLogin,
  getStaffInfo,
  staffVerifyCode,
  staffGetPendingPoints,
  staffAuditPoints,
  staffGetApplyList,
  staffAuditApply,
  staffGetCustomers,
  staffGetTodayStats,
  staffGetVerifyHistory,

  // 守望者账号 API
  guardianLogin,
  guardianRegister,
  guardianWxLogin,
  guardianProfile,
  guardianUpdateProfile,
  guardianWithdraw,
  guardianWithdrawals,
  guardianMyOrders,

  // 守望者服务 API
  getGuardianPackages,
  getGuardianPackageDetail,
  getGuardianPatients,
  addGuardianPatient,
  updateGuardianPatient,
  deleteGuardianPatient,
  getGuardianHospitals,
  createGuardianOrder,
  getGuardianOrders,

  // 用户端陪诊订单 API
  guardianMyBookings,
  guardianBookingDetail,
  cancelGuardianBooking,
  reviewGuardianBooking,

  // 门店 API
  nearbyStores,
  getStoreDetail,
  getServiceDetail,

  // 订单跟踪 & 评价 API
  getOrderDetail,
  cancelOrder,
  confirmOrder,
  createReview,
  getOrderReview,
  getStoreReviews,
  getMyReviews,

  // 时间银行 API
  getTimeBankInfo,
  timeBankCheckin,
  getTimeBankRecords,
  getTimeBankActivities,
  signupTimeBankActivity,
  getTimeBankVolunteers,
  applyTimeBankVolunteer,
  getTimeBankRules,

  // 平安签到
  peaceSignin,
  getPeaceSigninStatus,
  getPeaceSigninCalendar,
  getPeaceSigninStats,

  // 老人无活动监测
  reportWeRun,
};
