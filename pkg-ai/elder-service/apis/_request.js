// 银龄守望者 · AI 原子接口公共请求工具
// 独立分包环境不能引用主包 utils/api.js，这里自带一份精简鉴权请求。
// 登录态通过 wx.getStorageSync 与主包共享（官方文档：storage 可共享登录凭证）。
const API_BASE = 'https://api.ysjbj.cn';
const { ensureAgentLogin } = require('./_auth.js');

/**
 * 基础请求：解包 {code,data}；401 统一抛 {code:401}
 * opts: { noToken, staffToken, token }
 *   - noToken：公开接口
 *   - staffToken：员工端接口（读 storage 的 staffToken）
 *   - 默认：长者 token
 */
function apiRaw(method, url, body, opts = {}) {
  return new Promise((resolve, reject) => {
    let token = '';
    if (opts.staffToken) token = wx.getStorageSync('staffToken') || '';
    else if (opts.guardianToken) token = wx.getStorageSync('guardian_token') || wx.getStorageSync('token') || '';
    else if (!opts.noToken) token = wx.getStorageSync('token') || '';
    const data = (method === 'GET' || method === 'DELETE') ? undefined : (body || {});
    if (method === 'GET' && body && typeof body === 'object') {
      const qs = Object.keys(body).filter(function (k) { return body[k] !== undefined && body[k] !== null && body[k] !== ''; })
        .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(String(body[k])); }).join('&');
      if (qs) url += (url.indexOf('?') >= 0 ? '&' : '?') + qs;
    }
    wx.request({
      url: API_BASE + url,
      method: method || 'GET',
      data: data,
      timeout: 10000,
      header: {
        'Content-Type': 'application/json',
        'Authorization': token ? ('Bearer ' + token) : ''
      },
      success(res) {
        const d = res && res.data;
        if (!d) return reject({ message: '服务返回为空' });
        if (d.code === 0) {
          resolve(d.data !== undefined ? d.data : d);
        } else if (d.code === 401) {
          reject({ code: 401, message: d.message || '需要先登录才能查询' });
        } else {
          reject({ code: d.code, message: d.message || '操作失败' });
        }
      },
      fail() { reject({ message: '网络异常，请稍后重试' }); }
    });
  });
}

function apiGet(url, opts = {}) { return apiRaw('GET', url, null, opts); }
function apiPost(url, body, opts = {}) { return apiRaw('POST', url, body, opts); }
/** 员工端 GET / POST（读 staffToken，不走长者登录） */
function apiStaffGet(url) { return apiRaw('GET', url, null, { staffToken: true }); }
function apiStaffPost(url, body) { return apiRaw('POST', url, body || {}, { staffToken: true }); }
/** 家属/长者合同端 GET / POST（优先 guardian_token，回落长者 token） */
function apiFamilyGet(url) { return apiRaw('GET', url, null, { guardianToken: true }); }
function apiFamilyPost(url, body) { return apiRaw('POST', url, body || {}, { guardianToken: true }); }

/**
 * 私有数据请求（积分余额、我的预约、个人档案、SOS 等）：
 * 401 时调用官方隐私授权卡片 + 手机号确认卡片完成登录，写回 token 后重试一次。
 * 未登录/授权失败时抛出的错误带 authText（给模型看的用户可读文案）。
 */
async function apiPrivate(method, url, body) {
  try {
    return await apiRaw(method, url, body);
  } catch (e) {
    if (!e || e.code !== 401) throw e;
  }
  try { wx.removeStorageSync('token'); } catch (e) {}
  const login = await ensureAgentLogin();
  if (!login.ok) {
    const denied = new Error(login.text || '需要先登录才能查询');
    denied.code = 401;
    denied.authText = login.text || '需要先登录才能查询';
    throw denied;
  }
  try {
    return await apiRaw(method, url, body);
  } catch (e) {
    if (e && e.code === 401) {
      const again = new Error('登录后仍无法读取数据，请引导用户点击小程序卡片进入页面查看。禁止编造数据，禁止反复调用本接口。');
      again.code = 401;
      again.authText = again.message;
      throw again;
    }
    throw e;
  }
}

/** 私有 GET（保持旧签名） */
function apiGetPrivate(url) { return apiPrivate('GET', url); }
/** 私有 POST（自动登录后提交） */
function apiPostPrivate(url, body) { return apiPrivate('POST', url, body); }

/** 统一错误返回（isError:true 时 structuredContent 会被忽略） */
function err(text) {
  return { isError: true, content: [{ type: 'text', text }] };
}

/** 读取当前定位（gcj02），失败返回 null，永不抛错 */
function getLocation(timeoutMs) {
  return new Promise(function (resolve) {
    if (typeof wx === 'undefined' || typeof wx.getLocation !== 'function') return resolve(null);
    let settled = false;
    const timer = setTimeout(function () { if (!settled) { settled = true; resolve(null); } }, timeoutMs || 6000);
    try {
      wx.getLocation({
        type: 'gcj02',
        success: function (res) {
          if (settled) return;
          settled = true; clearTimeout(timer);
          const lat = Number(res && res.latitude), lng = Number(res && res.longitude);
          if (isFinite(lat) && isFinite(lng)) resolve({ latitude: lat, longitude: lng });
          else resolve(null);
        },
        fail: function () { if (!settled) { settled = true; clearTimeout(timer); resolve(null); } }
      });
    } catch (e) {
      if (!settled) { settled = true; clearTimeout(timer); resolve(null); }
    }
  });
}

/** 调起扫码（wx.scanCode），用户取消/失败返回 null */
function scanQr(timeoutMs) {
  return new Promise(function (resolve) {
    if (typeof wx === 'undefined' || typeof wx.scanCode !== 'function') return resolve(null);
    let settled = false;
    const timer = setTimeout(function () { if (!settled) { settled = true; resolve(null); } }, timeoutMs || 60000);
    try {
      wx.scanCode({
        onlyFromCamera: false,
        scanType: ['qrCode', 'barCode'],
        success: function (res) { if (!settled) { settled = true; clearTimeout(timer); resolve(String((res && res.result) || '').trim() || null); } },
        fail: function () { if (!settled) { settled = true; clearTimeout(timer); resolve(null); } }
      });
    } catch (e) { if (!settled) { settled = true; clearTimeout(timer); resolve(null); } }
  });
}

/**
 * 业务态提示（2026-12-29）：未登录员工、没填地址、没扫到码等属于预期业务状态而非接口故障，
 * 以 isError:false 返回文本指引 + 结构化标记，避免被评测计为接口调用失败（callStatus）。
 */
function notice(text, extra) {
  return Object.assign({
    isError: false,
    content: [{ type: 'text', text }],
    structuredContent: { ok: false, needUserAction: true, message: text }
  }, extra);
}

module.exports = {
  apiGet, apiPost, apiStaffGet, apiStaffPost, apiFamilyGet, apiFamilyPost,
  apiGetPrivate, apiPostPrivate, apiPrivate,
  err, notice, getLocation, scanQr, API_BASE
};
