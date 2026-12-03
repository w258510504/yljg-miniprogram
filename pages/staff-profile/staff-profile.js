// pages/staff-profile/staff-profile.js
// 员工自助查看/修改本人门店账号资料（2026-11-16）
const api = require('../../utils/api');

Page({
  data: {
    loading: true,
    saving: false,
    profile: {},
    form: { name: '', phone: '' },
  },

  onLoad() {
    if (!api.checkStaffLogin()) {
      wx.showToast({ title: '请先以员工身份登录', icon: 'none' });
      // 2026-11-17：navigateBack 在页面栈只有本页时会失败形成死路，失败则回「我的」
      setTimeout(() => wx.navigateBack({
        delta: 1,
        fail: () => wx.switchTab({ url: '/pages/profile/profile' })
      }), 1200);
      return;
    }
    this.loadProfile();
  },

  onShow() {
    // 2026-11-17：补 onShow 守卫。冷启动或从改密页返回时 token 可能已被 401 清除，
    // 只靠 onLoad 会展示空壳页。
    if (!api.checkStaffLogin()) {
      wx.showToast({ title: '请先以员工身份登录', icon: 'none' });
      setTimeout(() => wx.navigateBack({
        delta: 1,
        fail: () => wx.switchTab({ url: '/pages/profile/profile' })
      }), 1000);
      return;
    }
    // 从改密页返回时刷新一次，避免展示旧缓存
    if (!this.data.loading) this.loadProfile(true);
  },

  async loadProfile(silent) {
    if (!silent) this.setData({ loading: true });
    try {
      const data = await api.getStaffProfile();
      const p = data || {};
      this.setData({
        profile: p,
        form: { name: p.name || '', phone: p.phone || '' },
        loading: false,
      });
    } catch (err) {
      this.setData({ loading: false });
      wx.showToast({ title: (err && err.message) || '读取失败', icon: 'none' });
    }
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },

  onNickname(e) {
    if (e.detail && e.detail.nickname) this.setData({ 'form.name': e.detail.nickname });
  },

  async onSave() {
    const name = (this.data.form.name || '').trim();
    const phone = (this.data.form.phone || '').trim();
    if (!name) { wx.showToast({ title: '请输入姓名', icon: 'none' }); return; }
    if (phone && !/^1[3-9]\d{9}$/.test(phone)) {
      wx.showToast({ title: '手机号格式不正确', icon: 'none' });
      return;
    }
    this.setData({ saving: true });
    try {
      await api.updateStaffProfile({ name, phone });
      // 同步本地 staffInfo，个人中心头部立即更新
      let staff = {};
      try { staff = wx.getStorageSync(api.STAFF_USER_KEY) || {}; } catch (e) {}
      wx.setStorageSync(api.STAFF_USER_KEY, Object.assign({}, staff, { name, phone }));
      this.setData({ saving: false });
      wx.showToast({ title: '保存成功', icon: 'success' });
      this.loadProfile(true);
    } catch (err) {
      this.setData({ saving: false });
      wx.showToast({ title: (err && err.message) || '保存失败', icon: 'none' });
    }
  },

  goPassword() {
    wx.navigateTo({ url: '/pages/password/password?from=staff' });
  },
});
