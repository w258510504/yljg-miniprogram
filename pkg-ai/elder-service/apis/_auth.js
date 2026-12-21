// 银龄守望者 · 原子接口登录授权（仅私有数据：积分余额、我的预约）
//
// 背景：2026-12-21 微信 AI 评测「未注册场景」要求原子接口自身完成登录/授权。
// 按官方接入文档「四、开放能力」：
//   1) wx.requestAgentPrivacyAuthorization({ privacyAgreements }) → 官方隐私授权卡片
//   2) wx.getPhoneNumber() → 官方手机号确认验证卡片（小微自动弹卡，用户确认后给 code）
//   3) wx.login() 拿 code → POST /api/auth/wx-login（带 phoneCode，autoCreate=true）签发 token
// 用户拒绝隐私授权时绝不继续登录、绝不查私有数据。
// 公有数据（服务/门店/积分规则）保持免登录，不调用本文件。

const API_BASE = 'https://api.ysjbj.cn';
const TOKEN_KEY = 'token';
const USER_KEY = 'userInfo';

// 协议详情页（主包页面，卡片里点击半屏打开）
const PRIVACY_AGREEMENTS = [
  { name: '用户协议', path: 'pages/agreement/agreement' },
  { name: '隐私政策', path: 'pages/privacy/privacy' },
];

let loginPromise = null;

// 兼容 Promise 风格与 success/fail 回调风格
function callWx(fn) {
  return new Promise(function (resolve, reject) {
    let settled = false;
    function ok(v) { if (!settled) { settled = true; resolve(v); } }
    function no(e) { if (!settled) { settled = true; reject(e); } }
    try {
      const ret = fn(ok, no);
      if (ret && typeof ret.then === 'function') ret.then(ok, no);
    } catch (e) { no(e); }
  });
}

async function requestPrivacy() {
  // 只有 AI 运行环境（小微）才有官方授权卡片；普通环境不能静默登录
  if (typeof wx.requestAgentPrivacyAuthorization !== 'function') {
    return { supported: false, authorized: false };
  }
  try {
    const res = await callWx(function (ok, no) {
      return wx.requestAgentPrivacyAuthorization({
        privacyAgreements: PRIVACY_AGREEMENTS,
        success: ok,
        fail: no,
      });
    });
    return { supported: true, authorized: !!(res && res.authorized === true) };
  } catch (e) {
    return { supported: true, authorized: false };
  }
}

async function requestPhoneCode() {
  if (typeof wx.getPhoneNumber !== 'function') return '';
  try {
    const res = await callWx(function (ok, no) {
      return wx.getPhoneNumber({ success: ok, fail: no });
    });
    if (!res) return '';
    // 兼容 { code } 与 { detail: { code } } 两种返回
    return res.code || (res.detail && res.detail.code) || '';
  } catch (e) {
    // 用户拒绝手机号确认或能力不可用：不阻塞，继续用 openid 登录
    return '';
  }
}

function wxLoginCode() {
  return new Promise(function (resolve, reject) {
    wx.login({
      success: function (res) {
        if (res && res.code) resolve(res.code);
        else reject(new Error('未获取到微信登录凭证'));
      },
      fail: function () { reject(new Error('微信登录失败')); },
    });
  });
}

function exchangeToken(code, phoneCode) {
  return new Promise(function (resolve, reject) {
    const data = { code: code, autoCreate: true, user_type: 'elder' };
    if (phoneCode) data.phoneCode = phoneCode;
    wx.request({
      url: API_BASE + '/api/auth/wx-login',
      method: 'POST',
      timeout: 12000,
      header: { 'Content-Type': 'application/json' },
      data: data,
      success: function (res) {
        const d = res && res.data;
        if (d && d.code === 0 && d.data && d.data.token) {
          wx.setStorageSync(TOKEN_KEY, d.data.token);
          if (d.data.user) wx.setStorageSync(USER_KEY, d.data.user);
          resolve(d.data);
        } else {
          reject({ message: (d && d.message) || '登录失败' });
        }
      },
      fail: function () { reject({ message: '网络异常，请稍后重试' }); },
    });
  });
}

async function doEnsureLogin() {
  // 1) 官方隐私授权卡片：拒绝则直接返回，不登录、不查数据
  const privacy = await requestPrivacy();
  if (!privacy.supported) {
    return {
      ok: false,
      text: '当前环境无法完成授权登录，暂时查不到。请引导用户点击小程序卡片进入页面登录后查看。禁止编造数据，禁止反复调用本接口。',
    };
  }
  if (!privacy.authorized) {
    return {
      ok: false,
      denied: true,
      text: '用户已拒绝隐私授权，本次无法登录查询。请如实告知用户：没有授权所以查不到，不要编造数据；如仍想查看，可重新提问并点击同意授权，或点击小程序卡片进入页面登录查看。禁止反复调用本接口。',
    };
  }

  // 2) 官方手机号确认卡片（小微自动弹卡；用户拒绝也不阻塞 openid 登录）
  const phoneCode = await requestPhoneCode();

  // 3) wx.login 换 code，后端签发长者 token
  let code = '';
  try {
    code = await wxLoginCode();
  } catch (e) {
    return {
      ok: false,
      text: '获取微信登录凭证失败，暂时查不到。请引导用户稍后重试或点击小程序卡片进入页面登录查看。禁止编造数据，禁止反复调用本接口。',
    };
  }
  try {
    await exchangeToken(code, phoneCode);
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      text: '登录未完成（' + ((e && e.message) || '未知错误') + '），暂时查不到。请如实告知用户，并引导其点击小程序卡片进入页面登录查看。禁止编造数据，禁止反复调用本接口。',
    };
  }
}

/**
 * 确保已登录（幂等，同一时刻只弹一次授权卡片）
 * @returns {Promise<{ok:boolean, denied?:boolean, text?:string}>}
 */
async function ensureAgentLogin() {
  try {
    if (wx.getStorageSync(TOKEN_KEY)) return { ok: true };
  } catch (e) {}
  if (loginPromise) return loginPromise;
  loginPromise = doEnsureLogin();
  try {
    return await loginPromise;
  } finally {
    loginPromise = null;
  }
}

module.exports = { ensureAgentLogin, PRIVACY_AGREEMENTS };
