// 银龄守望者 · AI 原子接口公共请求工具
// 独立分包环境不能引用主包 utils/api.js，这里自带一份精简鉴权请求。
// 登录态通过 wx.getStorageSync 与主包共享（官方文档：storage 可共享登录凭证）。
const API_BASE = 'https://api.ysjbj.cn';

/**
 * 统一请求：自动带长者 token，解包 {code,data}
 * 原子接口只做查询，401 时不再自动静默登录（避免 AI 对话里反复重试），
 * 而是明确返回 isError，让模型引导用户进小程序登录。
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

/** 统一错误返回（isError:true 时 structuredContent 会被忽略） */
function err(text) {
  return { isError: true, content: [{ type: 'text', text }] };
}

module.exports = { apiGet, err };
