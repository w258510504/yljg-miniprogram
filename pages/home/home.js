// pages/home/home.js - v2.0 新设计
const api = require('../../utils/api');
const app = getApp();
const permission = require('../../utils/permission');
const locReporter = require('../../utils/location-report');

Page({
  data: {
    userInfo: { name: '加载中...' },
    points: 0,
    todayPoints: 0,
    pendingCount: 0,
    recentActivities: [],
    loading: true,
    pointsRules: [],
    hasCheckedIn: false,
    showApplyModal: false,
    applyRule: {},
    applyRemark: '',
    applyImage: '',
    isStaff: false,
    currentStore: '',
    recommendedServices: [],
    featuredServices: [],
    showMore: false
  },

  onLoad() {
    this.loadUserInfo();
  },

  onShow() {
    this.setData({ isStaff: app.globalData.isStaff });
    const userInfo = app.globalData.userInfo || {};
    const currentStore = userInfo.storeId ? (userInfo.store_name || '已选门店') : '';
    this.setData({ currentStore });
    this.waitForLogin().then(() => {
      this.loadData();
      // 老人端前台轻量活动监测：仅前台定位心跳 + 微信运动上报（不开后台定位，尊重隐私、省电）
      // 用于「独居/高风险长者无活动异常监测」：只要手机有活动就不打扰，超时未活动才提醒家属
      this.startActivityGuard();
    });
  },

  onHide() {
    // 离开首页（切到其他 tab）时停止前台定位上报，避免无谓耗电
    locReporter.stop();
  },

  onUnload() {
    locReporter.stop();
  },

  // 启动前台活动监测 + 上报微信运动步数
  startActivityGuard() {
    locReporter.start('elder', { foregroundOnly: true, silent: true });
    this.reportWeRun();
  },

  // 上报微信运动（后端解密后作为「今日有活动」信号；无需授权弹窗，wx.getWeRunData 走微信运动授权）
  reportWeRun() {
    try {
      wx.getWeRunData({
        success: (res) => {
          if (res && res.encryptedData && res.iv) {
            api.reportWeRun(res.encryptedData, res.iv).catch(() => {});
          }
        },
        fail: () => {},
      });
    } catch (e) {}
  },

  waitForLogin() {
    if (app.globalData.hasLogin && wx.getStorageSync(api.TOKEN_KEY)) {
      return Promise.resolve();
    }
    return app.login().then(user => {
      if (user) {
        this.setData({ userInfo: app.globalData.userInfo });
        return;
      }
      this.setData({ userInfo: { name: '未登录' }, points: '--', loading: false });
    }).catch(() => {
      this.setData({ userInfo: { name: '未登录' }, points: '--', loading: false });
    });
  },

  onPullDownRefresh() {
    this.loadData().then(() => {
      wx.stopPullDownRefresh();
    });
  },

  loadUserInfo() {
    const userInfo = app.globalData.userInfo;
    if (userInfo) {
      this.setData({ userInfo });
    } else {
      this.setData({ userInfo: { name: '长辈您好' } });
    }
  },

  // 特色服务（调用现成的 /api/service/list，替换已废弃的 /api/service/featured）
  loadFeaturedServices() {
    const that = this;
    api.request({ url: '/api/service/list', data: { page: 1, limit: 8 }, noToken: true })
      .then(data => {
        const list = (data.list || data || []).slice(0, 8);
        that.setData({ featuredServices: list });
      }).catch(() => {
        that.setData({ featuredServices: [] });
      });
  },

  // 用户主动点击"附近门店"时调用此方法（会弹位置授权）
  loadFeaturedServicesWithLocation() {
    this.loadFeaturedServices();
  },

  async loadData() {
    this.setData({ loading: true });
    this.loadFeaturedServices(); // 特色服务（无需登录）

    try {
      const [balanceData, recordsData, timeRecordsData, rulesData, servicesData] = await Promise.allSettled([
        api.getPointsBalance(),
        api.getPointsRecords(1, 10),
        api.request({ url: '/api/user/time-records' }),
        api.getPointsRules(),
        api.request({ url: '/api/service/list', data: { page: 1, limit: 2 } })
      ]);

      const balance = balanceData.status === 'fulfilled' ? balanceData.value : { balance: 0, total: 0 };
      const records = recordsData.status === 'fulfilled' ? recordsData.value : { list: [], total: 0 };
      const timeRecords = timeRecordsData.status === 'fulfilled' ? timeRecordsData.value : { list: [], total: 0 };
      let rulesRaw = rulesData.status === 'fulfilled' ? rulesData.value : [];
      rulesRaw = Array.isArray(rulesRaw) ? rulesRaw : (rulesRaw && rulesRaw.data ? rulesRaw.data : []);

      // 计算今日积分
      const today = new Date().toDateString();
      const todayRecords = (records.list || []).filter(r => {
        const recordDate = new Date(r.created_at);
        return recordDate.toDateString() === today && r.type === 'earn';
      });
      const todayPoints = todayRecords.reduce((sum, r) => sum + (r.amount || 0), 0);

      // 待审核数量
      const pendingCount = (timeRecords.list || []).filter(r => r.status === 'pending').length;

      // 最近活动
      const recentActivities = (records.list || []).slice(0, 5).map(r => ({
        id: r.id,
        name: r.remark || r.source,
        time: this.formatTime(r.created_at),
        points: r.type === 'earn' || r.type === 'admin' ? r.amount : -r.amount,
        type: r.status === 'pending' ? 'pending' : (r.type === 'earn' || r.type === 'admin' ? 'earn' : 'spend'),
        typeClass: r.status === 'pending' ? 'pending' : (r.type === 'earn' || r.type === 'admin' ? 'earn' : 'spend'),
        pointsPrefix: (r.type === 'earn' || r.type === 'admin') ? '+' : '-'
      }));

      // 积分规则
      const pointsRules = (rulesRaw || []).slice(0, 6).map(r => ({
        id: r.id,
        icon: this.getIconEmoji(r.icon),
        name: r.name || r.rule_name || '',
        desc: r.desc || r.description || '',
        points: r.points,
        unit: r.unit || ''
      }));

      // 服务推荐
      let services = servicesData.status === 'fulfilled' ? servicesData.value : [];
      services = Array.isArray(services) ? services : (services.data || services.list || []);
      const recommendedServices = services.slice(0, 2).map(s => ({
        id: s.id,
        icon: this.getServiceIcon(s.category),
        name: s.name,
        desc: s.description || s.desc || '',
        price: s.price || 0
      }));

      this.setData({
        points: balance.balance || 0,
        todayPoints,
        pendingCount,
        recentActivities,
        pointsRules,
        recommendedServices,
        loading: false
      });

    } catch (err) {
      console.error('[Home] 加载数据失败:', err);
      this.setData({ 
        loading: false, 
        points: 0, 
        todayPoints: 0, 
        pendingCount: 0, 
        recentActivities: [], 
        pointsRules: [],
        recommendedServices: []
      });
    }
  },

  getServiceIcon(category) {
    const icons = {
      'medical': '🩺',
      'elderly': '👨‍⚕️',
      'eldercare': '👨‍⚕️',
      'homecare': '🏠',
      'nursing': '💉',
      'rehab': '💪',
      'companion': '🤝',
      'default': '🏥'
    };
    return icons[category] || icons.default;
  },

  getIconEmoji(icon) {
    const iconMap = {
      'calendar': '📅', 'activity': '🎯', 'star': '⭐',
      'trophy': '🏆', 'gift': '🎁', 'money': '💰', 'clock': '⏰'
    };
    return iconMap[icon] || '📌';
  },

  formatTime(dateStr) {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hour = String(date.getHours()).padStart(2, '0');
    const min = String(date.getMinutes()).padStart(2, '0');
    return `${month}-${day} ${hour}:${min}`;
  },

  // ===== 导航方法 =====

  goTimePassbook() {
    wx.navigateTo({ url: '/pages/time-passbook/time-passbook' });
  },

  goPeaceSignin() {
    wx.navigateTo({ url: '/pages/peace-signin/peace-signin' });
  },

  // 展开/收起「更多服务」
  toggleMore() {
    this.setData({ showMore: !this.data.showMore });
  },

  goGuardian() {
    wx.navigateTo({ url: '/pages/guardian/guardian/guardian' });
  },

  goServiceDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (id) {
      wx.navigateTo({ url: `/pages/task/create/create?service_id=${id}` });
    } else {
      wx.switchTab({ url: '/pages/tasks/tasks' });
    }
  },

  goToPage(e) {
    const page = e.currentTarget.dataset.page;
    const routes = {
      tasks: '/pages/tasks/tasks',
      market: '/pages/market/market',
      stores: '/pages/stores/stores',
      orders: '/pages/my-orders/my-orders',
      profile: '/pages/profile/profile',
      'nearby-store': '/pages/nearby/nearby',
      'nearby-service': '/pages/service/recommend/recommend',
      'health-device': '/pages/healthdevice/healthdevice',
      packages: '/pages/packages/packages',
    };
    if (routes[page]) {
      const tabPages = ['tasks', 'market', 'stores', 'profile'];
      if (tabPages.includes(page)) {
        wx.switchTab({ url: routes[page] });
      } else {
        wx.navigateTo({ url: routes[page] });
      }
    }
  },

  goToSOS() {
    wx.navigateTo({ url: '/pages/emergency/sos/sos' });
  },

  // 添加紧急联系人（姓名 + 电话两步弹窗，同 SOS 页流程）
  addContact() {
    wx.showModal({
      title: '添加紧急联系人',
      editable: true,
      placeholderText: '请输入联系人姓名',
      success: (res) => {
        if (!res.confirm || !res.content) return;
        wx.showModal({
          title: '输入电话',
          editable: true,
          placeholderText: '请输入手机号',
          success: async (r2) => {
            if (!r2.confirm || !r2.content) return;
            try {
              await api.addEmergencyContact({
                name: res.content,
                phone: r2.content,
                relationship: '家属',
                priority: 0,
              });
              wx.showToast({ title: '添加成功', icon: 'success' });
            } catch (err) {
              wx.showToast({ title: (err && err.message) || '添加失败', icon: 'none' });
            }
          },
        });
      },
    });
  },

  // 分享邀请家人绑定（带长者 id 和姓名）
  onShareAppMessage() {
    const u = (app.globalData && app.globalData.userInfo) || {};
    return {
      title: '绑定家人，接收紧急求助提醒',
      path: `/pages/family-bind/family-bind?elderId=${u.id || ''}&elderName=${encodeURIComponent(u.name || '')}`,
    };
  },

  goHealthDevice() {
    const token = wx.getStorageSync('token') || '';
    const url = encodeURIComponent('https://web.yiyangiot.com/device/#/');
    wx.navigateTo({ url: `/pages/webview/webview?url=${url}&token=${encodeURIComponent(token)}` });
  },

  // 银龄守护 - 分类服务入口
  goGuardianService(e) {
    const cat = e.currentTarget.dataset.cat;
    // 跳转到银龄守护主页面，带分类参数
    wx.navigateTo({
      url: `/pages/guardian/guardian/guardian?category=${cat}`
    });
  },

  // 成为守望者入口
  goGuardianRegister() {
    const guardianToken = wx.getStorageSync('guardian_token');
    if (guardianToken) {
      // 已登录，跳转到守望者工作台
      wx.navigateTo({ url: '/pages/guardian-orders/guardian-orders' });
    } else {
      // 未登录，跳转到守望者注册/登录
      wx.navigateTo({ url: '/pages/guardian/register/register' });
    }
  },

  // ===== 签到 =====

  async doCheckIn() {
    if (this.data.hasCheckedIn) {
      wx.showToast({ title: '今日已签到', icon: 'none' });
      return;
    }
    const location = await this.getLocation();
    if (location) {
      try {
        await api.request({
          url: '/api/user/time-records',
          method: 'POST',
          data: {
            // 后端强制要 store_id，且只认 category / remark（2026-11-05 修正）
            store_id: (wx.getStorageSync('userInfo') || {}).storeId
              || (wx.getStorageSync('userInfo') || {}).store_id || 1,
            latitude: location.latitude,
            longitude: location.longitude,
            category: '每日签到',
            remark: '签到位置'
          }
        });
        wx.showToast({ title: '签到成功', icon: 'success' });
        this.setData({ hasCheckedIn: true });
        this.loadData();
      } catch (err) {
        wx.showToast({ title: err.message || '签到失败', icon: 'none' });
      }
    }
  },

  // ===== 积分申请 =====

  showApplyModal(e) {
    const rule = e.currentTarget.dataset.rule;
    this.setData({
      showApplyModal: true,
      applyRule: rule,
      applyRemark: '',
      applyImage: ''
    });
  },

  closeApplyModal() {
    this.setData({ showApplyModal: false });
  },

  stopPropagation() {},

  onRemarkInput(e) {
    this.setData({ applyRemark: e.detail.value });
  },

  chooseImage() {
    permission.chooseImageWithPermission({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        this.setData({ applyImage: res.tempFilePaths[0] });
      }
    });
  },

  async submitApply() {
    const { applyRule, applyRemark, applyImage } = this.data;
    
    if (!applyRemark.trim()) {
      wx.showToast({ title: '请填写申请说明', icon: 'none' });
      return;
    }

    wx.showLoading({ title: '提交中...' });

    try {
      let imageUrl = '';
      if (applyImage) {
        const uploadRes = await this.uploadImage(applyImage);
        imageUrl = uploadRes.url;
      }

      await api.applyPoints({
        rule_id: applyRule.id,
        remark: applyRemark,
        photo_url: imageUrl
      });

      wx.hideLoading();
      wx.showToast({ title: '申请已提交，等待审核', icon: 'success' });
      this.closeApplyModal();
      this.loadData();
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: err.message || '提交失败', icon: 'none' });
    }
  },

  uploadImage(filePath) {
    return new Promise((resolve, reject) => {
      wx.uploadFile({
        url: `${api.baseUrl}/upload`,
        filePath: filePath,
        name: 'file',
        header: {
          'Authorization': `Bearer ${wx.getStorageSync('token')}`
        },
        success: (res) => {
          try {
            const data = JSON.parse(res.data);
            if (data.code === 0) {
              resolve(data.data);
            } else {
              reject(new Error(data.message));
            }
          } catch (e) {
            reject(new Error('上传失败'));
          }
        },
        fail: reject
      });
    });
  },

  getLocation() {
    return new Promise((resolve) => {
      wx.getLocation({
        type: 'gcj02',
        success: (res) => resolve(res),
        fail: () => {
          wx.showToast({ title: '请授权获取位置', icon: 'none' });
          resolve(null);
        }
      });
    });
  },

  goStaffLogin() {
    const staffInfo = api.getStaffInfo();
    if (staffInfo) {
      wx.navigateTo({ url: '/pages/staff-home/staff-home' });
    } else {
      wx.navigateTo({ url: '/pages/staff-login/staff-login' });
    }
  }
});
