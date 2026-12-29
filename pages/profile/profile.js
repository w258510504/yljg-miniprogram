// pages/profile/profile.js
// 「我的」页：2026-11-11 重构为多身份分流。
// 首页 / 颐养到家 / 乐龄商城 三个 tabBar 页各身份共用；本页按当前登录身份
// 渲染专属板块，任何身份都不会再回落到长者界面。身份单一源 = utils/identity.js。
const api = require('../../utils/api');
const identity = require('../../utils/identity');
const { SERVICE_PHONE } = require('../../utils/constants');
const rewardConfig = require('../../utils/reward-config');
const app = getApp();

Page({
  data: {
    // 当前身份
    role: 'guest',
    roleLabel: '未登录',
    roleIcon: '',
    displayName: '',
    roleDesc: '',
    workbench: '',
    workbenchName: '',
    isStaffAdmin: false,
    groups: [],

    // 长者端原有数据（仅长者身份才请求）
    hasLogin: false,
    userInfo: null,
    points: 0,
    records: [],
    myStore: null,
    // 2026-12-04 裂变第4步：积分旁显示「距下一档还差X分」
    nextTarget: '',
    nextGap: 0,
    nextInviteN: 0,

    // 家属红点
    contractPendingCount: 0,
    familyAlarmCount: 0,

    loading: true,
    archiveView: false, archiveRows: [],
    editMode: false,
    saving: false,
    editForm: { name: '', phone: '', password: '' },
  },

  onLoad(options) {
    if (options && options.focus === 'archive') { this.setData({ archiveView: true }); this.loadArchive(); }
    this.refresh();
  },
  onShow() { this.refresh(); },

  loadArchive() {
    return api.request(Object.assign({ url: '/api/user/profile', method: 'GET' }, api.pickToken())).then((info) => {
      info = info || {};
      let age = '';
      if (info.birthday) {
        const b = new Date(info.birthday), n = new Date();
        if (!isNaN(b.getTime())) {
          age = n.getFullYear() - b.getFullYear();
          if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) age--;
        }
      }
      const g = info.gender, gender = (g == 1 || g === '男') ? '男' : ((g == 2 || g === '女') ? '女' : (g || ''));
      this.setData({ archiveRows: [
        { k: '姓名', v: info.name }, { k: '性别', v: gender }, { k: '年龄', v: age === '' ? '' : age + '岁' },
        { k: '生日', v: info.birthday ? String(info.birthday).slice(0, 10) : '' }, { k: '住址', v: info.address }
      ] });
    }).catch(() => { this.setData({ archiveRows: [] }); });
  },

  onPullDownRefresh() {
    this.refresh().then(() => wx.stopPullDownRefresh());
  },

  async refresh() {
    const id = identity.resolve();
    const staffInfo = (function () { try { return wx.getStorageSync('staffInfo') || {}; } catch (e) { return {}; } })();
    const roleDesc = this.buildRoleDesc(id.role, staffInfo);

    this.setData({
      role: id.role,
      roleLabel: id.label,
      roleIcon: id.icon,
      displayName: id.displayName,
      roleDesc,
      workbench: id.workbench,
      workbenchName: id.workbenchName,
      isStaffAdmin: id.role === 'staff' && identity.isStaffAdmin(),
      groups: identity.menuGroups(id.role, {}),
      hasLogin: id.role === 'elder',
      userInfo: (function () { try { return wx.getStorageSync('userInfo') || app.globalData.userInfo || null; } catch (e) { return null; } })(),
      loading: false,
    });

    // 只有长者才请求积分/记录/绑定店铺，避免员工或家属拿着自己的 token 打长者接口
    if (id.role === 'elder') this.loadElderData();
    else this.setData({ points: 0, records: [], myStore: null });

    if (id.role === 'family') {
      this.loadContractPendingCount();
      this.loadFamilyAlarmCount();
    } else {
      this.setData({ contractPendingCount: 0, familyAlarmCount: 0 });
    }
  },

  buildRoleDesc(role, staffInfo) {
    switch (role) {
      case 'elder':     return app.globalData.hasLogin ? '欢迎回来，今天也一切平安' : '点击登录查看您的服务';
      case 'family':    return (function () {
        try {
          const g = wx.getStorageSync('guardian_info') || {};
          const n = [g.father_name, g.mother_name, g.elder_name].filter(Boolean).join('、');
          return n ? '关联长辈：' + n : '已登录家属签署端';
        } catch (e) { return '已登录家属签署端'; }
      })();
      case 'staff':     return (staffInfo.storeName || '当前门店') + (identity.isStaffAdmin() ? ' · 店长' : ' · 员工');
      case 'guardian':  return '银龄守望者 · 就近响应长者求助';
      case 'volunteer': return '志愿服务 · 服务赚积分';
      case 'community': return '社区工作者 · 片区关怀任务';
      default:          return '请选择您的身份登录';
    }
  },

  // ===== 通用菜单点击 =====
  onMenuTap(e) {
    const { gi, ii } = e.currentTarget.dataset;
    const group = (this.data.groups || [])[Number(gi)];
    const item = group && group.items[Number(ii)];
    if (!item) return;
    if (item.type === 'tab') {
      wx.switchTab({ url: item.url, fail: () => wx.showToast({ title: '页面暂不可用', icon: 'none' }) });
    } else if (item.type === 'page') {
      wx.navigateTo({ url: item.url, fail: () => wx.showToast({ title: '页面暂不可用', icon: 'none' }) });
    } else if (item.type === 'action' && typeof this[item.action] === 'function') {
      this[item.action]();
    }
  },

  // 2026-11-27：「进入工作台」入口已随 UI 移除；goWorkbench 保留为空实现以防外部残留调用
  goWorkbench() {
    const url = this.data.workbench;
    if (url) wx.navigateTo({ url, fail: () => wx.showToast({ title: '工作台暂不可用', icon: 'none' }) });
  },

  // 会员福利公告 → 去邀请页（邀请 1 位用户注册再免费用 1 个月）
  goInvite() {
    wx.navigateTo({ url: '/pages/family/invite/invite', fail: () => wx.showToast({ title: '功能暂不可用', icon: 'none' }) });
  },

  // 切换身份：去登录页对应 Tab，登录后 activeRole 会改写；不强制回长者界面
  goSwitchRole() {
    const id = identity.resolve();
    wx.navigateTo({ url: '/pages/login/login?from=profile&tab=' + (id.loginTab || 0) });
  },

  // ===== 长者数据 =====
  async loadElderData() {
    try {
      const balanceData = await api.getPointsBalance().catch(() => ({ balance: 0, total: 0 }));
      const recordsData = await api.getPointsRecords(1, 20).catch(() => ({ list: [] }));
      const realRecords = (recordsData.list || []).filter(r => r.type !== 'admin');
      const records = realRecords.slice(0, 5).map(r => ({
        id: r.id,
        type: r.type === 'earn' ? '存入' : '兑换',
        service: r.remark || r.source,
        points: r.type === 'earn' ? r.amount : -r.amount,
        time: this.formatTime(r.created_at),
      }));
      const bal = Number(balanceData.balance || 0);
      this.setData({ points: bal, records });
      rewardConfig.pickTarget(bal).then(async (t) => {
        const c = await rewardConfig.getConfig();
        const per = Number(c.new_user && c.new_user.register) || 60;
        this.setData({
          nextTarget: t ? t.name : '',
          nextGap: t ? t.gap : 0,
          nextInviteN: t ? Math.max(1, Math.ceil(t.gap / per)) : 0,
        });
      });
      this.loadMyStore();
    } catch (err) {
      console.error('加载长者数据失败:', err);
    }
  },

  formatTime(dateStr) {
    if (!dateStr) return '--';
    const date = new Date(dateStr);
    const p = n => String(n).padStart(2, '0');
    return `${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}`;
  },

  // ===== 登录入口（各身份独立，不再统一跳长者 Tab）=====
  goLogin() { wx.navigateTo({ url: '/pages/login/login?from=profile&tab=0' }); },
  goFamilyLogin() { wx.navigateTo({ url: '/pages/login/login?from=profile&tab=5' }); },
  goStaffLogin() { wx.navigateTo({ url: '/pages/login/login?from=profile&tab=1' }); },
  goGuardianLogin() { wx.navigateTo({ url: '/pages/login/login?from=profile&tab=2' }); },
  goVolunteerLogin() { wx.navigateTo({ url: '/pages/login/login?from=profile&tab=3' }); },
  goCommunityLogin() { wx.navigateTo({ url: '/pages/login/login?from=profile&tab=4' }); },

  // ===== 帮长者下单指引（家属专属，不新建页面避免再走审核）=====
  showOrderGuide() {
    wx.showModal({
      title: '怎么帮长辈下单',
      content: '① 点「去乐龄商城下单」，选上门服务或适老套餐\n② 填写服务地址时填长辈住址，联系人填长辈姓名和手机号\n③ 确认后支付，订单会记在您的账号下，可在「我的订单」随时查看进度\n\n如需先签服务合同，请到「我的合同」手写签名；订单与合同都由门店后台同步。',
      confirmText: '去下单',
      cancelText: '知道了',
      success: (res) => {
        if (res.confirm) wx.switchTab({ url: '/pages/market/market' });
      }
    });
  },

  // 员工：进入自助资料页（2026-11-16 起可自己改姓名手机号、查门店岗位）
  // 保留此 action 供旧入口兼容；员工菜单已改为直接 page 跳转。
  showStaffInfo() {
    wx.navigateTo({
      url: '/pages/staff-profile/staff-profile',
      fail: () => wx.showToast({ title: '页面暂不可用', icon: 'none' })
    });
  },

  // ===== 长者原有功能（action 后备）=====
  startEdit() {
    if (this.data.role !== 'elder') { this.showStaffInfo(); return; }
    const u = this.data.userInfo || {};
    this.setData({ editMode: true, editForm: { name: u.name || '', phone: u.phone || '', avatar: u.avatar || '', password: '' } });
  },
  cancelEdit() { this.setData({ editMode: false }); },
  onInputChange(e) { this.setData({ [`editForm.${e.currentTarget.dataset.field}`]: e.detail.value }); },
  onNickname(e) { if (e.detail && e.detail.nickname) this.setData({ 'editForm.name': e.detail.nickname }); },
  // 微信官方「头像昵称填写能力」：chooseAvatar 返回临时路径，先上传服务器换成可访问 URL
  async onChooseAvatar(e) {
    const tmp = e && e.detail && e.detail.avatarUrl;
    if (!tmp) return;
    wx.showLoading({ title: '上传头像中', mask: true });
    try {
      const up = await api.uploadFile({ url: '/api/upload/image', filePath: tmp, name: 'file', forceImage: true });
      const url = up && up.data && up.data.url;
      if (!url) throw new Error('未返回头像地址');
      this.setData({ 'editForm.avatar': url });
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '头像上传失败', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },

  async saveEdit() {
    const { name, phone, avatar } = this.data.editForm;
    if (!name.trim()) { wx.showToast({ title: '请输入姓名', icon: 'none' }); return; }
    if (phone && !/^1[3-9]\d{9}$/.test(phone)) { wx.showToast({ title: '手机号格式不正确', icon: 'none' }); return; }
    this.setData({ saving: true });
    try {
      const payload = { name, phone: phone || undefined, avatar: avatar || undefined };
      await api.request({ url: '/api/user/profile', method: 'PUT', data: payload });
      const userInfo = Object.assign({}, this.data.userInfo, { name, phone, avatar: avatar || this.data.userInfo.avatar });
      this.setData({ userInfo, displayName: name, editMode: false, saving: false });
      wx.setStorageSync(api.USER_KEY, userInfo);
      app.globalData.userInfo = userInfo;
      wx.showToast({ title: '保存成功', icon: 'success' });
    } catch (err) {
      this.setData({ saving: false });
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    }
  },

  // 一键续订运营通知：授权订阅消息模板并上报，补充管理员微信推送次数
  async onSubscribeOps() {
    this.setData({ subscribing: true });
    try {
      const tpls = await api.getWxTemplates().catch(() => ({ list: [] }));
      // 微信 requestSubscribeMessage 单次最多 3 个模板，取前 3 个（SOS/设备/动态）
      const ids = (tpls.list || []).map(t => t.templateId).filter(Boolean).slice(0, 3);
      if (!ids.length) throw new Error('暂无可订阅模板');
      const res = await api.subscribeMessage(ids);
      const accepted = ids.filter(id => res[id] === 'accept');
      if (!accepted.length) {
        wx.showToast({ title: '未授权通知，可在微信设置里允许', icon: 'none' });
        return;
      }
      await api.reportSubscribe(accepted);
      wx.showToast({ title: '已续订 ' + accepted.length + ' 项通知', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '订阅失败', icon: 'none' });
    } finally {
      this.setData({ subscribing: false });
    }
  },

  goAgreement() { wx.navigateTo({ url: '/pages/agreement/agreement?type=user' }); },

  goCodes() {
    if (this.data.role !== 'elder' && !wx.getStorageSync(api.TOKEN_KEY)) {
      this.goLogin(); return;
    }
    wx.navigateTo({ url: '/pages/codes/codes' });
  },

  goHealthDevice() {
    const url = encodeURIComponent('https://web.yiyangiot.com/device/#/');
    wx.navigateTo({ url: `/pages/webview/webview?url=${url}` });
  },

  async loadMyStore() {
    try {
      const user = this.data.userInfo || {};
      const storeId = user.storeId || user.store_id;
      if (!storeId) { this.setData({ myStore: null }); return; }
      const stores = await api.request({ url: '/api/auth/stores', method: 'GET' }).catch(() => []);
      this.setData({ myStore: (stores || []).find(s => s.id === storeId) || null });
    } catch (err) { console.error('加载店铺信息失败:', err); }
  },

  goPassword() {
    // 员工也可自助改密（2026-11-16）：从员工菜单进来带 from=staff
    if (this.data.role === 'staff') {
      wx.navigateTo({ url: '/pages/password/password?from=staff' });
      return;
    }
    if (this.data.role !== 'elder') { this.showStaffInfo(); return; }
    if (!this.data.hasLogin) { this.goLogin(); return; }
    wx.navigateTo({ url: '/pages/password/password' });
  },

  goStoreList() { wx.navigateTo({ url: '/pages/stores/stores' }); },
  goCharity() { wx.navigateTo({ url: '/pages/charity/charity' }); },
  goTimePassbook() { wx.navigateTo({ url: '/pages/time-passbook/time-passbook' }); },
  goOrderList() { wx.navigateTo({ url: '/pages/my-orders/my-orders' }); },
  goGuardianMyOrders() { wx.navigateTo({ url: '/pages/guardian-my-orders/guardian-my-orders' }); },
  goMyContracts() { wx.navigateTo({ url: '/pages/contracts/contracts' }); },
  goMyOrders() { wx.navigateTo({ url: '/pages/my-orders/my-orders' }); },
  goShopForParents() { wx.switchTab({ url: '/pages/market/market' }); },
  goFamilyCenter() { wx.navigateTo({ url: '/pages/care-home/care-home' }); },
  goHelp() { wx.navigateTo({ url: '/pages/help-center/help-center' }); },
  goCustomerService() {
    wx.showModal({ title: '联系客服', content: `客服电话：${SERVICE_PHONE}\n服务时间：周一至周五 9:00-18:00`, showCancel: false });
  },

  // ===== 家属红点 =====
  async loadContractPendingCount() {
    try {
      const res = await api.getMyContracts();
      const pending = (res && Array.isArray(res.pending)) ? res.pending : [];
      this.setData({ contractPendingCount: pending.length });
    } catch (e) { /* 未登记签署家属时静默 */ }
  },

  async loadFamilyAlarmCount() {
    try {
      const data = await api.getFamilyAlarms();
      const list = (data && data.list) || [];
      this.setData({ familyAlarmCount: list.filter(a => a.status === 'open').length });
    } catch (e) { /* 静默 */ }
  },

  // ===== 退出：只清当前身份，回落到访客界面，不跳长者界面 =====
  logout() {
    const role = this.data.role;
    const label = this.data.roleLabel;
    wx.showModal({
      title: '确认退出',
      content: `确定要退出「${label}」登录吗？其他身份的登录不受影响。`,
      success: (res) => {
        if (!res.confirm) return;
        switch (role) {
          case 'elder':
            app.logout();
            break;
          case 'staff':
            wx.removeStorageSync(api.STAFF_TOKEN_KEY);
            wx.removeStorageSync(api.STAFF_USER_KEY);
            app.globalData.isStaff = false;
            app.globalData.staffInfo = null;
            break;
          case 'family':
            api.clearFamilyLogin();
            api.careLogout();
            break;
          case 'guardian':
            wx.removeStorageSync('guardian_token');
            wx.removeStorageSync('guardian_info');
            break;
          case 'volunteer':
          case 'community':
            api.careLogout();
            wx.removeStorageSync('rescue_on_duty');
            break;
          default: break;
        }
        identity.setActive('guest');
        wx.showToast({ title: '已退出', icon: 'success', duration: 900 });
        // 留在「我的」页刷新成访客界面，绝不 reLaunch 到长者首页
        setTimeout(() => this.refresh(), 300);
      }
    });
  },

  noop() {},
});
