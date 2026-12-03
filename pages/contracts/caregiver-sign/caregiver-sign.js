// pages/contracts/caregiver-sign/caregiver-sign.js
// 居间三方协议·护理员远程签字（2026-12-01 新增）
// 入口：后台/家属签完后生成的护理员签字链接 → 小程序码 scene 带 token 进来。
// 铁律：① token 只在页面内存，不写 storage、不改登录身份；② 免登录，走 noToken 接口；
//       ③ 签名落 contract_signers 护理员一方，与 H5 caregiver-sign.html 完全同一条链路。
const api = require('../../../utils/api');

Page({
  data: {
    step: 'loading',      // loading → sign → done
    info: null,           // { title, contractNo, elderName, partyLabel, positions, content }
    contentText: '',
    agreed: false,
    showSignPad: false,
    hasSignature: false,
    signing: false,
    doneMsg: '',
    errMsg: '',
  },

  onLoad(options) {
    // 小程序码 scene=token；也兼容直接 ?token= 传参
    let token = options.token || '';
    if (!token && options.scene) {
      try { token = decodeURIComponent(options.scene); } catch (e) { token = options.scene; }
      // scene 可能是 "token=xxx" 形式
      const m = /token=([^&]+)/.exec(token);
      if (m) token = m[1];
      // scene 上限 32 字符：后端传的是去掉首字母 S 的 32 位 hex，这里补回
      if (/^[0-9a-f]{32}$/.test(token)) token = 'S' + token;
    }
    this._token = String(token || '').trim();
    if (!this._token) {
      this.setData({ step: 'done', errMsg: '缺少签字凭证，请向机构重新获取护理员签字链接。' });
      return;
    }
    this.loadContract();
  },

  onUnload() {
    try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
  },

  onAgree(e) { this.setData({ agreed: e.detail.value.length > 0 }); },

  // 凭 token 拉合同摘要（免登录）
  async loadContract() {
    try {
      const res = await api.getCaregiverSignInfo(this._token);
      const d = res || {};
      const content = String(d.content || '')
        .replace(/\{\{[^}]*\}\}/g, '＿＿＿')
        .replace(/#{2,}[^#\n]*#{2,}/g, '');
      const posList = d.positions || [];
      const posText = posList.map(p => p === 'header' ? '合同抬头处' : '合同结尾处').join('、');
      this.setData({
        step: 'sign',
        info: {
          title: d.title || '居间三方协议',
          contractNo: d.contract_no || '',
          elderName: d.elder_name || '',
          partyLabel: d.party_label || '护理员',
          posTip: posList.length ? ('📍 签一次即落到合同 ' + posList.length + ' 处签字位（' + posText + '）') : '',
        },
        contentText: content,
      });
    } catch (err) {
      const msg = (err && err.message) || '加载失败';
      this.setData({ step: 'done', errMsg: msg.indexOf('过期') >= 0 ? '签字链接已过期，请联系机构重新生成。' : msg });
    }
  },

  // ===== 以下签名板逻辑复用 pages/contracts/detail（横屏整屏手写 + 笔迹证据链采集） =====
  // ===== 手写签名板 2026-11-15 真机体验修复 =====
  // 坑位：① 横屏后 vw/vh 不刷新，遮罩禁用 100vw/100vh，canvas 必须按实测尺寸重算；
  //       ② onResize 原来只在「未就绪」时重算 → 横屏晚于兜底定时器时 canvas 按竖屏尺寸
  //          初始化，右半屏坐标越界 → 写到第三个字就写不出来；
  //       ③ dx²+dy²<4 抽稀丢掉小位移点 → 笔画断、划不出来；
  //       ④ 每个 touchmove 都 setData → 逻辑层/渲染层高频通信，真机卡顿；
  //       ⑤ 无 disable-scroll → 手指书写被页面滚动抢走 touchmove。
  initCanvas() {
    const query = wx.createSelectorQuery();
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
      if (saved.length) this._replayStrokes(saved); // 旋转后不丢已写笔迹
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

  noop() {},

  startSign() {
    if (!this.data.agreed) {
      wx.showToast({ title: '请先勾选“已阅读并理解合同条款”', icon: 'none' });
      return;
    }
    // 2026-11-23 修复：进签名板先清旧引用（节点由 wx:if 控制，返回后已销毁）
    this._canvasReady = false;
    this._canvas = null;
    this._ctx = null;
    // 2026-11-19：不再无条件清空 _strokes，返回再进时恢复已签笔迹；作废只由 clearSignature 负责
    if (!this._strokes) this._strokes = [];
    try { wx.setPageOrientation({ orientation: 'landscape' }); } catch (e) { /* 不支持则保持竖屏 */ }
    this.setData({ showSignPad: true }, () => {
      // 多次测量：真机横屏完成时间不定；initCanvas 内部幂等，尺寸不变不会清空笔迹
      [80, 300, 700, 1200].forEach(ms => setTimeout(() => this.initCanvas(), ms));
    });
  },

  // 2026-11-19：返回按钮。收起签名板并转回竖屏，但保留笔迹，下次进入自动重放，签名不作废。
  // 2026-11-23 修复：wx:if 销毁 canvas 节点后必须清空引用，否则快速重进点确认
  // 会拿到已销毁节点，导出失败 → "确认没完成"。
  goBack() {
    this.setData({ showSignPad: false });
    this._canvasReady = false;
    this._canvas = null;
    this._ctx = null;
    try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
  },

  // 兼容旧调用
  closeSignPad() {
    this.goBack();
  },

  onResize() {
    // 横竖屏切换后无条件重新测量，不能只在「未就绪」时算
    if (this.data.showSignPad) setTimeout(() => this.initCanvas(), 80);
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
    if (!this._ctx) return;
    this._ctx.clearRect(0, 0, this._cssW, this._cssH);
    this._strokes = [];
    this.setData({ hasSignature: false });
  },

  previewContractImage() {
    const url = this.data.info && this.data.info.fileUrl;
    if (!url) return;
    wx.previewImage({ urls: [url], current: url });
  },

  viewContractFile() {
    const info = this.data.info;
    if (!info || !info.fileUrl) return;
    const ext = info.fileType === 'pdf' ? '.pdf' : '.jpg';
    const filePath = `${wx.env.USER_DATA_PATH}/onsite_${this.data.contractId}${ext}`;
    wx.showLoading({ title: '打开中...' });
    wx.downloadFile({
      url: info.fileUrl,
      filePath,
      success: (res) => {
        wx.hideLoading();
        if (res.statusCode === 200) {
          wx.openDocument({ filePath, showMenu: true, fail: () => wx.showToast({ title: '打开失败，请重试', icon: 'none' }) });
        } else {
          wx.showToast({ title: '文件获取失败', icon: 'none' });
        }
      },
      fail: () => { wx.hideLoading(); wx.showToast({ title: '下载失败，请检查网络', icon: 'none' }); },
    });
  },

  // 等 canvas 真正就绪（返回后快速重进时旧节点已销毁，须等新节点测量完成）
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

  // 提交签名：签前弹窗让家属确认本人身份，防员工代笔冒签
  async submitSign() {
    if (!this.data.agreed) { wx.showToast({ title: '请先勾选已阅读合同条款', icon: 'none' }); return; }
    if (this.data.signing) return;
    const name = ((this.data.info && this.data.info.partyLabel) || '').trim();
    if (!name) { wx.showToast({ title: '缺少签署人身份', icon: 'none' }); return; }
    this.setData({ signing: true });
    try {
      // 导出签名（复用签名板 canvas）
      const tempFilePath = await new Promise((resolve, reject) => {
        wx.canvasToTempFilePath({
          canvas: this._canvas, x: 0, y: 0,
          width: this._canvas.width, height: this._canvas.height,
          destWidth: this._canvas.width, destHeight: this._canvas.height,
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
      const res = await api.submitCaregiverSign(this._token, {
        signature_image: base64,
        signer_name: name,
        sign_remark: '护理员远程签字',
        sign_device: (wx.getWindowInfo && wx.getWindowInfo().model) ||
          (wx.getSystemInfoSync && wx.getSystemInfoSync().model) || '',
        stroke_data: JSON.stringify((this._strokes || []).slice(0, 1500)),
      });
      const allSigned = !!(res && res.allSigned);
      this.setData({
        signing: false, showSignPad: false, step: 'done',
        doneMsg: allSigned ? '合同已全部签齐生效，您可以关闭此页面。' : '您已签字，正在等待其他签署方完成。',
      });
      this._canvas = null; this._ctx = null; this._canvasReady = false;
      try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
      wx.showToast({ title: '签署成功', icon: 'success' });
    } catch (err) {
      this.setData({ signing: false });
      const msg = (err && err.message) || '提交失败，请重试';
      wx.showToast({ title: msg, icon: 'none' });
    }
  },
  backToStaff() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/profile/profile' }) }); },
});
