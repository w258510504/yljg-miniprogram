// 悬浮 AI 陪伴头像「小暖」· 首页引流入口
// - 会眨眼（CSS）+ 轻微浮动，引人好奇
// - 触碰/点击：弹出气泡 + 语音播报引导语，进入「说句悄悄话」页
// - 语音走 utils/voice.js 三级降级（云端TTS→微信插件→静默），绝不因无密钥报错
// - 位置固定左下角，与右下角的 SOS 悬浮球分列，互不遮挡
const voice = require('../../utils/voice');

const BUBBLE_KEY = 'companionBubbleSeen';   // 首次提示是否已展示（storage）
const GUIDE_TEXT = '觉得闷了？来找我聊聊，说句悄悄话吧。';

Component({
  data: {
    leftPct: 4,
    topPct: 72,
    hidden: false,
    floating: true,
    showBubble: false,
  },

  lifetimes: {
    attached() {
      this.initPosition();
      if (wx.getStorageSync('companionHidden')) this.setData({ hidden: true });
      // 首次进入且没见过气泡 → 3 秒后自动弹一次提示（不打扰，主动展示）
      if (!wx.getStorageSync(BUBBLE_KEY)) {
        this._bubbleTimer = setTimeout(() => {
          this.setData({ showBubble: true });
          this.speakGuide();
        }, 2600);
      }
    },
    detached() {
      if (this._bubbleTimer) { clearTimeout(this._bubbleTimer); this._bubbleTimer = null; }
      // 故意不调 voice.destroy()：让引导语音在跳转后继续播完，由 whisper 页统一释放
    }
  },

  methods: {
    initPosition() {
      const sys = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync());
      // 左下角：离底 250rpx（高于 tabBar 与 SOS 球），离左 20rpx
      const leftPx = sys.windowWidth / 750 * 20;
      const sizePx = sys.windowWidth / 750 * 128;
      const bottomPx = sys.windowWidth / 750 * 250 + 60; // 60 ≈ tabBar 安全区
      this.setData({
        leftPct: leftPx / sys.windowWidth * 100,
        topPct: (sys.windowHeight - sizePx - bottomPx) / sys.windowHeight * 100,
      });
    },

    // 触碰：首次弹气泡 + 语音播报（5 秒节流，避免反复念）
    onTouchStart() {
      if (!this.data.showBubble && !wx.getStorageSync(BUBBLE_KEY)) {
        this.setData({ showBubble: true });
      }
      this.speakGuide();
    },

    speakGuide() {
      const now = Date.now();
      if (this._lastSpeakAt && now - this._lastSpeakAt < 5000) return;
      this._lastSpeakAt = now;
      voice.getConfig().then(cfg => {
        return voice.speak(GUIDE_TEXT, cfg && cfg.defaultVoice, !!(cfg && cfg.ttsCloud));
      }).catch(() => {});
    },

    onTap() {
      wx.setStorageSync(BUBBLE_KEY, 1);
      this.setData({ showBubble: false });
      wx.navigateTo({ url: '/pages/whisper/whisper' });
    },

    dismiss() {
      wx.setStorageSync('companionHidden', 1);
      this.setData({ hidden: true, showBubble: false });
    },

    showAgain() {
      wx.removeStorageSync('companionHidden');
      this.setData({ hidden: false });
    },
  }
});
