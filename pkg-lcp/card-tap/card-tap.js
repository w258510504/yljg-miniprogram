// 碰碰卡统一落地页（2026-12-19 合一版）
// 一张卡通用：按「当前登录身份 + 卡片绑定了谁」分流
// - 员工已登录 + 卡绑了参保老人 → 护理员模式：识别老人 + 本人待办任务 → 确认开始服务 / 服务中记录 / 签退
// - 其余情况 → 报平安模式：全家人碰卡为老人报平安 +5 积分（记入老人账户，每日一次）
// - 卡同时绑了平安老人和参保老人且当前是员工时，底部可切换「报平安 / 护理员打卡」
const api = require('../../utils/api');

Page({
  data: {
    loading: true,
    errMsg: '',
    card: null,
    cardType: 'universal',
    elderName: '',
    community: '',
    canPeace: false,
    canService: false,
    roleMode: '', // 'peace' 报平安 / 'service' 护理员打卡
    isStaff: false,
    signedToday: false,
    signedAtText: '',
    signing: false,
    staffLoading: false,
    staffErr: '',
    applicant: null,
    caregiverName: '',
    tasks: [],
    todayCount: 0,
  },

  onLoad(options) {
    let raw = (options && (options.card || options.token || options.scene)) || '';
    let token = '';
    try { token = decodeURIComponent(raw); } catch (e) { token = raw; }
    this._token = token;
    // 2026-12-19 NFC 写卡时选的「写入信息」：m=peace 仅报平安 / m=service 仅护理员打卡 / 缺省自动分流
    const m = (options && (options.m || options.mode)) || '';
    this._prefMode = (m === 'peace' || m === 'service') ? m : '';
    if (!token) {
      this.setData({ loading: false, errMsg: '缺少卡片信息，请重新碰卡或扫码' });
      return;
    }
    this.refresh();
  },

  onShow() {
    // 从登录/打卡页返回后刷新状态，保留用户已切换的角色模式
    if (this._token && !this.data.loading) this.refresh(true, true);
  },

  refresh(silent, keepMode) {
    if (!silent) this.setData({ loading: true, errMsg: '' });
    return api.peaceCardTap(this._token).then((card) => {
      card = card || {};
      if (!card.cardNo) throw { message: '卡片无效或已停用' };
      const signedAtText = card.signedAt ? this.fmtClock(card.signedAt) : '';
      const isStaff = !!wx.getStorageSync('staffToken');
      const canPeace = !!card.canPeace;
      const canService = !!card.canService;
      // 默认模式：写卡时指定了 m=peace/m=service 且该能力可用 → 优先；否则员工+可打卡 → 打卡；否则可报平安 → 报平安；只能打卡 → 打卡
      const pref = this._prefMode;
      const def = (pref === 'peace' && canPeace) ? 'peace'
        : (pref === 'service' && canService) ? 'service'
          : ((isStaff && canService) ? 'service' : (canPeace ? 'peace' : (canService ? 'service' : 'peace')));
      let mode = (keepMode && this.data.roleMode) ? this.data.roleMode : def;
      // 保持的模式若已不可用则回退
      if (mode === 'service' && !canService) mode = 'peace';
      if (mode === 'peace' && !canPeace && canService) mode = 'service';
      this.setData({
        loading: false,
        card: card,
        cardType: card.cardType || 'universal',
        elderName: card.userName || '',
        community: card.community || '',
        canPeace: canPeace,
        canService: canService,
        roleMode: mode,
        isStaff: isStaff,
        signedToday: !!card.signedToday,
        signedAtText: signedAtText,
      });
      if (mode === 'service' && isStaff && canService) {
        this.loadStaffTasks();
      } else {
        this.setData({ applicant: null, tasks: [], staffErr: '', caregiverName: '', todayCount: 0, staffLoading: false });
      }
      return card;
    }).catch((err) => {
      this.setData({ loading: false, errMsg: (err && err.message) || '卡片校验失败，请稍后重试' });
    });
  },

  fmtClock(s) {
    if (!s) return '';
    const raw = String(s);
    let d = /T/.test(raw) ? new Date(raw) : null;
    if (!d || isNaN(d.getTime())) d = new Date(raw.replace(/-/g, '/'));
    if (isNaN(d.getTime())) return '';
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return p(d.getHours()) + ':' + p(d.getMinutes());
  },

  // 切换角色：报平安 ↔ 护理员打卡（一张卡两种能力都绑定时可用）
  switchRole(e) {
    const mode = e.currentTarget.dataset.mode;
    if (!mode || mode === this.data.roleMode) return;
    if (mode === 'service' && !this.data.isStaff) {
      // 未登录员工：直接去员工登录，登录返回后 onShow 自动进护理员模式
      this.goStaffLogin();
      return;
    }
    this.setData({ roleMode: mode });
    if (mode === 'service') this.loadStaffTasks();
  },

  // ---- 护理员模式：识别该老人 + 本人待办任务 ----
  loadStaffTasks() {
    this.setData({ staffLoading: true, staffErr: '' });
    return api.lcpCardTap(this._token).then((d) => {
      d = d || {};
      this.setData({
        staffLoading: false,
        applicant: d.applicant || null,
        caregiverName: (d.caregiver && d.caregiver.name) || '',
        tasks: d.tasks || [],
        todayCount: Number(d.todayCount) || 0,
      });
    }).catch((err) => {
      this.setData({ staffLoading: false, staffErr: (err && err.message) || '读取任务失败，请重试' });
    });
  },

  // 去员工端对应任务：自动切页签并弹出确认签到 / 签退
  goStaffTask(e) {
    const id = e.currentTarget.dataset.id;
    const action = e.currentTarget.dataset.action || '';
    if (!id) return;
    wx.navigateTo({ url: '/pkg-lcp/lcp-staff/lcp-staff?taskId=' + id + '&action=' + action });
  },

  // ---- 报平安模式：全家人碰卡为老人报平安（积分记入老人账户） ----
  onPeaceSignin() {
    if (this.data.signing) return;
    if (this.data.signedToday) {
      wx.showModal({
        title: '今天已报平安',
        content: (this.data.elderName || '老人') + ' 今天已经报过平安啦，明天再来。',
        showCancel: false,
      });
      return;
    }
    const hasLogin = !!(wx.getStorageSync('token') || wx.getStorageSync('guardian_token') || wx.getStorageSync('careToken') || wx.getStorageSync('staffToken'));
    if (!hasLogin) {
      wx.showModal({
        title: '请先登录',
        content: '全家人登录后都能为老人报平安，签到和积分都记入老人账户。',
        confirmText: '去登录',
        success: (r) => { if (r.confirm) wx.navigateTo({ url: '/pages/login/login' }); },
      });
      return;
    }
    this.setData({ signing: true });
    api.peaceSignin({ card_token: this._token }).then((res) => {
      res = res || {};
      this.setData({
        signing: false,
        signedToday: true,
        signedAtText: this.fmtClock(res.signinAt || new Date()),
        elderName: res.elderName || this.data.elderName || '',
      });
      const who = res.elderName || this.data.elderName || '老人';
      const pts = Number(res.points || 0);
      wx.showModal({
        title: '报平安成功',
        content: pts > 0 ? ('已为 ' + who + ' 报平安，+' + pts + ' 积分（记入老人账户）') : (who + ' 今天已经报过平安了'),
        showCancel: false,
      });
    }).catch((err) => {
      this.setData({ signing: false });
      wx.showToast({ title: (err && err.message) || '报平安失败，请重试', icon: 'none' });
    });
  },

  goStaffLogin() {
    wx.navigateTo({ url: '/pages/staff-login/staff-login' });
  },

  onCopyCardNo() {
    if (this.data.card && this.data.card.cardNo) {
      wx.setClipboardData({ data: this.data.card.cardNo });
    }
  },
});
