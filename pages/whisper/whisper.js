// pages/whisper/whisper.js · 悄悄话 AI 陪伴（语音优先 · 逐级降级）
// 规则：免费 3 分钟（服务端计时）；1元/3分钟、2元/6分钟续时；危机只提示找真人；方言识别+音色朗读+只聊不留痕
const { request } = require('../../utils/api');
const { wxPay } = require('../../utils/payment');
const voice = require('../../utils/voice');

let timer = null;       // 倒计时 interval
let pollTimer = null;   // 支付结果轮询

const SETTINGS_KEY = 'whisper_settings';

Page({
  data: {
    messages: [],
    draft: '',
    sending: false,
    scrollTo: '',
    sessionNo: '',
    remain: 180,
    remainText: '3:00',
    started: false,      // 是否已发出第一句（计时/建会话只在此为 true 后启动）
    expired: false,
    showTopup: false,
    selectedPlan: 2,
    paying: false,
    showHumanTip: false,
    msgSeq: 0,
    // 语音能力
    asrCloud: false,
    ttsCloud: false,
    pluginReady: false,
    dialect: 'zh_CN',
    voice: 'warm_sister',
    keepRecord: true,
    autoSpeak: true,
    dialects: [{ key: 'zh_CN', label: '普通话' }, { key: 'henan', label: '河南话' }, { key: 'anchui', label: '安徽话' }],
    voices: [],
    recording: false,
    showSettings: false,
    heroActive: false,     // 中央大按钮触碰高亮
    inputFocus: false,     // 无语音时聚焦输入框，键盘弹出可直接打字
    // 每日次数温和上限（后端护栏，前端只提示不拦）
    dailyUsed: 0,
    dailyLimit: 30,
    dailyRemaining: 30,
    dailyLimited: false,
  },

  onLoad() {
    this.loadSettings();
    this.loadVoiceConfig();
    this.loadUsage();
  },

  onUnload() {
    this.clearTimers();
    if (this._heroHoldTimer) { clearTimeout(this._heroHoldTimer); this._heroHoldTimer = null; }
    if (this._recogTimer) { clearTimeout(this._recogTimer); this._recogTimer = null; }
    try { wx.hideLoading(); } catch (e) {}
    voice.destroy();
  },

  onHide() {
    this.clearTimers();
    if (this._heroHoldTimer) { clearTimeout(this._heroHoldTimer); this._heroHoldTimer = null; }
    if (this._recogTimer) { clearTimeout(this._recogTimer); this._recogTimer = null; }
    try { wx.hideLoading(); } catch (e) {}
    if (this.data.recording) { this.setData({ recording: false }); voice.stopRecording(); }
  },

  onShow() {
    // 只有真正开聊过（started）才校准并恢复计时；仅进页面不启动
    if (this.data.started && this.data.sessionNo && !timer) {
      this.refreshStatus();
      this.startTicker();
    }
  },

  // 读本地设置（选一次就记住）
  loadSettings() {
    let s = {};
    try { s = wx.getStorageSync(SETTINGS_KEY) || {}; } catch (e) {}
    this.setData({
      dialect: s.dialect || 'zh_CN',
      voice: s.voice || 'warm_sister',
      keepRecord: s.keepRecord !== false,
      autoSpeak: s.autoSpeak !== false,
    });
  },

  // 拉语音能力配置 + 检测插件
  async loadVoiceConfig() {
    const cfg = await voice.getConfig();
    const pluginReady = !!voice.getPlugin();
    const voices = (cfg.voices && cfg.voices.length) ? cfg.voices : [
      { key: 'warm_sister', label: '邻家大姐' }, { key: 'calm_uncle', label: '稳重大哥' },
      { key: 'lively_grandma', label: '开朗奶奶' }, { key: 'local_elder', label: '本地老乡' },
    ];
    const dialects = (cfg.dialects && cfg.dialects.length) ? cfg.dialects : this.data.dialects;
    const update = {
      asrCloud: !!cfg.asrCloud, ttsCloud: !!cfg.ttsCloud,
      pluginReady, voices, dialects,
      voice: voices.some(v => v.key === this.data.voice) ? this.data.voice : (cfg.defaultVoice || 'warm_sister'),
    };
    this.setData(update);
    // 只加载语音能力，不建会话、不启动计时——进入页面绝不扣时间
  },

  clearTimers() {
    if (timer) { clearInterval(timer); timer = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  },

  // 拉今日用量（每日次数温和上限）：前端只提示，真正的拦截在后端
  async loadUsage() {
    try {
      const d = await request({ url: '/api/whisper/usage', method: 'GET' });
      if (!d) return;
      this.setData({
        dailyUsed: d.used || 0,
        dailyLimit: d.limit || 30,
        dailyRemaining: typeof d.remaining === 'number' ? d.remaining : (d.limit || 30),
        dailyLimited: !!d.limited,
      });
    } catch (e) { /* 拉不到就不提示，不影响聊天 */ }
  },

  // 去「我的心情记录」
  goMood() {
    wx.navigateTo({ url: '/pages/whisper-mood/mood' });
  },

  // 建会话（带方言/音色/留痕）——只在发出第一句时调用，绝不因进入页面而建
  async startSession(cfg) {
    cfg = cfg || this.data;
    try {
      const cached = wx.getStorageSync('userInfo') || {};
      const d = await request({
        url: '/api/whisper/start',
        method: 'POST',
        data: {
          openid: cached.openid || '',
          dialect: cfg.dialect, voice: cfg.voice, keepRecord: cfg.keepRecord,
        },
      });
      this.setData({ sessionNo: d.sessionNo, remain: d.remainSeconds || 180, started: true, expired: false });
      this.updateRemainText(d.remainSeconds || 180);
      this.startTicker();
    } catch (e) {
      wx.showModal({
        title: '开不开口？',
        content: (e && e.message) || '没能连上小暖，请稍后再试',
        showCancel: false,
      });
    }
  },

  startTicker() {
    if (timer) clearInterval(timer);
    timer = setInterval(() => {
      let r = this.data.remain - 1;
      if (r <= 0) {
        r = 0;
        this.clearTimers();
        this.setData({ remain: 0, expired: true });
        this.updateRemainText(0);
        this.setData({ showTopup: true });
      } else {
        this.setData({ remain: r });
        this.updateRemainText(r);
      }
    }, 1000);
  },

  updateRemainText(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    this.setData({ remainText: m + ':' + (s < 10 ? '0' : '') + s });
  },

  async refreshStatus() {
    if (!this.data.sessionNo) return;
    try {
      const d = await request({
        url: '/api/whisper/status?sessionNo=' + encodeURIComponent(this.data.sessionNo),
        method: 'GET',
      });
      const remain = d.remainSeconds || 0;
      this.updateRemainText(remain);
      if (remain <= 0) {
        this.clearTimers();
        this.setData({ remain: 0, remainText: '0:00', expired: true });
      } else {
        this.setData({ remain, expired: false });
      }
    } catch (e) { /* 校准失败不打断聊天 */ }
  },

  // ============ 语音：中央大按钮（短按播报 / 长按说话）============
  // 手指碰一下：语音播报引导语（节流5秒）；持续按住：350ms 后开始录音。
  // 这样"触碰引导"和"按住说话"互不冲突，且按钮点击永远有响应。
  onHeroTouchStart() {
    this._heroT0 = Date.now();
    this._heroLongPress = false;
    this.setData({ heroActive: true });
    this.speakHeroGuide();
    if (this._heroHoldTimer) clearTimeout(this._heroHoldTimer);
    this._heroHoldTimer = setTimeout(() => {
      this._heroLongPress = true;
      this.beginRecord();
    }, 350);
  },

  onHeroTouchEnd() {
    if (this._heroHoldTimer) { clearTimeout(this._heroHoldTimer); this._heroHoldTimer = null; }
    this.setData({ heroActive: false });
    if (this._heroLongPress) {
      this._heroLongPress = false;
      this.finishRecord();
    }
    // 短按只触发了引导播报，不录音——无对话、不计时
  },

  onHeroTouchCancel() {
    if (this._heroHoldTimer) { clearTimeout(this._heroHoldTimer); this._heroHoldTimer = null; }
    this.setData({ heroActive: false });
    if (this._heroLongPress) { this._heroLongPress = false; this.cancelRecord(); }
  },

  // 触碰播报引导语：走 voice.speak 三级降级；无 TTS 时震动+高亮兜底，绝无"点了没反应"
  speakHeroGuide() {
    const now = Date.now();
    if (this._lastHeroGuide && now - this._lastHeroGuide < 5000) return;
    this._lastHeroGuide = now;
    const GUIDE = '有什么心事，都可以跟小暖聊聊。不开心的事，说出来也会轻松些。按住我，就能跟我讲话。';
    const fallback = () => {
      try { wx.vibrateShort({ type: 'light' }); } catch (e) {}
      wx.showToast({ title: '按住我，就能跟小暖说话；也可以打字', icon: 'none', duration: 2200 });
    };
    voice.getConfig().then(cfg => {
      return voice.speak(GUIDE, cfg && cfg.defaultVoice, !!(cfg && cfg.ttsCloud));
    }).then(ok => { if (!ok) fallback(); }).catch(() => fallback());
  },

  // ============ 录音三件套（中央大按钮与底部按钮共用）============
  // 修复死路：无语音能力时不再只弹一句 toast，而是聚焦输入框 + 清晰可操作引导
  beginRecord() {
    if (this.data.expired || this.data.sending) {
      wx.showToast({ title: this.data.expired ? '时间到了，先续时' : '等小暖说完', icon: 'none' });
      return;
    }
    if (!this.data.asrCloud && !this.data.pluginReady) {
      // 门店未开通语音识别 → 自动聚焦输入框，键盘弹出可直接打字；给明确说明
      this.setData({ inputFocus: true });
      wx.showToast({ title: '这个门店还没开通语音，打字一样能聊', icon: 'none', duration: 2600 });
      return;
    }
    this.setData({ recording: true });
    this._recogPromise = voice.recordAndRecognize({
      dialect: this.data.dialect,
      asrCloud: this.data.asrCloud,
    }).catch((e) => {
      // 权限被拒等前置失败：立刻复位 recording，否则松手后 finishRecord 会直接 return
      this.setData({ recording: false });
      throw e;
    });
  },

  async finishRecord() {
    if (!this.data.recording) return;
    this.setData({ recording: false });
    voice.stopRecording();
    // 注意：这里不能用 showLoading({mask:true})。
    // 坑（2026-11-20 实测）：全屏遮罩会拦截所有触摸事件，一旦识别 Promise 挂起
    // 遮罩就撤不掉，页面上的"返回"按钮点不动，老人直接被困在页面里。
    // 改用无遮罩 loading，并加超时兜底保证遮罩一定消失。
    wx.showLoading({ title: '我在听…', mask: false });
    const self = this;
    if (this._recogTimer) clearTimeout(this._recogTimer);
    this._recogTimer = setTimeout(() => {
      try { wx.hideLoading(); } catch (e) {}
      if (self.data.sending) self.setData({ sending: false });
      wx.showToast({ title: '没听清，试试打字', icon: 'none' });
    }, 20000);
    try {
      const text = await this._recogPromise;
      wx.hideLoading();
      if (this._recogTimer) { clearTimeout(this._recogTimer); this._recogTimer = null; }
      if (text) this.sendText(text);
      else wx.showToast({ title: '没听清，再说一遍或直接打字', icon: 'none' });
    } catch (e) {
      wx.hideLoading();
      if (this._recogTimer) { clearTimeout(this._recogTimer); this._recogTimer = null; }
      const msg = (e && e.message) || '没听清，试试打字';
      if (e && e.needSetting) {
        this.promptRecordSetting(msg);
      } else {
        wx.showToast({ title: msg, icon: 'none', duration: 2500 });
      }
    }
  },

  // 麦克风被拒（曾点过"拒绝"，微信不会再弹授权框）→ 引导去设置里手动打开
  async promptRecordSetting(msg) {
    wx.showModal({
      title: '需要麦克风权限',
      content: (msg || '麦克风权限没打开') + '。点"去设置"打开麦克风，就能说话跟我聊天了。',
      confirmText: '去设置',
      cancelText: '用打字',
      success: async (res) => {
        if (!res.confirm) {
          this.setData({ inputFocus: true });
          wx.showToast({ title: '打字一样能聊', icon: 'none' });
          return;
        }
        const ok = await voice.openRecordSetting();
        if (ok) {
          wx.showToast({ title: '麦克风已开启，可以说话了', icon: 'none' });
        } else {
          wx.showToast({ title: '还没开启，先用打字吧', icon: 'none' });
          this.setData({ inputFocus: true });
        }
      },
      fail: () => { this.setData({ inputFocus: true }); },
    });
  },

  cancelRecord() {
    if (this.data.recording) {
      this.setData({ recording: false });
      voice.stopRecording();
    }
  },

  // 底部录音按钮（开聊后出现）：沿用长按说话
  onRecordStart() { this.beginRecord(); },
  onRecordEnd() { this.finishRecord(); },
  onRecordCancel() { this.cancelRecord(); },
  onInputBlur() { if (this.data.inputFocus) this.setData({ inputFocus: false }); },

  // ============ 文字输入 ============
  onInput(e) { this.setData({ draft: e.detail.value }); },

  send() {
    const text = (this.data.draft || '').trim();
    if (!text) return;
    this.setData({ draft: '' });
    this.sendText(text);
  },

  // 发送一句话（文字和语音都走这里）
  async sendText(text) {
    if (!text || this.data.sending || this.data.expired) return;
    // 关键：发出第一句之前才建会话、才开始计时。空内容/误进入/录音取消都不会走到这里。
    // 并发保护：多句同时进来时只建一次会话。
    if (!this.data.sessionNo) {
      if (this._starting) return;
      this._starting = true;
      wx.showLoading({ title: '小暖就来…', mask: false });
      try {
        await this.startSession(this.data);
      } finally {
        wx.hideLoading();
        this._starting = false;
      }
      if (!this.data.sessionNo) return; // 建会话失败，不发送、不计时
    }
    const seq = this.data.msgSeq + 1;
    const userMsg = { id: seq, role: 'user', content: text };
    const msgs = this.data.messages.concat([userMsg]);
    this.setData({ messages: msgs, sending: true, msgSeq: seq, scrollTo: 'msg-' + seq });

    const history = msgs.slice(-9, -1).map(m => ({ role: m.role, content: m.content }));
    try {
      const d = await request({
        url: '/api/whisper/chat',
        method: 'POST',
        data: { sessionNo: this.data.sessionNo, message: text, history },
      });
      if (d.expired || d.needTopup) {
        this.clearTimers();
        this.setData({ remain: 0, remainText: '0:00', expired: true, showTopup: true, sending: false });
        return;
      }
      // 每日次数温和上限：后端已拦，这里只把提示温和地显示出来
      if (d.dailyLimit) {
        const tipSeq = this.data.msgSeq + 1;
        this.setData({
          messages: this.data.messages.concat([{ id: tipSeq, role: 'assistant', content: d.limitTip || d.reply || '今天聊得有点多啦，先歇歇脚。' }]),
          msgSeq: tipSeq, sending: false, dailyLimited: true, scrollTo: 'msg-' + tipSeq,
        });
        return;
      }
      const aiSeq = this.data.msgSeq + 1;
      const aiMsgs = this.data.messages.concat([{ id: aiSeq, role: 'assistant', content: d.reply || '…' }]);
      this.setData({
        messages: aiMsgs, msgSeq: aiSeq, sending: false,
        showHumanTip: !!d.crisisFlag,
        scrollTo: 'msg-' + aiSeq,
      });
      if (typeof d.remainSeconds === 'number') {
        this.setData({ remain: d.remainSeconds });
        this.updateRemainText(d.remainSeconds);
      }
      // 同步今日剩余次数（顶部提示用）
      if (typeof d.dailyUsed === 'number') {
        this.setData({
          dailyUsed: d.dailyUsed,
          dailyRemaining: typeof d.dailyRemaining === 'number' ? d.dailyRemaining : this.data.dailyRemaining,
        });
      }
      // 自动朗读回复（音色/插件可用时）
      if (this.data.autoSpeak && d.reply) {
        voice.speak(d.reply, this.data.voice, this.data.ttsCloud);
      }
    } catch (e) {
      const aiSeq = this.data.msgSeq + 1;
      this.setData({
        messages: this.data.messages.concat([{ id: aiSeq, role: 'assistant', content: '（小暖没听清，再说一遍好吗）' }]),
        msgSeq: aiSeq, sending: false, scrollTo: 'msg-' + aiSeq,
      });
    }
  },

  // 点"再听一遍"
  playMsg(e) {
    const content = e.currentTarget.dataset.content || '';
    voice.speak(content, this.data.voice, this.data.ttsCloud);
  },

  // ============ 设置 ============
  openSettings() { this.setData({ showSettings: true }); },
  closeSettings() { this.setData({ showSettings: false }); },
  pickDialect(e) { this.setData({ dialect: e.currentTarget.dataset.key }); },
  pickVoice(e) {
    const k = e.currentTarget.dataset.key;
    this.setData({ voice: k });
    // 试听音色
    voice.speak('你好呀，我是小暖，挑我当你的声音好吗', k, this.data.ttsCloud);
  },
  toggleKeep(e) { this.setData({ keepRecord: !e.detail.value }); },
  toggleAuto(e) { this.setData({ autoSpeak: e.detail.value }); },

  saveSettings() {
    const s = {
      dialect: this.data.dialect, voice: this.data.voice,
      keepRecord: this.data.keepRecord, autoSpeak: this.data.autoSpeak,
    };
    try { wx.setStorageSync(SETTINGS_KEY, s); } catch (e) {}
    this.setData({ showSettings: false });
    voice.clearCache && voice.clearCache();
    if (this.data.started) {
      // 已开聊：方言/音色变更需重开会话（计时重新开始，符合口径）
      wx.showToast({ title: '设置好啦，重新聊', icon: 'success' });
      this.clearTimers();
      setTimeout(() => this.startSession(this.data), 400);
    } else {
      // 还没开聊：只存设置，绝不建会话、不启动计时
      wx.showToast({ title: '设置好啦', icon: 'success' });
    }
  },

  noop() {},

  // 清晰返回入口：退出当前聊天。
  // 加固点（2026-11-20）：①整段 try/catch，任何异常都不能吃掉返回动作；
  // ②navigateBack 带 fail 兜底，直接从二维码/外部进入时回首页；
  // ③先停掉识别与计时，避免页面留在后台继续跑。
  goBack() {
    try {
      this.clearTimers();
      if (this._heroHoldTimer) { clearTimeout(this._heroHoldTimer); this._heroHoldTimer = null; }
      if (this._recogTimer) { clearTimeout(this._recogTimer); this._recogTimer = null; }
      this.setData({ recording: false, heroActive: false });
      try { voice.stopRecording(); } catch (e) {}
      try { voice.destroy(); } catch (e) {}
    } catch (e) { /* 兜底：绝不影响返回 */ }
    try {
      const pages = getCurrentPages();
      if (pages.length > 1) {
        wx.navigateBack({
          delta: 1,
          fail: () => { wx.switchTab({ url: '/pages/home/home' }); },
        });
      } else {
        wx.switchTab({ url: '/pages/home/home' });
      }
    } catch (e) {
      wx.switchTab({ url: '/pages/home/home' });
    }
  },

  pickPlan(e) { this.setData({ selectedPlan: Number(e.currentTarget.dataset.plan) }); },
  closeTopup() { this.setData({ showTopup: false }); },

  // ============ 付费续时 ============
  async doTopup() {
    if (this.data.paying) return;
    this.setData({ paying: true });
    try {
      const order = await request({
        url: '/api/whisper/topup/create', method: 'POST',
        data: { sessionNo: this.data.sessionNo, amount: this.data.selectedPlan },
      });
      await wxPay({
        amount: this.data.selectedPlan,
        order_no: order.out_trade_no,
        body: order.body,
        source: 'whisper',
      });
      this.setData({ showTopup: false });
      wx.showLoading({ title: '正在续时…', mask: false });
      this.pollTopup(order.out_trade_no, 0);
    } catch (e) {
      this.setData({ paying: false });
      if (e && e.message && e.message.indexOf('取消') < 0) {
        wx.showToast({ title: e.message || '支付失败', icon: 'none' });
      }
    }
  },

  pollTopup(orderNo, count) {
    if (count > 15) {
      wx.hideLoading();
      this.setData({ paying: false });
      wx.showToast({ title: '续时确认中，请稍候', icon: 'none' });
      return;
    }
    request({
      url: '/api/whisper/topup/query?outTradeNo=' + encodeURIComponent(orderNo),
      method: 'GET',
    }).then(d => {
      if (d.payStatus === 'paid') {
        wx.hideLoading();
        this.setData({ paying: false, expired: false, remain: d.remainSeconds });
        this.updateRemainText(d.remainSeconds);
        this.startTicker();
        wx.showToast({ title: '时间加上啦，继续聊', icon: 'success' });
      } else {
        pollTimer = setTimeout(() => this.pollTopup(orderNo, count + 1), 1000);
      }
    }).catch(() => {
      pollTimer = setTimeout(() => this.pollTopup(orderNo, count + 1), 1000);
    });
  },
});
