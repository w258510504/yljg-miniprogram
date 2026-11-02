// 悬浮紧急求助按钮组件
// - 半透明红玻璃质感，拖动时变实
// - 按住拖动 = 挪位置（位置存 storage，跨页共享）；轻点 = 进入求助页
Component({
  data: {
    leftPct: 82,   // 相对视口宽度的百分比
    topPct: 62,    // 相对视口高度的百分比
    dragging: false
  },

  lifetimes: {
    attached() {
      this.initPosition();
    }
  },

  methods: {
    // 初始化尺寸与位置
    initPosition() {
      const sys = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync());
      this.windowWidth = sys.windowWidth;
      this.windowHeight = sys.windowHeight;
      this.sizeRpx = 120;
      this.sizePx = sys.windowWidth / 750 * this.sizeRpx;

      const saved = wx.getStorageSync('floatingSosPos');
      if (saved && typeof saved.leftPct === 'number' && typeof saved.topPct === 'number') {
        this.setData({ leftPct: saved.leftPct, topPct: saved.topPct });
      } else {
        // 默认：右侧、垂直偏下（避开底部 tabBar）
        const leftPx = this.windowWidth - this.sizePx - 16;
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
    },

    onTouchMove(e) {
      const t = e.touches[0];
      const dx = t.clientX - this.startX;
      const dy = t.clientY - this.startY;
      // 移动超过 8px 才算拖动，避免手指微抖误判
      if (!this.moved && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        this.moved = true;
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
      if (this.data.dragging) {
        // 拖动结束，保存位置
        wx.setStorageSync('floatingSosPos', {
          leftPct: this.data.leftPct,
          topPct: this.data.topPct
        });
        this.setData({ dragging: false });
      } else {
        // 未移动 = 轻点，进入求助页
        wx.navigateTo({ url: '/pages/emergency/sos/sos' });
      }
    }
  }
});
