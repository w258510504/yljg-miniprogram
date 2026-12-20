// pages/nfc-write/nfc-write.js
// 店长端 · 平安卡 NFC 写入（2026-12-14）
// 流程：选卡 → 后端取 scheme + NDEF 规范 → 贴卡写两条 Record(URI+AAR) → 回填 UID。
// 硬约束（微信官方文档 2026-07 核实）：
//  - NFC 读写仅 Android / 鸿蒙支持，iOS 微信不支持（getNdef / writeNdefMessage 均标 iOS 不支持）。
//  - NDEF 必须两条 Record：URI Record(weixin scheme) + AAR(android.com:pkg → com.tencent.mm)，
//    顺序先 URI 后 AAR；安卓靠 AAR 拉起微信，缺 AAR 会提示「当前页面无法访问」。
//  - writeNdefMessage 的 records：每项 tnf(number) + type/payload/id 均为 ArrayBuffer。
//  - 写卡前提：小程序后台已申请「NFC 标签调起小程序」能力并配 model_id（后端 nfc-write 接口负责）。
// iOS / 不支持机型一律拦截并引导扫卡片上的小程序码兜底，不让店长懵。
const api = require('../../utils/api');
const identity = require('../../utils/identity');

// ---------- 小工具：字符串 → ArrayBuffer（UTF-8，兼容微信 JSCore） ----------
function utf8ab(str) {
  const bytes = [];
  const s = unescape(encodeURIComponent(str));
  for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i) & 0xff);
  return new Uint8Array(bytes).buffer;
}

Page({
  // 阻止弹窗内点击冒泡到遮罩（避免误关闭）
  noop() {},

  data: {
    statusBarHeight: 20,
    role: 'guest',
    canWrite: false,
    // 卡片列表
    cards: [],
    loading: true,
    keyword: '',
    // 当前选中的卡
    cardId: 0,
    cardNo: '',
    cardStatus: '',
    // 写卡内容（后端返回）
    writeInfo: null,
    schemeMode: '',       // encrypted / plaintext
    schemeText: '',       // 展示用（截断）
    schemeFull: '',       // 完整 scheme，写卡用
    schemeNote: '',
    // 2026-12-19 写入信息选项：universal 通用 / peace 仅报平安 / service 仅护理员打卡
    writeMode: 'universal',
    writeModeTip: '写入后：家人/老人碰卡 → 报平安 +5 积分；护理员登录员工账号碰卡 → 识别老人与待办任务，确认签到/签退。',
    writeModeWarn: '',
    canPeace: false,
    canService: false,
    isIos: false,
    // 设备状态
    nfcSupported: false,
    nfcEnabled: false,
    deviceTip: '',
    // 写入过程
    writing: false,
    writeStep: '',        // 提示当前步骤
    writeResult: '',      // success / fail
    writeMsg: '',
    // 回填的 UID
    lastUid: '',
    // 扫码兜底：小程序码（iOS/无NFC手机扫它进报平安）
    showQr: false,
    qrImage: '',
    qrNote: '',
    qrCardNo: '',
  },

  onLoad() {
    let sys = {};
    try { sys = wx.getSystemInfoSync(); } catch (e) {}
    const id = identity.resolve();
    const isStaff = id.role === 'staff';
    const isCommunity = id.role === 'community';
    const isIos = String((sys && sys.platform) || '').toLowerCase() === 'ios';
    // 店长/社区可写；其余身份拦截
    if (!isStaff && !isCommunity) {
      wx.showModal({
        title: '无访问权限',
        content: '碰碰卡写入仅对门店店长和社区管理员开放，请用安卓手机登录店长/管理员账号后再写卡。',
        showCancel: false,
        success: () => identity.safeBack(),
      });
      return;
    }
    const initData = {
      statusBarHeight: sys.statusBarHeight || 20,
      role: isStaff ? 'staff' : 'community',
      isIos: isIos,
      canWrite: true,
    };
    if (isIos) initData.deviceTip = 'iPhone 不支持 NFC 写卡！请换安卓手机登录门店店长/管理员账号写入；或复制链接到电脑写卡器写入，或用卡片小程序码兜底。';
    this.setData(initData);
    this._checkNfc();
    this.loadCards();
  },

  onUnload() {
    this._stopDiscovery();
  },

  onHide() {
    this._stopDiscovery();
  },

  // ---------- NFC 能力检测 ----------
  _checkNfc() {
    // 2026-12-19 iOS 直接给明确提示：写卡必须用安卓手机
    if (this.data.isIos) {
      this.setData({
        nfcSupported: false,
        deviceTip: 'iPhone 不支持 NFC 写卡！请换安卓手机登录门店店长/管理员账号写入；或复制链接到电脑写卡器写入，或用卡片小程序码兜底。',
      });
      return;
    }
    // getNFCAdapter 在 iOS / 旧基础库上不存在
    if (typeof wx.getNFCAdapter !== 'function') {
      this.setData({
        nfcSupported: false,
        deviceTip: '当前微信版本或手机不支持 NFC 写入。写卡请用支持 NFC 的安卓手机登录门店店长/管理员账号；iPhone 不支持写卡，可用小程序码兜底。',
      });
      return;
    }
    try {
      const adapter = wx.getNFCAdapter();
      this._adapter = adapter;
      this.setData({ nfcSupported: true });
      // 部分机型有 isNfcEnabled / isNfcSupported
      if (typeof adapter.isNfcSupported === 'function') {
        adapter.isNfcSupported({
          success: (res) => {
            const ok = res && (res.isSupported !== undefined ? res.isSupported : res.supported);
            if (ok === false) {
              this.setData({ nfcSupported: false, deviceTip: '这台手机没有 NFC 功能，请用支持 NFC 的安卓手机，或扫码绑定。' });
            }
          },
          fail: () => {},
        });
      }
      if (typeof adapter.isNfcEnabled === 'function') {
        adapter.isNfcEnabled({
          success: (res) => {
            const on = res && (res.isEnabled !== undefined ? res.isEnabled : res.enabled);
            this.setData({ nfcEnabled: !!on });
            if (on === false) {
              this.setData({ deviceTip: '手机 NFC 开关没开，请在系统设置里打开 NFC 后再贴卡。' });
            }
          },
          fail: () => {},
        });
      }
    } catch (e) {
      this.setData({
        nfcSupported: false,
        deviceTip: 'NFC 初始化失败：' + ((e && e.errMsg) || '设备不支持') + '。可改用扫码绑定。',
      });
    }
  },

  // ---------- 拉卡片列表 ----------
  loadCards() {
    this.setData({ loading: true });
    return api.request(Object.assign({
      url: '/api/peace-card/cards',
      data: { keyword: this.data.keyword },
    }, api.pickToken()))
      .then((res) => {
        const list = (res && res.list) || (Array.isArray(res) ? res : []) || [];
        this.setData({
          cards: list,
          loading: false,
        });
      })
      .catch((err) => {
        this.setData({ loading: false });
        wx.showToast({ title: (err && err.message) || '卡片列表加载失败', icon: 'none' });
      });
  },

  onKeywordInput(e) {
    this.setData({ keyword: e.detail.value });
  },
  onSearch() {
    this.loadCards();
  },

  // ---------- 选卡 → 取写卡内容 ----------
  selectCard(e) {
    const id = Number(e.currentTarget.dataset.id) || 0;
    const card = this.data.cards.find(c => Number(c.id) === id);
    if (!card) return;
    this.setData({
      cardId: id,
      cardNo: card.cardNo || '',
      cardStatus: card.status || '',
      lastUid: card.nfcUid || '',
      writeInfo: null,
      writeResult: '',
      writeMsg: '',
      writeModeWarn: '',
    });
    this.loadWriteInfo(id, this.data.writeMode);
  },

  // 2026-12-19 切换写入信息：通用 / 仅报平安 / 仅护理员打卡 → 重新取对应 Scheme
  onWriteMode(e) {
    if (this.data.writing) return;
    const mode = (e.currentTarget.dataset.mode) || 'universal';
    if (mode === this.data.writeMode) return;
    this.setData({ writeMode: mode, writeResult: '', writeMsg: '', writeModeWarn: '' });
    if (this.data.cardId) this.loadWriteInfo(this.data.cardId, mode);
  },

  loadWriteInfo(cardId, writeMode) {
    if (!cardId) return;
    const mode = writeMode || this.data.writeMode || 'universal';
    wx.showLoading({ title: '生成写卡内容', mask: true });
    return api.request(Object.assign({
      url: '/api/peace-card/cards/' + cardId + '/nfc-write?mode=' + encodeURIComponent(mode),
    }, api.pickToken()))
      .then((res) => {
        wx.hideLoading();
        const scheme = (res && res.scheme) || '';
        const wm = (res && res.writeMode) || mode;
        const tipMap = {
          universal: '写入后：家人/老人碰卡 → 报平安 +5 积分（记入老人账户）；护理员登录员工账号碰卡 → 识别该老人与待办任务，确认签到/签退。',
          peace: '写入后：任何人碰卡都进入报平安，为老人报平安 +5 积分（记入老人账户，每天一次）。',
          service: '写入后：碰卡进入护理员打卡（未登录员工会提示先员工登录），识别该老人与待办任务，确认签到/签退。',
        };
        this.setData({
          writeInfo: res || null,
          schemeMode: (res && res.mode) || '',
          schemeText: scheme.length > 60 ? scheme.slice(0, 60) + '…' : scheme,
          schemeFull: scheme,
          schemeNote: (res && res.note) || '',
          writeMode: wm,
          writeModeTip: tipMap[wm] || tipMap.universal,
          writeModeWarn: (res && res.warning) || '',
          canPeace: !!(res && res.canPeace),
          canService: !!(res && res.canService),
        });
        if (!scheme) {
          wx.showToast({ title: '生成链接失败，检查后台 model_id', icon: 'none' });
        }
      })
      .catch((err) => {
        wx.hideLoading();
        wx.showToast({ title: (err && err.message) || '写卡内容获取失败', icon: 'none' });
      });
  },

  // ---------- 扫码兜底：出小程序码 ----------
  showQrcode(e) {
    const id = Number(e.currentTarget.dataset.id) || this.data.cardId;
    const card = this.data.cards.find(c => Number(c.id) === id);
    if (!id) return;
    wx.showLoading({ title: '生成小程序码', mask: true });
    this.setData({ showQr: true, qrImage: '', qrNote: '生成中…', qrCardNo: card ? card.cardNo : '' });
    api.request(Object.assign({
      url: '/api/peace-card/cards/' + id + '/qrcode',
    }, api.pickToken()))
      .then((res) => {
        wx.hideLoading();
        this.setData({
          qrImage: (res && res.qrcode) || '',
          qrNote: (res && res.note) || '',
        });
      })
      .catch((err) => {
        wx.hideLoading();
        this.setData({ qrNote: (err && err.message) || '生成失败' });
      });
  },

  closeQrcode() {
    this.setData({ showQr: false });
  },

  // 保存小程序码到相册（供打印）
  saveQrcode() {
    if (!this.data.qrImage) return;
    // base64 → 本地临时文件 → 存相册
    const fs = wx.getFileSystemManager();
    const tmp = wx.env.USER_DATA_PATH + '/peace-card-qr.png';
    const b64 = this.data.qrImage.replace(/^data:image\/\w+;base64,/, '');
    try {
      fs.writeFileSync(tmp, b64, 'base64');
      wx.saveImageToPhotosAlbum({
        filePath: tmp,
        success: () => wx.showToast({ title: '已保存到相册', icon: 'success' }),
        fail: () => wx.showToast({ title: '保存失败，请检查相册权限', icon: 'none' }),
      });
    } catch (e) {
      wx.showToast({ title: '保存失败', icon: 'none' });
    }
  },

  // 复制 scheme（给电脑写卡软件用）
  copyScheme() {
    if (!this.data.schemeFull) return;
    wx.setClipboardData({
      data: this.data.schemeFull,
      success: () => wx.showToast({ title: '链接已复制', icon: 'success' }),
    });
  },

  // ---------- 开始贴卡写入 ----------
  startWrite() {
    if (!this.data.canWrite) {
      wx.showToast({ title: '当前身份不能写卡', icon: 'none' });
      return;
    }
    if (!this.data.schemeFull) {
      wx.showToast({ title: '请先选一张卡', icon: 'none' });
      return;
    }
    if (!this.data.nfcSupported) {
      this.setData({ writeResult: 'fail', writeMsg: this.data.deviceTip || '当前设备不支持 NFC 写入' });
      return;
    }
    const adapter = this._adapter;
    if (!adapter) {
      this.setData({ writeResult: 'fail', writeMsg: 'NFC 未初始化，请重新进入页面' });
      return;
    }

    // 构造两条 NDEF Record：先 URI(scheme)，后 AAR(com.tencent.mm)
    const records = [
      { tnf: 0x01, type: utf8ab('U'), payload: utf8ab(this.data.schemeFull), id: utf8ab('') },
      { tnf: 0x04, type: utf8ab('android.com:pkg'), payload: utf8ab('com.tencent.mm'), id: utf8ab('') },
    ];

    this.setData({ writing: true, writeResult: '', writeStep: '请把平安卡贴到手机背面 NFC 感应区…', writeMsg: '' });

    // 贴卡监听：只注册一次，写到就停
    const onDiscovered = (res) => {
      // 从 techs 里挑 NDEF
      const techs = (res && res.techs) || [];
      if (techs.indexOf('NDEF') < 0 && techs.indexOf('Ndef') < 0) {
        this.setData({ writeStep: '这张卡不是 NDEF 格式，请用 NTAG213/215 空白卡' });
        return;
      }
      try {
        const ndef = adapter.getNdef();
        ndef.connect({
          tech: 'NDEF',
          success: () => {
            ndef.writeNdefMessage({
              records: records,
              success: () => {
                try { ndef.close(); } catch (e) {}
                this._stopDiscovery();
                this._onWriteSuccess(res);
              },
              fail: (err) => {
                try { ndef.close(); } catch (e) {}
                this._stopDiscovery();
                this._onWriteFail(err);
              },
            });
          },
          fail: (err) => {
            this._stopDiscovery();
            this._onWriteFail(err);
          },
        });
      } catch (e) {
        this._stopDiscovery();
        this._onWriteFail(e);
      }
    };

    this._onDiscovered = onDiscovered;
    if (typeof adapter.onDiscovered === 'function') adapter.onDiscovered(onDiscovered);

    if (typeof adapter.startDiscovery === 'function') {
      adapter.startDiscovery({
        success: () => {
          this.setData({ writeStep: '正在等待贴卡：把平安卡贴到手机背面…' });
        },
        fail: (err) => {
          this._stopDiscovery();
          this._onWriteFail(err);
        },
      });
    } else {
      this._stopDiscovery();
      this._onWriteFail({ errMsg: 'startDiscovery 不可用' });
    }
  },

  _onWriteSuccess(discoverRes) {
    // 读 UID（不同机型字段位置不同，尽力而为；读不到不影响写卡成功）
    let uid = '';
    try {
      const d = discoverRes || {};
      uid = d.id || d.uid || (d.nfcA && d.nfcA.id) || '';
      if (typeof uid === 'string' && uid.indexOf(',') >= 0) uid = uid.split(',').map(x => Number(x).toString(16).padStart(2, '0')).join('').toUpperCase();
      if (uid && typeof uid !== 'string') uid = String(uid);
    } catch (e) { uid = ''; }

    this.setData({
      writing: false,
      writeResult: 'success',
      writeStep: '',
      writeMsg: '写入成功！「' + this.data.cardNo + '」已写入：' + (this.data.writeMode === 'peace' ? '仅报平安' : (this.data.writeMode === 'service' ? '仅护理员打卡' : '通用（报平安 + 护理员打卡）')) + '。碰一下即可使用。',
      lastUid: uid || this.data.lastUid,
    });
    wx.showToast({ title: '写卡成功', icon: 'success' });

    // 回填 UID（失败不影响主流程）
    if (uid && this.data.cardId) {
      api.request(Object.assign({
        url: '/api/peace-card/cards/' + this.data.cardId + '/nfc-uid',
        method: 'POST',
        data: { nfcUid: uid },
      }, api.pickToken())).catch(() => {});
    }
    this.loadCards();
  },

  _onWriteFail(err) {
    const msg = (err && (err.errMsg || err.message)) || '未知错误';
    // 把官方错误码翻成人话
    let tip = msg;
    if (/13000/.test(msg)) tip = '这台手机不支持 NFC';
    else if (/13001/.test(msg)) tip = '手机 NFC 开关没开，先去系统设置打开';
    else if (/13019/.test(msg)) tip = 'NFC 权限被拒绝，请允许后重试';
    else if (/13016|13015|13014/.test(msg)) tip = '卡片没贴稳或卡类型不对，请用 NTAG213/215 空白卡重试';
    else if (/13024/.test(msg)) tip = '这张卡不支持写入，换 NTAG213/215 空白卡';
    else if (/13017/.test(msg)) tip = '写入失败，卡可能已锁定或容量不足';
    this.setData({
      writing: false,
      writeResult: 'fail',
      writeStep: '',
      writeMsg: tip + '。也可以扫卡片上的小程序码完成绑定。',
    });
  },

  _stopDiscovery() {
    try {
      if (this._adapter && typeof this._adapter.stopDiscovery === 'function') this._adapter.stopDiscovery({});
      if (this._adapter && typeof this._adapter.offDiscovered === 'function' && this._onDiscovered) {
        this._adapter.offDiscovered(this._onDiscovered);
      }
    } catch (e) {}
    this._onDiscovered = null;
  },

  // 取消写入
  cancelWrite() {
    this._stopDiscovery();
    this.setData({ writing: false, writeStep: '', writeMsg: '已取消，可重新贴卡' });
  },

  // 打开系统 NFC 设置
  openNfcSetting() {
    const adapter = this._adapter;
    if (adapter && typeof adapter.openSystemNfcSetting === 'function') {
      adapter.openSystemNfcSetting({});
    } else {
      wx.showToast({ title: '请到系统设置里打开 NFC', icon: 'none' });
    }
  },
});
