const app = getApp();
const api = require('../../utils/api');

Page({
  data: {
    username: '',
    password: '',
    loading: false,
    showBindTip: false,
    lastUsername: '',
    lastPassword: '',
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [field]: e.detail.value });
  },

  onLogin() {
    const { username, password } = this.data;
    if (!username || !password) {
      wx.showToast({ title: '请输入账号和密码', icon: 'none' });
      return;
    }
    this.setData({ loading: true });

    api.storeLogin(username, password).then(user => {
      this.setData({ loading: false });
      wx.redirectTo({ url: '/pages/staff-home/staff-home' });
    }).catch(err => {
      // 不再用本地假账号兜底：后端不通时明确报错，避免真机带着无效 token 进员工端看到假门店
      this.setData({ loading: false });
      wx.showToast({ title: '登录失败，请检查账号密码', icon: 'none' });
    });
  },

  onBindWx() {
    this.setData({ loading: true });
    const { lastUsername, lastPassword } = this.data;
    api.bindStoreOpenid(lastUsername, lastPassword).then(() => {
      this.setData({ loading: false });
      wx.redirectTo({ url: '/pages/staff-home/staff-home' });
    }).catch(() => {
      this.setData({ loading: false });
      wx.redirectTo({ url: '/pages/staff-home/staff-home' });
    });
  },

  onSkipBind() {
    wx.redirectTo({ url: '/pages/staff-home/staff-home' });
  },

  goBack() {
    wx.switchTab({ url: '/pages/home/home' });
  },
});
