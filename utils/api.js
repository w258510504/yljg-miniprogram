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
      timeout: options.timeout || 10000,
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
          if (options.careToken) {
            wx.removeStorageSync(CARE_TOKEN_KEY);
            reject({ code: 401, message: '登录已过期，请重新登录家属/志愿者/社区账号' });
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

// ===== 多角色共用页：按当前登录身份自动选 token（2026-11-17 新增）=====
// 根因：社区/志愿者只有 careToken、守望者/家属签署端只有 guardian_token、员工只有 staffToken，
// 而共用页写死某一种 token 时，账号没有那个 storage key → Authorization 空 → 401 →
// 触发 request() 的长者静默重登，造成 token 污染。按 activeRole 选当前真实持有的 token 即可。
// elder/guest 返回空对象（request 默认走长者 token），对长者行为零影响。
function pickToken() {
  var role = '';
  try { role = wx.getStorageSync('activeRole') || ''; } catch (e) {}
  if (role === 'staff') return { staffToken: true };
  if (role === 'guardian') return { guardianToken: true };
  if (role === 'family') {
    if (wx.getStorageSync(GUARDIAN_TOKEN_KEY)) return { guardianToken: true };
    if (wx.getStorageSync(CARE_TOKEN_KEY)) return { careToken: true };
    return { guardianToken: true };
  }
  if (role === 'volunteer' || role === 'community') return { careToken: true };
  return {}; // elder / guest 走默认长者 token
}

/**
 * 上传文件（2026-11-26：图片上传前先本地压缩，后端 image-opt 再兜底压一次）
 */
function uploadFile(options) {
  return new Promise((resolve, reject) => {
    // 2026-12-20 修复：原实现只读 'token'（长者令牌）且 Authorization 没带 Bearer 前缀
    // → 服务端 express-jwt 一律 401「请先登录」，员工端/长者端所有上传都失败。
    // 改为与 request() 同一套令牌选择，并在缺省令牌为空时兜底员工/关爱端令牌。
    let token = '';
    if (options.staffToken) token = wx.getStorageSync(STAFF_TOKEN_KEY) || '';
    else if (options.guardianToken) token = wx.getStorageSync(GUARDIAN_TOKEN_KEY) || '';
    else if (options.careToken) token = wx.getStorageSync(CARE_TOKEN_KEY) || '';
    else token = wx.getStorageSync(TOKEN_KEY) || '';
    if (!token) token = wx.getStorageSync(STAFF_TOKEN_KEY) || wx.getStorageSync(GUARDIAN_TOKEN_KEY) || wx.getStorageSync(CARE_TOKEN_KEY) || '';
    // 2026-11-26 上传前复查：wx.uploadFile 只认完整 https 地址，所有 /api/... 必须补 API_BASE
    const rawUrl = options.url || '';
    const fullUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : API_BASE + rawUrl;
    // 只对图片文件压缩；非图片（如合同 PDF）原样上传。
    // 2026-11-27：拍照返回的 tmp 路径可能无后缀，正则判不到就跳过压缩——
    // 拍照上传的调用点统一传 forceImage:true 强制走压缩
    let filePath = options.filePath;
    const isImage = options.forceImage === true
      || /\.(jpe?g|png|webp|bmp)$/i.test(filePath || '')
      || /image/i.test(options.name || '');
    const doUpload = (finalPath) => {
      wx.uploadFile({
        ...options,
        url: fullUrl,
        filePath: finalPath,
        header: {
          ...(options.header || {}),
          'Authorization': token ? ('Bearer ' + token) : ''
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
            // 2026-11-27：细分失败原因——413=照片超服务器上限（nginx/multer），别再笼统弹"上传失败"
            const code = res.statusCode;
            const msg = code === 413 ? '照片过大，请重拍后再试'
              : code === 401 ? '登录已过期，请重新登录'
              : ('上传失败(' + code + ')');
            reject({ message: msg, statusCode: code });
          }
        },
        fail: (err) => reject(err)
      });
    };
    if (isImage) {
      const photoCompress = require('./photo-compress');
      photoCompress.compress(filePath, { targetKB: 400 })
        .then(doUpload)
        .catch(() => doUpload(filePath)); // 压缩异常也要能上传
    } else {
      doUpload(filePath);
    }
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
            } else if (data.code === 2) {
              // 待审核（志愿者/社区等需后台开通的账号）
              resolve({ type: 'pending_review', message: data.message || '账号审核中，请联系门店激活' });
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

/**
 * 微信一键登录（通用，支持长者 / 家属 / 志愿者 / 社区）
 * 关键：点击按钮才带 autoCreate=true，新用户直接自动建档（零信息极速注册），不弹"绑手机"墙。
 * 静默登录（app.onLaunch）仍走 login()，不带 autoCreate → 新用户返回 code=1，不建空账号。
 *
 * @param {object} opts
 *   userType   - 'elder' | 'child' | 'volunteer' | 'community'（默认 elder）
 *   phoneCode  - <button open-type="getPhoneNumber"> 返回的一次性 code（可空；空则只建微信账号，不绑手机）
 *   autoCreate - 是否允许自动建档（默认 true，按钮点击场景）
 *   role       - 兼容旧字段，一般不用
 * @returns Promise<{type:'logged_in'|'pending_review'|'bind_phone', user?, isNew?, token?, message?}>
 */
function wxQuickLogin(opts = {}) {
  const { userType = 'elder', phoneCode = null, autoCreate = true, role = null, store_id = null } = opts;
  return new Promise((resolve, reject) => {
    wx.login({
      success: (res) => {
        if (!res.code) { reject({ message: '获取登录凭证失败' }); return; }
        const isCare = userType && userType !== 'elder';
        const tokenKey = isCare ? CARE_TOKEN_KEY : TOKEN_KEY;
        const userKey = isCare ? CARE_USER_KEY : USER_KEY;
        const data = { code: res.code, autoCreate };
        if (userType && userType !== 'elder') data.user_type = userType;
        if (role) data.role = role;
        if (phoneCode) data.phoneCode = phoneCode;
        // 2026-11-20 补：新建号时带上门店，避免 store_id 为 NULL 导致台账类接口 403
        if (store_id) data.store_id = store_id;
        wx.request({
          url: API_BASE + '/api/auth/wx-login',
          method: 'POST',
          data,
          header: { 'Content-Type': 'application/json' },
          success: (httpRes) => {
            const d = httpRes.data;
            if (d.code === 0) {
              wx.setStorageSync(tokenKey, d.data.token);
              wx.setStorageSync(userKey, d.data.user);
              resolve({ type: 'logged_in', user: d.data.user, isNew: !!d.data.isNew, token: d.data.token });
            } else if (d.code === 2) {
              resolve({ type: 'pending_review', message: d.message });
            } else if (d.code === 1) {
              resolve({ type: 'bind_phone' });
            } else {
              reject({ message: d.message || '登录失败' });
            }
          },
          fail: () => reject({ message: '网络错误' })
        });
      },
      fail: () => reject({ message: '微信登录失败' })
    });
  });
}

/**
 * 已登录用户用微信手机号快速绑定（getPhoneNumber 的 code 解密真实手机号）
 * 用于「微信一键登录」之后补授权手机号，或注册时未授权手机号的账号。
 * 不需要手填、不需要短信。
 */
function wxBindPhone(phoneCode) {
  return request({ url: '/api/auth/wx-bind-phone', method: 'POST', data: { phoneCode } })
    .then(data => {
      // data 为解包后的 user 对象（wx-bind-phone 返回 {id,name,...,hasPhone:true}）
      const user = data && (data.user || data);
      if (wx.getStorageSync(TOKEN_KEY)) wx.setStorageSync(USER_KEY, user);
      if (wx.getStorageSync(CARE_TOKEN_KEY)) wx.setStorageSync(CARE_USER_KEY, user);
      return user;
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
  return request(Object.assign({
    url: '/api/points/apply', method: 'POST',
    data: { rule_id: data.rule_id || data.ruleId, remark: data.remark || '', photo_url: data.photo_url || data.image || '' }
  }, pickToken()));
}

function storeWxLogin() {
  console.warn('[API] storeWxLogin: 后端未实现 store-wx-login');
  return new Promise((resolve, reject) => {
    wx.login({ success: res => res.code ? resolve({ type: 'not_bound', openid: 'wx_' + res.code }) : reject({ message: '获取登录凭证失败' }), fail: reject });
  });
}

function storeLogin(username, password) {
  // 静默取 wx.login code 供后端补写开放平台 UnionID（关注公众号自动认人），失败不阻塞账号密码登录
  return new Promise(resolve => {
    try { wx.login({ success: r => resolve(r.code || ''), fail: () => resolve('') }); }
    catch (e) { resolve(''); }
  }).then(code => request({ url: '/api/auth/store-login', method: 'POST', data: { username, password, code } }))
    .then(data => {
      // 2026-11-17 修复 H：总部账号（is_hq=1）走 store-login 会签 hq_admin token 当员工 token 用，
      // 带 permissions 时多接口 403。总部号应到总部管理端 Web 登录，这里直接拦下不写 staffToken。
      if (data.user && data.user.isHq) {
        return Promise.reject({ code: 403, message: '该账号为总部管理账号，请在总部管理端登录' });
      }
      wx.setStorageSync(STAFF_TOKEN_KEY, data.token);
      wx.setStorageSync(STAFF_USER_KEY, data.user);
      // 2026-11-17 修复核心问题：两条员工登录路径必须统一写 activeRole，
      // 否则经 staff-login 登录后 activeRole 残留旧值，回到「我的」被 identity.resolve() 判成长者/访客。
      wx.setStorageSync('activeRole', 'staff');
      try {
        const app = getApp();
        if (app && app.globalData) {
          app.globalData.staffInfo = data.user;
          app.globalData.isStaff = true;
        }
      } catch (e) {}
      return data.user;
    });
}



// ==== 2026-11-16 员工账号自助：本人资料 + 自助改密 ====
/** 员工读取本人门店账号资料 */
function getStaffProfile() {
  return request({ url: '/api/auth/staff-profile', method: 'GET', staffToken: true });
}
/** 员工修改本人姓名与手机号（不含权限字段） */
function updateStaffProfile(data) {
  return request({ url: '/api/auth/staff-profile', method: 'PUT', data, staffToken: true });
}
/** 员工自助修改本人登录密码（复用门店账号改密接口） */
function staffChangePassword(oldPassword, newPassword) {
  return request({ url: '/api/auth/store-change-password', method: 'POST', data: { oldPassword, newPassword }, staffToken: true });
}

// ==== 2026-11-25 员工权限与服务类型配置（高级员工/店长可用） ====
/** 当前登录者的权限身份 */
function staffPermMy() {
  return request({ url: '/api/staff-permissions/my', method: 'GET', staffToken: true });
}
/** 本店员工权限配置列表 */
function staffPermConfig() {
  return request({ url: '/api/staff-permissions/config', method: 'GET', staffToken: true });
}
/** 授予/取消高级员工 */
function staffPermSetSenior(accountId, isSenior) {
  return request({ url: '/api/staff-permissions/set-senior', method: 'POST', data: { accountId, isSenior }, staffToken: true });
}
/** 配置员工服务类型（多选数组，null=不限） */
function staffPermSetTypes(accountId, serviceTypes) {
  return request({ url: '/api/staff-permissions/set-service-types', method: 'POST', data: { accountId, serviceTypes }, staffToken: true });
}

// ==== 2026-11-26 P0-A 部门组织架构（按部门看服务对象） ====
/** 当前账号可见部门（部门切换器数据源） */
function deptMy() {
  return request({ url: '/api/departments/my', method: 'GET', staffToken: true });
}
/** 部门客户列表：进部门看该店服务对象，in_department 标记归属 */
function deptCustomers(departmentId, keyword) {
  return request({ url: '/api/departments/customers', method: 'GET', data: { department_id: departmentId, keyword: keyword || '' }, staffToken: true });
}

function bindStoreOpenid(username, password) {
  console.warn('[API] bindStoreOpenid: 后端未实现 bind-store-openid');
  return storeLogin(username, password);
}

function checkStaffLogin() { return !!wx.getStorageSync(STAFF_TOKEN_KEY); }
function requireStaffLogin(from) {
  if (checkStaffLogin()) return true;
  wx.showToast({ title: '请先用员工账号登录', icon: 'none' });
  setTimeout(function () { wx.navigateTo({ url: '/pages/staff-login/staff-login?from=' + (from || 'staff') }); }, 900);
  return false;
}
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

// 2027-01-02 派单：店长/管理员把求助派给本店店员（店员被派单后 15 分钟内可见完整电话）
function getDispatchCandidates(id) {
  return request({ url: `/api/emergency/${id}/dispatch-candidates`, staffToken: true });
}
function dispatchEmergency(id, toAccountType, toUserId, note) {
  return request({ url: `/api/emergency/${id}/dispatch`, method: 'POST', staffToken: true, data: { to_account_type: toAccountType || 'store_accounts', to_user_id: toUserId, note: note || '' } });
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

// 查询各模板剩余订阅次数（一次性订阅用完即失效，需重新授权）
function getSubscribeStatus() {
  return request({ url: '/api/wx/subscribe-status' });
}

// 获取本人绑定门店的值班电话（SOS「呼叫门店」按钮）
function getEmergencyStorePhone() {
  return request({ url: '/api/emergency/store-phone' });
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

// ===== 家属（合同签署方）身份：供首页 / 我的页按身份区分展示 =====
// 2026-11-11：家属注册只发 guardian_token；过去首页和「我的」只认长者端 token，
// 导致注册后回首页仍显示「长辈您好」、点「我的」还要求重新登录。
// 统一以 guardian_token + guardian_info.account_type 判定家属身份。
function getFamilyIdentity() {
  try {
    // 2026-11-12：两条家属入口都算家属——
    // ① 家属注册/登录（guardian_token，guardian_info.account_type='family'）
    // ② 登录页家属 Tab（careToken，users.user_type='child'）——此前只认①，
    //    导致 Tab5 登录的家属进「我的」仍被当成未登录/长者
    const token = wx.getStorageSync('guardian_token');
    if (token) {
      const g = wx.getStorageSync('guardian_info') || {};
      if (g.account_type !== 'family') return null;
      return buildFamilyIdentity(g);
    }
    const care = getCareInfo();
    const careToken = wx.getStorageSync(CARE_TOKEN_KEY);
    if (careToken && care && care.user_type === 'child') {
      return buildFamilyIdentity(Object.assign({}, care, { account_type: 'family' }));
    }
    return null;
  } catch (e) { return null; }
}

function buildFamilyIdentity(g) {
  const father = String(g.father_name || '').trim();
  const mother = String(g.mother_name || '').trim();
  const elder = String(g.elder_name || '').trim() || [father, mother].filter(Boolean).join('、');
  const parentsLabel = [father ? '父亲 ' + father : '', mother ? '母亲 ' + mother : '']
    .filter(Boolean).join(' · ');
  return {
    name: g.name || '家属',
    phone: g.phone || '',
    relation: g.relation || '',
    elderName: elder,
    fatherName: father,
    motherName: mother,
    parentsLabel: parentsLabel || (elder ? '长者 ' + elder : ''),
    account_type: 'family'
  };
}

function clearFamilyLogin() {
  try {
    wx.removeStorageSync('guardian_token');
    wx.removeStorageSync('guardian_info');
  } catch (e) {}
}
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

// 查询附近待命人员实时位置（用于地图显示员工/守望者图标）
function getRealtimeLocations(params) {
  return request({ url: '/api/location/realtime', method: 'GET', data: params || {} });
}

// 家属查询绑定的父母（长者）信息
function getMyElders() {
  return request({ url: '/api/wx/my-elders', careToken: true });
}

// 家属：绑定父母最近的预警记录（SOS/无活动等，careToken）
function getFamilyAlarms() {
  return request({ url: '/api/elder-monitor/family-alarms', careToken: true });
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
// 2026-11-17 修复 C：陪诊订单页被 elder/family/guardian 三角色共用，
// 原来写死默认长者 token，纯守望者/家属账号无长者 token → 401 → 静默重登长者污染。
// 按 activeRole 选当前持有的 token（后端不区分角色，只要带有效 token 即可）。
function guardianMyBookings(page = 1, pageSize = 20, status = '') {
  let url = `/api/guardian/my-orders?page=${page}&pageSize=${pageSize}`;
  if (status) url += `&status=${status}`;
  return request(Object.assign({ url }, pickToken()));
}

function guardianBookingDetail(id) {
  return request(Object.assign({ url: `/api/guardian/my-orders/${id}` }, pickToken()));
}

function cancelGuardianBooking(id, reason = '') {
  return request(Object.assign({ url: `/api/guardian/my-orders/${id}/cancel`, method: 'POST', data: { reason } }, pickToken()));
}

function reviewGuardianBooking(id, data) {
  return request(Object.assign({ url: `/api/guardian/my-orders/${id}/review`, method: 'POST', data }, pickToken()));
}

function updateGuardianPatient(id, data) {
  return request({ url: `/api/guardian/patients/${id}`, method: 'PUT', data });
}

function deleteGuardianPatient(id) {
  return request({ url: `/api/guardian/patients/${id}`, method: 'DELETE' });
}

function staffGetTodayStats() {
  // 2026-11-17：后端 resolveStoreScope 已按 token 隔离门店，去掉客户端 storeId 参数，
  // 避免 storeId=0/缺失时传参触发 403（实测 store_admin 传 storeId=0 → 403，不传 → 200）
  return request({ url: '/api/store/today-stats', staffToken: true });
}

function staffGetVerifyHistory(date) {
  return request({ url: '/api/store/verify-history?date=' + (date || ''), staffToken: true });
}

// ===== 服务工单：门店派单 → 员工接单 → 签到（定位+照片）→ 签退 =====
// 全部走 /api/service-checkin/dispatch/*，与门店后台「服务打卡」同一条数据
// 员工端：本店全部合同列表（员工/管理员可转发给家属签署）
function getStaffContracts(status) {
  return request({ url: '/api/contracts' + (status ? '?status=' + encodeURIComponent(status) : ''), staffToken: true });
}

function staffDispatchList(status, departmentId) {
  // 部门分类：传入 department_id 时只拉该部门工单（后端 orderWhere 已支持，店长可切本店任意部门）
  var url = '/api/service-checkin/dispatch/list?status=' + encodeURIComponent(status || '');
  // 2026-11-27 口径：小程序员工端所有打卡列表统一排除日间照料（部门5），
  // 该部门走独立「日托打卡管理」五节点模块；Web 后台不传此参数，照常看全部派单
  url += '&exclude_daycare=1';
  if (departmentId) url += '&department_id=' + encodeURIComponent(departmentId);
  return request({ url: url, staffToken: true });
}
function staffDispatchAccept(id) {
  return request({ url: `/api/service-checkin/dispatch/${id}/accept`, method: 'POST', data: {}, staffToken: true });
}
function staffDispatchCheckIn(id, payload) {
  return request({ url: `/api/service-checkin/dispatch/${id}/check-in`, method: 'POST', data: payload || {}, staffToken: true });
}
function staffDispatchCheckOut(id, payload) {
  return request({ url: `/api/service-checkin/dispatch/${id}/check-out`, method: 'POST', data: payload || {}, staffToken: true });
}
// 居家上门批量签到：一家两位老人=两张派单，一次勾选、共享定位、各自照片
function staffDispatchBatchCheckIn(payload) {
  return request({ url: '/api/service-checkin/dispatch/batch-check-in', method: 'POST', data: payload || {}, staffToken: true });
}

// ===== 长护险 · 员工端（2026-12-18）：我的长护任务 + 签到/签退打卡 =====
// 后端 /api/lcp-ops/my/tasks 会按员工账号自动绑定（或自动建档）长护护理员
function lcpMyTasks(status) {
  var url = '/api/lcp-ops/my/tasks' + (status ? '?status=' + encodeURIComponent(status) : '');
  return request({ url: url, staffToken: true });
}
function lcpTaskCheckIn(id, payload) {
  return request({ url: `/api/lcp-ops/tasks/${id}/checkin`, method: 'POST', data: payload || {}, staffToken: true });
}
function lcpTaskCheckOut(id, payload) {
  return request({ url: `/api/lcp-ops/tasks/${id}/checkout`, method: 'POST', data: payload || {}, staffToken: true });
}
// 服务记录单（2026-12-18）：护理员签退后逐项勾选实际服务项目 + 护理员签字；老人/家属现场签字
function lcpTaskRecordTemplate(id) {
  return request({ url: `/api/lcp-ops/tasks/${id}/record-template`, staffToken: true });
}
function lcpTaskRecordSubmit(id, payload) {
  return request({ url: `/api/lcp-ops/tasks/${id}/record`, method: 'POST', data: payload || {}, staffToken: true });
}
function lcpRecordDetail(id) {
  return request({ url: `/api/lcp-ops/records/${id}`, staffToken: true });
}
function lcpRecordOnsiteSign(recordId, payload) {
  return request({ url: `/api/lcp-ops/records/${recordId}/onsite-sign`, method: 'POST', data: payload || {}, staffToken: true });
}
// 2026-12-27 #10 老人侧人脸确认：无智能手机 → 护理员代操作 + 1–3 张现场照（代理确认/拒签）
function lcpRecordProxyConfirm(recordId, payload) {
  return request({ url: `/api/lcp-ops/records/${recordId}/proxy-confirm`, method: 'POST', data: payload || {}, staffToken: true });
}
function lcpRecordConfirmations(recordId) {
  return request({ url: `/api/lcp-ops/records/${recordId}/confirmations`, staffToken: true });
}
// 2026-12-19 服务中过程记录（第一期）：边做边点 + 项目时间戳 + 可选过程照；签退后自动带入记录单
function lcpTaskProcess(id) {
  return request({ url: `/api/lcp-ops/tasks/${id}/process`, staffToken: true });
}
function lcpTaskProcessSave(id, payload) {
  return request({ url: `/api/lcp-ops/tasks/${id}/process`, method: 'POST', data: payload || {}, staffToken: true });
}
// 入户服务卡碰卡 → 员工端识别该老人派单任务（staffToken）
function lcpCardTap(token) {
  return request({ url: `/api/lcp-ops/card-tap?token=${encodeURIComponent(token || '')}`, staffToken: true });
}

// ===== 长护险 · 合规（P0 2026-12-27）：单独授权 + 人脸失败降级 =====
// 单独授权：首次服务前签署《生物识别 / 定位 / 影像》三类单独同意书（版本化、可撤回）
function lcpConsentTexts() {
  return request({ url: '/api/lcp-compliance/consents/text', staffToken: true });
}
function lcpConsentStatus(subjectType, subjectId) {
  return request({
    url: `/api/lcp-compliance/consents/status?subject_type=${encodeURIComponent(subjectType || 'caregiver')}&subject_id=${encodeURIComponent(subjectId || '')}`,
    staffToken: true,
  });
}
function lcpConsentAgree(payload) {
  return request({ url: '/api/lcp-compliance/consents/agree', method: 'POST', data: payload || {}, staffToken: true });
}
// 人脸失败降级：现场照(1–3张) + 10秒短视频 → 人工复核工单（24h 内入户复核），凭 fallback_id 打卡
function lcpFaceFallback(payload) {
  return request({ url: '/api/lcp-compliance/face/fallbacks', method: 'POST', data: payload || {}, staffToken: true });
}
function lcpFaceFallbackList(taskId) {
  var url = '/api/lcp-compliance/face/fallbacks' + (taskId ? '?task_id=' + encodeURIComponent(taskId) : '');
  return request({ url: url, staffToken: true });
}
// 2026-12-31 人脸基准照：员工端现场采集（护理员本人 / 本店参保老人），签与退的人脸核验以此比对
function lcpFaceBaseStatus(subjectType, subjectId) {
  var url = '/api/lcp-compliance/face-base/status?subject_type=' + encodeURIComponent(subjectType || 'caregiver') + '&subject_id=' + encodeURIComponent(subjectId || '');
  return request({ url: url, staffToken: true });
}
function lcpFaceBaseCollect(payload) {
  return request({ url: '/api/lcp-compliance/face-base/collect', method: 'POST', data: payload || {}, staffToken: true });
}

// ===== 长护险 · 服务录音（2027-01-01，可选留痕）：列表 / 上传（base64 data URL）/ 回放下载 / 删除 =====
function lcpTaskAudios(id) {
  return request({ url: `/api/lcp-ops/tasks/${id}/audios`, staffToken: true });
}
function lcpTaskAudioUpload(taskId, payload) {
  // 录音 base64 放进 JSON 体（与现场照同通道），大文件给足超时
  return request({ url: `/api/lcp-ops/tasks/${taskId}/audios`, method: 'POST', data: payload || {}, staffToken: true, timeout: 60000 });
}
function lcpAudioDownload(id) {
  return new Promise((resolve, reject) => {
    const token = wx.getStorageSync(STAFF_TOKEN_KEY) || '';
    wx.downloadFile({
      url: API_BASE + `/api/lcp-ops/audios/${id}/play`,
      header: token ? { 'Authorization': 'Bearer ' + token } : {},
      success: (res) => {
        if (res.statusCode === 200 && res.tempFilePath) resolve(res.tempFilePath);
        else if (res.statusCode === 401) reject({ code: 401, message: '登录已过期，请重新登录' });
        else reject({ message: '录音下载失败（' + res.statusCode + '）' });
      },
      fail: () => reject({ message: '录音下载失败，请检查网络' }),
    });
  });
}
function lcpAudioDelete(id) {
  return request({ url: `/api/lcp-ops/audios/${id}`, method: 'DELETE', staffToken: true });
}

// 长护险 · C 端（长者/家属）「我的长护」：档案 + 计划 + 服务记录、评价、投诉
// token 口径：长者走默认 TOKEN_KEY；家属走 careToken（careInfo.user_type=child），无 careToken 时回落 guardian_token
function cLcpRequest(opts) {
  const care = wx.getStorageSync('careInfo') || {};
  const hasCare = !!wx.getStorageSync(CARE_TOKEN_KEY);
  if (hasCare && (care.user_type === 'child' || care.user_type === 'elder')) {
    return request(Object.assign({}, opts, { careToken: true }));
  }
  if (wx.getStorageSync(TOKEN_KEY)) return request(opts);
  if (hasCare) return request(Object.assign({}, opts, { careToken: true }));
  if (wx.getStorageSync(GUARDIAN_TOKEN_KEY)) return request(Object.assign({}, opts, { guardianToken: true }));
  return request(opts);
}
function lcpMyElder() {
  return cLcpRequest({ url: '/api/lcp-ops/my/elder', method: 'GET' });
}
function lcpMyEvaluate(payload) {
  return cLcpRequest({ url: '/api/lcp-ops/my/evaluations', method: 'POST', data: payload || {} });
}
function lcpMyComplaint(payload) {
  return cLcpRequest({ url: '/api/lcp-ops/my/complaints', method: 'POST', data: payload || {} });
}
// C 端服务记录单：查看详情 / 确认签字 / 拒签（签字人身份由登录账号推导）
function lcpMyRecords() {
  return cLcpRequest({ url: '/api/lcp-ops/my/records', method: 'GET' });
}
function lcpMyRecordDetail(id) {
  return cLcpRequest({ url: `/api/lcp-ops/my/records/${id}`, method: 'GET' });
}
function lcpMyRecordConfirm(id, payload) {
  return cLcpRequest({ url: `/api/lcp-ops/records/${id}/confirm`, method: 'POST', data: payload || {} });
}
function lcpMyRecordRefuse(id, payload) {
  return cLcpRequest({ url: `/api/lcp-ops/records/${id}/refuse`, method: 'POST', data: payload || {} });
}
// 2026-12-27 #10 老人侧人脸确认：老人/家属本人在自己手机上人脸确认或拒签（action: confirm / refuse）
function lcpMyRecordFaceConfirm(id, payload) {
  return cLcpRequest({ url: `/api/lcp-ops/records/${id}/face-confirm`, method: 'POST', data: payload || {} });
}
function lcpMyRecordConfirmations(id) {
  return cLcpRequest({ url: `/api/lcp-ops/records/${id}/confirmations`, method: 'GET' });
}
// C 端单独授权（参保人 applicant）：人脸确认/定位/影像单独同意书（签署用于人脸确认前的生物识别授权）
function lcpConsentTextsC() {
  return cLcpRequest({ url: '/api/lcp-compliance/consents/text', method: 'GET' });
}
function lcpConsentStatusC(subjectType, subjectId) {
  return cLcpRequest({
    url: `/api/lcp-compliance/consents/status?subject_type=${encodeURIComponent(subjectType || 'applicant')}&subject_id=${encodeURIComponent(subjectId || '')}`,
    method: 'GET',
  });
}
function lcpConsentAgreeC(payload) {
  return cLcpRequest({ url: '/api/lcp-compliance/consents/agree', method: 'POST', data: payload || {} });
}

function nearbyStores(params = {}) {
  // 2026-12-25：支持 service（按服务筛门店），keyword 编码后传（地名含中文）
  const { lat, lng, keyword, service, category, page = 1, pageSize = 20 } = params;
  let url = '/api/store/nearby?page=' + page + '&pageSize=' + pageSize;
  if (lat && lng) url += '&lat=' + encodeURIComponent(lat) + '&lng=' + encodeURIComponent(lng);
  if (keyword) url += '&keyword=' + encodeURIComponent(keyword);
  if (service) url += '&service=' + encodeURIComponent(service);
  if (category) url += '&category=' + encodeURIComponent(category);
  return request({ url, noToken: true });
}

function getStoreDetail(id) {
  return request({ url: '/api/store/detail/' + id, noToken: true });
}

// 2026-12-08 门店主页橱窗位：门店后台挑 4 个特色服务推到门店主页顶部，这里公开读
function getStoreHomeSlots(storeId) {
  return request({ url: '/api/store-home-slots/public?store_id=' + storeId, noToken: true });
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

// 我的组织者徽标（金牌组织者等），赚积分页展示用
function organizerBadge() {
  return request({ url: '/api/time-bank/organizer/badge' });
}

// ===== 平安签到（复刻「在吗在吗」报平安钩子）=====
// 平安卡碰一碰/扫码落地校验：公开接口，未登录也能查卡片是否有效
function peaceCardTap(token) {
  return request({ url: `/api/peace-card/tap?token=${encodeURIComponent(token || '')}`, noToken: true });
}

// 2026-12-19 平安卡家庭共用：任何已登录角色（老人/家属/员工）碰卡都能为绑定老人报平安，按实际持有的 token 发请求
function peaceAuthOpts(opts) {
  if (wx.getStorageSync(TOKEN_KEY)) return opts;
  if (wx.getStorageSync(GUARDIAN_TOKEN_KEY)) return Object.assign({}, opts, { guardianToken: true });
  if (wx.getStorageSync(CARE_TOKEN_KEY)) return Object.assign({}, opts, { careToken: true });
  if (wx.getStorageSync(STAFF_TOKEN_KEY)) return Object.assign({}, opts, { staffToken: true });
  return opts;
}
function cardQuery(token) {
  return token ? ('?card_token=' + encodeURIComponent(token)) : '';
}

// 每日一键报平安 → 得积分 → 商城兑换；连续N天未签到触发失联预警
// data.card_token：平安卡 token（碰卡/扫码代报，为卡片绑定的老人签到并发积分）
function peaceSignin(data) {
  return request(peaceAuthOpts({ url: '/api/peace-signin/signin', method: 'POST', data: data || {} }));
}

function getPeaceSigninStatus(cardToken) {
  return request(peaceAuthOpts({ url: '/api/peace-signin/status' + cardQuery(cardToken) }));
}

function getPeaceSigninCalendar(days = 7, cardToken) {
  return request(peaceAuthOpts({ url: `/api/peace-signin/calendar?days=${days}` + (cardToken ? ('&card_token=' + encodeURIComponent(cardToken)) : '') }));
}

function getPeaceSigninStats(cardToken) {
  return request(peaceAuthOpts({ url: '/api/peace-signin/stats' + cardQuery(cardToken) }));
}

// ============================================================
// 电子合同（家属端，使用 guardianToken）
// ============================================================
// 家属有两条登录路径：
//   a) family/register 注册 -> guardian_token（guardians 表，后台发合同选的签署方）
//   b) 登录页「家属」Tab -> careToken（users.user_type=child，进 care-home 家属中心）
// 后端 authGuardian 已按手机号把 b 映射为同一个 guardian，这里前端做 token 兜底即可。
function familyTokenOptions() {
  if (wx.getStorageSync('guardian_token')) return { guardianToken: true };
  if (wx.getStorageSync(CARE_TOKEN_KEY)) return { careToken: true };
  return { guardianToken: true }; // 都未登录：让接口返回 401 并给出登录提示
}
// 2026-11-15 修复「点合同→逼登录→再点合同」死循环（老吴反馈）：
// 旧逻辑只要本地存着 guardian_token 就一直用它——哪怕它早已过期；而微信一键登录只刷新
// careToken，不写 guardian_token，于是登录完回来还是带旧 guardian_token 打接口 → 恒 401 →
// 永远逼登录。现在：两个 token 都在时先用 guardian_token，401（request 内部已把它清掉）后
// 自动换 careToken 重试一次，两种登录态都能落到同一份合同数据，用户全程无感、不再逼登录。
function familyRequest(opts) {
  const hasG = !!wx.getStorageSync('guardian_token');
  const hasC = !!wx.getStorageSync(CARE_TOKEN_KEY);
  if (hasG && hasC) {
    return request(Object.assign({}, opts, { guardianToken: true })).catch(err => {
      if (err && err.code === 401) {
        return request(Object.assign({}, opts, { careToken: true }));
      }
      throw err;
    });
  }
  if (hasG) return request(Object.assign({}, opts, { guardianToken: true }));
  if (hasC) return request(Object.assign({}, opts, { careToken: true }));
  return request(Object.assign({}, opts, { guardianToken: true }));
}
// 2026-11-15：页面据此判断是否已有家属/签署方登录态。
// 无登录态时直接展示引导卡，不再发 /api/contracts/my、/api/guardian/me/invite-info，
// 避免开发者工具控制台刷 401 红错，也避免用户把「未登录」误看成「没有合同」。
function hasFamilyLogin() {
  try {
    return !!(wx.getStorageSync('guardian_token') || wx.getStorageSync(CARE_TOKEN_KEY));
  } catch (e) {
    return false;
  }
}
function getMyContracts() {
  return familyRequest({ url: '/api/contracts/my' });
}
// 家属点开转发链接后把合同绑定到自己账号（凭证在链接里，无需手输）
function claimContract(data) {
  return familyRequest({ url: '/api/contracts/my/claim', method: 'POST', data });
}
function getContractDetail(id) {
  return familyRequest({ url: `/api/contracts/my/${id}` });
}
function signContract(id, data) {
  return familyRequest({ url: `/api/contracts/my/${id}/sign`, method: 'POST', data });
}

// ===== 2026-11-15 家属最短路径：绑定长者姓名 → 按姓名刷合同 → 核对后认领 =====
// 姓名只存服务端，前端不能凭任意姓名搜全库合同，防越权。
function getBoundElderName() {
  return familyRequest({ url: '/api/contracts/my/elder-name' });
}
function bindElderName(elderName) {
  return familyRequest({
    url: '/api/contracts/my/elder-name', method: 'POST', data: { elder_name: elderName },
  });
}
function claimContractByName(id, elderName) {
  return familyRequest({
    url: `/api/contracts/my/${id}/claim-by-name`, method: 'POST', data: { elder_name: elderName },
  });
}

// ===== 2026-11-15 员工端现场代签：家属人在现场，把员工手机递给家属当场手写签名 =====
// 凭证一次性、15 分钟有效；签名落合同家属一方，员工登录态零污染（不写任何 storage）。
function staffOnSiteToken(id, family) {
  return request({
    url: '/api/contracts/on-site-token', method: 'POST', staffToken: true,
    data: Object.assign({ id: id }, family || {}),
  });
}
function getOnSiteSignInfo(token) {
  return request({ url: '/api/contracts/public/on-site-sign/' + encodeURIComponent(token), noToken: true });
}
function submitOnSiteSign(token, data) {
  return request({
    url: '/api/contracts/public/on-site-sign/' + encodeURIComponent(token), method: 'POST', noToken: true, data,
  });
}
// 2026-12-01：居间三方协议·护理员远程签字（免登录，凭 sign_token）

// ===== 2026-12-03 缴费/结算清单独立签字（与合同签字解耦，免登录凭 token） =====
function getFeeDocSignInfo(token) {
  return request({ url: '/api/fee-docs/public/' + encodeURIComponent(token), noToken: true });
}
function submitFeeDocSign(token, data) {
  return request({
    url: '/api/fee-docs/public/' + encodeURIComponent(token) + '/sign', method: 'POST', noToken: true, data,
  });
}

function getCaregiverSignInfo(token) {
  return request({ url: '/api/contracts/public/caregiver-sign/' + encodeURIComponent(token), noToken: true });
}
function submitCaregiverSign(token, data) {
  return request({
    url: '/api/contracts/public/caregiver-sign/' + encodeURIComponent(token), method: 'POST', noToken: true, data,
  });
}
// 家属签完后转交护理员：凭 sign_token 换签字小程序码（免登录）
function getCaregiverQrcode(token) {
  return request({ url: '/api/contracts/public/caregiver-qrcode/' + encodeURIComponent(token), noToken: true });
}
// 员工端出示合同小程序码：家属自己手机扫码，点开即登记签署（免转发）
function getStaffContractQrcode(id) {
  return request({ url: '/api/contracts/' + id + '/qrcode', staffToken: true });
}

// ===== 邀请街坊（同店裂变，一级；2026-11-18 新增）=====
// 后端 /api/referral/neighbor/*，奖励分值后台可调，这里不写死
function referralNeighborCreate() {
  return request({ url: '/api/referral/neighbor/create', method: 'POST', data: {} });
}
function referralNeighborInfo(code) {
  return request({ url: '/api/referral/neighbor/info?code=' + encodeURIComponent(code || ''), noToken: true });
}
function referralNeighborBind(code) {
  return request({ url: '/api/referral/neighbor/bind', method: 'POST', data: { code } });
}
function referralNeighborMine() {
  return request({ url: '/api/referral/neighbor/mine' });
}

// ===== 积分营销裂变（2026-11-27 说明书V1.0）=====
function viralDeviceId() {
  var id = '';
  try { id = wx.getStorageSync('viralDeviceId') || ''; } catch (e) {}
  if (!id) {
    id = 'v' + Date.now() + '_' + Math.floor(Math.random() * 100000000);
    try { wx.setStorageSync('viralDeviceId', id); } catch (e) {}
  }
  return id;
}
function viralCenter() {
  return request({ url: '/api/viral/points/center' });
}
function viralInviteInfo(uid, ch) {
  return request({
    url: '/api/viral/invite/info?uid=' + encodeURIComponent(uid || '') + '&ch=' + encodeURIComponent(ch || 'group'),
    noToken: true,
  });
}
function viralInviteBind(uid, ch) {
  return request({
    url: '/api/viral/invite/bind',
    method: 'POST',
    data: { uid: uid, ch: ch || 'group', deviceId: viralDeviceId() },
  });
}
function viralShareStart(channel, targetKey) {
  return request({
    url: '/api/viral/share/start',
    method: 'POST',
    data: { channel: channel, targetKey: targetKey || '', deviceId: viralDeviceId() },
  });
}
function viralShareReturn(shareId, targetKey) {
  return request({
    url: '/api/viral/share/return',
    method: 'POST',
    data: { shareId: shareId, targetKey: targetKey || '', deviceId: viralDeviceId() },
  });
}
function viralMomentsConfirm() {
  return request({
    url: '/api/viral/share/moments-confirm',
    method: 'POST',
    data: { deviceId: viralDeviceId() },
  });
}
function viralRedeemConfirm(code) {
  return request({ url: '/api/redemption/confirm', method: 'POST', data: { code: code } });
}

// ===== 悄悄话：今日用量（每日次数护栏）与我的情绪趋势 =====
// 情绪趋势只返回标签与强度，不返回场景原文摘要
function whisperUsage() {
  return request({ url: '/api/whisper/usage' });
}
function whisperMoodTrend(days = 7) {
  return request({ url: '/api/whisper/mood-trend?days=' + days });
}

// ===== 邻里互助（积分只出不进，不做积分转让）=====
function charityProjects() {
  return request({ url: '/api/charity/projects', noToken: true });
}
function charityMine() {
  return request({ url: '/api/charity/mine' });
}
function charityRank() {
  return request({ url: '/api/charity/rank', noToken: true });
}
function charityDonate(data) {
  return request({ url: '/api/charity/donate', method: 'POST', data });
}
// ===== 邻里互助赚分 + 社区动态（2026-11-29） =====
function helpOrders(params) {
  var q = params && params.owner ? ('?owner=' + params.owner) : '';
  return request({ url: '/api/neighbor-help/orders' + q });
}
// 2026-11-29 服务费版：发布/接单均先确认声明，再创建服务端计价的服务费订单
// 配置公开可访问，但登录后要带 token 才能返回本人实名校验状态
function helpConfig() { return request({ url: '/api/neighbor-help/config' }); }
function helpPrepay(data) { return request({ url: '/api/neighbor-help/prepay', method: 'POST', data }); }
function helpClaimPrepay(data) { return request({ url: '/api/neighbor-help/claim-prepay', method: 'POST', data }); }
function helpPayCancel(orderNo) { return request({ url: '/api/neighbor-help/pay-cancel', method: 'POST', data: { orderNo: orderNo } }); }
function helpPayResult(orderNo) { return request({ url: '/api/neighbor-help/pay-result?orderNo=' + encodeURIComponent(orderNo) }); }
function helpComments(id) { return request({ url: '/api/neighbor-help/comments?id=' + id }); }
function helpComment(data) { return request({ url: '/api/neighbor-help/comment', method: 'POST', data }); }
function helpReport(data) { return request({ url: '/api/neighbor-help/report', method: 'POST', data }); }
// 兼容旧调用名
function helpPublish(data) { return helpPrepay(data); }
function helpClaim(id) { return helpClaimPrepay({ id: id }); }
function helpFinish(id) { return request({ url: '/api/neighbor-help/finish', method: 'POST', data: { id: id } }); }
function helpMine() { return request({ url: '/api/neighbor-help/mine' }); }
function feedList(storeId) { return request({ url: '/api/community-feed/list' + (storeId ? ('?store_id=' + storeId) : '') }); }


// ============================================================
// module.exports - 所有函数已在上方定义为独立 function
// ============================================================
module.exports = {
  baseUrl: API_BASE,
  request,
  pickToken,
  login,
  wxQuickLogin,
  wxBindPhone,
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
  getCurrentStoreId,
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
  getRealtimeLocations,
  getMyElders,
  getFamilyAlarms,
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
  getDispatchCandidates,
  dispatchEmergency,
  getEmergencyTracking,
  reportEmergencyTracking,
  getEmergencyContacts,
  addEmergencyContact,
  deleteEmergencyContact,

  // 微信订阅消息
  getWxTemplates,
  subscribeMessage,
  reportSubscribe,
  getSubscribeStatus,
  getEmergencyStorePhone,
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
  getStaffProfile,
  updateStaffProfile,
  staffChangePassword,
  staffPermMy,
  staffPermConfig,
  staffPermSetSenior,
  staffPermSetTypes,
  deptMy,
  deptCustomers,
  bindStoreOpenid,
  checkStaffLogin,
  requireStaffLogin,
  getStaffInfo,
  staffVerifyCode,
  staffGetPendingPoints,
  staffAuditPoints,
  staffGetApplyList,
  staffAuditApply,
  staffGetCustomers,
  staffGetTodayStats,
  staffGetVerifyHistory,

  // 服务工单（派单-接单-签到-签退）
  staffDispatchList,
  getStaffContracts,
  staffDispatchAccept,
  staffDispatchCheckIn,
  staffDispatchCheckOut,
  staffDispatchBatchCheckIn,

  // 长护险 · 员工端
  lcpMyTasks,
  lcpTaskCheckIn,
  lcpTaskCheckOut,
  lcpTaskRecordTemplate,
  lcpTaskRecordSubmit,
  lcpRecordDetail,
  lcpRecordOnsiteSign,
  lcpTaskProcess,
  lcpTaskProcessSave,
  lcpCardTap,
  lcpConsentTexts,
  lcpConsentStatus,
  lcpConsentAgree,
  lcpFaceFallback,
  lcpFaceFallbackList,
  lcpFaceBaseStatus,
  lcpFaceBaseCollect,
  lcpTaskAudios,
  lcpTaskAudioUpload,
  lcpAudioDownload,
  lcpAudioDelete,
  lcpMyElder,
  lcpMyEvaluate,
  lcpMyComplaint,
  lcpMyRecords,
  lcpMyRecordDetail,
  lcpMyRecordConfirm,
  lcpMyRecordRefuse,
  lcpMyRecordFaceConfirm,
  lcpMyRecordConfirmations,
  lcpConsentTextsC,
  lcpConsentStatusC,
  lcpConsentAgreeC,
  // 长护险 · #10 代理确认
  lcpRecordProxyConfirm,
  lcpRecordConfirmations,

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
  getStoreHomeSlots,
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
  organizerBadge,

  // 平安签到
  peaceCardTap,
  peaceSignin,

  // 电子合同（家属端）
  getMyContracts,
  getContractDetail,
  signContract,
  claimContract,
  familyTokenOptions,
  familyRequest,
  hasFamilyLogin,
  getBoundElderName,
  bindElderName,
  claimContractByName,
  staffOnSiteToken,
  getOnSiteSignInfo,
  submitOnSiteSign,
  getFeeDocSignInfo,
  submitFeeDocSign,
  getCaregiverSignInfo,
  submitCaregiverSign,
  getCaregiverQrcode,
  getStaffContractQrcode,
  getPeaceSigninStatus,
  getPeaceSigninCalendar,
  getPeaceSigninStats,

  // 老人无活动监测
  reportWeRun,

  // 家属身份（首页 / 我的页按身份展示）
  getFamilyIdentity,
  clearFamilyLogin,

  // 邀请街坊（同店裂变）
  referralNeighborCreate,
  referralNeighborInfo,
  referralNeighborBind,
  referralNeighborMine,
  viralDeviceId,
  viralCenter,
  viralInviteInfo,
  viralInviteBind,
  viralShareStart,
  viralShareReturn,
  viralMomentsConfirm,
  viralRedeemConfirm,

  // 悄悄话今日用量与情绪趋势
  whisperUsage,
  whisperMoodTrend,

  // 邻里互助
  charityProjects,
  charityMine,
  charityRank,
  charityDonate,
  helpOrders, helpConfig, helpPrepay, helpClaimPrepay, helpPayCancel, helpPayResult,
  helpComments, helpComment, helpReport, helpPublish, helpClaim, helpFinish, helpMine, feedList,
};
