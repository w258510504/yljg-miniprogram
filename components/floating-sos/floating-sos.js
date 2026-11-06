// 悬浮紧急求助按钮组件
// - 水滴形 + 半透明红玻璃渐变 + 实体凸起手感
// - 按住拖动 = 挪位置（位置存 storage，跨页共享）
// - 轻点 = 进入求助页；长按满 3 秒 = 直接发出紧急求助（带进度倒数 + 震动反馈）
const api = require('../../utils/api');
const { EMERGENCY_NUMBERS } = require('../../utils/constants');

Component({
  data: {
    leftPct: 66,   // 相对视口宽度的百分比（右半偏内，右手大拇指区，不贴边不靠左）
    topPct: 62,    // 相对视口高度的百分比（下半部，不贴底不贴上）
    dragging: false,
    pressing: false,
    progress: 0,
    remainSec: 3,
    // 水滴填充色（粉起步，长按过程渐变到红）
    pressColor: 'rgba(255,150,160,0.8)'
  },

  lifetimes: {
    attached() {
      this.initPosition();
    },
    detached() {
      if (this._holdTimer) { clearTimeout(this._holdTimer); this._holdTimer = null; }
      if (this._pressTimer) { clearInterval(this._pressTimer); this._pressTimer = null; }
    }
  },

  methods: {
    // 初始化尺寸与位置
    initPosition() {
      const sys = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync());
      this.windowWidth = sys.windowWidth;
      this.windowHeight = sys.windowHeight;
      this.sizeRpx = 170;
      this.sizePx = sys.windowWidth / 750 * this.sizeRpx;

      const saved = wx.getStorageSync('floatingSosPos');
      if (saved && typeof saved.leftPct === 'number' && typeof saved.topPct === 'number') {
        this.setData({ leftPct: saved.leftPct, topPct: saved.topPct });
      } else {
        // 默认：右手大拇指区（右侧偏内、下半部，不贴边/不上/不靠左）
        const leftPx = this.windowWidth * 0.66 - this.sizePx / 2;
        const topPx = this.windowHeight * 0.62;
        this.setData({
          leftPct: this.clampPct(leftPx / this.windowWidth * 100),
          topPct: this.clampPct(topPx / this.windowHeight * 100)
        });
      }
    },

    clampPct(v) {
      return Math.min(100, Math.max(0, v));
    },

    clampPx(v, min, max) {
      return Math.min(max, Math.max(min, v));
    },

    onTouchStart(e) {
      const t = e.touches[0];
      this.startX = t.clientX;
      this.startY = t.clientY;
      this.moved = false;
      this._touchStart = Date.now();
      // 先进入"按住预备"：连续按住满 350ms 且未移动，才进入 3 秒倒数发报，
      // 避免手指一碰/轻微蹭到就触发倒计时（灵敏度过高问题）
      if (this._holdTimer) { clearTimeout(this._holdTimer); this._holdTimer = null; }
      this._holdTimer = setTimeout(() => {
        this._holdTimer = null;
        if (!this.moved && !this.data.dragging && !this._pressFired) {
          this.startPress();
        }
      }, 350);
    },

    onTouchMove(e) {
      const t = e.touches[0];
      const dx = t.clientX - this.startX;
      const dy = t.clientY - this.startY;
      // 移动超过 10px 判定为拖动 → 取消预备/长按，转为挪位置
      if (!this.moved && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
        this.moved = true;
        if (this._holdTimer) { clearTimeout(this._holdTimer); this._holdTimer = null; }
        this.cancelPress();
      }
      if (!this.moved) return;

      let leftPx = t.clientX - this.sizePx / 2;
      let topPx = t.clientY - this.sizePx / 2;
      leftPx = this.clampPx(leftPx, 8, this.windowWidth - this.sizePx - 8);
      topPx = this.clampPx(topPx, 8, this.windowHeight - this.sizePx - 8);

      this.setData({
        dragging: true,
        leftPct: leftPx / this.windowWidth * 100,
        topPct: topPx / this.windowHeight * 100
      });
    },

    onTouchEnd() {
      // 清理预备计时器
      if (this._holdTimer) { clearTimeout(this._holdTimer); this._holdTimer = null; }

      if (this.data.dragging) {
        // 拖动结束，保存位置
        wx.setStorageSync('floatingSosPos', {
          leftPct: this.data.leftPct,
          topPct: this.data.topPct
        });
        this.setData({ dragging: false });
        return;
      }

      // 长按已满 3 秒并触发发报：松手不再做任何跳转（避免重复进页）
      if (this._pressFired) {
        return;
      }

      if (this.data.pressing) {
        // 倒数期间松手（未满足 3 秒）→ 取消，提示需长按满 3 秒
        this.cancelPress();
        wx.showToast({ title: '需长按满 3 秒', icon: 'none' });
      } else {
        // 预备期内松手（轻点）→ 进入求助页
        wx.navigateTo({ url: '/pages/emergency/sos/sos' });
      }
    },

    // 开始长按：颜色由粉渐变到红，倒数 3→1，满 3 秒直接发报
    startPress() {
      // 防重入：已有计时器先清掉，避免多计时器叠加重复发报
      if (this._pressTimer) { clearInterval(this._pressTimer); this._pressTimer = null; }
      if (this.data.dragging || this._pressFired) return;
      this._pressFired = false;
      this.setData({
        pressing: true,
        progress: 0,
        remainSec: 3,
        pressColor: 'rgba(255,150,160,0.8)'
      });
      this._pressStart = Date.now();
      this._lastRemain = 3;
      const PINK = [255, 150, 160];  // 起始粉色（浅）
      const RED = [235, 90, 85];      // 终点红（亮红，不深）
      this._pressTimer = setInterval(() => {
        const elapsed = Date.now() - this._pressStart;
        const p = Math.min(100, Math.floor(elapsed / 30)); // 3000ms → 100%
        const t = p / 100;
        const c = PINK.map((v, i) => Math.round(v + (RED[i] - v) * t));
        const remain = Math.max(1, Math.ceil((3000 - elapsed) / 1000));
        this.setData({
          progress: p,
          remainSec: remain,
          pressColor: `rgba(${c[0]},${c[1]},${c[2]},0.9)`
        });
        // 每过一秒震动一下，提示还在按
        if (remain !== this._lastRemain) {
          this._lastRemain = remain;
          try { wx.vibrateShort({ type: 'light' }); } catch (e) { /* 老基础库忽略 */ }
        }
        if (p >= 100) {
          if (this._pressFired) return; // 防止多个计时器重复发报
          clearInterval(this._pressTimer);
          this._pressTimer = null;
          this._pressFired = true;
          this.setData({ pressing: false, progress: 0, remainSec: 3 });
          this.sendEmergencyAlert();
        }
      }, 60);
    },

    // 取消长按（拖动或中途松手未满足）
    cancelPress() {
      if (this._pressTimer) {
        clearInterval(this._pressTimer);
        this._pressTimer = null;
      }
      this.setData({
        pressing: false,
        progress: 0,
        remainSec: 3,
        pressColor: 'rgba(255,150,160,0.8)'
      });
    },

    // 直接发出紧急求助（长按满 3 秒触发）
    async sendEmergencyAlert() {
      if (this._firing) return; // 防止并发/重复发报
      // 首次使用：先进入求助页查看并确认《紧急呼叫免责声明》，确认后再呼叫
      if (!wx.getStorageSync('sosDisclaimerAck')) {
        this._pressFired = false;
        this.setData({ pressing: false, progress: 0, remainSec: 3 });
        wx.navigateTo({ url: '/pages/emergency/sos/sos' });
        return;
      }
      this._firing = true;
      try {
        const loc = await this.getLocationWithTimeout();
        const res = await api.sendEmergencyAlert({
          type: 'manual',
          lat: loc ? loc.lat : null,
          lng: loc ? loc.lng : null,
          address: ''
        });
        wx.showToast({ title: (res.message || '求助已发送'), icon: 'success' });
        const alertId = res.alert_id;
        if (alertId) {
          wx.navigateTo({ url: `/pages/emergency/status/status?alertId=${alertId}` });
        }
      } catch (err) {
        wx.showModal({
          title: '紧急求助',
          content: '求助未能发送：' + ((err && err.message) || '请检查网络') + '。请立即拨打120（急救）或110（报警）。',
          confirmText: '拨打120',
          cancelText: '关闭',
          success: (r) => {
            if (r.confirm) wx.makePhoneCall({ phoneNumber: EMERGENCY_NUMBERS.ambulance });
          }
        });
      } finally {
        this._firing = false;
      }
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
          fail: () => finish(null)
        });
        setTimeout(() => finish(null), 3000);
      });
    }
  }
});
