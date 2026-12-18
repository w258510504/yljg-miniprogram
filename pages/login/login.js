// pages/login/login.js
const api = require('../../utils/api');
const identity = require('../../utils/identity');
const auth = require('../../utils/authorize');
const app = getApp();

Page({
  data: {
    tabIndex: 0,   // 0=微信快捷登录 1=账号密码登录 2=注册
    mode: 'login', // 长者 Tab 内的子模式：login | register | bind
    loading: false,
    wxLoading: false,
    errorMsg: '',
    locationStatus: '',
    // 协议勾选状态：默认不勾选，必须用户主动勾选才能登录/注册（2026-10-12 审核整改）
    agreeChecked: false,

    phoneLoginMode: false,
    wxOpenid: '',
    wxUnionid: '',
    showWxName: false,
    loginForm: { phone: '', password: '', name: '', store_id: '' },
    wxStoreName: '',

    pwdForm: { phone: '', password: '' },
    elderForm: { phone: '', password: '' },
    showBindWx: false,
    // 2026-11-29：长者一键登录必须绑定门店，否则签到/分享积分进总部桶、门店看不到
    elderStoreId: '',
    elderStoreName: '',
    showBindStoreModal: false,   // 老用户 store_id 为 NULL 时强制引导绑定

    regForm: { name: '', phone: '', password: '', confirmPassword: '', store_id: '' },
    regStoreName: '',

    // 关爱端（志愿者/社区/家属）登录注册
    careMode: 'login', // login | register
    careForm: { name: '', phone: '', password: '', store_id: '' },
    careStoreName: '',
    careTitle: '志愿者',
    careIcon: '🤝',
    careDesc: '',
    careType: 'volunteer', // volunteer | community | child
    // 2026-11-11：emoji 换高档 SVG 图标（渐变圆角方块，与家属门户一套）
    careIconImg: '/images/icons/ic_volunteer.png',

    storeList: [],
    storeLoading: false,
    // 2026-11-29：附近门店自动推荐（按定位距离排序，最近门店默认选中但仍可改）
    locationReady: false,      // 是否拿到了定位且有可排序门店
    nearestStoreId: '',
    nearestStoreName: '',
    nearbyAutoPicked: false,   // 是否自动帮用户选了最近门店（用于提示文案）
  },

  onLoad(query) {
    const { from, tab } = query || {};
    // 默认显示长者登录 Tab（内部索引 0=长者, 1=员工, 2=守望者, 3=志愿者, 4=社区, 5=家属；
    // 2026-11-15 显示顺序改为 长者→家属→守望者→志愿者→社区→员工，索引语义不变）
    const t = parseInt(tab);
    if (t >= 0 && t <= 5) {
      this.setData({ tabIndex: t, errorMsg: '' });
      if (t >= 3) this.applyCareTab(t);
    }
    // 2026-11-15：记住登录入口。from=contracts/invite 说明用户在办合同相关的事，
    // 登录成功后应回到原页面，而不是被固定丢到某个板块。
    this._loginFrom = from || '';
    this.loadStores();
  },

  // 关爱端角色配置
  applyCareTab(tabIndex) {
    const CFG = {
      3: { title: '志愿者', icon: '🤝', img: '/images/icons/ic_volunteer.png', type: 'volunteer', desc: '参与志愿服务，就近响应老人求助，服务赚积分' },
      4: { title: '社区工作者', icon: '🏘️', img: '/images/icons/ic_community.png', type: 'community', desc: '服务本片区老人，接收片区求助与关怀任务' },
      5: { title: '家属', icon: '👨‍👩‍👧', img: '/images/icons/ic_family.png', type: 'child', desc: '绑定父母，无论多远都能收到老人紧急求助提醒' },
    };
    const c = CFG[tabIndex] || CFG[3];
    this.setData({
      careTitle: c.title,
      careIcon: c.icon,
      careIconImg: c.img,
      careType: c.type,
      careDesc: c.desc,
      careMode: 'login',
      careForm: { name: '', phone: '', password: '', store_id: '' },
      careStoreName: '',
    });
  },

  loadStores() {
    this.setData({ storeLoading: true });
    api.request({ url: '/api/auth/stores', method: 'GET' }).then(data => {
      // 2026-11-29：自动推荐附近门店。后端已返回 latitude/longitude（31家仅9家有坐标），
      // 有坐标的按距离升序排前面并标注距离，无坐标的保持原顺序排后面。定位失败不影响手动选择。
      const raw = data || [];
      this._rawStores = raw;
      const cached = app.globalData.location || wx.getStorageSync('userLocation') || null;
      if (cached && cached.latitude != null && cached.longitude != null) {
        this._applyNearbySort(cached);
      } else {
        this.setData({ storeList: this._decorateStores(raw, null), storeLoading: false });
        // 静默定位：只授权过才拉，不主动弹权限打扰长者
        auth.getLocation({ interactive: false }).then((loc) => {
          this._applyNearbySort(loc);
        }).catch(() => {});
      }
    }).catch(() => {
      this.setData({ storeLoading: false });
    });
  },

  // Haversine 球面距离（公里）
  _distanceKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const rad = d => d * Math.PI / 180;
    const dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  },

  // 给门店补 distanceText / distanceKm 字段（用于 picker 展示"距您约 Xkm"）
  _decorateStores(raw, loc) {
    return (raw || []).map(s => {
      const o = Object.assign({}, s);
      o.distanceKm = null;
      o.distanceText = '';
      o.hasGeo = false;
      if (loc && s.latitude != null && s.longitude != null && s.latitude !== '' && s.longitude !== '') {
        const km = this._distanceKm(loc.latitude, loc.longitude, Number(s.latitude), Number(s.longitude));
        if (isFinite(km)) {
          o.distanceKm = km;
          o.hasGeo = true;
          o.distanceText = km < 1 ? '距您 <1km' : '距您约 ' + (km < 10 ? km.toFixed(1) : Math.round(km)) + 'km';
        }
      }
      o.pickerName = o.distanceText ? (o.name + '（' + o.distanceText + '）') : o.name;
      return o;
    });
  },

  // 按距离排序：有坐标的升序在前，无坐标的按原序在后
  _applyNearbySort(loc) {
    const decorated = this._decorateStores(this._rawStores || [], loc);
    const withGeo = decorated.filter(s => s.hasGeo).sort((a, b) => a.distanceKm - b.distanceKm);
    const noGeo = decorated.filter(s => !s.hasGeo);
    const sorted = withGeo.concat(noGeo);
    this.setData({
      storeList: sorted,
      storeLoading: false,
      locationReady: withGeo.length > 0,
      nearestStoreId: withGeo.length ? withGeo[0].id : '',
      nearestStoreName: withGeo.length ? withGeo[0].name : '',
    });
    // 自动推荐：仅当用户还没手动选门店时，把最近的门店设为默认（长者仍可改）
    if (withGeo.length && !this.data.elderStoreId && !this.data.careForm.store_id) {
      this.setData({
        elderStoreId: withGeo[0].id,
        elderStoreName: withGeo[0].name,
        wxStoreName: withGeo[0].name,
        'loginForm.store_id': withGeo[0].id,
        nearbyAutoPicked: true,
      });
    }
  },

  _getStoreName(store_id) {
    const list = this.data.storeList;
    for (let i = 0; i < list.length; i++) {
      if (String(list[i].id) === String(store_id)) return list[i].name;
    }
    return '';
  },

  onStoreChange(e) {
    const idx = parseInt(e.detail.value);
    const store = this.data.storeList[idx];
    this.setData({
      'regForm.store_id': store ? store.id : '',
      'regStoreName': store ? store.name : '',
      'loginForm.store_id': store ? store.id : '',
      'wxStoreName': store ? store.name : '',
    });
  },

  onWxStoreChange(e) {
    const idx = parseInt(e.detail.value);
    const store = this.data.storeList[idx];
    this.setData({
      'loginForm.store_id': store ? store.id : '',
      'wxStoreName': store ? store.name : '',
    });
  },

  switchTab(e) {
    const idx = parseInt(e.currentTarget.dataset.tab);
    this.setData({ tabIndex: idx, errorMsg: '', mode: 'login' });
    if (idx >= 3) this.applyCareTab(idx);
  },

  // ===== 关爱端（志愿者/社区/家属）=====
  onCareInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`careForm.${field}`]: e.detail.value, errorMsg: '' });
  },

  // 关爱端注册·门店选择（2026-11-20 补）
  // 注册时带上 store_id，避免 store_id 永久为 NULL 导致台账类接口 403
  onCareStoreChange(e) {
    const idx = parseInt(e.detail.value, 10);
    const store = (this.data.storeList || [])[idx];
    this.setData({
      'careForm.store_id': store ? store.id : '',
      careStoreName: store ? store.name : '',
      errorMsg: '',
    });
  },

  switchCareMode(e) {
    const mode = e.currentTarget.dataset.mode;
    this.setData({ careMode: mode, errorMsg: '' });
  },

  onCareLogin() {
    if (!this._checkAgree()) return;
    const { phone, password } = this.data.careForm;
    if (!phone || !/^1[3-9]\d{9}$/.test(phone)) {
      this.setData({ errorMsg: '请输入正确的11位手机号' });
      return;
    }
    if (!password) {
      this.setData({ errorMsg: '请输入密码' });
      return;
    }

    this.setData({ loading: true, errorMsg: '', locationStatus: '登录中...' });

    api.careLogin(phone, password).then(user => {
      // 2026-11-15 修复：家属 Tab5 登录成功后强制把 careInfo.user_type 写为所选 careType，
      // 否则后端返回的 user_type 非 'child' 时，identity 会把它误判成「志愿者」端口。
      const _careType = this.data.careType;
      const _info = Object.assign({}, wx.getStorageSync('careInfo') || user || {}, { user_type: _careType });
      wx.setStorageSync('careInfo', _info);
      identity.setActive(_careType === 'child' ? 'family' : (_careType === 'community' ? 'community' : 'volunteer'));
      Promise.resolve().then(() => {
        this._goAfterCareLogin(_careType, '登录成功');
      });
    }).catch(err => {
      // 2026-11-11：家属有两套账号——
      // ① 登录页注册的 child 用户（users 表，phone-login 可查）；
      // ② 家属签署端注册的家属（guardians 表，phone-login 查不到）。
      // Tab5 登录 ② 类账号时降级走家属签署登录，成功后同样进家属门户。
      if (this.data.careType !== 'child') {
        this.setData({ loading: false, locationStatus: '', errorMsg: err.message || '手机号或密码错误' });
        return;
      }
      api.request({
        url: '/api/guardian/public/login',
        method: 'POST',
        data: { phone, password },
        noToken: true,
      }).then(res => {
        const g = Object.assign({}, (res && res.guardian) || {}, { account_type: 'family' });
        wx.setStorageSync('guardian_token', res.token);
        wx.setStorageSync('guardian_info', g);
        identity.setActive('family');
        this.setData({ loading: false, locationStatus: '' });
        this._goAfterCareLogin('child', '登录成功');
      }).catch(e2 => {
        this.setData({
          loading: false, locationStatus: '',
          errorMsg: (e2 && e2.message) || err.message || '手机号或密码错误',
        });
      });
    });
  },

  onCareRegister() {
    if (!this._checkAgree()) return;
    const { name, phone, password } = this.data.careForm;
    if (!name || !name.trim()) {
      this.setData({ errorMsg: '请输入姓名' });
      return;
    }
    if (!phone || !/^1[3-9]\d{9}$/.test(phone)) {
      this.setData({ errorMsg: '请输入正确的11位手机号' });
      return;
    }
    if (!password || password.length < 6) {
      this.setData({ errorMsg: '密码至少需要6位' });
      return;
    }

    this.setData({ loading: true, errorMsg: '', locationStatus: '注册中...' });

    api.careRegister({
      phone,
      password,
      name: name.trim(),
      user_type: this.data.careType,
      // 2026-11-20 补：带上门店，避免 store_id 为 NULL 导致台账类接口 403
      store_id: this.data.careForm.store_id || undefined,
    }).then(user => {
      const _careType = this.data.careType;
      const _info = Object.assign({}, wx.getStorageSync('careInfo') || user || {}, { user_type: _careType });
      wx.setStorageSync('careInfo', _info);
      identity.setActive(_careType === 'child' ? 'family' : (_careType === 'community' ? 'community' : 'volunteer'));
      Promise.resolve().then(() => {
        this._goAfterCareLogin(_careType, '注册成功');
      });
    }).catch(err => {
      this.setData({ loading: false, locationStatus: '', errorMsg: err.message || '注册失败，请重试' });
    });
  },

  // 关爱端（志愿者/社区/家属）微信一键登录：<button open-type="getPhoneNumber"> 触发
  // 家属(child) → 自动审核通过；志愿者/社区 → 自动建档但 status=2 待门店审核，不给可用 token
  onCareGetPhone(e) {
    if (!this._checkAgree()) return;
    const type = this.data.careType;
    const detail = (e && e.detail) || {};
    const code = detail.code;
    this.setData({ loading: true, errorMsg: '' });
    // 2026-12-11 修复：未拿到 code（用户拒绝/能力未开通 errno=1400001/基础库旧）时，
    // 仍是纯微信建档（志愿者/社区待审核；child 直接进），不把空 code 传给后端。
    const phoneCode = code || null;
    api.wxQuickLogin({
      userType: type,
      phoneCode,
      autoCreate: true,
      // 2026-11-20 补：新建号时带上门店，避免 store_id 为 NULL 导致台账类接口 403
      store_id: this.data.careForm.store_id || null,
    }).then(r => {
      if (r.type === 'logged_in') {
        this._careLoginSuccess(r.user, type);
      } else if (r.type === 'pending_review') {
        this.setData({ loading: false, errorMsg: r.message, careMode: 'login' });
      } else {
        this.setData({ loading: false, errorMsg: '微信登录失败，请改用手机号注册' });
      }
    }).catch(err => {
      this.setData({ loading: false, errorMsg: err.message || '微信登录失败' });
    });
  },

  // 2026-11-15 落点规则（回应老吴两条反馈）：
  // ① 家属从合同/邀请页进来登录 → navigateBack 回原页面，接着办刚才的事；
  // ② 10 分钟内停留在过 首页/颐养到家/乐龄商城 板块 → 回到那个板块，绝不固定跳转；
  // ③ 其余（冷启动直接登录）→ 直达家属中心（老吴定稿）。
  // 志愿者/社区保持原「我的」页。
  _goAfterCareLogin(type, message) {
    wx.showToast({ title: message || '登录成功', icon: 'success' });
    const isFamily = type === 'child';
    setTimeout(() => {
      if (!isFamily) {
        wx.switchTab({ url: '/pages/profile/profile' });
        return;
      }
      const from = this._loginFrom || '';
      if (from === 'contracts' || from === 'invite') {
        const pages = getCurrentPages();
        if (pages && pages.length > 1) {
          wx.navigateBack({ delta: 1, fail: () => wx.reLaunch({ url: '/pages/contracts/contracts' }) });
          return;
        }
        wx.reLaunch({ url: '/pages/contracts/contracts' });
        return;
      }
      const board = identity.getLastBoard();
      if (board) {
        wx.switchTab({ url: board });
        return;
      }
      wx.reLaunch({ url: '/pages/care-home/care-home' });
    }, 600);
  },

  // 登录/注册成功后自动补邀请关系：优先 viral 分享链接，其次客户线索链接。
  // 2026-12-04：新用户线不再让用户填码，扫码/点链接进来后注册成功就自动绑定发分。
  _goHomeAfterLogin(delay = 800) {
    let viralPending = null;
    let code = '';
    try {
      viralPending = wx.getStorageSync('viralPendingInvite') || null;
      code = wx.getStorageSync('neighborPendingCode') || '';
    } catch (e) {}

    if (viralPending && viralPending.uid) {
      const uid = String(viralPending.uid || '').toUpperCase();
      const ch = viralPending.ch || 'group';
      api.viralInviteBind(uid, ch).then((d) => {
        try { wx.removeStorageSync('viralPendingInvite'); } catch (e) {}
        const pts = Number((d && d.registerPoints) || 0) || 60;
        wx.showToast({ title: '已锁定，' + pts + '积分已冻结', icon: 'none' });
        const backPath = '/pages/viral/landing/landing?uid=' + encodeURIComponent(uid) + '&ch=' + encodeURIComponent(ch);
        setTimeout(() => {
          const pages = getCurrentPages();
          if (pages && pages.length > 1) {
            wx.navigateBack({ delta: 1, fail: () => wx.redirectTo({ url: backPath }) });
          } else {
            wx.redirectTo({ url: backPath });
          }
        }, delay);
      }).catch(() => {
        // 绑定失败不拦住登录，照常回首页，待绑定信息保留，下次进落地页再试
        setTimeout(() => wx.switchTab({ url: '/pages/home/home' }), delay);
      });
      return;
    }

    if (!code) {
      setTimeout(() => wx.switchTab({ url: '/pages/home/home' }), delay);
      return;
    }
    api.referralNeighborBind(code).then(() => {
      try { wx.removeStorageSync('neighborPendingCode'); } catch (e) {}
      wx.showToast({ title: '已加入，积分到账', icon: 'success' });
      setTimeout(() => wx.navigateTo({ url: '/pages/referral/neighbor?code=' + code }), delay);
    }).catch(() => {
      // 绑定失败不拦住登录，照常回首页，链接待绑定信息保留，下次进来再试
      setTimeout(() => wx.switchTab({ url: '/pages/home/home' }), delay);
    });
  },

  // 关爱端登录成功收口（wxQuickLogin 已写入 careToken + careInfo，这里补身份/定位/跳转）
  _careLoginSuccess(user, type) {
    const _info = Object.assign({}, user || {}, { user_type: type });
    wx.setStorageSync('careInfo', _info);
    identity.setActive(type === 'child' ? 'family' : (type === 'community' ? 'community' : 'volunteer'));
    Promise.resolve().then(() => {
      this._goAfterCareLogin(type, '登录成功');
    });
  },

  // 切换到手机号注册
  goRegisterMode() {
    this.setData({ mode: 'register', errorMsg: '' });
  },

  // 从注册/绑定返回登录
  backToLogin() {
    this.setData({ mode: 'login', errorMsg: '' });
  },

  // 返回首页（"先逛逛" / 返回按钮共用）
  onBack() {
    // 优先用 navigateBack，如果栈里没有上一页再 switchTab 到首页
    const pages = getCurrentPages();
    if (pages && pages.length > 1) {
      wx.navigateBack({ delta: 1, fail: () => {
        wx.switchTab({ url: '/pages/home/home' });
      }});
    } else {
      wx.switchTab({ url: '/pages/home/home' });
    }
  },

  // ===== 协议勾选（2026-10-12 审核整改：不得默认同意，必须用户主动勾选）=====
  toggleAgree() {
    this.setData({ agreeChecked: !this.data.agreeChecked, errorMsg: '' });
  },

  // 提交前校验：未勾选协议一律拦截
  _checkAgree() {
    if (!this.data.agreeChecked) {
      this.setData({ errorMsg: '请先阅读并勾选同意《用户协议》和《隐私政策》' });
      return false;
    }
    return true;
  },

  // 2026-12-04：登录/注册流程已不再调用本函数，改为登录后直接收口。
  // 本函数保留给确实需要主动定位的业务场景；权限声明一项未减，功能页按需申请。
  requestLocation() {
    return new Promise((resolve) => {
      this.setData({ locationStatus: '正在获取定位信息...' });
      // 2026-11-28 改走统一授权工具：拒绝过会四级引导（弹窗→小程序设置→手机系统设置）
      auth.ensureLocation({ interactive: true }).then((ok) => {
        if (!ok) {
          this.setData({ locationStatus: '' });
          return resolve(false);
        }
        wx.getLocation({
          type: 'gcj02',
          success: (loc) => {
            const locData = { latitude: loc.latitude, longitude: loc.longitude };
            app.globalData.location = locData;
            wx.setStorageSync('userLocation', locData);
            this.setData({ locationStatus: '定位成功' });
            resolve(true);
          },
          fail: () => {
            this.setData({ locationStatus: '定位失败，请检查手机定位开关后重试' });
            resolve(false);
          },
        });
      });
    });
  },

  onWxLogin() {
    if (!this._checkAgree()) return;
    // 2026-11-29 铁律：长者一键登录必须先选门店，否则签到/分享积分落总部桶、门店看不到归属
    const storeId = this.data.elderStoreId;
    if (!storeId) {
      wx.showToast({ title: '请先选择所在门店', icon: 'none' });
      return;
    }
    this.setData({ loading: true, errorMsg: '' });
    // 微信一键登录：点击才带 autoCreate，新用户直接自动建档（零信息极速注册），不再弹"绑手机"墙
    api.wxQuickLogin({ userType: 'elder', autoCreate: true, store_id: storeId }).then(r => {
      if (r.type === 'logged_in') {
        // 2026-12-18：切到长者身份前清掉残留的家属凭证，防止首页被误判成家属版
        api.clearFamilyLogin();
        api.careLogout();
        identity.setActive('elder');
        app.globalData.userInfo = r.user;
        app.globalData.hasLogin = true;
        // 老用户此前未绑门店：登录后强制引导绑定，保证后续积分归属正确
        if (!r.user || !r.user.storeId) {
          this.setData({ loading: false, showBindStoreModal: true });
          return;
        }
        if (r.isNew) {
          // 长者首次注册：回首页时看一次免责声明（全局仅一次）
          wx.setStorageSync('sosDisclaimerPendingRegister', 1);
          wx.showToast({ title: '注册成功，欢迎使用', icon: 'none', duration: 1500 });
        } else {
          wx.showToast({ title: '登录成功', icon: 'success' });
        }
        this._goHomeAfterLogin();
      } else if (r.type === 'pending_review') {
        this.setData({ loading: false, errorMsg: r.message });
      } else {
        this.setData({ loading: false, errorMsg: '微信登录失败，请改用手机号登录' });
      }
    }).catch(err => {
      this.setData({ loading: false, errorMsg: err.message || '微信登录失败，请重试' });
    });
  },

  // 长者端门店选择（必选，决定积分归属）
  onElderStoreChange(e) {
    const idx = parseInt(e.detail.value, 10);
    const store = (this.data.storeList || [])[idx];
    this.setData({
      elderStoreId: store ? store.id : '',
      elderStoreName: store ? store.name : '',
      errorMsg: '',
    });
  },

  // 老用户补绑门店：复用 bind-store 接口，绑定成功后刷新全局用户信息
  async bindStoreForExisting() {
    const storeId = this.data.elderStoreId || (this.data.storeList[0] && this.data.storeList[0].id);
    if (!storeId) { wx.showToast({ title: '请先选择门店', icon: 'none' }); return; }
    try {
      const r = await api.request({ url: '/api/auth/bind-store', method: 'PUT', data: { store_id: storeId } });
      const storeName = r && r.storeName || this._getStoreName(storeId);
      if (app.globalData.userInfo) app.globalData.userInfo.storeId = storeId;
      this.setData({ showBindStoreModal: false, elderStoreId: storeId, elderStoreName: storeName });
      wx.showToast({ title: '门店绑定成功', icon: 'success' });
      this._goHomeAfterLogin();
    } catch (e) {
      wx.showToast({ title: (e && e.message) || '绑定失败，请重试', icon: 'none' });
    }
  },

  // 微信手机号一键授权（<button open-type="getPhoneNumber"> 触发，免填免短信）
  // 已登录 → 直接绑定手机号；未登录 → 先极速建档再绑定
  onWxGetPhone(e) {
    if (!this._checkAgree()) return;
    const detail = (e && e.detail) || {};
    const code = detail.code;
    // 2026-12-11 修复：微信新版回调字段是 errno（额度不足=1400001），老代码只认 errcode。
    // 能力未开通/欠费/基础库过旧时 errcode 空、code 也空，旧逻辑把空 code 发给后端，
    // 后端报「缺少手机号授权 code」这种用户看不懂的技术黑话。统一：无 code 一律不发后端。
    if (detail.errcode && !code) {
      // 用户主动拒绝（老版字段）：保持原行为，回退纯微信登录
      this.onWxLogin();
      return;
    }
    if (!code) {
      this.setData({ loading: false, errorMsg: '' });
      wx.showModal({
        title: '手机号授权暂不可用',
        content: detail.errno === 1400001
          ? '微信手机号快速验证能力尚未开通或额度已用完。请直接用下方「手机号+密码」登录；如需一键授权，请联系门店管理员在微信公众平台开通该能力。'
          : '未获取到手机号授权，请直接用下方「手机号+密码」登录，不影响使用。',
        confirmText: '知道了',
        showCancel: false,
      });
      return;
    }
    this.setData({ loading: true, errorMsg: '' });
    const bind = () => {
      api.wxBindPhone(code).then(user => {
        this.setData({ loading: false });
        if (user) {
          wx.setStorageSync(api.USER_KEY, user);
          app.globalData.userInfo = user;
        }
        wx.showToast({ title: '手机号已授权', icon: 'success' });
      }).catch(err => {
        this.setData({ loading: false, errorMsg: err.message || '授权失败' });
      });
    };
    const token = wx.getStorageSync(api.TOKEN_KEY);
    if (token) {
      bind();
    } else {
      api.wxQuickLogin({ userType: 'elder', autoCreate: true }).then(r => {
        if (r.type === 'logged_in') {
          // 2026-12-18：切到长者身份前清掉残留的家属凭证，防止首页被误判成家属版
          api.clearFamilyLogin();
          api.careLogout();
          identity.setActive('elder');
          app.globalData.userInfo = r.user;
          app.globalData.hasLogin = true;
          bind();
        } else {
          this.setData({ loading: false, errorMsg: r.message || '微信登录失败' });
        }
      }).catch(err => {
        this.setData({ loading: false, errorMsg: err.message || '微信登录失败' });
      });
    }
  },

  onWxBindPhone() {
    if (!this._checkAgree()) return;
    const { loginForm } = this.data;
    if (!loginForm.phone || !/^1[3-9]\d{9}$/.test(loginForm.phone)) {
      this.setData({ errorMsg: '请输入正确的11位手机号' });
      return;
    }
    if (!loginForm.password || loginForm.password.length < 6) {
      this.setData({ errorMsg: '密码至少需要6位' });
      return;
    }

    this.setData({ loading: true, errorMsg: '', locationStatus: '绑定手机号中...' });

    // 使用 app 中保存的 openid，或重新获取微信code
    const openid = app.globalData._pendingOpenid;
    const unionid = app.globalData._pendingUnionid;

    api.getWxCode().then(code => {
      // 如果有 openid，使用 bind-phone 接口；否则重新用 wx-login 带手机号
      if (openid) {
        return api.bindPhone(openid, loginForm.phone, loginForm.password, loginForm.name || '', loginForm.store_id || '');
      } else {
        return api.request({
          url: '/api/auth/wx-login',
          method: 'POST',
          data: {
            code,
            role: 'elder',
            phone: loginForm.phone,
            password: loginForm.password,
            name: loginForm.name || '',
            store_id: loginForm.store_id || '',
          }
        }).then(data => {
          // 2026-12-18：切到长者身份前清掉残留的家属凭证，防止首页被误判成家属版
          api.clearFamilyLogin();
          api.careLogout();
          wx.setStorageSync(api.TOKEN_KEY, data.token);
        identity.setActive('elder');
          wx.setStorageSync(api.USER_KEY, data.user);
          return data.user;
        });
      }
    }).then(user => {
      app.globalData.userInfo = user;
      app.globalData.hasLogin = true;
      return Promise.resolve().then(() => {
        wx.showToast({ title: '登录成功', icon: 'success' });
        this._goHomeAfterLogin();
      });
    }).catch(err => {
      this.setData({ loading: false, locationStatus: '', errorMsg: err.message || '绑定手机号失败，请重试' });
    });
  },

  switchToWxLogin() {
    this.setData({ phoneLoginMode: false, loginForm: { phone: '', password: '', name: '', store_id: '' }, wxStoreName: '', errorMsg: '', locationStatus: '' });
  },

  onPhoneInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`loginForm.${field}`]: e.detail.value, errorMsg: '' });
  },

  onPwdInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`pwdForm.${field}`]: e.detail.value, errorMsg: '' });
  },

  onStaffLogin() {
    if (!this._checkAgree()) return;
    const { phone, password } = this.data.pwdForm;
    if (!phone || !/^1[3-9]\d{9}$/.test(phone)) {
      this.setData({ errorMsg: '请输入正确的11位手机号' });
      return;
    }
    if (!password) {
      this.setData({ errorMsg: '请输入密码' });
      return;
    }

    this.setData({ loading: true, errorMsg: '', locationStatus: '登录中...' });

    api.request({
      url: '/api/auth/store-login',
      method: 'POST',
      data: { username: phone, password },
      noToken: true,
    }).then(data => {
      // 2026-11-17 修复 H：总部账号不能当员工号用，拦下并提示去总部管理端
      if (data.user && data.user.isHq) {
        this.setData({ loading: false, locationStatus: '', errorMsg: '该账号为总部管理账号，请在总部管理端登录' });
        return;
      }
      // 员工登录使用独立的 token 存储
      wx.setStorageSync(api.STAFF_TOKEN_KEY, data.token);
      wx.setStorageSync(api.STAFF_USER_KEY, data.user);
      app.globalData.staffInfo = data.user;
      app.globalData.isStaff = true;
      identity.setActive('staff');
      return Promise.resolve().then(() => {
        wx.showToast({ title: '员工登录成功', icon: 'success' });
        // 2026-11-27：员工登录后直接进员工工作台主界面（今日工单/日间照料/打卡管理都在首屏），
        // 不再落「我的」页让用户二次点「进入工作台」
        setTimeout(() => wx.redirectTo({ url: '/pages/staff-home/staff-home' }), 800);
      });
    }).catch(err => {
      this.setData({ loading: false, locationStatus: '', errorMsg: err.message || '账号或密码错误，请重试' });
    });
  },

  // ===== 长者手机号登录 =====
  onElderInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`elderForm.${field}`]: e.detail.value, errorMsg: '' });
  },

  onElderLogin() {
    if (!this._checkAgree()) return;
    const { phone, password } = this.data.elderForm;
    if (!phone || !/^1[3-9]\d{9}$/.test(phone)) {
      this.setData({ errorMsg: '请输入正确的11位手机号' });
      return;
    }
    if (!password) {
      this.setData({ errorMsg: '请输入密码' });
      return;
    }

    this.setData({ loading: true, errorMsg: '', locationStatus: '登录中...' });

    api.request({
      url: '/api/auth/phone-login',
      method: 'POST',
      data: { phone, password },
      noToken: true,
    }).then(data => {
      // 登录成功，保存 token 和用户信息
      // 2026-12-18：切到长者身份前清掉残留的家属凭证，防止首页被误判成家属版
      api.clearFamilyLogin();
      api.careLogout();
      wx.setStorageSync(api.TOKEN_KEY, data.token);
        identity.setActive('elder');
      wx.setStorageSync(api.USER_KEY, data.user);
      app.globalData.userInfo = data.user;
      app.globalData.hasLogin = true;

      // 如果该用户未绑定微信，提示绑定
      const needBind = !data.user.openid;

      return Promise.resolve().then(() => {
        if (needBind) {
          // 登录成功，提示绑定微信，然后跳转首页
          this.setData({ loading: false, locationStatus: '', showBindWx: true });
          wx.showToast({ title: '登录成功', icon: 'success' });
          setTimeout(() => {
            wx.switchTab({ url: '/pages/home/home' });
          }, 1200);
        } else {
          wx.showToast({ title: '登录成功', icon: 'success' });
          this._goHomeAfterLogin();
        }
      });
    }).catch(err => {
      this.setData({ loading: false, locationStatus: '', errorMsg: err.message || '手机号或密码错误' });
    });
  },

  // ===== 绑定微信 =====
  onBindWx() {
    wx.showToast({ title: '正在绑定微信...', icon: 'loading' });
    api.getWxCode().then(code => {
      return api.request({
        url: '/api/user/bind-wx',
        method: 'POST',
        data: { code },
      });
    }).then(() => {
      this.setData({ showBindWx: false });
      wx.showToast({ title: '绑定成功，下次可直接微信登录', icon: 'success', duration: 2000 });
    }).catch(err => {
      // 绑定失败不影响正常使用
      this.setData({ showBindWx: false });
      wx.showToast({ title: '绑定失败，但不影响使用', icon: 'none', duration: 2000 });
    });
  },

  goAgreement(e) {
    const type = e.currentTarget.dataset.type || 'user';
    if (type === 'privacy') {
      wx.navigateTo({ url: '/pages/privacy/privacy' });
    } else {
      wx.navigateTo({ url: `/pages/agreement/agreement?type=${type}` });
    }
  },

  onRegInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`regForm.${field}`]: e.detail.value, errorMsg: '' });
  },

  onWxBindForReg() {
    this.setData({ wxLoading: true, errorMsg: '' });
    api.getWxCode().then(code => {
      this._pendingWxCode = code;
      this.setData({ wxLoading: false, errorMsg: '' });
      wx.showToast({ title: '微信授权成功', icon: 'success' });
    }).catch(() => {
      this.setData({ wxLoading: false, errorMsg: '微信授权失败，请重试' });
    });
  },

  onRegister() {
    if (!this._checkAgree()) return;
    const { name, phone, password, confirmPassword, store_id } = this.data.regForm;
    if (!name.trim()) {
      this.setData({ errorMsg: '请输入姓名' });
      return;
    }
    if (!phone || !/^1[3-9]\d{9}$/.test(phone)) {
      this.setData({ errorMsg: '请输入正确的11位手机号' });
      return;
    }
    if (!store_id) {
      this.setData({ errorMsg: '请选择您所在的门店' });
      return;
    }
    if (!password || password.length < 6) {
      this.setData({ errorMsg: '密码至少需要6位' });
      return;
    }
    if (password !== confirmPassword) {
      this.setData({ errorMsg: '两次输入的密码不一致，请重新输入' });
      return;
    }

    this.setData({ loading: true, errorMsg: '', locationStatus: '注册中...' });

    app.register(phone, password, name, store_id).then(() => {
      // 长者首次注册：回首页时看一次免责声明（全局仅一次）
      wx.setStorageSync('sosDisclaimerPendingRegister', 1);
      return Promise.resolve().then(() => {
        wx.showToast({ title: '注册成功', icon: 'success' });
        this._goHomeAfterLogin();
      });
    }).catch(err => {
      this.setData({ loading: false, locationStatus: '', errorMsg: err.message || '注册失败，请重试' });
    });
  },

  // ===== 守望者 =====
  goGuardianRegister() {
    wx.navigateTo({ url: '/pages/guardian/register/register' });
  },

  goGuardianLogin() {
    wx.navigateTo({ url: '/pages/guardian/register/register?mode=login' });
  },
});
