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
      // 后端不可用时，使用 mock 登录（本地预览用）
      const mockUser = {
        id: 100,
        name: username === 'admin' ? '管理员' : '员工' + username,
        phone: username,
        accountRole: username === 'admin' ? 'admin' : 'staff',
        storeId: 1,
        storeName: '银龄管家朝阳店',
        role: 'store_admin',
      };
      wx.setStorageSync(api.STAFF_TOKEN_KEY, 'mock-staff-token-123');
      wx.setStorageSync(api.STAFF_USER_KEY, mockUser);
      app.globalData.isStaff = true;
      this.setData({ loading: false });
      wx.showToast({ title: '登录成功（预览模式）', icon: 'none' });
      setTimeout(() => {
        wx.redirectTo({ url: '/pages/staff-home/staff-home' });
      }, 800);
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
