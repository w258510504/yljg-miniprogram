// pages/emergency/sos/sos.js
const api = require('../../../utils/api');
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
    pressColor: '#ff8a9b',      // 当前按钮色（粉起步）
    pressColorLight: '#ffc2ca', // 高光色
    elderId: null,
    elderName: '',
  },

  onLoad() {
    const userInfo = api.getUserInfo() || {};
    this.setData({
      elderId: userInfo.id || null,
      elderName: userInfo.name || '',
    });
    this.loadContacts();
    this.getUserLocation();
    this.trySubscribeSOS();
  },

  // 首次进入求助页：主动弹出免责声明（确认后不再弹）
  onShow() {
    if (!wx.getStorageSync('sosDisclaimerAck')) {
      const dlg = this.selectComponent('#sosDisclaimer');
      if (dlg) dlg.open(null, null);
    }
  },

  // 查看完整免责声明
  goSosAgreement() {
    wx.navigateTo({ url: '/pages/agreement/agreement?type=sos' });
  },

  // 引导订阅 SOS 紧急求助提醒（一次性订阅，攒发送次数）
  async trySubscribeSOS() {
    try {
      const res = await api.getWxTemplates();
      const list = (res && res.list) || [];
      const sosTpl = list.find(t => t.key === 'sos');
      if (!sosTpl || !sosTpl.templateId) return; // 模板未配置，跳过
      const tmplIds = [sosTpl.templateId];
      const authRes = await api.subscribeMessage(tmplIds);
      const accepted = tmplIds.filter(tid => authRes[tid] === 'accept');
      if (accepted.length) {
        await api.reportSubscribe(accepted);
      }
    } catch (e) {
      console.error('订阅引导失败:', e);
    }
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/home' }) });
  },

  // 分享给家人绑定（带长者 id 和姓名）
  onShareAppMessage() {
    const { elderId, elderName } = this.data;
    return {
      title: '绑定家人，接收紧急求助提醒',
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

  // ===== SOS 长按逻辑：按住期间颜色由粉渐变到红，进度圈绕圈点亮 =====
  // 按下开始
  startSosPress() {
    if (this.data.isSending || this.data.sosActive) return;
    this._sosFired = false;
    this.setData({
      sosActive: true,
      progress: 0,
      remainSec: 3,
      pressColor: '#ff8a9b',
      pressColorLight: '#ffc2ca',
    });
    this._pressStart = Date.now();
    this._lastRemain = 3;
    const PINK = [255, 138, 155];  // 起始粉色
    const RED = [192, 57, 43];     // 终点深红（浅底上更醒目）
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

  // 松开 / 滑出：未满 3 秒则取消并复位为粉色
  endSosPress() {
    if (!this.data.sosActive) return;
    if (this._pressTimer) {
      clearInterval(this._pressTimer);
      this._pressTimer = null;
    }
    this.setData({
      sosActive: false,
      progress: 0,
      remainSec: 3,
      pressColor: '#ff8a9b',
      pressColorLight: '#ffc2ca',
    });
    // 中途松手才提示（已触发的不再提示）
    if (!this._sosFired) {
      wx.showToast({ title: '已松开，需长按满 3 秒', icon: 'none' });
    }
  },

  // 发送紧急求助（带免责声明闸口）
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
        });

        const alertId = res.alert_id;
        this.setData({ alertId });
        wx.showToast({ title: (res.message || '求助已发送'), icon: 'success' });
        if (alertId) {
          wx.navigateTo({ url: `/pages/emergency/status/status?alertId=${alertId}` });
        }
      } catch (err) {
        wx.showModal({
          title: '紧急求助',
          content: '求助未能发送：' + ((err && err.message) || '请检查网络') + '。请立即拨打120（急救）或110（报警）。',
          confirmText: '拨打120',
          cancelText: '关闭',
          success: (res) => {
            if (res.confirm) wx.makePhoneCall({ phoneNumber: EMERGENCY_NUMBERS.ambulance });
          }
        });
      } finally {
        this.setData({
          isSending: false,
          countdown: 0,
          sosStarted: false,
          sosActive: false,
          progress: 0,
          remainSec: 3,
          pressColor: '#ff8a9b',
          pressColorLight: '#ffc2ca',
        });
      }
    };

    // 未确认免责声明：先弹声明，确认后再发
    if (!wx.getStorageSync('sosDisclaimerAck')) {
      const dlg = this.selectComponent('#sosDisclaimer');
      if (dlg) {
        dlg.open(() => doSend(), () => { this._sosFired = false; });
        return;
      }
    }
    doSend();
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
  },
});