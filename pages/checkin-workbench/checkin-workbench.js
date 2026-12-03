// 打卡工作台 · 谁有空谁打卡
// 2026-11-26 免接单：后台派单到公共池或个人后员工直接打卡；按提示做：签到(定位+拍照) → 填服务内容(打字/语音) → 签退
const api = require('../../utils/api');
const voice = require('../../utils/voice');

Page({
  data: {
    tab: 'todo',
    list: [],
    summary: {},
    loading: true,
    acting: false,
    filterKeyword: '',
    detail: null,          // 当前展开打卡的工单
    // 服务项目勾选（2026-11-27 国标）：签退前必选实际完成项目，随签退提交落 item_name
    showItemsPanel: false,
    pendingCheckoutId: null,
    contentText: '',       // 服务内容（打字 + 语音汇总）
    contentPhotos: [],     // 过程照片 base64
    recording: false,
    staffName: '',
  },

  onShow() {
    if (!api.checkStaffLogin || !api.checkStaffLogin()) {
      wx.showToast({ title: '请先以员工身份登录', icon: 'none' });
      setTimeout(() => wx.navigateTo({ url: '/pages/staff-login/staff-login?from=checkin-workbench' }), 900);
      return;
    }
    const info = wx.getStorageSync('staffInfo') || {};
    this.setData({ staffName: info.name || '员工' });
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh()).catch(() => wx.stopPullDownRefresh());
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.tab) return;
    this.setData({ tab, list: [], loading: true, detail: null });
    this.load();
  },

  statusQuery() {
    // 2026-11-27：accepted 是已派单待打卡，与 pending 同属待打卡；serving 才是进行中
    if (this.data.tab === 'todo') return 'pending,accepted,rejected';
    if (this.data.tab === 'doing') return 'serving';
    return 'done';
  },

  load() {
    this.setData({ loading: true });
    return api.staffDispatchList(this.statusQuery())
      .then((d) => {
        const kw = this.data.filterKeyword.trim();
        let list = (d && d.list) || [];
        // 2026-11-27 口径：日间照料（部门5）独立五节点打卡模块，领单池不出现日间照料单
        list = list.filter((r) => String(r.department_id || '') !== '5');
        if (kw) {
          list = list.filter((r) => [r.task_no, r.elder_name, r.items, r.staff_name]
            .some((v) => String(v || '').indexOf(kw) >= 0));
        }
        this.setData({
          list: list.map((r) => Object.assign({}, r, {
            planText: this.fmt(r.planned_at),
            checkinText: r.checkin_at ? this.fmt(r.checkin_at) : '',
            isPool: r.assign_mode === 'pool',
            poolText: r.assign_mode === 'pool' ? '公共池·谁有空谁打卡' : ('指派·' + (r.staff_name || '待定')),
            statusText: this.statusText(r.status),
            // 2026-11-26 免接单：派单后直接打卡，pending/accepted 都可签到
            canCheckIn: r.status === 'pending' || r.status === 'accepted',
            canCheckOut: r.status === 'serving',
            step: (r.status === 'pending' || r.status === 'accepted') ? 2 : (r.status === 'serving' ? 3 : 4),
          })),
          summary: (d && d.summary) || {},
          loading: false,
        });
      })
      .catch((e) => {
        this.setData({ loading: false });
        wx.showToast({ title: (e && e.message) || '工单加载失败', icon: 'none' });
      });
  },

  onKeyword(e) { this.setData({ filterKeyword: e.detail.value }); },
  search() { this.load(); },

  fmt(s) {
    if (!s) return '未定时间';
    const raw = String(s);
    // 2026-11-27：ISO 带 T/Z 原样解析（自动转本地时区），dash 替换只用于无 T 串（iOS 兼容）
    let d = /T/.test(raw) ? new Date(raw) : null;
    if (!d || isNaN(d.getTime())) d = new Date(raw.replace(/-/g, '/'));
    if (isNaN(d.getTime())) return raw.slice(0, 16);
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  statusText(s) {
    // 2026-11-26 免接单：不再出现"待领单/已领单"，派单后就是待打卡
    return ({ pending: '待打卡', accepted: '待打卡', serving: '服务中', done: '已完成',
      canceled: '已取消', rejected: '已退回' })[s] || s || '';
  },

  openDetail(e) {
    const id = Number(e.currentTarget.dataset.id);
    const row = this.data.list.find((r) => r.id === id);
    if (!row) return;
    this.setData({ detail: row, contentText: '', contentPhotos: [] });
  },
  closeDetail() { this.setData({ detail: null }); },

  // 步骤2：现场签到（定位 + 拍照）
  onCheckIn(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (this.data.acting) return;
    this._doCheckInFlow(id);
  },

  // 定位→拍照→签到 主流程（可重入，权限开好后自动续跑）
  _doCheckInFlow(id) {
    this.setData({ acting: true });
    wx.getLocation({
      type: 'gcj02',
      isHighAccuracy: true,
      success: (loc) => {
        wx.showLoading({ title: '正在拍照…', mask: true });
        this.takePhoto()
          .then((photo) => api.staffDispatchCheckIn(id, {
            gps_lng: loc.longitude,
            gps_lat: loc.latitude,
            checkin_photo: photo,
          }))
          .then(() => {
            wx.hideLoading();
            wx.showToast({ title: '签到成功，开始服务', icon: 'success' });
            // 签到成功自动切到「进行中」，避免工单从待打卡列表消失后找不到填写区
            this.setData({ acting: false, tab: 'doing' });
            this.load().then(() => {
              const row = this.data.list.find((r) => r.id === id);
              if (row) this.setData({ detail: row });
            });
          })
          .catch((err) => {
            wx.hideLoading();
            this.setData({ acting: false });
            wx.showToast({ title: (err && err.message) || '签到失败', icon: 'none' });
          });
      },
      fail: () => {
        this.setData({ acting: false });
        // 2026-11-28：权限被拒走统一四级引导（弹窗→小程序设置→手机系统设置），开好自动重试
        const auth = require('../../utils/authorize');
        auth.ensureLocation({ interactive: true }).then((ok) => {
          if (!ok) {
            wx.showModal({
              title: '拿不到定位',
              content: '签到要有位置记录才能在后台导出合规表。请确认手机定位开关已打开，到门口或窗边再试。',
              showCancel: false,
            });
            return;
          }
          this._doCheckInFlow(id);
        });
      },
    });
  },

  onContentInput(e) { this.setData({ contentText: e.detail.value }); },

  // 语音输入：调用现成的三级降级封装，识别结果追加到服务内容
  onVoice() {
    if (this.data.recording) return;
    this.setData({ recording: true });
    wx.showToast({ title: '开始说话…', icon: 'none' });
    voice.recordAndRecognize({ dialect: 'zh_CN', asrCloud: false, maxSeconds: 45 })
      .then((text) => {
        this.setData({
          recording: false,
          contentText: (this.data.contentText ? this.data.contentText + '；' : '') + String(text || ''),
        });
      })
      .catch((err) => {
        this.setData({ recording: false });
        const needSet = err && err.needSetting;
        wx.showModal({
          title: '语音没成',
          content: needSet ? '需要麦克风权限，请在右上角「…」-设置里打开后重试；也可以直接打字。'
            : ((err && err.message) || '没识别出来，直接打字也行'),
          showCancel: false,
        });
      });
  },

  // 过程照片（可多张）
  onAddPhoto() {
    const rest = 9 - this.data.contentPhotos.length;
    if (rest <= 0) { wx.showToast({ title: '最多 9 张', icon: 'none' }); return; }
    wx.chooseMedia({
      count: rest,
      mediaType: ['image'],
      sourceType: ['camera', 'album'],
      sizeType: ['compressed'],
      success: (res) => {
        const files = res.tempFiles || [];
        const photoCompress = require('../../utils/photo-compress');
        // 每张过程照先本地压缩再读 base64（后端 image-opt 再兜底）
        Promise.all(files.map((f) => photoCompress.compress(f.tempFilePath)
          .then((p) => new Promise((resolve) => {
            wx.getFileSystemManager().readFile({ filePath: p, encoding: 'base64',
              success: (r) => resolve('data:image/jpeg;base64,' + r.data), fail: () => resolve(null) });
          })).catch(() => null))).then((arr) => {
          this.setData({ contentPhotos: this.data.contentPhotos.concat(arr.filter(Boolean)) });
        });
      },
    });
  },
  onRemovePhoto(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const arr = this.data.contentPhotos.slice();
    arr.splice(idx, 1);
    this.setData({ contentPhotos: arr });
  },

  // 步骤3：签退（先勾选本次实际完成的服务项目[国标]，再完成照+服务内容一并提交）
  onCheckOut(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (this.data.acting) return;
    const content = this.data.contentText.trim();
    if (!content) {
      wx.showModal({ title: '还没填服务内容', content: '按提示写清楚这次做了什么（可以点语音说），后台导出要用。', showCancel: false });
      return;
    }
    this.setData({ showItemsPanel: true, pendingCheckoutId: id });
  },

  // 项目勾选确认 → 拍照 → 签退（service_items 随签退落 service_checkins.item_name）
  onItemsConfirm(ev) {
    const items = (ev && ev.detail && ev.detail.items) || [];
    const id = this.data.pendingCheckoutId;
    this.setData({ showItemsPanel: false, pendingCheckoutId: null, acting: true });
    wx.showLoading({ title: '正在提交…', mask: true });
    this.takePhoto()
      .then((photo) => api.staffDispatchCheckOut(id, {
        checkout_photo: photo,
        service_content: this.data.contentText.trim(),
        process_photos: this.data.contentPhotos,
        service_items: items,
      }))
      .then((d) => {
        wx.hideLoading();
        const mins = (d && d.duration_min) || 0;
        this.setData({ acting: false, detail: null, contentText: '', contentPhotos: [] });
        wx.showModal({
          title: '打卡完成',
          content: `本次服务 ${mins} 分钟，已记录 ${items.length} 项服务项目，服务内容和照片已回传，后台可导出合规表。`,
          showCancel: false,
        });
        this.setData({ tab: 'done' });
        this.load();
      })
      .catch((err) => {
        wx.hideLoading();
        this.setData({ acting: false });
        wx.showToast({ title: (err && err.message) || '签退失败', icon: 'none' });
      });
  },

  onItemsCancel() {
    this.setData({ showItemsPanel: false, pendingCheckoutId: null });
  },

  takePhoto() {
    return new Promise((resolve, reject) => {
      wx.chooseMedia({
        count: 1, mediaType: ['image'], sourceType: ['camera'],
        sizeType: ['compressed'], camera: 'back',
        success: (res) => {
          const photoCompress = require('../../utils/photo-compress');
          photoCompress.pickOneAndCompress(res)
            .then(resolve)
            .catch(() => reject({ message: '照片读取失败' }));
        },
        fail: (err) => reject({ message: /cancel/i.test(String(err && err.errMsg)) ? '已取消拍照' : '拍照失败' }),
      });
    });
  },

  callElder(e) {
    const phone = e.currentTarget.dataset.phone;
    if (phone) wx.makePhoneCall({ phoneNumber: String(phone) });
  },
});
