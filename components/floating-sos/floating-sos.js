// 悬浮紧急求助按钮组件
// - 水滴形 + 半透明红玻璃渐变 + 实体凸起手感
// - 按住拖动 = 挪位置（位置存 storage，跨页共享）
// - 轻点 = 进入求助页；长按满 3 秒 = 直接发出紧急求助（带进度倒数 + 震动反馈）
const api = require('../../utils/api');
const { EMERGENCY_NUMBERS } = require('../../utils/constants');

Component({
  data: {
    leftPct: 78,   // 默认贴右下安全区（真实值由 initPosition 按屏幕尺寸动态计算）
    topPct: 82,    // 默认在底部 tabBar 之上，绝不压住列表正文
    dragging: false,
    hidden: false,     // 用户主动收起后置 true；重新显示由 showAgain 控制（持久化在 storage）
    pressing: false,
    progress: 0,
    remainSec: 3,
    // 实心填充色：品牌红起步，长按过程渐变到深红
    pressColor: '#f0442f'
  },

  lifetimes: {
    attached() {
      this.initPosition();
      // 用户可在任意页面点悬浮钮右上角 ✕ 收起；收起状态跨页共享，默认显示
      if (wx.getStorageSync('floatingSosHidden')) {
        this.setData({ hidden: true });
      }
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
      // 2026-11-14 第三轮：按老吴要求放大到 132rpx（「稍微再大一点点」）
      this.sizeRpx = 132;
      this.sizePx = sys.windowWidth / 750 * this.sizeRpx;

      // 位置版本号：v3 因悬浮球放大到 132rpx，旧缓存位置需重算避免贴边裁切
      const POS_VER = 3;
      const savedVer = wx.getStorageSync('floatingSosPosVer');
      if (savedVer !== POS_VER) {
        wx.removeStorageSync('floatingSosPos');
        wx.setStorageSync('floatingSosPosVer', POS_VER);
      }

      const saved = wx.getStorageSync('floatingSosPos');
      if (saved && typeof saved.leftPct === 'number' && typeof saved.topPct === 'number') {
        this.setData({ leftPct: saved.leftPct, topPct: saved.topPct });
      } else {
        // 默认：右下角安全区，位于底部 tabBar 之上，不遮挡列表首行/免费标签/价格
        const rightGap = sys.windowWidth / 750 * 24;      // 右边距 24rpx
        const bottomGap = sys.windowWidth / 750 * 150;   // 底部留 150rpx（tabBar + 间距）
        const leftPx = this.windowWidth - this.sizePx - rightGap;
        const topPx = this.windowHeight - this.sizePx - bottomGap;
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

    // 收起悬浮按钮（用户主动）：写入 storage，跨页生效
    dismiss() {
      wx.setStorageSync('floatingSosHidden', 1);
      this.setData({ hidden: true });
    },

    // 重新显示悬浮按钮
    showAgain() {
      wx.removeStorageSync('floatingSosHidden');
      this.setData({ hidden: false });
    },

    // 阻断子元素 touchstart 冒泡到父级按压/拖拽逻辑（收起按钮与重新显示按钮用）
    noop() {},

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
        pressColor: '#f0442f'
      });
      this._pressStart = Date.now();
      this._lastRemain = 3;
      const PINK = [217, 58, 43];   // 起始紧急红 #f0442f
      const RED = [160, 40, 30];     // 长按终点深红
      this._pressTimer = setInterval(() => {
        const elapsed = Date.now() - this._pressStart;
        const p = Math.min(100, Math.floor(elapsed / 30)); // 3000ms → 100%
        const t = p / 100;
        const c = PINK.map((v, i) => Math.round(v + (RED[i] - v) * t));
        const remain = Math.max(1, Math.ceil((3000 - elapsed) / 1000));
        this.setData({
          progress: p,
          remainSec: remain,
          pressColor: `rgb(${c[0]},${c[1]},${c[2]})`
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
        pressColor: '#f0442f'
      });
    },

  // 直接发出紧急求助（长按满 3 秒触发）
  // 2026-11-11：声明改为全局只展示一次（首次注册后 / 老用户首次打开求助页），
  // 且纯文字滚动阅读、无声音；紧急按钮这里不弹任何声明，保证「长按即发、零干扰」。
  async sendEmergencyAlert() {
    if (this._firing) return; // 防止并发/重复发报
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
        // 2026-11-25 修复：同 sos 页，求助失败先给重试，120 只作最后兜底
        wx.showModal({
          title: '求助没发出去',
          content: '原因：' + ((err && err.message) || '网络异常') + '\n点「重试发送」再试一次；情况紧急请拨打120。',
          confirmText: '重试发送',
          cancelText: '拨打120',
          success: (r) => {
            if (r.confirm) this.sendEmergencyAlert();
            else wx.makePhoneCall({ phoneNumber: EMERGENCY_NUMBERS.ambulance });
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
