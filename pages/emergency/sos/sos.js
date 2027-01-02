// pages/emergency/sos/sos.js
const api = require('../../../utils/api');
const identity = require('../../../utils/identity');
const { EMERGENCY_NUMBERS } = require('../../../utils/constants');
const tracking = require('../../../utils/emergency-tracking');

Page({
  data: {
    countdown: 0,
    isSending: false,
    contacts: [],
    userLocation: null,
    alertId: null,
    sosStarted: false,
    isCounting: false, // 兼容旧字段
    // 长按渐变状态：粉 → 红
    sosActive: false,  // 是否正在按住
    progress: 0,       // 0-100 进度圈
    remainSec: 3,      // 剩余秒数
    pressColor: '#ff9a86',      // 当前按钮色（粉起步）
    pressColorLight: '#ffd0b8', // 高光色
    elderId: null,
    elderName: '',
    disclaimerRead: false,   // 声明已看过则隐藏常驻提示条
    storePhone: '',          // 绑定门店值班电话（SOS「呼叫门店」按钮）
    storeName: '',
    storeId: '',             // 2027-01-02 服务门店 ID：求助归属按它来（未绑店时后端就近分配）
    nearbyStores: [],        // 附近已公开电话的门店（2026-12-19，门店后台开关控制）
  },

  onLoad() {
    const userInfo = api.getUserInfo() || {};
    this.setData({
      elderId: userInfo.id || null,
      elderName: userInfo.name || '',
    });
    this.loadContacts();
    this.loadStorePhone();
    this.loadNearbyStores();
    // 不在进页面时抢定位授权 / 订阅授权：会和免责声明弹层叠在一起，页面会失控。
    // 定位改由 getLocationWithTimeout() 在真正发起求助时获取。
  },

  // 2026-11-11：声明全局只出现一次。注册后首页已看过 → 本页不弹；
  // 老用户没看过 → 首次打开紧急求助页补看一次（文字可上下滚动阅读）。
  // 弹层不绑在长按发报上，保证「长按 3 秒即发」零干扰。
  onReady() {
    // 声明弹层与订阅引导弹层必须串行：声明没看完不弹订阅，避免两个弹层叠一起失控。
    if (wx.getStorageSync('sosDisclaimerShown')) {
      this.trySubscribeSOS();
    } else {
      this.showSosDisclaimerOnce(() => this.trySubscribeSOS());
    }
  },

  showSosDisclaimerOnce(after) {
    if (wx.getStorageSync('sosDisclaimerShown')) {
      if (after) after();
      return;
    }
    const dlg = this.selectComponent('#sosDisclaimer');
    if (dlg) {
      const done = () => {
        this.setData({ disclaimerRead: true });
        if (after) after();
      };
      dlg.open(done, done);
    } else if (after) {
      after();
    }
  },

  // 加载绑定门店值班电话，供「呼叫门店」按钮使用（无绑定门店则按钮不显示）
  async loadStorePhone() {
    try {
      const res = await api.getEmergencyStorePhone();
      // request() 已解包 data；兼容旧返回带一层 data 的情况（2026-12-19 修复：原来只读 res.data 导致按钮永远不显示）
      const d = (res && (res.data || res)) || {};
      this.setData({ storePhone: d.phone || '', storeName: d.storeName || '', storeId: d.storeId || '' });
    } catch (e) {
      console.error('加载门店值班电话失败:', e);
    }
  },

  // 2027-01-02 去选/换服务门店（select-store 页调 PUT /api/auth/bind-store 写 users.store_id）
  goSelectStore() {
    wx.navigateTo({ url: '/pages/select-store/select-store' });
  },

  // 附近已公开电话的门店（2026-12-19）：不传坐标时后端用本人绑定门店坐标作参照，不弹定位授权
  async loadNearbyStores(lat, lng) {
    try {
      const q = (lat != null && lng != null) ? `?lat=${lat}&lng=${lng}` : '';
      const res = await api.request({ url: '/api/emergency/store-phones' + q });
      const d = (res && (res.list ? res : (res.data || res))) || {};
      const list = (d.list || []).map((s) => {
        let distanceText = '';
        if (s.distance != null && s.distance >= 0) {
          distanceText = s.distance < 1000 ? (s.distance + 'm') : ((s.distance / 1000).toFixed(1) + 'km');
        }
        return Object.assign({}, s, { distanceText });
      });
      this.setData({ nearbyStores: list });
    } catch (e) {
      console.error('加载附近门店电话失败:', e);
    }
  },

  onShow() {
    // 关掉/确认后隐藏常驻免责提示条，之后每次打开求助页都干净
    this.setData({ disclaimerRead: !!wx.getStorageSync('sosDisclaimerShown') });
    // 2027-01-02 从选门店页返回后刷新"服务门店"显示
    this.loadStorePhone();
  },

  // 查看完整免责声明
  goSosAgreement() {
    wx.navigateTo({ url: '/pages/agreement/agreement?type=sos' });
  },

  // 2026-12-05 第1层补强：一次性订阅用完即失效，不能只问一次就永久标记。
  // 每次进页查剩余次数：为 0 才引导续订（先弹说明，用户确认后才弹微信授权框，不打扰）。
  async trySubscribeSOS() {
    try {
      const status = await api.getSubscribeStatus();
      const list = (status && status.data && status.data.list) || [];
      const sosStat = list.find(s => s.key === 'sos');
      // 查不到状态（未绑微信/模板未配）时不打扰；有剩余次数也不打扰
      if (!sosStat) return;
      if ((sosStat.remain || 0) > 0) return;

      // 距上次引导 <10 分钟不重复弹，避免用户拒绝后每次进页都被问
      const last = Number(wx.getStorageSync('sosSubscribeGuideAt') || 0);
      if (Date.now() - last < 10 * 60 * 1000) return;

      wx.showModal({
        title: '开启紧急提醒',
        content: '您的紧急提醒次数已用完。续订后，求助时才能通过微信提醒家属和门店；也可直接拨打门店电话。',
        confirmText: '立即续订',
        cancelText: '暂不',
        success: async (r) => {
          if (!r.confirm) {
            wx.setStorageSync('sosSubscribeGuideAt', Date.now());
            return;
          }
          await this.doSubscribeSOS();
        },
      });
    } catch (e) {
      console.error('订阅状态检查失败:', e);
    }
  },

  // 实际发起微信订阅授权并上报（供续订引导与手动入口共用）
  async doSubscribeSOS() {
    try {
      const res = await api.getWxTemplates();
      const list = (res && res.list) || [];
      const sosTpl = list.find(t => t.key === 'sos');
      if (!sosTpl || !sosTpl.templateId) return;
      const tmplIds = [sosTpl.templateId];
      const authRes = await api.subscribeMessage(tmplIds);
      const accepted = tmplIds.filter(tid => authRes[tid] === 'accept');
      wx.setStorageSync('sosSubscribeGuideAt', Date.now());
      if (accepted.length) {
        await api.reportSubscribe(accepted);
        wx.showToast({ title: '紧急提醒已开启', icon: 'success' });
      }
    } catch (e) {
      console.error('订阅授权失败:', e);
    }
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({ fail: () => identity.safeBack(1) });
  },

  // 分享给家人绑定（带长者 id 和姓名）
  onShareAppMessage() {
    const { elderId, elderName } = this.data;
    return {
      title: '父母签到我收到，遇事一键能求助',
      path: `/pages/family-bind/family-bind?elderId=${elderId || ''}&elderName=${encodeURIComponent(elderName || '')}`,
    };
  },

  // 返回首页
  goHome() {
    wx.switchTab({ url: '/pages/home/home' });
  },

  // 加载紧急联系人
  async loadContacts() {
    try {
      const contacts = await api.getEmergencyContacts();
      this.setData({ contacts: contacts || [] });
    } catch (err) {
      console.error('加载紧急联系人失败:', err);
      // 如果失败，显示默认提示
      this.setData({ contacts: [] });
    }
  },

  // 获取用户位置
  getUserLocation() {
    wx.getLocation({
      type: 'gcj02',
      highAccuracyExpireTime: 3000,
      success: (res) => {
        this.setData({
          userLocation: {
            lat: res.latitude,
            lng: res.longitude,
            accuracy: res.accuracy,
          },
        });
      },
      fail: () => {
        wx.showToast({ title: '请授权获取位置', icon: 'none' });
      },
    });
  },

  // ===== SOS 长按逻辑：按住满 3 秒才发报；轻点/误蹭不起倒数（解决"没长按也在计时"）=====
  // 按下进入"预按"，连续按住满 350ms 且未松手，才真正进入 3 秒倒数
  startSosPress() {
    if (this.data.isSending || this._sosPreStarted) return;
    this._sosFired = false;
    this._sosPreStarted = true;
    this._sosPreTimer = setTimeout(() => {
      this._sosPreTimer = null;
      this._beginSosCountdown();
    }, 350);
  },

  // 真正进入倒数：颜色由粉渐变到红，进度圈绕圈点亮
  _beginSosCountdown() {
    if (this.data.isSending || this._sosFired) return;
    this._sosActiveStarted = true;
    this.setData({
      sosActive: true,
      progress: 0,
      remainSec: 3,
      pressColor: '#ff9a86',
      pressColorLight: '#ffd0b8',
    });
    this._pressStart = Date.now();
    this._lastRemain = 3;
    const PINK = [255, 154, 134];  // 起始珊瑚橘
    const RED = [214, 62, 40];     // 终点深红（浅底上更醒目）
    this._pressTimer = setInterval(() => {
      const elapsed = Date.now() - this._pressStart;
      const p = Math.min(100, Math.floor(elapsed / 30)); // 3000ms → 100%
      const t = p / 100;
      // 颜色线性插值：粉 → 红
      const c = PINK.map((v, i) => Math.round(v + (RED[i] - v) * t));
      const cl = c.map((v) => Math.min(255, v + 40)); // 高光色
      const remain = Math.max(1, Math.ceil((3000 - elapsed) / 1000));
      this.setData({
        progress: p,
        remainSec: remain,
        pressColor: `rgb(${c[0]},${c[1]},${c[2]})`,
        pressColorLight: `rgb(${cl[0]},${cl[1]},${cl[2]})`,
      });
      // 每过一秒震动一下，提示还在按
      if (remain !== this._lastRemain) {
        this._lastRemain = remain;
        try { wx.vibrateShort({ type: 'light' }); } catch (e) { /* 老基础库忽略 */ }
      }
      if (p >= 100) {
        if (this._sosFired) return; // 防止多个计时器重复发报
        clearInterval(this._pressTimer);
        this._pressTimer = null;
        this._sosFired = true;
        this.sendEmergencyAlert();
      }
    }, 60);
  },

  // 松开 / 滑出：预按期内松手=纯轻点（不提示）；已起倒数但未满 3 秒=取消并复位
  endSosPress() {
    if (this._sosPreTimer) {
      clearTimeout(this._sosPreTimer);
      this._sosPreTimer = null;
    }
    if (!this._sosActiveStarted) {
      this._sosPreStarted = false;
      return;
    }
    if (this._pressTimer) {
      clearInterval(this._pressTimer);
      this._pressTimer = null;
    }
    this._sosActiveStarted = false;
    // 2026-11-25 修复：中途松手取消时必须把「预备中」标记一起清掉。
    // 原代码只清了计时器和 _sosActiveStarted，_sosPreStarted 一直是 true，
    // 导致之后每次 startSosPress() 都被首行拦截直接 return —— 表现为「长按再也没反应，发不出求助」。
    this._sosPreStarted = false;
    this.setData({
      sosActive: false,
      progress: 0,
      remainSec: 3,
      pressColor: '#ff9a86',
      pressColorLight: '#ffd0b8',
    });
    // 中途松手才提示（已触发的不再提示）
    if (!this._sosFired) {
      wx.showToast({ title: '需长按满 3 秒', icon: 'none' });
    }
  },

  // 发送紧急求助（免责声明已前置，长按满 3 秒即直接发，无弹窗闸口）
  sendEmergencyAlert() {
    const doSend = async () => {
      this.setData({ isSending: true });

      try {
        // 重新获取位置（带超时）；拿不到位置也不阻断求助发出
        const loc = await this.getLocationWithTimeout();

        const res = await api.sendEmergencyAlert({
          type: 'manual',
          lat: loc ? loc.lat : null,
          lng: loc ? loc.lng : null,
          address: '',
          // 2027-01-02：带上页面当前显示的服务门店（没绑店由后端按定位就近分配）
          store_id: this.data.storeId || undefined,
        });

        const alertId = res.alert_id;
        this.setData({ alertId });
        wx.showToast({ title: (res.message || '求助已发送'), icon: 'success' });
        if (alertId) {
          wx.navigateTo({ url: `/pages/emergency/status/status?alertId=${alertId}` });
        }
      } catch (err) {
        // 2026-11-25 修复：原弹窗只有「拨打120」一个动作，求助没发出去时用户除了打120没别的选择，
        // 被误读成「一按就提示打120」。改成先给重试，绑了家属的可直接呼叫家属，120 只作为最后兜底。
        const reason = (err && err.message) || '网络异常';
        const firstContact = (this.data.contacts || []).find((c) => c && c.phone);
        wx.showModal({
          title: '求助没发出去',
          content: '原因：' + reason + '\n点「重试发送」再试一次；已绑定紧急联系人的可直接呼叫家属。紧急情况请直接拨打 120 / 110 / 119。',
          confirmText: '重试发送',
          cancelText: firstContact ? '呼叫家属' : '拨打120',
          success: (res) => {
            if (res.confirm) {
              doSend();
            } else if (firstContact) {
              wx.makePhoneCall({ phoneNumber: String(firstContact.phone) });
            } else {
              wx.makePhoneCall({ phoneNumber: EMERGENCY_NUMBERS.ambulance });
            }
          }
        });
      } finally {
        this.setData({ countdown: 0, sosStarted: false });
        this.resetPressUi();
      }
    };

    // 免责声明已前置到首页，这里直接发报，长按满 3 秒即触发。
    doSend();
  },

  // 长按状态统一复位：弹声明/取消/发完都走这里，避免按钮卡在保持按住/发送中
  resetPressUi() {
    if (this._pressTimer) {
      clearInterval(this._pressTimer);
      this._pressTimer = null;
    }
    if (this._sosPreTimer) {
      clearTimeout(this._sosPreTimer);
      this._sosPreTimer = null;
    }
    this._sosPreStarted = false;
    this._sosActiveStarted = false;
    this.setData({
      isSending: false,
      sosActive: false,
      progress: 0,
      remainSec: 3,
      pressColor: '#ff9a86',
      pressColorLight: '#ffd0b8',
    });
  },

  // 带超时获取位置，失败返回 null（不阻断求助）
  getLocationWithTimeout() {
    return new Promise((resolve) => {
      let done = false;
      const finish = (val) => {
        if (!done) { done = true; resolve(val); }
      };
      wx.getLocation({
        type: 'gcj02',
        success: (res) => finish({ lat: res.latitude, lng: res.longitude }),
        fail: () => finish(null),
      });
      setTimeout(() => finish(null), 3000);
    });
  },

  // 启动实时追踪：统一委托 utils/emergency-tracking，避免两套实现漂移。
  // 正常链路里由 status 页按 alertId 启动；保留本方法供页面内直接发报的场景复用。
  startTracking(alertId) {
    tracking.start(alertId);
  },

  // 停止实时追踪
  stopTracking() {
    tracking.stop();
  },

  // 添加紧急联系人
  addContact() {
    wx.showModal({
      title: '添加紧急联系人',
      editable: true,
      placeholderText: '请输入联系人姓名',
      success: (res) => {
        if (res.confirm && res.content) {
          this.showAddContactModal(res.content);
        }
      },
    });
  },

  showAddContactModal(name) {
    wx.showModal({
      title: '输入电话',
      editable: true,
      placeholderText: '请输入手机号',
      success: async (res) => {
        if (res.confirm && res.content) {
          try {
            await api.addEmergencyContact({
              name: name,
              phone: res.content,
              relationship: '家属',
              priority: 0,
            });
            wx.showToast({ title: '添加成功', icon: 'success' });
            this.loadContacts();
          } catch (err) {
            wx.showToast({ title: err.message || '添加失败', icon: 'none' });
          }
        }
      },
    });
  },

  // 打电话
  callContact(e) {
    const phone = e.currentTarget.dataset.phone;
    wx.makePhoneCall({ phoneNumber: phone });
  },

  // 清理长按计时器
  // 2026-11-05：不再在这里调 wx.stopLocationUpdate() / wx.offLocationChange()。
  // 这两个是全局单例，会连带停掉 status 页正在跑的轨迹监听和待命定位。
  // 轨迹的启停统一由 status 页按生命周期管理。
  onUnload() {
    if (this._pressTimer) {
      clearInterval(this._pressTimer);
      this._pressTimer = null;
    }
    if (this._sosPreTimer) {
      clearTimeout(this._sosPreTimer);
      this._sosPreTimer = null;
    }
  },
});