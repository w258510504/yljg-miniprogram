// pages/family/invite/invite - 家属直推邀请页
// 已登录家属在此生成专属邀请二维码 / 转发链接，亲友扫码注册即自动绑定本门店并计为邀请人业绩。
const api = require('../../../utils/api');

function fmtDate(s) {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T'));
  if (isNaN(d.getTime())) return s;
  const p = n => (n < 10 ? '0' + n : '' + n);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

Page({
  data: {
    code: '',
    name: '',
    qrcode: '',
    inviteCount: 0,
    freeUntilText: '',
    loading: true,
    saving: false,
    qrcodeTip: '',
    // 2026-11-15：无家属登录态时不发请求、直接展示登录引导
    needLogin: false,
    loginTip: '',
  },

  onShow() {
    this.loadInviteInfo();
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login?from=invite&tab=5' });
  },

  async loadInviteInfo() {
    if (!api.hasFamilyLogin()) {
      this.setData({
        needLogin: true,
        loginTip: '请先用家属账号登录，才能生成专属邀请二维码',
        code: '', qrcode: '', loading: false,
      });
      return;
    }
    this.setData({ loading: true, needLogin: false, loginTip: '' });
    try {
      // 2026-11-15：家属有两条登录链路（签署端 guardian_token / 关爱端 careToken）。
      // 改用 familyRequest：双 token 时先用 guardian_token、401 自动换 careToken 重试，
      // 修掉「旧 guardian_token 过期 → 恒 401 → 反复逼登录」的死循环（与合同页同一修法）。
      const res = await api.familyRequest({ url: '/api/guardian/me/invite-info', method: 'GET' });
      // api.request 已解包：成功时 res 就是后端 data 对象 { invite_code, name, invite_count, free_until }
      if (res && (res.invite_code !== undefined || res.name !== undefined)) {
        const d = res;
        this.setData({
          code: d.invite_code || '',
          name: d.name || '',
          inviteCount: d.invite_count || 0,
          freeUntilText: d.free_until ? fmtDate(d.free_until) : '未开通',
          loading: false,
        });
        this.loadQrcode();
      } else {
        this.setData({ loading: false });
        wx.showToast({ title: (res && res.message) || '加载失败', icon: 'none' });
      }
    } catch (e) {
      const code = e && e.code;
      const msg = (e && e.message) || '';
      this.setData({ loading: false, code: '', qrcode: '' });
      if (code === 401 || code === 403) {
        this.setData({ needLogin: true, loginTip: msg || '登录已过期，请重新登录家属账号' });
        return;
      }
      wx.showToast({ title: msg || '网络异常，请重试', icon: 'none' });
    }
  },

  async loadQrcode() {
    try {
      const res = await api.familyRequest({ url: '/api/guardian/me/invite-qrcode', method: 'GET' });
      // 解包后 res 即 { qrcode } 或 { message }
      if (res && res.qrcode) {
        this.setData({ qrcode: res.qrcode, qrcodeTip: '' });
      } else {
        // 二维码暂不可用（多为小程序尚未上传最新版本），提示改用转发链接
        this.setData({ qrcodeTip: (res && res.message) || '二维码暂不可用，可直接点下方"转发给微信好友"' });
      }
    } catch (e) {
      this.setData({ qrcodeTip: '二维码生成异常，可直接点下方"转发给微信好友"' });
    }
  },

  saveQrcode() {
    if (!this.data.qrcode) { wx.showToast({ title: '二维码未生成', icon: 'none' }); return; }
    if (this.data.saving) return;
    this.setData({ saving: true });
    // 2026-11-28 改走统一授权工具：被拒过会四级引导（弹窗→设置页→手机系统设置），开完自动续存
    const auth = require('../../utils/authorize');
    auth.ensureAlbum({ interactive: true }).then((ok) => {
      if (!ok) { this.setData({ saving: false }); return; }
      try {
        const fs = wx.getFileSystemManager();
        const base64 = this.data.qrcode.split(',')[1] || '';
        const filePath = `${wx.env.USER_DATA_PATH}/invite_${this.data.code || 'me'}.png`;
        fs.writeFileSync(filePath, base64, 'base64');
        wx.saveImageToPhotosAlbum({
          filePath,
          success: () => wx.showToast({ title: '已保存到相册', icon: 'success' }),
          fail: () => wx.showToast({ title: '保存失败', icon: 'none' })
        });
      } catch (e) {
        wx.showToast({ title: '保存失败', icon: 'none' });
      } finally {
        this.setData({ saving: false });
      }
    });
  },

  copyCode() {
    if (!this.data.code) return;
    wx.setClipboardData({ data: this.data.code, success: () => wx.showToast({ title: '邀请码已复制', icon: 'none' }) });
  },

  onShareAppMessage() {
    const code = this.data.code;
    return {
      title: '邀您加入银龄时光，一起守护家中老人',
      path: '/pages/family/register/register?invite_code=' + encodeURIComponent(code || ''),
    };
  }
});
