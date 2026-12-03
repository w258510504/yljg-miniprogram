// pages/viral/landing - 积分裂变邀请落地页
const api = require('../../../utils/api');

const PENDING_INVITE = 'viralPendingInvite';

function parseScene(scene) {
  const out = {};
  try {
    const raw = decodeURIComponent(String(scene || ''));
    raw.split('&').forEach((kv) => {
      const arr = kv.split('=');
      if (arr.length >= 2) out[arr[0]] = arr.slice(1).join('=');
    });
  } catch (e) {}
  return out;
}

Page({
  data: {
    loading: true,
    needLogin: false,
    valid: false,
    reason: '',
    uid: '',
    ch: 'group',
    inviterName: '',
    storeName: '',
    rewardText: '',
    totalText: '',
    joined: false,
    joining: false,
  },

  onLoad(query) {
    const scene = parseScene((query && query.scene) || '');
    const uid = String((query && query.uid) || scene.u || scene.uid || '').trim().toUpperCase();
    const ch = String((query && query.ch) || scene.c || scene.ch || 'group');
    this.setData({ uid, ch });
    if (uid) {
      try { wx.setStorageSync(PENDING_INVITE, { uid, ch }); } catch (e) {}
    }
    this.loadInfo(uid, ch);
  },

  onShow() {
    this.tryBind();
  },

  async loadInfo(uid, ch) {
    try {
      const d = await api.viralInviteInfo(uid, ch);
      this.setData({
        loading: false,
        valid: !!(d && d.valid),
        reason: (d && d.reason) || '',
        inviterName: (d && d.inviterName) || '一位街坊',
        storeName: (d && d.storeName) || '',
        rewardText: (d && d.rewardText) || '',
        totalText: (d && d.totalText) || '',
      });
    } catch (e) {
      this.setData({ loading: false, valid: false, reason: '网络异常，请稍后再试' });
    }
  },

  async tryBind() {
    let pending = null;
    try { pending = wx.getStorageSync(PENDING_INVITE); } catch (e) {}
    if (!pending || !pending.uid || this.data.joined || this.data.joining) return;
    if (!api.checkLogin()) {
      this.setData({ needLogin: true });
      return;
    }
    await this.doBind(true);
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login?from=viral' });
  },

  onJoin() {
    if (!this.data.valid || this.data.joined || this.data.joining) return;
    if (!api.checkLogin()) {
      this.setData({ needLogin: true });
      wx.navigateTo({ url: '/pages/login/login?from=viral' });
      return;
    }
    this.doBind(false);
  },

  async doBind(silent) {
    const { uid, ch } = this.data;
    this.setData({ joining: true });
    try {
      const d = await api.viralInviteBind(uid, ch);
      try { wx.removeStorageSync(PENDING_INVITE); } catch (e) {}
      this.setData({ joined: true, joining: false, needLogin: false });
      if (!silent) {
        wx.showToast({
          title: d && d.registerPoints ? '已锁定，20积分已冻结' : '邀请关系已锁定',
          icon: 'none',
        });
      }
    } catch (e) {
      this.setData({ joining: false });
      wx.showToast({ title: (e && e.message) || '加入失败', icon: 'none' });
    }
  },

  goCenter() {
    wx.navigateTo({ url: '/pages/viral/center/center' });
  },

  goHome() {
    wx.switchTab({ url: '/pages/home/home' });
  },
});
