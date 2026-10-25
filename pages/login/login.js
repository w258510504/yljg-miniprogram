// pages/login/login.js
const api = require('../../utils/api');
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

    regForm: { name: '', phone: '', password: '', confirmPassword: '', store_id: '' },
    regStoreName: '',

    // 关爱端（志愿者/社区/家属）登录注册
    careMode: 'login', // login | register
    careForm: { name: '', phone: '', password: '' },
    careTitle: '志愿者',
    careIcon: '🤝',
    careDesc: '',
    careType: 'volunteer', // volunteer | community | child

    storeList: [],
    storeLoading: false,
  },

  onLoad(query) {
    const { from, tab } = query || {};
    // 默认显示长者登录 Tab（0=长者, 1=员工, 2=守望者, 3=志愿者, 4=社区, 5=家属）
    const t = parseInt(tab);
    if (t >= 0 && t <= 5) {
      this.setData({ tabIndex: t, errorMsg: '' });
      if (t >= 3) this.applyCareTab(t);
    }
    this.loadStores();
  },

  // 关爱端角色配置
  applyCareTab(tabIndex) {
    const CFG = {
      3: { title: '志愿者', icon: '🤝', type: 'volunteer', desc: '参与志愿服务，就近响应老人求助，服务赚积分' },
      4: { title: '社区工作者', icon: '🏘️', type: 'community', desc: '服务本片区老人，接收片区求助与关怀任务' },
      5: { title: '家属', icon: '👨‍👩‍👧', type: 'child', desc: '绑定父母，无论多远都能收到老人紧急求助提醒' },
    };
    const c = CFG[tabIndex] || CFG[3];
    this.setData({
      careTitle: c.title,
      careIcon: c.icon,
      careType: c.type,
      careDesc: c.desc,
      careMode: 'login',
      careForm: { name: '', phone: '', password: '' },
    });
  },

  loadStores() {
    this.setData({ storeLoading: true });
    api.request({ url: '/api/auth/stores', method: 'GET' }).then(data => {
      this.setData({ storeList: data || [], storeLoading: false });
    }).catch(() => {
      this.setData({ storeLoading: false });
    });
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
      this.requestLocation().then(() => {
        wx.showToast({ title: '登录成功', icon: 'success' });
        setTimeout(() => wx.redirectTo({ url: '/pages/care-home/care-home' }), 600);
      });
    }).catch(err => {
      this.setData({ loading: false, locationStatus: '', errorMsg: err.message || '手机号或密码错误' });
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

    api.careRegister({ phone, password, name: name.trim(), user_type: this.data.careType }).then(user => {
      this.requestLocation().then(() => {
        wx.showToast({ title: '注册成功', icon: 'success' });
        setTimeout(() => wx.redirectTo({ url: '/pages/care-home/care-home' }), 600);
      });
    }).catch(err => {
      this.setData({ loading: false, locationStatus: '', errorMsg: err.message || '注册失败，请重试' });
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

  requestLocation() {
    return new Promise((resolve) => {
      this.setData({ locationStatus: '正在获取定位信息...' });
      wx.getSetting({
        success: (res) => {
          if (res.authSetting['scope.userLocation']) {
            this.getLocation(resolve);
          } else {
            wx.authorize({
              scope: 'scope.userLocation',
              success: () => this.getLocation(resolve),
              fail: () => {
                wx.showModal({
                  title: '定位授权',
                  content: '需要获取您的位置信息以提供就近服务，是否前往设置开启？',
                  confirmText: '去设置',
                  success: (modalRes) => {
                    if (modalRes.confirm) {
                      wx.openSetting({
                        success: (settingRes) => {
                          if (settingRes.authSetting['scope.userLocation']) {
                            this.getLocation(resolve);
                          } else {
                            this.setData({ locationStatus: '' });
                            resolve(false);
                          }
                        },
                        fail: () => {
                          this.setData({ locationStatus: '' });
                          resolve(false);
                        },
                      });
                    } else {
                      this.setData({ locationStatus: '' });
                      resolve(false);
                    }
                  },
                });
              },
            });
          }
        },
        fail: () => {
          this.setData({ locationStatus: '' });
          resolve(false);
        },
      });
    });
  },

  getLocation(resolve) {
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
        console.warn('获取位置失败');
        this.setData({ locationStatus: '定位失败，请检查定位权限后重试' });
        resolve(false);
      },
    });
  },

  onWxLogin() {
    if (!this._checkAgree()) return;
    this.setData({ loading: true, errorMsg: '' });
    app.login().then(user => {
      if (user) {
        // 纯微信一键登录：老用户直接登录，新用户自动注册成功
        if (user.isNew) {
          wx.showToast({ title: '注册成功，欢迎使用', icon: 'none', duration: 1500 });
        } else {
          wx.showToast({ title: '登录成功', icon: 'success' });
        }
        setTimeout(() => wx.switchTab({ url: '/pages/home/home' }), 800);
        return;
      }

      // user === null：全新的微信用户，后端要求先绑定手机号才能建档
      const pendingOpenid = app.globalData._pendingOpenid;
      if (pendingOpenid) {
        this.setData({ loading: false, mode: 'bind', errorMsg: '' });
        wx.showToast({ title: '微信授权成功，请绑定手机号', icon: 'none', duration: 2000 });
        return;
      }

      // 真正的失败（网络异常等）
      this.setData({
        loading: false,
        errorMsg: '微信登录失败，请重试或使用手机号登录',
      });
    }).catch(err => {
      this.setData({ loading: false, errorMsg: err.message || '微信登录失败，请重试' });
    });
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
          wx.setStorageSync(api.TOKEN_KEY, data.token);
          wx.setStorageSync(api.USER_KEY, data.user);
          return data.user;
        });
      }
    }).then(user => {
      app.globalData.userInfo = user;
      app.globalData.hasLogin = true;
      return this.requestLocation().then(() => {
        wx.showToast({ title: '登录成功', icon: 'success' });
        setTimeout(() => wx.switchTab({ url: '/pages/home/home' }), 800);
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
      // 员工登录使用独立的 token 存储
      wx.setStorageSync(api.STAFF_TOKEN_KEY, data.token);
      wx.setStorageSync(api.STAFF_USER_KEY, data.user);
      app.globalData.userInfo = data.user;
      app.globalData.hasLogin = true;
      app.globalData.isStaff = true;
      return this.requestLocation().then(() => {
        wx.showToast({ title: '员工登录成功', icon: 'success' });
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
      wx.setStorageSync(api.TOKEN_KEY, data.token);
      wx.setStorageSync(api.USER_KEY, data.user);
      app.globalData.userInfo = data.user;
      app.globalData.hasLogin = true;

      // 如果该用户未绑定微信，提示绑定
      const needBind = !data.user.openid;

      return this.requestLocation().then(() => {
        if (needBind) {
          // 登录成功，提示绑定微信，然后跳转首页
          this.setData({ loading: false, locationStatus: '', showBindWx: true });
          wx.showToast({ title: '登录成功', icon: 'success' });
          setTimeout(() => {
            wx.switchTab({ url: '/pages/home/home' });
          }, 1200);
        } else {
          wx.showToast({ title: '登录成功', icon: 'success' });
          setTimeout(() => wx.switchTab({ url: '/pages/home/home' }), 800);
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
      return this.requestLocation().then(() => {
        wx.showToast({ title: '注册成功', icon: 'success' });
        setTimeout(() => wx.switchTab({ url: '/pages/home/home' }), 800);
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
