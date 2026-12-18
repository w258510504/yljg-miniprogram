// pages/home/home.js - v2.0 新设计
const api = require('../../utils/api');
const PKG = require('../../utils/package-data');
const app = getApp();
const permission = require('../../utils/permission');
const locReporter = require('../../utils/location-report');
const identity = require('../../utils/identity');
const rewardConfig = require('../../utils/reward-config');
const dailyCheckin = require('../../utils/daily-checkin');
const analytics = require('../../utils/analytics');
const cache = require('../../utils/cache');
const auth = require('../../utils/authorize');
const { EMERGENCY_NUMBERS } = require('../../utils/constants');

Page({
  data: {
    userInfo: { name: '加载中...' },
    points: 0,
    worthYuan: 0,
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
    homePackages: [],
    showMore: false,
    // 2026-11-14：家属身份专属展示（不同身份进首页看到不一样的窗口）
    isFamily: false,
    familyName: '',
    familyTip: '',
    familyParents: '',
    // 今日平安签的日期，增强「今天」的仪式感
    todayText: '',
    // 社区动态：邻居在干啥（按绑定门店隔离，2026-11-29）
    communityFeeds: [],
    // 2026-12-04 签到裂变第3步：签到卡下的「距目标还差X分」进度条
    gapTarget: '',
    gapPoints: 0,
    gapPercent: 0,
    invitePer: 60,
    inviteActivate: 20,   // 街坊首签，邀请人再得（统一口径 new_user.activate）
    inviteFirstOrder: 40, // 街坊首次成交，邀请人再得（统一口径 new_user.first_order）
    // 2026-12-04 报平安快捷签到：首页直接出结果，不再跳二级页
    peaceSignedToday: false,
    continuousDays: 0,
    quickSigning: false,
    showSignResult: false,
    srGot: 5,
    srTotal: 0,
    srDays: 0,
    srAlready: false,
    // 2026-12-04 首页直接长按求助：按住进度 + 明确反馈
    sosPressing: false,
    sosProgress: 0,
    sosRemainSec: 3,
    // 2026-12-05：未绑手机号提示（紧急求助时后台联系不上）
    noPhone: false,
    // 赚积分入口上要显示的分值（从规则表读，后台可调；这里是接口没回来时的兜底）
    p: {
      daily_checkin: 5,
      service_hour: 60,
      activity_taiji: 15,
      activity_fitness: 15,
      activity_health: 20,
      activity_antifraud: 20,
      activity_media: 30,
      activity_other: 10,
      activity_normal: 30,
      activity_medium: 50,
      activity_large: 100,
      // 邀请口径兜底统一为 注册60 / 首单40（展示走 invitePer/inviteActivate/inviteFirstOrder 动态值）
      referral_register: 60,
      referral_order: 40,
      activityMin: 10,
      activityMax: 100
    }
  },

  onLoad(query) {
    // 小程序码统一指向已发布的 home 页，scene 带 uid/ch 时转积分邀请落地页
    let raw = (query && query.scene) || '';
    try { raw = decodeURIComponent(raw); } catch (e) {}
    const params = {};
    String(raw).split('&').forEach((kv) => {
      const arr = kv.split('=');
      if (arr.length >= 2) params[arr[0]] = arr.slice(1).join('=');
    });
    const uid = String((query && query.uid) || params.u || params.uid || '').trim().toUpperCase();
    const ch = String((query && query.ch) || params.c || params.ch || 'group');
    if (uid) {
      wx.navigateTo({
        url: '/pages/viral/landing/landing?uid=' + encodeURIComponent(uid) + '&ch=' + encodeURIComponent(ch),
      });
      return;
    }
    this.setTodayText();
    this.loadUserInfo();
    this.loadHomePackages();
  },

  setTodayText() {
    const d = new Date();
    const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    this.setData({ todayText: `${d.getMonth() + 1}月${d.getDate()}日 ${week[d.getDay()]}` });
  },

  onShow() {
    if (identity && identity.noteBoardVisit) identity.noteBoardVisit('/pages/home/home');
    this.setData({ isStaff: app.globalData.isStaff });
    const userInfo = app.globalData.userInfo || {};
    const currentStore = userInfo.storeId ? (userInfo.store_name || '已选门店') : '';
    this.setData({ currentStore });
    // 家属登录后按身份展示首页：不再冒充长者、不再走长者静默登录和老人活动监测
    this.applyFamilyIdentity();
    this.waitForLogin().then(() => {
      if (!this.data.isFamily) {
        this.loadData();
        this.refreshPeaceState();
      }
      // 社区动态：只在本店用户首页显示
      this.loadCommunityFeeds();
      // 登录后门店已确定，刷新首页精选套餐（门店专属套餐按 storeId 过滤）
      this.loadHomePackages();
      // 老人端前台轻量活动监测：仅前台定位心跳 + 微信运动上报（家属身份不启用）
      this.startActivityGuard();
    });
  },

  onReady() {
    // 2026-11-11：声明不再「每次打开首页都弹」。
    // 只在刚完成注册时展示一次；关掉/确认后写 sosDisclaimerShown，全局永不自动弹。
    this.showSosDisclaimerAfterRegister();
  },

  // 首次注册完成后展示一次；普通登录、冷启动、切 tab 一律不弹
  showSosDisclaimerAfterRegister() {
    if (this.data.isFamily) return;   // 家属不是长者，不弹紧急呼叫免责声明
    if (wx.getStorageSync('sosDisclaimerShown')) return;
    if (!wx.getStorageSync('sosDisclaimerPendingRegister')) return;
    const dlg = this.selectComponent('#sosDisclaimer');
    if (dlg) dlg.open();   // open() 内部写 shown 并清 pending
  },

  onHide() {
    // 离开首页（切到其他 tab）时停止前台定位上报，避免无谓耗电
    locReporter.stop();
  },

  onUnload() {
    locReporter.stop();
  },

  // 启动前台活动监测 + 上报微信运动步数
  // 2026-12-04：老人端默认不监测定位。只有本人主动报警成功后才进入可监测状态；
  // 未报警时既不获取也不展示老人位置。微信运动上报不涉位置，照常保留。
  startActivityGuard() {
    if (this.data.isFamily) return;   // 家属登录不采集
    const monitored = cache.get('sos_monitor_enabled', { default: false });
    if (monitored === true) {
      locReporter.start('elder', { foregroundOnly: true, silent: true });
    } else {
      locReporter.stop();
    }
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
    // 家属已有自己的登录态，不再触发长者端微信静默登录（否则会被当成新长者注册）
    if (this.data.isFamily) return Promise.resolve();
    if (app.globalData.hasLogin && wx.getStorageSync(api.TOKEN_KEY)) {
      return Promise.resolve();
    }
    return app.login().then(user => {
      if (user) {
        // 2026-12-05：登录成功统一走 loadUserInfo，顺带刷新「未绑手机号」状态
        this.loadUserInfo();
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
      // 2026-12-05：手机号绑定状态（老吴要求——紧急求助时后台必须能联系上客户）
      const noPhone = !(userInfo.phone && String(userInfo.phone).trim());
      this.setData({ userInfo, noPhone: noPhone && !this.data.isFamily });
    } else if (!this.data.isFamily) {
      // 未登录访客不再默认自称「长辈」，首页文案由 wxml 按身份分支显示
      this.setData({ userInfo: { name: '' }, noPhone: false });
    }
  },

  // 2026-12-05：首页一键补绑手机号（微信授权，免填免短信）。
  // 目的：客户发起紧急求助时，门店/社区后台能直接看到并拨打其手机号。
  onBindPhoneQuick(e) {
    const code = e && e.detail && e.detail.code;
    if (!code) {
      // 用户取消授权：不阻断主流程，只提示一次
      wx.showToast({ title: '未授权，紧急求助时可能联系不上您', icon: 'none', duration: 2500 });
      return;
    }
    wx.showLoading({ title: '正在绑定', mask: true });
    api.wxBindPhone(code).then((user) => {
      wx.hideLoading();
      if (user && app.globalData) {
        app.globalData.userInfo = Object.assign({}, app.globalData.userInfo || {}, user, { hasPhone: true });
      }
      this.setData({
        noPhone: false,
        userInfo: app.globalData.userInfo || this.data.userInfo,
      });
      wx.showToast({ title: '手机号已绑定', icon: 'success' });
    }).catch((err) => {
      wx.hideLoading();
      wx.showModal({
        title: '绑定失败',
        content: (err && err.message) || '网络异常，请稍后重试',
        showCancel: false,
      });
    });
  },

  // 家属身份：读 guardian_token + guardian_info，生成首页专属称呼与引导文案
  // 2026-12-18 修复「签到报平安/小暖突然消失」：过去只要本机留有家属凭证就判家属，
  // 长者登录后家属凭证没清，首页被切成家属版。现改为以身份中心「当前身份」为准。
  applyFamilyIdentity() {
    let f = api.getFamilyIdentity();
    if (f && identity.resolve().role === 'elder') {
      // 当前身份明确是长者：残留的家属凭证不生效，首页保持长者版（签到报平安/小暖正常显示）
      f = null;
    }
    if (!f) {
      if (this.data.isFamily) {
        this.setData({ isFamily: false, familyName: '', familyTip: '', familyParents: '' });
      }
      return;
    }
    const parts = [];
    if (f.fatherName) parts.push('父亲 ' + f.fatherName);
    if (f.motherName) parts.push('母亲 ' + f.motherName);
    const tip = parts.length
      ? '为 ' + parts.join(' / ') + ' 安排服务与用品'
      : '替爸妈挑选上门服务、适老用品';
    this.setData({
      isFamily: true,
      familyName: f.name,
      familyTip: tip,
      familyParents: f.parentsLabel,
      userInfo: { name: f.name }
    });
  },

  // 家属：替父母下单 → 乐龄商城（tabBar 页必须 switchTab）
  goShopForParents() {
    wx.switchTab({ url: '/pages/market/market' });
  },

  // 家属：查看机构发来的电子合同
  goFamilyContracts() {
    wx.navigateTo({ url: '/pages/contracts/contracts' });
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

      // 计算今日积分（2026-11-18 口径统一：按 UTC+8 日期字符串前10位比较，
      // 与后端「今天」口径一致，避免本地时区/Date 解析差异导致今日积分算错）
      const nowCn = new Date(Date.now() + 8 * 60 * 60 * 1000);
      const todayStr = nowCn.toISOString().slice(0, 10);
      const todayRecords = (records.list || []).filter(r => {
        const d = r.created_at ? String(r.created_at).slice(0, 10) : '';
        return d === todayStr && r.type === 'earn' && r.status !== 'pending';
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

      const currentPoints = balance.balance || 0;

      // 赚积分入口上的分值预览：全部取自规则表，老吴在后台改完首页立刻跟着变
      const earnP = Object.assign({}, this.data.p);
      (rulesRaw || []).forEach(r => {
        const code = r.rule_code || r.type;
        const v = Number(r.points);
        if (code && v > 0 && earnP[code] !== undefined) earnP[code] = v;
      });
      // 活动区间不写死：按当前规则里各活动类型的实际分值算最小~最大，
      // 免得老吴把某项调到 200 分，首页还显示「15~100」。
      const actVals = [
        earnP.activity_other, earnP.activity_taiji, earnP.activity_fitness,
        earnP.activity_health, earnP.activity_antifraud, earnP.activity_media,
        earnP.activity_normal, earnP.activity_medium, earnP.activity_large
      ].map(Number).filter(v => v > 0);
      if (actVals.length) {
        earnP.activityMin = Math.min.apply(null, actVals);
        earnP.activityMax = Math.max.apply(null, actVals);
      }

      this.setData({
        points: currentPoints,
        worthYuan: (Math.floor(currentPoints / 10) * 100) / 100,
        todayPoints,
        pendingCount,
        recentActivities,
        pointsRules,
        recommendedServices,
        p: earnP,
        loading: false
      });
      // 进度条按统一口径算：就近目标（泡脚50 → 会员卡450），不写死数字
      rewardConfig.pickTarget(currentPoints).then((t) => {
        rewardConfig.getConfig().then((c) => {
          const per = Number(c.new_user && c.new_user.register) || 60;
          const act = Number(c.new_user && c.new_user.activate) || 20;
          const firstOrder = Number(c.new_user && c.new_user.first_order) || 40;
          this.setData({
            gapTarget: t ? t.name : '',
            gapPoints: t ? t.gap : 0,
            gapPercent: t ? Math.max(0, Math.min(100, Math.round(currentPoints / t.points * 100))) : 100,
            invitePer: per,
            inviteActivate: act,
            inviteFirstOrder: firstOrder,
          });
        });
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

  // 首页精选套餐（静态默认模板，展示价格公示入口；门店价由套餐频道页按 storeId 取）
  loadHomePackages() {
    try {
      const list = PKG.getPackages() || [];
      const pick = list.slice(0, 6).map(function (p) {
        const groups = p.serviceGroups || null;
        const total = groups
          ? groups.reduce(function (s, g) { return s + (g.items ? g.items.length : 0); }, 0)
          : 0;
        return {
          id: p.id,
          icon: p.icon,
          name: p.name,
          tagline: p.tagline,
          price: p.price,
          priceUnit: p.priceUnit,
          priceTag: p.priceTag,
          badge: p.badge,
          theme: p.theme,
          audience: p.audience,
          subsidyTag: p.subsidyTag || '',
          matrixHint: groups ? ('🌟 ' + total + ' 项服务全包') : '',
          hintStrong: groups ? true : false,
          titleStrong: p.id === 'p599'
        };
      });
      this.setData({ homePackages: pick });
    } catch (e) {
      this.setData({ homePackages: [] });
    }
  },

  goPackageDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (id) {
      wx.navigateTo({ url: '/pages/package-detail/package-detail?id=' + id });
    }
  },

  goPackages() {
    wx.navigateTo({ url: '/pages/packages/packages' });
  },

  goTimePassbook() {
    wx.navigateTo({ url: '/pages/time-passbook/time-passbook' });
  },

  // 赚积分专区：签到、义工、活动、邀请街坊的入口都在那一页
  goEarnPoints() {
    wx.navigateTo({ url: '/pages/earn-points/earn-points' });
  },

  // 积分裂变中心：专属邀请码 / 群分享 / 朋友圈海报 / 邀请进度
  goViralCenter() {
    wx.navigateTo({ url: '/pages/viral/center/center' });
  },

  // 2026-12-04 裂变第3步：签到卡常驻邀请钩子 → 邀请页（两个入口）
  goInvite() {
    wx.navigateTo({ url: '/pages/referral/neighbor' });
  },

  // 「其他服务 → 邀请街坊赚积分」入口：与签到卡邀请钩子同一落点
  goInviteNeighbor() {
    this.goInvite();
  },

  goWhisper() {
    wx.navigateTo({ url: '/pages/whisper/whisper' });
  },

  // 社区动态：按用户绑定门店拉取本店「邻居在干啥」
  async loadCommunityFeeds() {
    try {
      const r = await api.feedList();
      const list = (r && r.list) || [];
      this.setData({ communityFeeds: list.slice(0, 2) });
    } catch (e) { /* 静默：动态不影响首页 */ }
  },

  goCommunityFeed() {
    wx.navigateTo({ url: '/pages/community-feed/community-feed' });
  },

  goCharity() {
    wx.navigateTo({ url: '/pages/charity/charity' });
  },

  goPeaceSignin() {
    wx.navigateTo({ url: '/pages/peace-signin/peace-signin' });
  },

  // 2026-12-04 报平安快捷签到：点击/长按首页大按钮直接完成签到发分，不跳二级页
  async refreshPeaceState() {
    try {
      const [today, status] = await Promise.all([
        dailyCheckin.getTodayStatus(),
        api.getPeaceSigninStatus(),
      ]);
      this.setData({
        peaceSignedToday: !!(today && today.signed) || !!(status && status.signedToday),
        continuousDays: Number((status && status.continuousDays) || 0),
      });
    } catch (e) {
      // 静默：状态拉取失败不影响快捷签到主流程
    }
  },

  onPeaceTouchStart() {
    this._peaceLongPressed = false;
  },

  onPeaceTap() {
    if (this._peaceLongPressed) {
      this._peaceLongPressed = false;
      return;
    }
    this.quickPeaceSignin('tap');
  },

  onPeaceLongPress() {
    this._peaceLongPressed = true;
    this.quickPeaceSignin('longpress');
  },

  async quickPeaceSignin(from) {
    if (this.data.quickSigning) return;
    if (this.data.peaceSignedToday) {
      this.setData({
        showSignResult: true,
        srAlready: true,
        srGot: 0,
        srTotal: Number(this.data.points) || 0,
        srDays: Number(this.data.continuousDays) || 0,
      });
      return;
    }
    this.setData({ quickSigning: true });
    try {
      // 提交前复查，防止页面停留期间已在时间存折/平安签到页签过
      const today = await dailyCheckin.getTodayStatus();
      if (today && today.signed) {
        this.setData({
          peaceSignedToday: true,
          signedSource: today.source || '',
          showSignResult: true,
          srAlready: true,
          srTotal: Number(this.data.points) || 0,
          srDays: Number(this.data.continuousDays) || 0,
        });
        return;
      }
      const res = await api.peaceSignin({});
      analytics.track('invite_first_signin', { from: from || 'home_peace' });
      const got = Number((res && res.points) || 5);
      const current = Number(this.data.points) || 0;
      const total = Number((res && res.balance) || 0) || current + got;
      let days = Number(this.data.continuousDays) || 1;
      try {
        const status = await api.getPeaceSigninStatus();
        days = Number((status && status.continuousDays) || 0) || days;
      } catch (e) {}
      this.setData({
        peaceSignedToday: true,
        todayPoints: Number(this.data.todayPoints) + got,
        points: total,
        worthYuan: (Math.floor(total / 10) * 100) / 100,
        showSignResult: true,
        srAlready: false,
        srGot: got,
        srTotal: total,
        srDays: days,
      });
      try { wx.vibrateShort({ type: 'light' }); } catch (e) {}
      this.loadData();
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '签到失败，请稍后再试', icon: 'none' });
    } finally {
      this.setData({ quickSigning: false });
    }
  },

  onSRInvite() {
    this.setData({ showSignResult: false });
    wx.navigateTo({ url: '/pages/referral/neighbor' });
  },

  onSRRedeem() {
    this.setData({ showSignResult: false });
    wx.switchTab({ url: '/pages/market/market' });
  },

  onSRClose() {
    this.setData({ showSignResult: false });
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
      // 携带服务名称，避免「已选服务」空白、后台记错服务（P4）
      const list = this.data.recommendedServices || [];
      const s = list.find(it => String(it.id) === String(id)) || {};
      const name = s.name || '';
      wx.navigateTo({ url: `/pages/task/create/create?service_id=${id}&service_name=${encodeURIComponent(name)}` });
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
      laundry: '/pages/laundry/laundry',
      partner: '/pages/partner/partner',
      // 2026-11-29 欢享晚年场景卡入口
      // activities（获取积分主卡）→ 赚积分页：可参加活动 + 分值 + 获得条件 + 报名入口
      activities: '/pages/earn-points/earn-points',
      timebank: '/pages/time-passbook/time-passbook',
      nearby: '/pages/nearby/nearby',
      'earn-points': '/pages/earn-points/earn-points',
    };
    if (routes[page]) {
      // tabBar 只有 home/tasks/market/profile；stores 不是 tab 页，用 switchTab 会静默失败（点了没反应）
      const tabPages = ['tasks', 'market', 'profile'];
      if (tabPages.includes(page)) {
        wx.switchTab({ url: routes[page] });
      } else {
        wx.navigateTo({ url: routes[page] });
      }
    }
  },

  // 身份工作台：家属 / 志愿者 / 社区
  // 已登录且身份匹配 → 直达关爱端首页；否则 → 登录页对应 Tab（3=志愿者 4=社区 5=家属）
  goCareHome(e) {
    const { tab, role } = e.currentTarget.dataset;
    const info = api.getCareInfo() || {};
    if (api.checkCareLogin() && info.user_type === role) {
      wx.navigateTo({ url: '/pages/care-home/care-home' });
    } else {
      wx.navigateTo({ url: '/pages/login/login?tab=' + tab });
    }
  },

  goToSOS() {
    wx.navigateTo({ url: '/pages/emergency/sos/sos' });
  },

  // 2026-12-04 首页紧急求助大按钮：轻点给提示，持续长按3秒直接发报，不跳二级页
  onSosTouchStart() {
    if (this._sosHoldTimer) { clearInterval(this._sosHoldTimer); this._sosHoldTimer = null; }
    this._sosLongFired = false;
    this.setData({ sosPressing: false, sosProgress: 0, sosRemainSec: 3 });
  },

  onSosLongPress() {
    if (this._sosLongFired || this.data.sosPressing || this._sosFiring) return;
    this.setData({ sosPressing: true, sosProgress: 0, sosRemainSec: 3 });
    this._sosPressStart = Date.now();
    this._sosLastRemain = 3;
    this._sosHoldTimer = setInterval(() => {
      const elapsed = Date.now() - this._sosPressStart;
      const progress = Math.min(100, Math.floor(elapsed / 30));
      const remain = Math.max(1, Math.ceil((3000 - elapsed) / 1000));
      if (remain !== this._sosLastRemain) {
        this._sosLastRemain = remain;
        try { wx.vibrateShort({ type: 'light' }); } catch (e) {}
      }
      this.setData({ sosProgress: progress, sosRemainSec: remain });
      if (progress >= 100) {
        if (this._sosHoldTimer) { clearInterval(this._sosHoldTimer); this._sosHoldTimer = null; }
        this._sosLongFired = true;
        this.setData({ sosPressing: false, sosProgress: 0, sosRemainSec: 3 });
        this.sendEmergencyAlertDirect();
      }
    }, 60);
  },

  onSosTouchEnd() {
    if (this._sosHoldTimer) { clearInterval(this._sosHoldTimer); this._sosHoldTimer = null; }
    if (this._sosLongFired) return;
    if (this.data.sosPressing) {
      this.setData({ sosPressing: false, sosProgress: 0, sosRemainSec: 3 });
      wx.showToast({ title: '需持续长按满 3 秒', icon: 'none' });
    }
  },

  onSosTap() {
    if (this._sosLongFired) {
      this._sosLongFired = false;
      return;
    }
    if (this.data.sosPressing) return;
    wx.showToast({ title: '长按 3 秒直接发起紧急求助', icon: 'none' });
  },

  async sendEmergencyAlertDirect() {
    if (this._sosFiring) return;
    this._sosFiring = true;
    wx.showLoading({ title: '正在发送求助', mask: true });
    try {
      const loc = await this.getEmergencyLocation();
      const res = await api.sendEmergencyAlert({
        type: 'manual',
        lat: loc ? loc.lat : null,
        lng: loc ? loc.lng : null,
        address: '',
      });
      wx.hideLoading();
      wx.showToast({
        title: (res && res.message) || '求助已发出，正在通知相关人员',
        icon: 'success',
        duration: 2500,
      });
      const alertId = res && res.alert_id;
      // 2026-12-04：只有主动报警成功后，老人端才进入可监测状态。
      // 24h TTL 到期自动失效，下次冷启动不会再默默定位。
      cache.set('sos_monitor_enabled', true, { ttl: 24 * 3600 * 1000, version: 1 });
      locReporter.start('elder', { foregroundOnly: true, silent: true });
      if (alertId) {
        setTimeout(() => {
          wx.navigateTo({ url: `/pages/emergency/status/status?alertId=${alertId}` });
        }, 800);
      }
    } catch (err) {
      wx.hideLoading();
      const reason = (err && err.message) || '网络异常';
      wx.showModal({
        title: '求助没发出去',
        content: '原因：' + reason + '\n点「重试发送」再试一次；情况紧急请拨打120。',
        confirmText: '重试发送',
        cancelText: '拨打120',
        success: (r) => {
          if (r.confirm) this.sendEmergencyAlertDirect();
          else wx.makePhoneCall({ phoneNumber: EMERGENCY_NUMBERS.ambulance });
        },
      });
    } finally {
      this._sosFiring = false;
      this.setData({ sosPressing: false, sosProgress: 0, sosRemainSec: 3 });
    }
  },

  getEmergencyLocation() {
    return new Promise((resolve) => {
      // 报警场景先用缓存定位（7天有效），不重复要位置
      const cached = cache.get('userLocation', { default: null });
      if (cached && cached.latitude != null) {
        resolve({ lat: cached.latitude, lng: cached.longitude });
        return;
      }
      let done = false;
      const finish = (val) => {
        if (!done) {
          done = true;
          if (val && val.lat != null) {
            cache.set('userLocation', { latitude: val.lat, longitude: val.lng }, { ttl: 7 * 24 * 3600 * 1000, version: 1 });
          }
          resolve(val);
        }
      };
      // 用户已主动长按求助，此时申请定位语境明确，允许弹一次授权
      auth.ensureLocation({ interactive: true }).then((ok) => {
        if (!ok) return finish(null);
        wx.getLocation({
          type: 'gcj02',
          success: (res) => finish({ lat: res.latitude, lng: res.longitude }),
          fail: () => finish(null),
        });
      }).catch(() => finish(null));
      setTimeout(() => finish(null), 3000);
    });
  },

  // 帮助中心
  goHelp() {
    wx.navigateTo({ url: '/pages/help-center/help-center' });
  },

  // 联系我们
  goContactUs() {
    wx.navigateTo({ url: '/pages/contact-us/contact-us' });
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
      title: '父母签到我收到，遇事一键能求助',
      path: `/pages/family-bind/family-bind?elderId=${u.id || ''}&elderName=${encodeURIComponent(u.name || '')}`,
    };
  },

  goHealthDevice() {
    // 不把 token 拼在 URL 里（P13）
    const url = encodeURIComponent('https://web.yiyangiot.com/device/#/');
    wx.navigateTo({ url: `/pages/webview/webview?url=${url}` });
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
  // 注意（2026-11-18）：本函数走 /api/user/time-records，只写存时间记录、不发积分，
  // 且首页 WXML 未绑定，属历史遗留。真正的一键报平安+发分入口是 goPeaceSignin()。
  // 保留仅为兼容可能的外部调用，不要在页面里重新绑定它。

  async doCheckIn() {
    if (this.data.hasCheckedIn) {
      wx.showToast({ title: '今日已签到', icon: 'none' });
      return;
    }
    const location = await this.getLocation();
    if (location) {
      // 无门店时先引导选择门店，避免签到落到无关门店（2026-11-14 修正）
      const userInfo = wx.getStorageSync('userInfo') || {};
      const storeId = userInfo.storeId || userInfo.store_id;
      if (!storeId) {
        wx.showModal({
          title: '请先选择门店',
          content: '签到需要绑定您所在的门店，请先选择门店后再签到。',
          confirmText: '去选择',
          cancelText: '暂不',
          success: (res) => {
            if (res.confirm) wx.navigateTo({ url: '/pages/select-store/select-store' });
          }
        });
        return;
      }
      try {
        await api.request({
          url: '/api/user/time-records',
          method: 'POST',
          data: {
            // 后端强制要 store_id，且只认 category / remark（2026-11-05 修正）
            store_id: storeId,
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
    if (!applyImage) {
      wx.showToast({ title: '请上传凭证照片', icon: 'none' });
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
