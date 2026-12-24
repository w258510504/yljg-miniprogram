// pages/earn-points/earn-points.js
// 赚积分专区（2026-11-18）
//
// 为什么有这个页面：老吴指出首页积分卡里「赚分容易」只写了一行字，
// 老人看完知道能赚分，却不知道该去哪赚 —— 等于把用户挡在门外。
// 这里把每一种赚分方式摊开，每一条都能当场动手（签到 / 记录服务时长 / 报名活动 / 邀请街坊）。
//
// 分值口径：唯一来源是后端 points_rules 表（门店后台「积分规则」页可改），
// 本页只在自己拿不到规则时用 FALLBACK 兜底，不在前端写死业务规则。
const api = require('../../utils/api');

// 接口异常时的兜底显示值，需与后端 time-bank.js 的默认常量一致
const FALLBACK = {
  daily_checkin: 5,
  service_hour: 60,
  activity_large: 100,
  activity_medium: 50,
  activity_normal: 30,
  activity_health: 20,
  activity_antifraud: 20,
  activity_media: 30,
  activity_taiji: 15,
  activity_fitness: 15,
  activity_other: 10,
  // 邀请口径兜底（与 reward-config 一致）：注册60 / 首单40；展示优先用 inviteRegister/inviteQualify 动态值
  referral_register: 60,
  referral_order: 40,
};

// 活动类型 → 中文标签
const TYPE_LABEL = {
  large: '大型活动',
  medium: '中型活动',
  normal: '普通活动',
  small: '小型活动',
  health: '健康讲座',
  antifraud: '防诈骗宣传',
  media: '老年自媒体',
  taiji: '太极拳·八段锦',
  fitness: '健身操',
  other: '志愿活动',
};

Page({
  data: {
    points: '--',
    worthYuan: '0',
    todayPoints: 0,
    consecutiveDays: 0,
    checked: false,
    checking: false,

    p: FALLBACK,

    isOrganizer: false,
    organizerLabel: '',
    organizerCount: 0,

    activities: [],
    activitiesLoaded: false,

    // 2026-12-04 用户侧不再展示数字邀请码：只给分享链接和二维码海报
    inviteCode: '',
    inviteSharePath: '',
    inviteStoreName: '',
    inviteNeedStore: false,
    inviteCount: 0,
    inviteRegister: 60,
    inviteQualify: 20,
    inviteLogged: false,
    copyingInvite: false,

    // 志愿服务（义工）记录弹窗
    showService: false,
    serviceHours: '',
    serviceRemark: '',
    serviceImage: '',
    submitting: false,

    // 统一签到结果弹窗（2026-12-04 裂变第2步，替换原来的 toast 死胡同）
    showSignResult: false,
    srGot: 5,
    srTotal: 0,
    srDays: 0,
    srAlready: false,

    // 2026-12-22：AI 助手「积分怎么用」handoff 进来（query: view=use）
    // 页面顶部直接给使用/兑换口径，数据来自 /api/points/reward-config（唯一事实源）
    useView: false,
    usageLoaded: false,
    pointsPerYuan: 10,
    redeem: { footbath: 50, moxa: 50, member_month: 450 },
    usage: [],
  },

  onLoad(options) {
    const useView = !!(options && options.view === 'use');
    if (useView) this.setData({ useView: true });
    this.loadAll();
  },

  onShow() {
    // 首次进入 onLoad 已经拉过一轮，这里只处理从别的页面返回时要刷新
    if (this._loaded) this.loadAll();
    this._loaded = true;
  },

  loadAll() {
    return Promise.allSettled([
      this.loadBalance(),
      this.loadRules(),
      this.loadActivities(),
      this.loadBadge(),
      this.loadInvite(),
      this.loadUsage(),
    ]);
  },

  // 积分怎么用 / 能兑换什么（口径唯一来源：/api/points/reward-config）
  loadUsage() {
    return api.request({ url: '/api/points/reward-config', noToken: true }).then((cfg) => {
      const perYuan = Number(cfg && cfg.point_per_yuan) || 10;
      const redeem = (cfg && cfg.redeem) || { footbath: 50, moxa: 50, member_month: 450 };
      const usage = [];
      if (Number(redeem.footbath) > 0) usage.push({ key: 'footbath', name: '泡脚（足浴）', points: Number(redeem.footbath), unit: '次' });
      if (Number(redeem.moxa) > 0) usage.push({ key: 'moxa', name: '艾灸', points: Number(redeem.moxa), unit: '次' });
      if (Number(redeem.member_month) > 0) usage.push({ key: 'member_month', name: '会员月卡', points: Number(redeem.member_month), unit: '月' });
      this.setData({ pointsPerYuan: perYuan, redeem, usage, usageLoaded: true });
    }).catch(() => {
      this.setData({ usageLoaded: true });
    });
  },

  // 我的积分 + 签到状态
  loadBalance() {
    return Promise.all([
      api.getPointsBalance().catch(() => null),
      api.getTimeBankInfo().catch(() => null),
    ]).then(([bal, info]) => {
      const b = Number((bal && bal.balance) || 0);
      const patch = {
        points: b,
        worthYuan: this.toYuan(b),
      };
      if (info) {
        patch.todayPoints = Number(info.today_points || 0);
        patch.consecutiveDays = Number(info.consecutive_days || 0);
        patch.checked = !!info.checked;
      }
      // 积分数字入场滚动：只做一次，避免每次 onShow 都抖
      patch.numRising = !this._numRisen && b > 0;
      if (patch.numRising) this._numRisen = true;
      this.setData(patch);
      if (patch.numRising) {
        setTimeout(() => this.setData({ numRising: false }), 700);
      }
    }).catch(() => {});
  },

  // 2026-12-04 新用户邀请线：分享链接/二维码海报，用户侧不再填码
  loadInvite() {
    if (!api.checkLogin()) {
      this.setData({ inviteLogged: false });
      return Promise.resolve();
    }
    return api.viralCenter().then((d) => {
      const inv = (d && d.invite) || {};
      const rules = (d && d.rules) || {};
      const code = inv.inviteCode || '';
      if (code) { try { wx.setStorageSync('viralMyInviteCode', code); } catch (e) {} }
      const path = inv.sharePath || (code ? ('/pages/viral/landing/landing?uid=' + encodeURIComponent(code) + '&ch=group') : '');
      this.setData({
        inviteLogged: true,
        inviteCode: code,
        inviteSharePath: path,
        inviteCount: Number(inv.totalInvited) || 0,
        inviteRegister: Number(rules.inviteRegisterPoints) || 60,
        inviteQualify: Number(rules.inviteQualifyPoints) || 20,
        inviteStoreName: '',
        inviteNeedStore: false,
      });
    }).catch(() => {
      this.setData({ inviteLogged: true });
    });
  },

  // 复制转发文案：只说点卡片/扫码，不给数字码、不让填码
  copyInvite() {
    if (!this.data.inviteSharePath) {
      wx.showToast({ title: '分享链接还没生成，稍后再试', icon: 'none' });
      return;
    }
    const reg = Number(this.data.inviteRegister) || 60;
    const txt = '父母签到我收到，遇事一键能求助。\n'
      + '我在「银龄守望者」每天签到报平安。你点我发的小程序卡片进来注册绑手机号，咱俩各得' + reg + '分。\n'
      + '不用手输码，链接进来自动绑定，只算这一层。';
    wx.setClipboardData({
      data: txt,
      success: () => wx.showToast({ title: '转发文案已复制，发给街坊吧', icon: 'none' }),
    });
  },

  // 去「我的店铺」选门店
  goStores() {
    wx.navigateTo({ url: '/pages/stores/stores' });
  },

  // 分享给微信好友：链接里带专属凭证，好友点进来自动绑定，不用填码
  onShareAppMessage() {
    let path = this.data.inviteSharePath || '';
    if (!path) {
      let code = this.data.inviteCode || '';
      if (!code) { try { code = wx.getStorageSync('viralMyInviteCode') || ''; } catch (e) {} }
      if (code) path = '/pages/viral/landing/landing?uid=' + encodeURIComponent(code) + '&ch=group';
    }
    const pts = Number(this.data.inviteRegister) || 60;
    return {
      title: '父母签到我收到，遇事一键能求助 · 点链接注册咱俩各得' + pts + '分',
      path: path || '/pages/viral/landing/landing',
      imageUrl: '/images/icons/xiaonuan_round.png',
    };
  },

  // 10 积分 = 1 元，整数就不显示小数点
  toYuan(points) {
    const yuan = Number(points || 0) / 10;
    return Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(1);
  },

  // 分值全部从规则表读，后台改完这里立刻跟着变
  loadRules() {
    return api.getTimeBankRules().then((res) => {
      const list = Array.isArray(res) ? res : ((res && res.list) || []);
      const p = Object.assign({}, FALLBACK);
      list.forEach((r) => {
        const code = r.type || r.rule_code;
        const v = Number(r.points);
        if (code && v > 0) p[code] = v;
      });
      this.setData({ p });
    }).catch(() => {});
  },

  loadActivities() {
    return api.getTimeBankActivities(1, 10).then((res) => {
      const list = Array.isArray(res) ? res : ((res && res.list) || []);
      const mapped = list.map((it) => Object.assign({}, it, {
        typeLabel: TYPE_LABEL[it.activity_type] || '志愿活动',
        timeText: this.fmtTime(it.start_time),
        full: Number(it.enrolled || 0) >= Number(it.capacity || 0),
        // 后端存的是 /uploads/... 相对路径，补上域名才能在小程序的 image 里显示
        coverUrl: it.cover_image
          ? (/^https?:\/\//i.test(it.cover_image) ? it.cover_image : (api.baseUrl || 'https://api.ysjbj.cn') + it.cover_image)
          : '',
      }));
      this.setData({ activities: mapped, activitiesLoaded: true });
    }).catch(() => {
      this.setData({ activitiesLoaded: true });
    });
  },

  loadBadge() {
    return api.organizerBadge().then((d) => {
      this.setData({
        isOrganizer: !!(d && d.isOrganizer),
        organizerLabel: (d && d.label) || '',
        organizerCount: Number((d && d.eventCount) || 0),
      });
    }).catch(() => {});
  },

  // 后端给的是 ISO 时间，转成「7月8日 19:40」；解析不出来就原样截断
  fmtTime(s) {
    if (!s) return '';
    const raw = String(s);
    const d = new Date(raw.indexOf('T') > 0 ? raw : raw.replace(/-/g, '/'));
    if (isNaN(d.getTime())) return raw.slice(0, 16);
    const pad = (n) => (n < 10 ? '0' + n : String(n));
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  },

  // ===== 签到 =====
  onCheckin() {
    // 已签过不再静默变灰：弹「已签态」引导（邀 1 位街坊 = 60 分），不留死胡同
    if (this.data.checked) {
      this.setData({ showSignResult: true, srAlready: true, srTotal: Number(this.data.points) || 0, srDays: Number(this.data.consecutiveDays) || 0 });
      return;
    }
    if (this.data.checking) return;
    this.setData({ checking: true });
    api.timeBankCheckin().then((res) => {
      const got = Number((res && res.points_awarded) || this.data.p.daily_checkin || 5);
      this.setData({
        checking: false,
        checked: true,
        showSignResult: true,
        srAlready: false,
        srGot: got,
        srTotal: Number((res && res.total) || 0) || (Number(this.data.points) || 0) + got,
        srDays: Number((res && res.consecutive_days) || 0) || (Number(this.data.consecutiveDays) || 0) + 1,
      });
      this.loadBalance();
    }).catch((err) => {
      const msg = (err && err.message) || '';
      // 已经签过也把状态改成已签，避免老人反复点
      const already = msg.indexOf('签') >= 0;
      this.setData({ checking: false, checked: already });
      if (already) {
        this.setData({ showSignResult: true, srAlready: true, srTotal: Number(this.data.points) || 0, srDays: Number(this.data.consecutiveDays) || 0 });
        return;
      }
      wx.showToast({ title: msg || '签到没成功，稍后再试', icon: 'none' });
    });
  },

  // ===== 统一签到结果弹窗（2026-12-04）=====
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

  // ===== 志愿服务（义工）=====
  openService() {
    this.setData({ showService: true, serviceHours: '', serviceRemark: '', serviceImage: '' });
  },

  closeService() {
    if (this.data.submitting) return;
    this.setData({ showService: false });
  },

  noop() {},

  onHoursInput(e) {
    this.setData({ serviceHours: e.detail.value });
  },

  onRemarkInput(e) {
    this.setData({ serviceRemark: e.detail.value });
  },

  onChooseImage() {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const tempFilePath = res.tempFilePaths && res.tempFilePaths[0];
        if (!tempFilePath) return;
        wx.showLoading({ title: '上传中...' });
        api.uploadFile({ url: '/api/upload/image', filePath: tempFilePath, name: 'file', forceImage: true })
          .then((url) => {
            wx.hideLoading();
            this.setData({ serviceImage: url || tempFilePath });
          })
          .catch(() => {
            // 2026-11-28 修复：上传失败不再静默降级用本地临时路径（后端会存无效图），改为明确提示让用户重试
            wx.hideLoading();
            this.setData({ serviceImage: '' });
            wx.showToast({ title: '照片上传失败，请重试', icon: 'none' });
          });
      },
      fail: () => {},
    });
  },

  onRemoveImage() {
    this.setData({ serviceImage: '' });
  },

  submitService() {
    if (this.data.submitting) return;
    const hours = Number(this.data.serviceHours);
    if (!hours || hours <= 0) {
      wx.showToast({ title: '请填写服务了几个小时', icon: 'none' });
      return;
    }
    if (hours > 24) {
      wx.showToast({ title: '单次最多记 24 小时', icon: 'none' });
      return;
    }
    if (!this.data.serviceImage) {
      wx.showToast({ title: '请上传一张服务照片作凭证', icon: 'none' });
      return;
    }
    const remark = this.data.serviceRemark.trim() || ('志愿服务 ' + hours + ' 小时');
    this.setData({ submitting: true });
    api.applyTimeBankVolunteer({
      activity_title: '志愿服务（义工）',
      service_hours: hours,
      remark: remark,
      image: this.data.serviceImage,
    }).then(() => {
      this.setData({ submitting: false, showService: false });
      wx.showToast({ title: '已提交，等门店审核', icon: 'none', duration: 2200 });
    }).catch((err) => {
      this.setData({ submitting: false });
      wx.showToast({ title: (err && err.message) || '提交失败，稍后再试', icon: 'none' });
    });
  },

  // ===== 活动报名 =====
  onSignup(e) {
    const id = e.currentTarget.dataset.id;
    if (!id || this.data.submitting) return;
    if (e.currentTarget.dataset.full) {
      wx.showToast({ title: '这个活动人数已满', icon: 'none' });
      return;
    }
    wx.showModal({
      title: '确认报名',
      content: '报名后请按时到场，参加完由门店审核发放积分',
      confirmText: '报名',
      success: (r) => {
        if (!r.confirm) return;
        this.setData({ submitting: true });
        api.signupTimeBankActivity(id).then((res) => {
          this.setData({ submitting: false });
          wx.showToast({ title: (res && res.message) || '报名成功', icon: 'none', duration: 2200 });
          this.loadActivities();
        }).catch((err) => {
          this.setData({ submitting: false });
          wx.showToast({ title: (err && err.message) || '报名失败', icon: 'none' });
        });
      },
    });
  },

  // ===== 跳转 =====
  goInvite() {
    wx.navigateTo({ url: '/pages/referral/neighbor' });
  },

  // 生成推广二维码海报（海报页里复用现有 Canvas 生成）
  goPoster() {
    wx.navigateTo({ url: '/pages/viral/center/center' });
  },

  goPassbook() {
    wx.navigateTo({ url: '/pages/time-passbook/time-passbook' });
  },

  goCharity() {
    wx.navigateTo({ url: '/pages/charity/charity' });
  },

  // 2026-12-22：积分怎么用视图的「去积分商城」——商城是 tabBar 页，必须 switchTab
  goMarket() {
    wx.switchTab({ url: '/pages/market/market' });
  },
});
