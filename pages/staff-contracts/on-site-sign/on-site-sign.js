// pages/staff-contracts/on-site-sign/on-site-sign.js
// 员工端「现场代签」：家属人在现场，把员工手机递给家属，当场手写签名。
// 2026-11-15 新增。三条铁律：
//  1) 签名归属不变：签名落合同家属签署方（服务端凭证通道），员工只是发起人；
//  2) 员工身份零污染：本页不写任何 token 进 storage、不改 globalData/identity，
//     凭证只存页面内存（this._token），签完返回员工端一切照旧；
//  3) 凭证一次性 15 分钟有效，过期需员工重新发起。
const api = require('../../../utils/api');

Page({
  data: {
    step: 'start',        // start 发起 → sign 签署 → done 完成
    // 发起页入参
    contractId: '',
    hasSigner: false,     // 发起时是否已指定签署方
    signerName: '',
    elderName: '',
    contractNo: '',
    famName: '',          // 现场登记：家属姓名
    famPhone: '',         // 现场登记：家属手机号
    starting: false,
    // 签署页（凭证换取的合同信息）
    info: null,           // { contract_no,title,elder_name,signer_name,content,fileUrl,fileType,positions }
    contentText: '',
    agreed: false,
    // 签名板
    showSignPad: false,
    hasSignature: false,
    signing: false,
    // 完成页
    doneMsg: '',
    // 护理员环节（2026-12-04）：三方协议等含护理员签字方时，家属签完后进入 caregiver 步骤
    caregiverLabel: '',
  },

  onLoad(options) {
    if (!api.requireStaffLogin('on-site-sign')) return;
    this.setData({
      contractId: options.id || '',
      hasSigner: options.hasSigner === '1' || options.hasSigner === 'true',
      signerName: decodeURIComponent(options.signer || ''),
      elderName: decodeURIComponent(options.elder || ''),
      contractNo: decodeURIComponent(options.no || ''),
    });
    this._token = ''; // 一次性现场凭证：只在内存里，不落任何 storage
  },

  onUnload() {
    try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
  },

  // 从护理员签字页返回时自动刷新：护理员若已签完，服务端在护理员提交时已自动签齐生效
  onShow() {
    if (this.data.step === 'caregiver' && this._caregiver && this._caregiver.token) {
      this.checkCaregiverSigned();
    }
  },

  onFamName(e) { this.setData({ famName: e.detail.value }); },
  onFamPhone(e) { this.setData({ famPhone: e.detail.value }); },
  onAgree(e) { this.setData({ agreed: e.detail.value.length > 0 }); },

  // 第一步：员工点「开始现场签署」→ 服务端校验门店/状态，未指定签署方时现场登记建档 → 发一次性凭证
  async startOnSite() {
    if (this.data.starting) return;
    const family = {};
    if (!this.data.hasSigner) {
      const name = (this.data.famName || '').trim();
      const phone = (this.data.famPhone || '').trim();
      if (name.length < 2) { wx.showToast({ title: '请填写家属姓名（至少2个字）', icon: 'none' }); return; }
      if (!/^1\d{10}$/.test(phone)) { wx.showToast({ title: '请填写家属 11 位手机号', icon: 'none' }); return; }
      family.family_name = name;
      family.family_phone = phone;
    }
    this.setData({ starting: true });
    try {
      const res = await api.staffOnSiteToken(this.data.contractId, family);
      // request 已解包：{ token, expire_at, contract, caregiver? }
      if (res && res.token && res.contract) {
        this._token = res.token;
        // 护理员签字凭证（三方协议等才有）：存页面内存，不落 storage
        this._caregiver = res.caregiver || null;
        const c = res.contract || {};
        const content = String(c.content || '')
          .replace(/\{\{[^}]*\}\}/g, '＿＿＿')
          .replace(/#{2,}[^#\n]*#{2,}/g, '');
        this.setData({
          info: {
            contractNo: c.contract_no || this.data.contractNo,
            title: c.title || '合同',
            elderName: c.elder_name || this.data.elderName,
            signerName: c.signer_name || this.data.signerName,
            fileUrl: (c.contract_file && api.baseUrl) ? api.baseUrl + c.contract_file : '',
            fileType: c.file_type || '',
          },
          contentText: content,
          caregiverLabel: this._caregiver ? (this._caregiver.label || '护理员') : '',
          step: 'sign',
          starting: false,
        });
        wx.showToast({ title: '凭证已生成，请把手机交给家属', icon: 'none', duration: 2000 });
      } else {
        this.setData({ starting: false });
        wx.showToast({ title: (res && res.message) || '发起失败，请重试', icon: 'none' });
      }
    } catch (err) {
      this.setData({ starting: false });
      wx.showToast({ title: (err && err.message) || '发起失败，请重试', icon: 'none' });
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
    // 2026-11-23 修复：提交锁，防连点重复签署/重复派单
    if (this._submitting) return;
    if (!this.data.hasSignature) {
      wx.showToast({ title: '请先手写签名', icon: 'none' });
      return;
    }
    this._submitting = true;
    try {
      const ready = await this._waitCanvasReady();
      if (!ready) {
        wx.showToast({ title: '签名板未就绪，请重新点开始手写签字', icon: 'none' });
        return;
      }
      const info = this.data.info || {};
      const confirmed = await new Promise((resolve) => {
        wx.showModal({
          title: '签署前请确认',
          content: `我是「${info.elderName || '长者'}」的家属${info.signerName ? '（' + info.signerName + '）' : ''}，本人已阅读并同意本合同内容，现在手写签名。`,
          confirmText: '确认签署',
          cancelText: '取消',
          success: (r) => resolve(!!r.confirm),
          fail: () => resolve(false),
        });
      });
      if (!confirmed) return;
      this.setData({ signing: true });

      const tempFilePath = await new Promise((resolve, reject) => {
        wx.canvasToTempFilePath({
          canvas: this._canvas,
          x: 0, y: 0,
          width: this._canvas.width,
          height: this._canvas.height,
          destWidth: this._canvas.width,
          destHeight: this._canvas.height,
          success: (r) => resolve(r.tempFilePath),
          fail: () => reject(new Error('签名导出失败，请重新签名')),
        });
      });
      const base64 = await new Promise((resolve, reject) => {
        wx.getFileSystemManager().readFile({
          filePath: tempFilePath,
          encoding: 'base64',
          success: (fr) => resolve('data:image/png;base64,' + fr.data),
          fail: () => reject(new Error('签名读取失败，请重试')),
        });
      });

      const res = await api.submitOnSiteSign(this._token, {
        signature_image: base64,
        sign_remark: '现场代签（家属本人在场手写）',
        sign_device: (wx.getWindowInfo && wx.getWindowInfo().model) ||
          (wx.getSystemInfoSync && wx.getSystemInfoSync().model) || '',
        stroke_data: JSON.stringify((this._strokes || []).slice(0, 1500)),
      });
      // request 已解包：{ allSigned, cert_hash?, pendingParties? }
      if (res && (res.allSigned !== undefined)) {
        // 2026-12-04：家属签完若还有护理员待签，进入护理员环节而不是直接结束
        const nextStep = res.allSigned ? 'done' : (this._caregiver ? 'caregiver' : 'done');
        const doneMsg = res.allSigned
          ? '合同已全部签齐生效' + (res.dispatch && res.dispatch.ok === false ? '' : '，稍后自动生成派工单')
          : (this._caregiver ? '' : '家属已签字，等待其他签署方完成');
        this.setData({
          signing: false, showSignPad: false,
          step: nextStep,
          doneMsg: doneMsg,
        });
        this._canvas = null;
        this._ctx = null;
        this._canvasReady = false;
        try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
        wx.showToast({ title: '签署成功', icon: 'success' });
      } else {
        wx.showToast({ title: (res && res.message) || '签署失败', icon: 'none' });
      }
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '签署失败，请重试', icon: 'none' });
    } finally {
      this.setData({ signing: false });
      this._submitting = false;
    }
  },

  backToStaff() { wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/profile/profile' }) }); },

  // ===== 护理员签字环节（2026-12-04）：复用现成的 caregiver-sign 页与远程签字通道 =====
  // 护理员当场在本机签：跳转现成的免登录签字页，token 只经页面参数传递，不落 storage
  caregiverSignHere() {
    if (!this._caregiver || !this._caregiver.token) return;
    wx.navigateTo({ url: '/pages/contracts/caregiver-sign/caregiver-sign?token=' + encodeURIComponent(this._caregiver.token) });
  },

  // 转发远程签：复制 H5 签字链接（护理员微信里打开即可签，链路口径与后台转发一致）
  copyCaregiverLink() {
    if (!this._caregiver || !this._caregiver.url) return;
    wx.setClipboardData({
      data: this._caregiver.url,
      success: () => wx.showToast({ title: '链接已复制，可发给' + (this.data.caregiverLabel || '护理员'), icon: 'none' }),
    });
  },

  // 刷新护理员签署状态：已签署时 GET 接口返回 409「已签署」，此时合同已在服务端签齐生效
  async checkCaregiverSigned() {
    if (!this._caregiver || !this._caregiver.token) return;
    try {
      await api.getCaregiverSignInfo(this._caregiver.token);
      // 未签署：停留在护理员环节
    } catch (err) {
      const msg = (err && err.message) || '';
      if (msg.indexOf('已签署') >= 0) {
        this.setData({ step: 'done', doneMsg: '家属与' + (this.data.caregiverLabel || '护理员') + '均已签字，合同签齐生效' });
      }
    }
  },

  refreshCaregiverStatus() { this.checkCaregiverSigned(); },
});
