// pension-timebank/miniprogram/app.js
const api = require('./utils/api');
const offlineQueue = require('./utils/offline-queue');

App({
  globalData: {
    userInfo: null,
    hasLogin: false,
    location: null,   // 用户定位信息 { latitude, longitude }
    staffInfo: null,  // 员工信息
    isStaff: false,   // 是否员工模式
  },

  // 带 timeout 的安全登录调用，防止网络卡死导致 SystemError timeout
  _safeLogin(timeoutMs = 8000) {
    return Promise.race([
      this.login(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('login_timeout')), timeoutMs)
      )
    ]).catch(err => {
      if (err.message === 'login_timeout') {
        console.warn('[App] 登录超时（' + timeoutMs + 'ms），跳过');
      } else {
        console.error('[App] 登录异常:', err.message || err);
      }
      return null;
    });
  },

  // 带 timeout 的安全刷新用户信息
  _safeRefreshUserInfo(timeoutMs = 8000) {
    return Promise.race([
      this.refreshUserInfo(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('refresh_timeout')), timeoutMs)
      )
    ]).catch(err => {
      if (err.message !== 'refresh_timeout') {
        console.error('[App] 刷新用户信息异常:', err.message || err);
      }
      return null;
    });
  },

  async onLaunch() {
    // #19 注册网络恢复监听：长护险离线打卡队列在联网后自动补传
    this._watchOfflineQueue();
    // 2026-12-14：隐私授权弹窗改由 components/privacy-popup 组件统一处理。
    // 原 showModal 方案里《用户协议》《隐私政策》是纯文本、点击无响应，
    // 被微信审核以「隐私政策功能点击无响应」驳回。新组件协议入口可点、
    // 同意按钮用官方 open-type="agreePrivacyAuthorization"。
    // 组件挂载时通过 utils/privacy-authorize.js 全局注册 onNeedPrivacyAuthorization，
    // 这里不再注册，避免两个弹窗叠加。

    // 优先检查员工登录（同步，不卡主线程）
    const staffToken = wx.getStorageSync(api.STAFF_TOKEN_KEY);
    const cachedStaff = wx.getStorageSync(api.STAFF_USER_KEY);
    if (staffToken && cachedStaff) {
      this.globalData.staffInfo = cachedStaff;
      this.globalData.isStaff = true;
    }

    // 检查是否有缓存的 token（长者用户）
    const token = wx.getStorageSync(api.TOKEN_KEY);
    const cachedUser = wx.getStorageSync(api.USER_KEY);

    if (token && cachedUser) {
      this.globalData.userInfo = cachedUser;
      this.globalData.hasLogin = true;
      if (!cachedUser.openid) {
        // openid 缺失时，尝试静默刷新；若失败再登录
        const refreshed = await this._safeRefreshUserInfo();
        if (!refreshed) {
          await this._safeLogin();
        }
      } else {
        await this._safeRefreshUserInfo();
      }
    } else {
      await this._safeLogin();
    }
  },

  // 2026-11-18 邀请街坊：登录/注册完成后回到前台时，把待绑定的邀请关系补上。
  // 只在本地存有待绑定邀请码时才发请求，正常使用零打扰。
  onShow() {
    this._tryBindNeighborInvite();
    // #19 长护险离线打卡队列：回到前台时尝试补传（队列为空时直接返回）
    try { offlineQueue.flush().catch(() => {}); } catch (e) {}
  },

  // #19 网络恢复时自动补传离线打卡（仅员工端长护签到/签退会入队）
  _watchOfflineQueue() {
    try {
      if (typeof wx.onNetworkStatusChange === 'function') {
        wx.onNetworkStatusChange((res) => {
          if (res && res.isConnected) offlineQueue.flush().catch(() => {});
        });
      }
    } catch (e) {}
  },

  _tryBindNeighborInvite() {
    let code = '';
    try { code = wx.getStorageSync('neighborPendingCode') || ''; } catch (e) { return; }
    if (!code) return;
    if (!wx.getStorageSync(api.TOKEN_KEY)) return;   // 还没登录，等登录成功后再来
    api.referralNeighborBind(code).then(() => {
      try { wx.removeStorageSync('neighborPendingCode'); } catch (e) {}
    }).catch(() => {
      // 绑定失败保留邀请码，下次进来再试（幂等，后端不会重复发分）
    });
  },

  // 自动静默登录（微信授权），失败时标记未登录，由页面层处理引导
  login() {
    return api.login().then(result => {
      if (result.type === 'logged_in') {
        this.globalData.userInfo = result.user;
        this.globalData.hasLogin = true;
        // 登录成功，清掉待绑定状态
        this.globalData._pendingOpenid = null;
        this.globalData._pendingUnionid = null;
        // 关键：登录成功后缓存用户信息（含 openid），避免每次 onLaunch 都触发重新登录
        wx.setStorageSync(api.USER_KEY, result.user);
        if (result.token) {
          wx.setStorageSync(api.TOKEN_KEY, result.token);
        }
        return result.user;
      }
      // type === 'bind_phone' 需要绑定手机号
      // 保存 openid 供后续绑定使用
      if (result.openid) {
        this.globalData._pendingOpenid = result.openid;
        this.globalData._pendingUnionid = result.unionid;
      } else {
        this.globalData._pendingOpenid = null;
        this.globalData._pendingUnionid = null;
      }
      this.globalData.userInfo = null;
      this.globalData.hasLogin = false;
      return null;
    }).catch(err => {
      console.error('登录失败:', err);
      // 网络异常等失败时清空，避免登录页误判为"需要绑定手机号"
      this.globalData._pendingOpenid = null;
      this.globalData._pendingUnionid = null;
      this.globalData.userInfo = null;
      this.globalData.hasLogin = false;
      return null;
    });
  },

  // 强制登录 → 有token则静默，有token但静默失败则跳转登录页
  ensureLogin() {
    const token = wx.getStorageSync(api.TOKEN_KEY);
    if (!token) {
      wx.redirectTo({ url: '/pages/login/login' });
      return false;
    }
    return true;
  },

  // 主动手机号登录
  phoneLogin(phone, password) {
    // 清除员工 Token（防止冲突）
    wx.removeStorageSync(api.STAFF_TOKEN_KEY);
    wx.removeStorageSync(api.STAFF_USER_KEY);
    return api.phoneLogin(phone, password).then(user => {
      this.globalData.userInfo = user;
      this.globalData.hasLogin = true;
      return user;
    });
  },

  // 注册
  register(phone, password, name, store_id) {
    // 清除员工 Token（防止冲突）
    wx.removeStorageSync(api.STAFF_TOKEN_KEY);
    wx.removeStorageSync(api.STAFF_USER_KEY);
    return api.getWxCode().then(code => {
      return api.register(phone, password, name, code, store_id);
    }).then(user => {
      this.globalData.userInfo = user;
      this.globalData.hasLogin = true;
      return user;
    });
  },

  // 绑定手机号（微信用户绑定）
  bindPhone(openid, phone, password, name, store_id) {
    return api.bindPhone(openid, phone, password, name, store_id).then(user => {
      this.globalData.userInfo = user;
      this.globalData.hasLogin = true;
      return user;
    });
  },

  refreshUserInfo() {
    return api.getMe().then(user => {
      this.globalData.userInfo = user;
      wx.setStorageSync(api.USER_KEY, user);
      return user;
    }).catch(err => {
      console.error('刷新用户信息失败:', err);
      // token 可能过期，重新登录
      this.login();
    });
  },

  getUserInfo() {
    if (this.globalData.userInfo) {
      return Promise.resolve(this.globalData.userInfo);
    }
    return this.login();
  },

  // 获取当前位置（公共方法，供其他页面调用，如紧急呼救、服务推荐）
  getLocation() {
    return new Promise((resolve) => {
      const cached = wx.getStorageSync('userLocation');
      if (cached && cached.latitude) {
        this.globalData.location = cached;
        resolve(cached);
        return;
      }
      wx.getLocation({
        type: 'gcj02',
        success: (loc) => {
          const locData = { latitude: loc.latitude, longitude: loc.longitude };
          this.globalData.location = locData;
          wx.setStorageSync('userLocation', locData);
          resolve(locData);
        },
        fail: () => resolve(null),
      });
    });
  },

  logout() {
    wx.removeStorageSync(api.TOKEN_KEY);
    wx.removeStorageSync(api.USER_KEY);
    this.globalData.userInfo = null;
    this.globalData.hasLogin = false;
  },

  // ===== 员工登录相关 =====

  // 员工微信登录（自动识别身份）
  staffWxLogin() {
    return api.storeWxLogin().then(result => {
      if (result.type === 'logged_in') {
        this.globalData.staffInfo = result.user;
        this.globalData.isStaff = true;
        return result;
      }
      // type === 'not_bound' 需要密码登录
      return result;
    });
  },

  // 员工账号密码登录
  staffLogin(username, password) {
    // 清除长者 Token（防止冲突）
    wx.removeStorageSync(api.TOKEN_KEY);
    wx.removeStorageSync(api.USER_KEY);
    return api.storeLogin(username, password).then(user => {
      this.globalData.staffInfo = user;
      this.globalData.isStaff = true;
      return user;
    });
  },

  // 绑定员工微信
  bindStaffOpenid(username, password) {
    return api.bindStoreOpenid(username, password).then(user => {
      this.globalData.staffInfo = user;
      this.globalData.isStaff = true;
      return user;
    });
  },

  // 员工退出登录
  staffLogout() {
    wx.removeStorageSync(api.STAFF_TOKEN_KEY);
    wx.removeStorageSync(api.STAFF_USER_KEY);
    this.globalData.staffInfo = null;
    this.globalData.isStaff = false;
  },
});
