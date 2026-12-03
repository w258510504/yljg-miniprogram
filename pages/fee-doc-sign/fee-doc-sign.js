// pages/fee-doc-sign/fee-doc-sign.js
// 缴费/结算清单 独立签字（2026-12-03 新增）
// 与合同签字彻底解耦：客户凭后台发来的一次性 token 进入，
// 查看「民政系统下载的原始清单一页纸」（PDF 或 JPG/PNG，原版不改版式），
// 手写签名后回传，服务端只把签名叠加到签字栏生成已签件（图片原件输出 JPG，体积小）。
// 铁律：① token 只在内存，不写 storage、不改登录身份；② 免登录 noToken；③ 签名前置确认本人。
const api = require('../../utils/api');

const API_BASE = 'https://api.ysjbj.cn';

Page({
  data: {
    step: 'loading',      // loading → sign → done
    info: null,           // { docNo, title, docType, elderName, serviceMonth, signerName }
    agreed: false,
    showSignPad: false,
    hasSignature: false,
    signing: false,
    doneMsg: '',
    errMsg: '',
    viewUrl: '',          // 原版清单下载地址（公开 token 接口）
    originalKind: 'pdf',  // pdf / image
  },

  onLoad(options) {
    let token = options.token || '';
    if (!token && options.scene) {
      try { token = decodeURIComponent(options.scene); } catch (e) { token = options.scene; }
      const m = /token=([^&]+)/.exec(token);
      if (m) token = m[1];
    }
    this._token = String(token || '').trim();
    if (!this._token) {
      this.setData({ step: 'done', errMsg: '缺少签字凭证，请向机构重新获取清单签字链接。' });
      return;
    }
    this.loadDoc();
  },

  onUnload() {
    try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
  },

  onAgree(e) { this.setData({ agreed: e.detail.value.length > 0 }); },

  // 凭 token 拉清单摘要（免登录）
  async loadDoc() {
    try {
      const d = await api.getFeeDocSignInfo(this._token);
      this._doc = d;
      this._signRect = d.sign_rect || { xPct: 0.227, yPct: 0.467, wPct: 0.145 };
      const dt = d.doc_type === 'settlement_list' ? '结算清单' : '缴费清单';
      // 原版走公开 token 接口（兼容 PDF 与图片，避免静态路径鉴权问题）
      const kind = d.original_kind || 'pdf';
      const viewUrl = API_BASE + '/api/fee-docs/public/' + encodeURIComponent(this._token) + '/original';
      this.setData({
        step: 'sign',
        info: {
          docNo: d.doc_no || '',
          title: d.title || dt,
          docType: dt,
          elderName: d.elder_name || '',
          serviceMonth: d.service_month || '',
          signerName: d.signer_name || '',
        },
        viewUrl,
        originalKind: kind,
      });
    } catch (err) {
      const msg = (err && err.message) || '加载失败';
      this.setData({ step: 'done', errMsg: msg.indexOf('过期') >= 0 ? '签字链接已过期，请联系机构重新发送。' : msg });
    }
  },

  // 查看民政原始清单：PDF 用 openDocument，图片用 previewImage（原版一页纸不改）
  viewOriginal() {
    const url = this.data.viewUrl;
    if (!url) return;
    const isImage = this.data.originalKind === 'image';
    wx.showLoading({ title: '打开中...' });
    wx.downloadFile({
      url,
      success: (res) => {
        wx.hideLoading();
        if (res.statusCode === 200) {
          if (isImage) {
            wx.previewImage({ urls: [res.tempFilePath], current: res.tempFilePath,
              fail: () => wx.showToast({ title: '图片打开失败', icon: 'none' }) });
          } else {
            wx.openDocument({ filePath: res.tempFilePath, showMenu: true, fileType: 'pdf',
              fail: () => wx.showToast({ title: '打开失败，请重试', icon: 'none' }) });
          }
        } else {
          wx.showToast({ title: '文件获取失败', icon: 'none' });
        }
      },
      fail: () => { wx.hideLoading(); wx.showToast({ title: '下载失败，请检查网络', icon: 'none' }); },
    });
  },

  // ===== 手写签名板（复用 caregiver-sign 的成熟逻辑） =====
  initCanvas() {
    const query = wx.createSelectorQuery();
    query.select('#signCanvas').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return;
      const w = Math.round(res[0].width);
      const h = Math.round(res[0].height);
      if (w < 50 || h < 50) return;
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
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      this._canvas = canvas;
      this._ctx = ctx;
      this._cssW = w;
      this._cssH = h;
      this._canvasReady = true;
      if (saved.length) this._replayStrokes(saved);
    });
  },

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

  noop() {},

  startSign() {
    if (!this.data.agreed) {
      wx.showToast({ title: '请先勾选“我已阅读并确认清单内容”', icon: 'none' });
      return;
    }
    this._canvasReady = false;
    this._canvas = null;
    this._ctx = null;
    if (!this._strokes) this._strokes = [];
    try { wx.setPageOrientation({ orientation: 'landscape' }); } catch (e) { /* ignore */ }
    this.setData({ showSignPad: true }, () => {
      [80, 300, 700, 1200].forEach(ms => setTimeout(() => this.initCanvas(), ms));
    });
  },

  goBack() {
    this.setData({ showSignPad: false });
    this._canvasReady = false;
    this._canvas = null;
    this._ctx = null;
    try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
  },

  onResize() {
    if (this.data.showSignPad) setTimeout(() => this.initCanvas(), 80);
  },

  onTouchStart(e) {
    if (!this._ctx) return;
    const t = e.touches[0];
    const ctx = this._ctx;
    this._lastX = t.x; this._lastY = t.y;
    this._midX = t.x;  this._midY = t.y;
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
    if (t.x === this._lastX && t.y === this._lastY) return;
    const ctx = this._ctx;
    const midX = (this._lastX + t.x) / 2;
    const midY = (this._lastY + t.y) / 2;
    ctx.beginPath();
    ctx.moveTo(this._midX, this._midY);
    ctx.quadraticCurveTo(this._lastX, this._lastY, midX, midY);
    ctx.stroke();
    this._midX = midX; this._midY = midY;
    this._lastX = t.x; this._lastY = t.y;
    const rec = this._lastRec;
    if (!rec || Math.abs(t.x - rec.x) + Math.abs(t.y - rec.y) >= 6) {
      this._strokes = this._strokes || [];
      this._strokes.push({ x: Math.round(t.x), y: Math.round(t.y), t: Date.now() });
      this._lastRec = { x: t.x, y: t.y };
    }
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
    if (!this._ctx) return;
    this._ctx.clearRect(0, 0, this._cssW, this._cssH);
    this._strokes = [];
    this.setData({ hasSignature: false });
  },

  _waitCanvasReady() {
    if (this._canvasReady && this._canvas) return Promise.resolve(true);
    this.initCanvas();
    return new Promise((resolve) => {
      let waited = 0;
      const tick = () => {
        if (this._canvasReady && this._canvas) return resolve(true);
        waited += 100;
        if (waited >= 1500) return resolve(false);
        setTimeout(tick, 100);
      };
      setTimeout(tick, 100);
    });
  },

  // 从笔迹点算出裁剪框，导出「贴合笔迹」的签名图（避免横屏整屏空白被缩放进签字栏）
  _signatureBBox() {
    const pts = this._strokes || [];
    if (!pts.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = 24; // 笔迹四周留白（逻辑像素）
    return {
      x: Math.max(0, minX - pad),
      y: Math.max(0, minY - pad),
      w: Math.min(this._cssW, maxX + pad) - Math.max(0, minX - pad),
      h: Math.min(this._cssH, maxY + pad) - Math.max(0, minY - pad),
    };
  },

  // 提交签名：签前确认本人，服务端把签名叠加到原版 PDF 签字栏
  async submitSign() {
    if (this.data.signing) return;
    if (!this.data.hasSignature) { wx.showToast({ title: '请先手写签名', icon: 'none' }); return; }
    const info = this.data.info || {};
    const confirmed = await new Promise((resolve) => {
      wx.showModal({
        title: '签署前请确认',
        content: `本人已阅读并确认「${info.title || '清单'}」内容，现手写签名确认。`,
        confirmText: '确认签署', cancelText: '取消',
        success: (r) => resolve(!!r.confirm), fail: () => resolve(false),
      });
    });
    if (!confirmed) return;

    this.setData({ signing: true });
    try {
      const ready = await this._waitCanvasReady();
      if (!ready) { wx.showToast({ title: '签名板未就绪，请重新点开始签字', icon: 'none' }); this.setData({ signing: false }); return; }
      const bbox = this._signatureBBox() || { x: 0, y: 0, w: this._canvas.width, h: this._canvas.height };
      const dpr = this._canvas.width / this._cssW;
      const sx = Math.round(bbox.x * dpr), sy = Math.round(bbox.y * dpr);
      const sw = Math.round(bbox.w * dpr), sh = Math.round(bbox.h * dpr);
      const tempFilePath = await new Promise((resolve, reject) => {
        wx.canvasToTempFilePath({
          canvas: this._canvas,
          x: sx, y: sy, width: sw, height: sh,
          destWidth: sw, destHeight: sh,
          success: (r) => resolve(r.tempFilePath), fail: () => reject(new Error('签名导出失败，请重新签名')),
        });
      });
      const base64 = await new Promise((resolve, reject) => {
        wx.getFileSystemManager().readFile({
          filePath: tempFilePath, encoding: 'base64',
          success: (fr) => resolve('data:image/png;base64,' + fr.data),
          fail: () => reject(new Error('签名读取失败，请重试')),
        });
      });
      const res = await api.submitFeeDocSign(this._token, {
        signature_image: base64,
        signer_name: info.signerName || '',
        sign_remark: '客户在小程序确认清单',
        sign_device: (wx.getWindowInfo && wx.getWindowInfo().model) ||
          (wx.getSystemInfoSync && wx.getSystemInfoSync().model) || '',
        stroke_data: JSON.stringify((this._strokes || []).slice(0, 1500)),
      });
      this.setData({
        signing: false, showSignPad: false, step: 'done',
        doneMsg: '签字成功，已生成已签清单文件（原件为图片则为 JPG），可在机构后台查看与下载。',
      });
      this._canvas = null; this._ctx = null; this._canvasReady = false;
      try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
    } catch (err) {
      this.setData({ signing: false });
      wx.showToast({ title: (err && err.message) || '提交失败，请重试', icon: 'none' });
    }
  },

  closePage() {
    wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/profile/profile' }) });
  },
});
