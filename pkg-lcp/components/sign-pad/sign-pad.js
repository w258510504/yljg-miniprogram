// 手写签名板（全屏横屏 · 与电子合同签署页同款实现）
// 说明：长护险的护理员签名 / 老人家属现场签字 / C 端确认签字 统一复用电子合同已验证的签名板逻辑：
//   ① 横屏整屏手写（wx.setPageOrientation landscape，页面 json 需 "pageOrientation": "auto"）；
//   ② 多次测量 canvas 尺寸（真机横屏完成时间不定，initCanvas 幂等，尺寸不变不清空笔迹）；
//   ③ 二次贝塞尔平滑 + lineWidth 7 + disable-scroll，防止页面滚动抢走 touchmove；
//   ④ 笔迹点序列（6px 抽稀）随签名一起提交，作为笔迹证据链（同合同 stroke_data）；
//   ⑤ 返回保留笔迹，下次打开自动重放；「清除重写」才作废。
// 用法：
//   <sign-pad id="cgSign" visible="{{signVisible}}" title="请护理员本人手写签名"
//             bind:confirm="onSignConfirm" bind:cancel="onSignCancel" />
//   确认后在 bind:confirm 的 e.detail 里拿到 { signature, stroke_data, device, ink_points }
//   父页面提交成功后调用 selectComponent('#cgSign').reset() 清空笔迹。
Component({
  properties: {
    visible: { type: Boolean, value: false, observer: 'onVisibleChange' },
    title: { type: String, value: '请本人在框内横屏手写签名' },
    tip: { type: String, value: '请写真实姓名，笔画清晰，将作为服务记录单存档' },
  },

  data: {
    hasSignature: false,
    exporting: false,
  },

  lifetimes: {
    attached() {
      this._strokes = [];
      this._lastX = null;
      this._lastY = null;
      this._midX = null;
      this._midY = null;
      this._lastRec = null;
    },
    detached() {
      try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
    },
  },

  pageLifetimes: {
    // 横竖屏切换后无条件重新测量，不能只在「未就绪」时算（合同页 2026-11-15 真机修复要点）
    resize() {
      if (this.data.visible) setTimeout(() => this.initCanvas(), 80);
    },
  },

  methods: {
    noop() {},

    onVisibleChange(v) {
      if (v) {
        this.setData({ exporting: false });
        try { wx.setPageOrientation({ orientation: 'landscape' }); } catch (e) { /* 不支持则保持竖屏 */ }
        // 多次测量：真机横屏完成时间不定；initCanvas 幂等，尺寸不变不会清空笔迹
        [80, 300, 700, 1200].forEach((ms) => setTimeout(() => {
          if (this.data.visible) this.initCanvas();
        }, ms));
      } else {
        // wx:if 销毁 canvas 节点后必须清空引用，否则快速重进时会指向旧节点导致导出失败
        this._canvasReady = false;
        this._canvas = null;
        this._ctx = null;
        this._lastX = this._lastY = this._midX = this._midY = null;
        this._lastRec = null;
        try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
      }
    },

    initCanvas() {
      const query = this.createSelectorQuery();
      query.select('#signCanvas').fields({ node: true, size: true }).exec((res) => {
        if (!res || !res[0] || !res[0].node) return;
        const w = Math.round(res[0].width);
        const h = Math.round(res[0].height);
        if (w < 50 || h < 50) return; // 旋转中尺寸未稳定，等下一次测量
        // 尺寸没变就不重设：改 canvas.width 会清空已写笔迹
        if (this._canvasReady && this._cssW === w && this._cssH === h) return;
        const saved = (this._strokes || []).slice();
        const canvas = res[0].node;
        const ctx = canvas.getContext('2d');
        let dpr = 2;
        try {
          if (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) dpr = wx.getWindowInfo().pixelRatio;
          else if (wx.getSystemInfoSync && wx.getSystemInfoSync().pixelRatio) dpr = wx.getSystemInfoSync().pixelRatio;
        } catch (e) { dpr = 2; }
        canvas.width = w * dpr;
        canvas.height = h * dpr;
        ctx.scale(dpr, dpr);
        ctx.strokeStyle = '#111111';
        ctx.fillStyle = '#111111';
        ctx.lineWidth = 7; // 原 4 太细，真机上老人看不清自己写的字
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        this._canvas = canvas;
        this._ctx = ctx;
        this._cssW = w;
        this._cssH = h;
        this._canvasReady = true;
        if (saved.length) this._replayStrokes(saved); // 旋转/重进后不丢已写笔迹
      });
    },

    // 笔迹重放：扁平点序列按「跨度过大视为断笔」分段
    _replayStrokes(points) {
      const ctx = this._ctx;
      if (!ctx || !points.length) return;
      const draw = (arr) => {
        if (!arr.length) return;
        if (arr.length < 2) {
          ctx.beginPath();
          ctx.arc(arr[0].x, arr[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
          ctx.fill();
          return;
        }
        ctx.beginPath();
        ctx.moveTo(arr[0].x, arr[0].y);
        for (let i = 1; i < arr.length; i++) ctx.lineTo(arr[i].x, arr[i].y);
        ctx.stroke();
      };
      let seg = [points[0]];
      for (let i = 1; i < points.length; i++) {
        const p = points[i], q = points[i - 1];
        if (Math.abs(p.x - q.x) + Math.abs(p.y - q.y) > 60) { draw(seg); seg = [p]; }
        else seg.push(p);
      }
      draw(seg);
    },

    onTouchStart(e) {
      if (!this._ctx) return;
      const t = e.touches[0];
      const ctx = this._ctx;
      this._lastX = t.x; this._lastY = t.y;
      this._midX = t.x;  this._midY = t.y;
      // 起笔先落一个圆点，轻点也有反馈
      ctx.beginPath();
      ctx.arc(t.x, t.y, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      this._strokes = this._strokes || [];
      this._strokes.push({ x: Math.round(t.x), y: Math.round(t.y), t: Date.now() });
      this._lastRec = { x: t.x, y: t.y };
    },

    onTouchMove(e) {
      if (!this._ctx || this._lastX == null) return;
      const t = e.touches[0];
      if (t.x === this._lastX && t.y === this._lastY) return; // 不再按距离抽稀，小位移也画
      const ctx = this._ctx;
      const midX = (this._lastX + t.x) / 2;
      const midY = (this._lastY + t.y) / 2;
      // 二次贝塞尔：以上一点为控制点、中点为终点，消除折线感
      ctx.beginPath();
      ctx.moveTo(this._midX, this._midY);
      ctx.quadraticCurveTo(this._lastX, this._lastY, midX, midY);
      ctx.stroke();
      this._midX = midX; this._midY = midY;
      this._lastX = t.x; this._lastY = t.y;
      // 渲染用全部点；证据链按 6px 抽稀控制体积，不影响书写流畅
      const rec = this._lastRec;
      if (!rec || Math.abs(t.x - rec.x) + Math.abs(t.y - rec.y) >= 6) {
        this._strokes = this._strokes || [];
        this._strokes.push({ x: Math.round(t.x), y: Math.round(t.y), t: Date.now() });
        this._lastRec = { x: t.x, y: t.y };
      }
      // 只在首次变 true 时 setData，避免每帧逻辑层↔渲染层通信造成真机卡顿
      if (!this.data.hasSignature) this.setData({ hasSignature: true });
    },

    onTouchEnd() {
      const ctx = this._ctx;
      if (ctx && this._lastX != null) {
        ctx.beginPath();
        ctx.moveTo(this._midX, this._midY);
        ctx.lineTo(this._lastX, this._lastY);
        ctx.stroke();
      }
      this._lastX = this._lastY = this._midX = this._midY = null;
    },

    clearSignature() {
      if (this._ctx) this._ctx.clearRect(0, 0, this._cssW, this._cssH);
      this._strokes = [];
      this._lastRec = null;
      this._lastX = this._lastY = this._midX = this._midY = null;
      if (this.data.hasSignature) this.setData({ hasSignature: false });
    },

    // 父页面提交成功后调用：清空笔迹（不隐藏，隐藏由父页面把 visible 置 false）
    reset() {
      this.clearSignature();
      this.setData({ exporting: false });
    },

    // 返回：收起由父页面控制（visible=false），笔迹保留，下次打开自动重放
    goBack() {
      this.triggerEvent('cancel');
    },

    // 确认签名：导出 PNG data URL + 笔迹点序列 + 设备型号（同电子合同提交字段）
    submitSign() {
      if (this.data.exporting) return;
      if (!this.data.hasSignature || !this._canvas) {
        wx.showToast({ title: '请先手写签名', icon: 'none' });
        return;
      }
      this.setData({ exporting: true });
      wx.canvasToTempFilePath({
        canvas: this._canvas,
        x: 0,
        y: 0,
        width: this._canvas.width,
        height: this._canvas.height,
        destWidth: this._canvas.width,
        destHeight: this._canvas.height,
        success: (r) => {
          wx.getFileSystemManager().readFile({
            filePath: r.tempFilePath,
            encoding: 'base64',
            success: (fr) => {
              let device = '';
              try {
                device = (wx.getWindowInfo && wx.getWindowInfo().model) ||
                  (wx.getSystemInfoSync && wx.getSystemInfoSync().model) || '';
              } catch (e) { device = ''; }
              const pts = (this._strokes || []).slice(0, 1500);
              this.setData({ exporting: false });
              this.triggerEvent('confirm', {
                signature: 'data:image/png;base64,' + fr.data,
                stroke_data: JSON.stringify(pts),
                device: device,
                ink_points: pts.length,
              });
            },
            fail: () => {
              this.setData({ exporting: false });
              wx.showToast({ title: '签名读取失败，请重试', icon: 'none' });
            },
          });
        },
        fail: () => {
          this.setData({ exporting: false });
          wx.showToast({ title: '签名导出失败，请重新签名', icon: 'none' });
        },
      }, this);
    },
  },
});
