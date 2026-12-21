// 银龄守望者 · AI 原子接口公共请求工具
// 独立分包环境不能引用主包 utils/api.js，这里自带一份精简鉴权请求。
// 登录态通过 wx.getStorageSync 与主包共享（官方文档：storage 可共享登录凭证）。
const API_BASE = 'https://api.ysjbj.cn';
const { ensureAgentLogin } = require('./_auth.js');

/**
 * 统一请求：自动带长者 token，解包 {code,data}
 * 原子接口只做查询，401 时不在底层自动重试，由 apiGetPrivate 走官方授权流程。
 */
function apiGet(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const token = opts.noToken ? '' : (wx.getStorageSync('token') || '');
    wx.request({
      url: API_BASE + url,
      method: 'GET',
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
          reject({ code: 401, message: '需要先登录才能查询' });
        } else {
          reject({ code: d.code, message: d.message || '查询失败' });
        }
      },
      fail() { reject({ message: '网络异常，请稍后重试' }); }
    });
  });
}

/**
 * 私有数据请求（积分余额、我的预约）：
 * 401 时调用官方隐私授权卡片 + 手机号确认卡片完成登录，写回 token 后重试一次。
 * 未登录/授权失败时抛出的错误带 authText（给模型看的用户可读文案）。
 */
async function apiGetPrivate(url) {
  try {
    return await apiGet(url);
  } catch (e) {
    if (!e || e.code !== 401) throw e;
  }

  // 旧 token 已失效，清掉再走授权
  try { wx.removeStorageSync('token'); } catch (e) {}
  const login = await ensureAgentLogin();
  if (!login.ok) {
    const denied = new Error(login.text || '需要先登录才能查询');
    denied.code = 401;
    denied.authText = login.text || '需要先登录才能查询';
    throw denied;
  }

  try {
    return await apiGet(url);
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

/** 统一错误返回（isError:true 时 structuredContent 会被忽略） */
function err(text) {
  return { isError: true, content: [{ type: 'text', text }] };
}

module.exports = { apiGet, apiGetPrivate, err };
