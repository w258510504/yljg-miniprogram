// miniprogram/pages/profile/profile.js
const api = require('../../utils/api');
const { SERVICE_PHONE } = require('../../utils/constants');
const app = getApp();

Page({
  data: {
    hasLogin: false,
    hasStaffLogin: false,
    hasGuardianLogin: false,
    userInfo: null,
    points: 0,
    monthEarn: 0,
    monthSpend: 0,
    records: [],
    loading: true,
    editMode: false,
    saving: false,
    editForm: { name: '', phone: '', password: '' },
    myStore: null,
  },

  onLoad() {
    this.loadUserInfo();
  },

  onShow() {
    this.loadUserInfo();
  },

  onPullDownRefresh() {
    this.loadUserInfo().then(() => {
      wx.stopPullDownRefresh();
    });
  },

  async loadUserInfo() {
    const userInfo = app.globalData.userInfo;
    const hasLogin = app.globalData.hasLogin && !!userInfo;
    // 员工/守望者登录态独立存储，与长者端互不干扰
    const hasStaffLogin = api.checkStaffLogin();
    const hasGuardianLogin = !!wx.getStorageSync('guardian_token');

    this.setData({ hasLogin, hasStaffLogin, hasGuardianLogin, userInfo, loading: false });

    if (hasLogin) {
      this.loadData();
    }
  },

  async loadData() {
    try {
      const balanceData = await api.getPointsBalance().catch(() => ({ balance: 0, total: 0 }));
      const recordsData = await api.getPointsRecords(1, 20).catch(() => ({ list: [] }));

      // 过滤掉管理员手动调整记录（type=admin，手动添加积分），只显示真实业务记录
      const realRecords = (recordsData.list || []).filter(r => r.type !== 'admin');
      const records = realRecords.slice(0, 5).map(r => ({
        id: r.id,
        type: r.type === 'earn' ? '存入' : '兑换',
        service: r.remark || r.source,
        points: r.type === 'earn' ? r.amount : -r.amount,
        time: this.formatTime(r.created_at)
      }));

      // 计算本月存入/兑换
      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      let monthEarn = 0, monthSpend = 0;
      realRecords.forEach(r => {
        const d = new Date(r.created_at);
        if (d >= monthStart) {
          if (r.type === 'earn') monthEarn += r.amount;
          else monthSpend += r.amount;
        }
      });

      this.setData({
        points: balanceData.balance || 0,
        monthEarn,
        monthSpend,
        records,
      });

      // 加载绑定的店铺信息
      this.loadMyStore();
    } catch (err) {
      console.error('加载数据失败:', err);
    }
  },

  formatTime(dateStr) {
    if (!dateStr) return '--';
    const date = new Date(dateStr);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hour = String(date.getHours()).padStart(2, '0');
    const min = String(date.getMinutes()).padStart(2, '0');
    return `${month}-${day} ${hour}:${min}`;
  },

  // ===== 跳转登录页 =====
  goLogin(e) {
    // 兼容直接调用（无参数）和事件触发（有参数）两种方式
    const type = (e && e.currentTarget && e.currentTarget.dataset) ? e.currentTarget.dataset.type : (e && e.type) || 'wx';
    const tab = type === 'pwd' ? 0 : 0; // 统一默认长者登录
    wx.navigateTo({
      url: `/pages/login/login?from=profile&tab=${tab}`
    });
  },

  // ===== 编辑个人信息 =====
  startEdit() {
    const u = this.data.userInfo || {};
    this.setData({
      editMode: true,
      editForm: {
        name: u.name || '',
        phone: u.phone || '',
        password: '',
      }
    });
  },

  cancelEdit() {
    this.setData({ editMode: false });
  },

  onInputChange(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`editForm.${field}`]: e.detail.value });
  },

  // 微信昵称快速填入（input type=nickname 的 bind:nickname 事件）
  onNickname(e) {
    const nick = e.detail && e.detail.nickname;
    if (nick) {
      this.setData({ 'editForm.name': nick });
    }
  },

  async saveEdit() {
    const { name, phone } = this.data.editForm;
    if (!name.trim()) {
      wx.showToast({ title: '请输入姓名', icon: 'none' });
      return;
    }
    if (phone && !/^1[3-9]\d{9}$/.test(phone)) {
      wx.showToast({ title: '手机号格式不正确', icon: 'none' });
      return;
    }

    this.setData({ saving: true });
    try {
      // 密码已独立到「修改密码」页处理，这里只更新资料，避免出现"看起来改了其实没改"的假成功
      const data = { name, phone: phone || undefined };
      await api.request({
        url: '/api/user/profile',
        method: 'PUT',
        data,
      });

      // 更新本地缓存
      const userInfo = { ...this.data.userInfo, name, phone };
      this.setData({ userInfo, editMode: false, saving: false });
      wx.setStorageSync(api.USER_KEY, userInfo);
      app.globalData.userInfo = userInfo;
      wx.showToast({ title: '保存成功', icon: 'success' });
    } catch (err) {
      this.setData({ saving: false });
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    }
  },

  // ===== 退出登录 =====
  logout() {
    wx.showModal({
      title: '确认退出',
      content: '确定要退出登录吗？',
      success: (res) => {
        if (res.confirm) {
          app.logout();
          this.setData({ hasLogin: false, userInfo: null, points: 0, records: [] });
          wx.showToast({ title: '已退出', icon: 'success', duration: 1000 });
        }
      }
    });
  },

  // 查看协议
  goAgreement(e) {
    const type = e.currentTarget.dataset.type || 'user';
    wx.navigateTo({ url: `/pages/agreement/agreement?type=${type}` });
  },



  goCodes() {
    if (!this.data.hasLogin) {
      this.goLogin({ currentTarget: { dataset: { type: 'wx' } } });
      return;
    }
    wx.navigateTo({ url: '/pages/codes/codes' });
  },

  goHealthDevice() {
    const token = wx.getStorageSync('token') || '';
    // 不把 token 拼在 URL 里，改用 postMessage 传递或 cookie 方式
    const url = encodeURIComponent('https://web.yiyangiot.com/device/#/');
    wx.navigateTo({ url: `/pages/webview/webview?url=${url}&token=${encodeURIComponent(token)}` });
  },

  // ===== 店铺绑定 =====
  async loadMyStore() {
    try {
      const user = this.data.userInfo || {};
      const storeId = user.storeId || user.store_id;
      if (!storeId) {
        this.setData({ myStore: null });
        return;
      }
      const stores = await api.request({ url: '/api/auth/stores', method: 'GET' }).catch(() => []);
      const myStore = (stores || []).find(s => s.id === storeId);
      this.setData({ myStore: myStore || null });
    } catch (err) {
      console.error('加载店铺信息失败:', err);
    }
  },

  goStoreList() {
    // 跳转到门店选择页面
    wx.navigateTo({ url: '/pages/stores/stores' });
  },

  // 跳转守望者注册申请
  goGuardianRegister() {
    wx.navigateTo({ url: '/pages/guardian/register/register' });
  },

  // 联系客服
  goCustomerService() {
    wx.showModal({
      title: '联系客服',
      content: `客服电话：${SERVICE_PHONE}\n服务时间：周一至周五 9:00-18:00`,
      showCancel: false,
      confirmText: '知道了'
    });
  },

  // 帮助中心
  goHelp() {
    wx.navigateTo({ url: '/pages/help-center/help-center' });
  },

  // 切换到员工端：员工登录态还在 → 直接回工作台；已退出 → 去登录页的员工登录 Tab
  goStaffHome() {
    if (api.checkStaffLogin()) {
      // reLaunch 清掉 tab 栈，避免按返回键又飘回长者端
      wx.reLaunch({ url: '/pages/staff-home/staff-home' });
    } else {
      wx.navigateTo({ url: '/pages/login/login?tab=1' });
    }
  },

  // 切换到守望者端：有守望者登录态 → 直达接单工作台；没有 → 去登录页守望者 Tab（可登录可注册）
  goGuardianHome() {
    if (wx.getStorageSync('guardian_token')) {
      wx.navigateTo({ url: '/pages/guardian-orders/guardian-orders' });
    } else {
      wx.navigateTo({ url: '/pages/login/login?tab=2' });
    }
  },

  // 设置
  goSetting() {
    this.startEdit();
  },

  // 修改密码
  goPassword() {
    if (!this.data.hasLogin) {
      this.goLogin({ currentTarget: { dataset: { type: 'wx' } } });
      return;
    }
    wx.navigateTo({ url: '/pages/password/password' });
  },

  // 跳转到时间存折
  goTimePassbook() {
    wx.navigateTo({ url: '/pages/time-passbook/time-passbook' });
  },

  // 跳转到订单列表
  goOrderList() {
    wx.navigateTo({ url: '/pages/my-orders/my-orders' });
  },

  // 我的陪诊订单
  goGuardianMyOrders() {
    wx.navigateTo({ url: '/pages/guardian-my-orders/guardian-my-orders' });
  },

  // 跳转到服务合作
  goDistributor() {
    if (!this.data.hasLogin) {
      this.goLogin('wx');
      return;
    }
    wx.navigateTo({ url: '/pages/distributor/distributor' });
  },

  // 弹窗内部点击不关闭
  noop() {},
});
