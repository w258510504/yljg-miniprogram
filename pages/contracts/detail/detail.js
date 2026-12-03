// pages/contracts/detail/detail.js - 合同详情 + 手写签名签署
const api = require('../../../utils/api');

const TYPE_MAP = {
  pension_service: '养老服务协议',
  nursing: '老人护理服务合同',
  daycare: '日间照料日托合同',
  home_service: '上门服务包合同',
  custom: '其他/自主上传合同',
};
function statusText(s) {
  return { pending: '待签署', signed: '已签署', draft: '草稿', canceled: '已作废', expired: '已过期' }[s] || s;
}

Page({
  data: {
    id: '',
    contract: {},
    loading: true,
    hasSignature: false,
    remark: '',
    signing: false,
    showSignPad: false, // 是否展开全屏横屏手写签名遮罩（点“开始手写签字”后才显示）
    agreed: false,      // 是否已勾选“已阅读并理解合同条款”
    signPositionsText: '', // 多位置签字提示（如“2 处签字位（抬头页、结尾页）”）
    // 2026-12-01：居间协议家属签完后，向护理员转交签字的小程序码
    showCaregiverQr: false,
    caregiverQr: '',
    caregiverParty: '护理员',
    caregiverToken: '',
    caregiverFallback: '', // 小程序码不可用时的 H5 签字链接
  },

  onLoad(options) {
    this.setData({ id: options.id || '' });
    this.loadDetail();
  },

  // 2026-12-01：显示护理员签字小程序码（家属签完后转交）
  async showCaregiverQr() {
    const token = this.data.caregiverToken;
    if (!token) return;
    wx.showLoading({ title: '生成签字码…' });
    try {
      const res = await api.getCaregiverQrcode(token);
      wx.hideLoading();
      if (res && res.qrcode) {
        this.setData({ caregiverQr: res.qrcode, caregiverFallback: '', showCaregiverQr: true });
      } else if (res && res.fallbackUrl) {
        // 签字页还没提审发布时，微信不认小程序码 → 降级转交 H5 签字链接
        this.setData({ caregiverQr: '', caregiverFallback: res.fallbackUrl, showCaregiverQr: true });
      } else {
        wx.showModal({ title: '签字码暂不可用', content: (res && res.note) || '请把合同交给机构处理', showCancel: false });
      }
    } catch (e) {
      wx.hideLoading();
      wx.showToast({ title: (e && e.message) || '生成失败', icon: 'none' });
    }
  },
  closeCaregiverQr() { this.setData({ showCaregiverQr: false }); },
  saveCaregiverQr() {
    // 长按图片保存：这里给提示，具体保存由用户长按二维码图片操作
    wx.showToast({ title: '请长按二维码保存到相册', icon: 'none' });
  },
  copyCaregiverLink() {
    const url = this.data.caregiverFallback;
    if (!url) return;
    wx.setClipboardData({ data: url, success: () => wx.showToast({ title: '签字链接已复制，发给护理员即可', icon: 'none' }) });
  },

  // 跳转签署指引示例页（2026-11-15）
  goGuide() {
    wx.navigateTo({ url: '/pages/contracts/guide/guide' });
  },

  async loadDetail() {
    this.setData({ loading: true });
    try {
      // api.request 已解包，返回体就是合同对象本身
      const res = await api.getContractDetail(this.data.id);
      if (res && res.id) {
        const c = res;
        c.typeName = TYPE_MAP[c.template_type] || c.template_type;
        c.statusText = statusText(c.status);
        // 后台自主上传的合同文件（图片/PDF）：拼公网完整 URL
        c.fileUrl = (c.contract_file && api.baseUrl) ? api.baseUrl + c.contract_file : '';
        // 已盖章正式件（签名+机构章已落位合同）：拼公网完整 URL，家属可查看/下载
        c.archiveUrl = (c.archive_url && api.baseUrl) ? api.baseUrl + c.archive_url : '';
        // 机构电子公章（展示型，透明 PNG）：拼公网完整 URL，签完自动落款显示
        c.sealUrl = (c.seal_url && api.baseUrl) ? api.baseUrl + c.seal_url : '';
        // 多位置签字提示：本次签名将一次性落到合同的 N 处签字位
        let signPositionsText = '';
        const posLabels = { header: '抬头页', footer: '结尾页' };
        if (Array.isArray(res.my_sign_positions) && res.my_sign_positions.length) {
          const names = res.my_sign_positions.map(p => posLabels[p] || p);
          const uniq = [...new Set(names)];
          signPositionsText = `本电子签将一次性落到合同 ${uniq.length} 处签字位（${uniq.join('、')}），签一次即完成全部`;
        }
        // 每次重新加载都复位签署区（避免签名板残留/未就绪）
        this.setData({
          contract: c, loading: false, signPositionsText,
          showSignPad: false, agreed: false, hasSignature: false,
        });
      } else {
        this.setData({ loading: false });
        wx.showToast({ title: (res && res.message) || '加载失败', icon: 'none' });
      }
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: (e && e.message) || '网络异常', icon: 'none' });
    }
  },

  // 初始化手写签名画板。必须在签名面板渲染完成后调用（面板由 showSignPad 控制显隐）。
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

  // 勾选/取消“已阅读并理解合同条款”
  onAgree(e) {
    this.setData({ agreed: e.detail.value.length > 0 });
  },

  startSign() {
    if (!this.data.agreed) {
      wx.showToast({ title: '请先勾选“已阅读并理解合同条款”', icon: 'none' });
      return;
    }
    this._canvasReady = false;
    this._canvas = null;
    this._ctx = null;
    // 2026-11-19：不再无条件清空 _strokes。返回再进时要能恢复已签笔迹，
    // 只有首次进入（无缓存笔迹）才初始化空数组。真正“作废”只由 clearSignature 负责。
    if (!this._strokes) this._strokes = [];
    try { wx.setPageOrientation({ orientation: 'landscape' }); } catch (e) { /* 不支持则保持竖屏 */ }
    this.setData({ showSignPad: true }, () => {
      // 多次测量：真机横屏完成时间不定；initCanvas 内部幂等，尺寸不变不会清空笔迹
      [80, 300, 700, 1200].forEach(ms => setTimeout(() => this.initCanvas(), ms));
    });
  },

  // 2026-11-19 老吴反馈：返回按钮。收起签名板、转回竖屏，
  // 但保留 _strokes / hasSignature，下次点“开始手写签字”原笔迹自动重放，签名不作废。
  // 2026-11-23 修复：返回后 wx:if 会销毁 canvas 节点，必须把引用一并清空。
  // 否则快速重进时 this._canvas 仍指向已销毁的旧节点，点确认导出必失败（"确认没完成"）。
  goBack() {
    this.setData({ showSignPad: false });
    this._canvasReady = false;
    this._canvas = null;
    this._ctx = null;
    try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
  },

  // 兼容旧调用：closeSignPad 与 goBack 语义一致（收起但保留笔迹）
  closeSignPad() {
    this.goBack();
  },

  onResize() {
    // 横竖屏切换后无条件重新测量，不能只在「未就绪」时算
    if (this.data.showSignPad) setTimeout(() => this.initCanvas(), 80);
  },

  onUnload() {
    try { wx.setPageOrientation({ orientation: 'auto' }); } catch (e) { /* ignore */ }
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

  onRemark(e) {
    this.setData({ remark: e.detail.value });
  },

  // 预览上传的图片合同（点击放大）
  previewContractImage() {
    const url = this.data.contract.fileUrl;
    if (!url) return;
    wx.previewImage({ urls: [url], current: url });
  },

  // 打开上传的 PDF 合同（下载后用系统文档查看器打开）
  viewContractFile() {    const c = this.data.contract;
    if (!c.fileUrl) return;
    const ext = c.file_type === 'pdf' ? '.pdf' : '.jpg';
    const filePath = `${wx.env.USER_DATA_PATH}/contract_${this.data.id}${ext}`;
    wx.showLoading({ title: '打开中...' });
    wx.downloadFile({
      url: c.fileUrl,
      filePath,
      success: (res) => {
        wx.hideLoading();
        if (res.statusCode === 200) {
          wx.openDocument({
            filePath,
            showMenu: true,
            fail: () => wx.showToast({ title: '打开失败，请重试', icon: 'none' }),
          });
        } else {
          wx.showToast({ title: '文件获取失败', icon: 'none' });
        }
      },
      fail: () => {
        wx.hideLoading();
        wx.showToast({ title: '下载失败，请检查网络', icon: 'none' });
      },
    });
  },

  // 查看已盖章正式合同（签名+机构章已落位合同），下载后用系统文档查看器打开
  viewArchive() {
    const c = this.data.contract;
    if (!c.archiveUrl) return;
    const filePath = `${wx.env.USER_DATA_PATH}/contract_archive_${this.data.id}.pdf`;
    wx.showLoading({ title: '打开中...' });
    wx.downloadFile({
      url: c.archiveUrl,
      filePath,
      success: (res) => {
        wx.hideLoading();
        if (res.statusCode === 200) {
          wx.openDocument({
            filePath,
            showMenu: true,
            fail: () => wx.showToast({ title: '打开失败，请重试', icon: 'none' }),
          });
        } else {
          wx.showToast({ title: '文件获取失败', icon: 'none' });
        }
      },
      fail: () => {
        wx.hideLoading();
        wx.showToast({ title: '下载失败，请检查网络', icon: 'none' });
      },
    });
  },

  // 等 canvas 真正就绪：返回后快速重进时旧节点已销毁，须等新节点测量完成再导出。
  // 原来只判断 this._canvas 存在，拿到的是已销毁节点 → canvasToTempFilePath fail → "确认没完成"。
  _waitCanvasReady() {
    if (this._canvasReady && this._canvas) return Promise.resolve(true);
    this.initCanvas(); // 主动补一次测量，不被动等定时器
    return new Promise((resolve) => {
      let waited = 0;
      const tick = () => {
        if (this._canvasReady && this._canvas) return resolve(true);
        waited += 100;
        if (waited >= 1500) return resolve(false); // 1.5s 仍未就绪，明确报错而非静默卡死
        setTimeout(tick, 100);
      };
      setTimeout(tick, 100);
    });
  },

  async submitSign() {
    // 2026-11-23 修复：加提交锁。原实现从 showModal 到 canvas 导出全异步，
    // 用户连点"确认签署"会并发多次 api.signContract → 重复签署/派单/发分。
    if (this._submitting) return;
    if (!this.data.hasSignature) {
      wx.showToast({ title: '请先手写签名', icon: 'none' });
      return;
    }
    this._submitting = true;
    this.setData({ signing: true });
    try {
      const ready = await this._waitCanvasReady();
      if (!ready) {
        wx.showToast({ title: '签名板未就绪，请重新点开始手写签字', icon: 'none' });
        return;
      }
      // 2026-11-15 老吴定稿：签署前再核对一次长者姓名，防同名同姓签错。
      // 只多一次确认点击，不新开页面、不填额外信息；后端同样会校验合同归属。
      const _c = this.data.contract || {};
      const confirmed = await new Promise((resolve) => {
        wx.showModal({
          title: '签署前请核对',
          content: `本合同服务对象：${_c.elder_name || '未填写'}\n合同编号：${_c.contract_no || ''}\n\n请确认这是您家的长者，签署后即生效。`,
          confirmText: '确认是我家长者',
          cancelText: '再看看',
          success: (r) => resolve(!!r.confirm),
          fail: () => resolve(false),
        });
      });
      if (!confirmed) return;

      // canvas 导出 + 读文件 Promise 化，任何失败统一进 catch 提示，不再静默
      const tempFilePath = await new Promise((resolve, reject) => {
        wx.canvasToTempFilePath({
          canvas: this._canvas,
          x: 0,
          y: 0,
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

      const res = await api.signContract(this.data.id, {
        signature_image: base64,
        sign_remark: this.data.remark,
        sign_device: (wx.getWindowInfo && wx.getWindowInfo().model) ||
          (wx.getSystemInfoSync && wx.getSystemInfoSync().model) || '',
        stroke_data: JSON.stringify((this._strokes || []).slice(0, 1500)),
      });
      // api.request 已在 code=0 时 resolve(data)：签署成功的各个分支都带 id。
      // cert_hash 只有「全部签齐生效」才有；居间/多方协议第一次签（needMoreSign=true）没有，
      // 旧逻辑用 cert_hash 判成功会把「已签署待他人签」误报成签署失败（2026-11-21 修复）。
      if (res && res.id) {
        if (res.needMoreSign) {
          // 已签署，但还需护理员/合作商签字：给出转交提示 + 一键显示签字小程序码（2026-12-01）
          const parties = (res.pendingParties || []).map(p => p.label || p.party || '其他方').join('、') || '其他签署方';
          const cg = res.caregiverSign || {};
          this.setData({ caregiverToken: cg.token || '', caregiverParty: cg.party || parties });
          const withQr = !!cg.token;
          await new Promise((resolve) => {
            wx.showModal({
              title: '您已签署',
              content: '您的签名已完成。还需转交' + parties + '签字，全部签齐后合同才生效。' + (withQr ? '\n\n可点「显示签字码」，把二维码给' + parties + '扫码签字。' : ''),
              confirmText: withQr ? '显示签字码' : '我知道了',
              cancelText: '稍后再说',
              showCancel: withQr,
              success: (r) => { if (r.confirm && withQr) this.showCaregiverQr(); resolve(); },
              fail: () => resolve(),
            });
          });
          this.loadDetail();
        } else {
          wx.showToast({ title: '签署成功', icon: 'success' });
          setTimeout(() => { this.loadDetail(); }, 800);
        }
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
});
