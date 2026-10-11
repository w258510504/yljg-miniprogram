// pages/password/password.js
// 修改 / 首次设置密码
// 纯微信一键登录进来的长者没有密码，此页会自动隐藏「原密码」栏，允许首次设置，
// 设置后即可用「手机号 + 密码」登录。
const api = require('../../utils/api');

Page({
  data: {
    hasPassword: false,   // 是否已设过密码（决定要不要显示原密码栏）
    loading: true,
    submitting: false,
    showOld: false,       // 密码是否明文显示
    oldPassword: '',
    newPassword: '',
    confirmPassword: '',
    errorMsg: '',
  },

  onLoad() {
    this.loadStatus();
  },

  // 查询密码状态
  loadStatus() {
    api.getPasswordStatus().then(data => {
      this.setData({
        hasPassword: !!(data && data.hasPassword),
        loading: false,
      });
    }).catch(err => {
      // 查询失败时保守处理：按已有密码处理，强制校验原密码
      console.warn('查询密码状态失败:', err);
      this.setData({ hasPassword: true, loading: false });
    });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [field]: e.detail.value, errorMsg: '' });
  },

  // 明文/密文切换
  toggleShowOld() {
    this.setData({ showOld: !this.data.showOld });
  },

  async onSubmit() {
    const { hasPassword, oldPassword, newPassword, confirmPassword } = this.data;

    if (hasPassword && !oldPassword) {
      this.setData({ errorMsg: '请输入原密码' });
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      this.setData({ errorMsg: '新密码至少需要 6 位' });
      return;
    }
    if (newPassword.length > 20) {
      this.setData({ errorMsg: '新密码不能超过 20 位' });
      return;
    }
    if (newPassword !== confirmPassword) {
      this.setData({ errorMsg: '两次输入的新密码不一致' });
      return;
    }
    if (hasPassword && newPassword === oldPassword) {
      this.setData({ errorMsg: '新密码不能与原密码相同' });
      return;
    }

    this.setData({ submitting: true, errorMsg: '' });
    try {
      await api.changePassword(newPassword, hasPassword ? oldPassword : undefined);
      wx.showToast({
        title: hasPassword ? '密码修改成功' : '密码设置成功',
        icon: 'success',
        duration: 1500,
      });
      setTimeout(() => {
        wx.navigateBack({ delta: 1 });
      }, 1200);
    } catch (err) {
      this.setData({
        submitting: false,
        errorMsg: (err && err.message) || '操作失败，请稍后重试',
      });
    }
  },
});
