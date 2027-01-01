// 长护险 · 员工端：我的长护服务任务 + 上门签到/签退打卡 + 服务记录单（逐项勾选 + 双方签字）
// 数据走 /api/lcp-ops/my/tasks、/tasks/:id/checkin|checkout、/tasks/:id/record、/records/:id/onsite-sign
// 首屏进入会自动按员工账号绑定（或建档）长护护理员，派了单就能直接看到
const app = getApp();
const api = require('../../utils/api');
const photoCompress = require('../../utils/photo-compress');
const watermark = require('../utils/watermark');
const authUtil = require('../../utils/authorize');
const deviceEnv = require('../utils/device-env');
const offlineQueue = require('../../utils/offline-queue');
const lcpConfigCache = require('../utils/lcp-config-cache');

const STATUS_TEXT = {
  pending: '待派单',
  dispatched: '待上门打卡',
  in_progress: '服务中',
  done: '已完成',
  abnormal: '异常',
  cancelled: '已取消',
};

// 服务记录单确认状态（后端 lcp_service_records.status）
const RECORD_STATUS_TEXT = {
  pending_confirm: '待老人/家属签字确认',
  confirmed: '已签字确认',
  refused: '已拒签（门店处理中）',
};

Page({
  data: {
    tab: 'todo',            // todo 待服务 / doing 服务中 / done 已完成
    list: [],
    loading: true,
    acting: false,          // 防重复点
    staffName: '',
    storeName: '',
    caregiverName: '',
    caregiverId: 0,         // 长护护理员档案 id（单独授权主体）
    cgHasFace: true,        // 护理员本人是否已有人脸基准照（缺了顶部提示现场采集）
    consentOk: true,        // 合规单独授权（人脸/定位/影像）是否已签；未签顶部提示
    summary: { todo: 0, doing: 0, done: 0 },
    focusId: null,          // 刚签到成功的任务，突出显示
    // 2027-01-01 服务录音（可选留痕）：录音状态 + 记录单弹层内展示的录音列表
    audioRec: false,
    audioTaskId: 0,
    audioSec: 0,
    audioBusy: false,
    recAudios: [],
    // ---- 服务记录单弹层（fill 护理员填单 / sign 现场签字 / view 只读查看） ----
    showRec: false,
    recMode: 'fill',
    recTaskId: 0,
    recRecordId: 0,
    recInfo: {},
    recItems: [],
    recCheckedCount: 0,
    recCatalog: [],
    recCatalogNames: [],
    recNote: '',
    recDetail: null,
    recRevisionText: '',
    recSignerRole: 'elder',   // elder 老人本人 / family 家属
    recSignerName: '',
    recSignerRelation: '',
    recRefuseReason: '',
    relations: ['子女', '配偶', '其他'],
    recSubmitting: false,
    // 手写签名板（全屏横屏 · 同电子合同签名板）：护理员签名 / 现场签字
    cgSignVisible: false,
    cgSigned: false,
    onSiteSignVisible: false,
    onSiteSigned: false,
  },

  // 2026-12-19：入户服务卡碰卡落地/记录单页面可带 taskId + action 直接进入对应操作
  onLoad(options) {
    this._entry = options || {};
  },

  onShow() {
    if (!api.checkStaffLogin || !api.checkStaffLogin()) {
      // 与 staff-tasks 一致：先提示再跳登录，避免"刚登录又被踢"的错觉
      wx.showToast({ title: '请先以员工身份登录', icon: 'none' });
      setTimeout(() => wx.navigateTo({ url: '/pages/staff-login/staff-login?from=lcp-staff' }), 900);
      return;
    }
    const info = wx.getStorageSync('staffInfo') || {};
    this.setData({ staffName: info.name || '员工', storeName: info.storeName || '' });
    this.load();
    // #19 若有离线暂存的打卡记录，进入页面时补传并提示
    this._flushOfflineNotice();
    // #19 规则/阈值配置下发：有新版覆盖本地缓存，未变化或断网沿用本地缓存
    this._refreshConfig(info.storeId || info.store_id || 0);
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh()).catch(() => wx.stopPullDownRefresh());
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.tab) return;
    this.setData({ tab });
    this.renderTab();
  },

  // 拉取「我的全部长护任务」，本地按状态分组（一次请求拿全）
  load() {
    this.setData({ loading: true });
    return api.lcpMyTasks()
      .then((r) => {
        const rows = ((r && r.list) || []).map((t) => this.mapTask(t));
        this._all = rows;
        const cg = (r && r.caregiver) || null;
        this.setData({
          loading: false,
          caregiverName: (cg && cg.name) || '',
          caregiverId: (cg && cg.id) || 0,
          cgHasFace: cg ? !!cg.has_face_base : true,
          summary: {
            todo: rows.filter((x) => x.bucket === 'todo').length,
            doing: rows.filter((x) => x.bucket === 'doing').length,
            done: rows.filter((x) => x.bucket === 'done').length,
          },
        });
        // 2026-12-27 P0 合规：检查单独授权状态（未签顶部提示 + 打卡前引导）
        this._checkConsent(cg);
        // 2026-12-19：服务中任务加载过程记录（边做边点），再渲染当前页签
        // 2027-01-01：同时拉取进行中/已完成任务的服务录音（可选留痕）
        return this._refreshProcess(rows)
          .then(() => this._refreshAudios(rows))
          .then(() => {
            this.renderTab();
            this._handleEntry();
          });
      })
      .catch((err) => {
        this.setData({ loading: false, list: [] });
        if (err && err.code === 401) {
          wx.showToast({ title: '登录已过期，请重新登录员工账号', icon: 'none' });
        } else {
          wx.showToast({ title: (err && err.message) || '加载失败，请下拉重试', icon: 'none' });
        }
      });
  },

  renderTab() {
    const all = this._all || [];
    const tab = this.data.tab;
    const pm = this._procMap || {};
    const am = this._audioMap || {};
    this.setData({
      list: all.filter((x) => x.bucket === tab).map((x) => Object.assign({}, x, {
        proc: pm[x.id] || null,
        audios: am[x.id] || [],
        audioCount: (am[x.id] || []).length,
      })),
    });
  },

  // ===== 2027-01-01 服务录音（可选留痕）：拉列表 / 录音 / 上传 / 试听 / 删除 =====
  _refreshAudios(rows, force) {
    const need = (rows || []).filter((x) => force || x.status === 'in_progress' || x.status === 'done');
    if (!need.length) return Promise.resolve();
    if (!this._audioMap) this._audioMap = {};
    return Promise.all(need.map((t) => api.lcpTaskAudios(t.id)
      .then((d) => { this._audioMap[t.id] = (d && d.list) || []; })
      .catch(() => { if (!this._audioMap[t.id]) this._audioMap[t.id] = []; })));
  },
  _syncRecSheetAudios() {
    const tid = this.data.recTaskId;
    if (this.data.showRec && tid) {
      const locked = this.data.recMode === 'view' && this.data.recDetail && this.data.recDetail.status === 'confirmed';
      const list = ((this._audioMap || {})[tid] || []).map((a) => Object.assign({}, a, { canDelete: !locked }));
      this.setData({ recAudios: list });
    }
  },
  _ensureRecorder() {
    if (this._recMr) return this._recMr;
    const rm = wx.getRecorderManager();
    rm.onStop((res) => {
      if (this._audioTimer) { clearInterval(this._audioTimer); this._audioTimer = null; }
      const taskId = this._recTaskId || 0;
      const startedAt = this._recStartAt || Date.now();
      const tempPath = (res && res.tempFilePath) || '';
      const dur = Math.max(1, Math.round(((res && res.duration ? res.duration : (Date.now() - startedAt))) / 1000));
      this._recTaskId = 0;
      this.setData({ audioRec: false, audioTaskId: 0, audioSec: 0 });
      if (!tempPath) {
        this.setData({ audioBusy: false });
        wx.showToast({ title: '没有拿到录音文件，请重试', icon: 'none' });
        return;
      }
      if (dur < 2) {
        this.setData({ audioBusy: false });
        wx.showToast({ title: '录音太短（至少 2 秒），已取消', icon: 'none' });
        return;
      }
      this._uploadAudio(taskId, tempPath, dur, startedAt);
    });
    rm.onError((err) => {
      if (this._audioTimer) { clearInterval(this._audioTimer); this._audioTimer = null; }
      this._recTaskId = 0;
      this.setData({ audioRec: false, audioTaskId: 0, audioSec: 0, audioBusy: false });
      const msg = (err && err.errMsg) || '';
      if (/auth|permission|deny/i.test(msg)) {
        wx.showModal({
          title: '需要麦克风权限',
          content: '服务录音要用麦克风，请在设置里允许「录音」权限后再试',
          confirmText: '去设置',
          success: (r) => { if (r.confirm) wx.openSetting({}); },
        });
      } else {
        wx.showToast({ title: '录音失败：' + (msg || '请重试'), icon: 'none' });
      }
    });
    this._recMr = rm;
    return rm;
  },
  _stopAudioRecord() {
    try { if (this._recMr) this._recMr.stop(); } catch (e) {}
  },
  onAudioRecord(e) {
    const id = Number(e.currentTarget.dataset.id) || 0;
    if (!id || this.data.audioBusy) return;
    if (this.data.audioRec) {
      if (this.data.audioTaskId === id) this._stopAudioRecord();
      else wx.showToast({ title: '上一段录音还在进行中', icon: 'none' });
      return;
    }
    authUtil.ensureRecord({ interactive: true }).then((ok) => {
      if (!ok) return;
      let rm;
      try { rm = this._ensureRecorder(); } catch (err) {
        wx.showToast({ title: '当前微信版本不支持录音', icon: 'none' });
        return;
      }
      this._recTaskId = id;
      this._recStartAt = Date.now();
      this.setData({ audioRec: true, audioTaskId: id, audioSec: 0, audioBusy: false });
      try {
        rm.start({ duration: 300000, sampleRate: 16000, numberOfChannels: 1, encodeBitRate: 48000, format: 'mp3' });
      } catch (err) {
        this._recTaskId = 0;
        this.setData({ audioRec: false, audioTaskId: 0, audioBusy: false });
        wx.showToast({ title: '无法启动录音，请重试', icon: 'none' });
        return;
      }
      if (this._audioTimer) clearInterval(this._audioTimer);
      this._audioTimer = setInterval(() => {
        if (!this.data.audioRec || !this._recStartAt) return;
        this.setData({ audioSec: Math.floor((Date.now() - this._recStartAt) / 1000) });
      }, 500);
    });
  },
  _uploadAudio(taskId, tempPath, dur, startedAt) {
    if (!taskId) { this.setData({ audioBusy: false }); return; }
    this.setData({ audioBusy: true });
    wx.showLoading({ title: '上传录音…', mask: true });
    const finish = (ok) => {
      wx.hideLoading();
      this.setData({ audioBusy: false });
      return this._refreshAudios([{ id: taskId, status: 'done' }], true).then(() => {
        this.renderTab();
        this._syncRecSheetAudios();
      }).catch(() => {});
    };
    wx.getFileSystemManager().readFile({
      filePath: tempPath,
      encoding: 'base64',
      success: (r) => {
        const b64 = (r && r.data) || '';
        if (!b64) { finish(false); wx.showToast({ title: '读取录音文件失败', icon: 'none' }); return; }
        // 单段 4MB 上限（mp3 48kbps 约 5 分钟 ≈ 1.8MB；超过直接提示重录）
        if (b64.length > 5.6 * 1024 * 1024) { finish(false); wx.showToast({ title: '录音过大，请分段录（每段 5 分钟内）', icon: 'none' }); return; }
        let device = '';
        try { device = (wx.getSystemInfoSync() || {}).model || ''; } catch (e) {}
        api.lcpTaskAudioUpload(taskId, {
          audio: 'data:audio/mpeg;base64,' + b64,
          duration_sec: dur,
          recorded_at: new Date(startedAt || Date.now()).toISOString(),
          device: String(device).slice(0, 64),
          file_name: 'service-' + taskId + '-' + Date.now() + '.mp3',
        }).then((d) => {
          finish(true);
          wx.showToast({ title: '服务录音已保存（' + ((d && d.duration_sec) || dur) + ' 秒）', icon: 'success' });
        }).catch((err) => {
          finish(false);
          wx.showToast({ title: (err && err.message) || '录音上传失败，请重试', icon: 'none' });
        });
      },
      fail: () => { finish(false); wx.showToast({ title: '读取录音文件失败', icon: 'none' }); },
    });
  },
  onAudioPlay(e) {
    const id = Number(e.currentTarget.dataset.id) || 0;
    if (!id) return;
    if (this._audioCtx) { try { this._audioCtx.stop(); } catch (e) {} }
    wx.showLoading({ title: '加载录音…', mask: true });
    api.lcpAudioDownload(id).then((tmp) => {
      wx.hideLoading();
      if (!this._audioCtx) {
        this._audioCtx = wx.createInnerAudioContext();
        this._audioCtx.onError(() => wx.showToast({ title: '录音播放失败', icon: 'none' }));
      }
      this._audioCtx.src = tmp;
      this._audioCtx.play();
      wx.showToast({ title: '正在播放服务录音', icon: 'none' });
    }).catch((err) => {
      wx.hideLoading();
      wx.showToast({ title: (err && err.message) || '录音加载失败', icon: 'none' });
    });
  },
  onAudioDelete(e) {
    const id = Number(e.currentTarget.dataset.id) || 0;
    const taskId = Number(e.currentTarget.dataset.taskid) || 0;
    if (!id) return;
    wx.showModal({
      title: '删除这段服务录音？',
      content: '删除后无法找回；记录单被老人/家属签字确认后，录音存档不可再删除。',
      confirmText: '删除',
      success: (r) => {
        if (!r.confirm) return;
        api.lcpAudioDelete(id).then(() => {
          wx.showToast({ title: '已删除', icon: 'success' });
          return this._refreshAudios([{ id: taskId, status: 'done' }], true).then(() => {
            this.renderTab();
            this._syncRecSheetAudios();
          });
        }).catch((err) => wx.showToast({ title: (err && err.message) || '删除失败', icon: 'none' }));
      },
    });
  },
  onHide() {
    // 页面切走时把正在录的录音收尾（onStop 会照常触发上传）
    if (this.data.audioRec) this._stopAudioRecord();
  },
  onUnload() {
    if (this.data.audioRec) this._stopAudioRecord();
    if (this._audioTimer) { clearInterval(this._audioTimer); this._audioTimer = null; }
    if (this._audioCtx) { try { this._audioCtx.destroy(); } catch (e) {} this._audioCtx = null; }
  },

  // ===== 2026-12-19 第一期：服务中过程记录 + 入户服务卡落地直达 =====
  _refreshProcess(rows) {
    const doing = (rows || []).filter((x) => x.bucket === 'doing');
    if (!doing.length) return Promise.resolve();
    if (!this._procMap) this._procMap = {};
    return Promise.all(doing.map((t) => api.lcpTaskProcess(t.id)
      .then((d) => { this._procMap[t.id] = this._mapProc(d, t); })
      .catch(() => { /* 过程记录读取失败不阻断任务列表 */ })));
  },

  _mapProc(d, task) {
    d = d || {};
    const items = (d.items || []).map((x) => Object.assign({}, x, {
      done: !!x.done,
      doneTimeText: x.done ? this.fmtClock(x.done_at) : '',
      key: String(x.key || x.code || x.name || ''),
    }));
    return {
      taskId: task ? task.id : d.taskId,
      readOnly: !!d.readOnly,
      items: items,
      doneCount: Number(d.doneCount) || items.filter((x) => x.done).length,
      total: Number(d.total) || items.length,
    };
  },

  fmtClock(s) {
    if (!s) return '';
    const raw = String(s);
    let d = /T/.test(raw) ? new Date(raw) : null;
    if (!d || isNaN(d.getTime())) d = new Date(raw.replace(/-/g, '/'));
    if (isNaN(d.getTime())) return '';
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return p(d.getHours()) + ':' + p(d.getMinutes());
  },

  // 碰卡落地带参（taskId + action）：自动切页签并弹出确认签到/签退
  _handleEntry() {
    const en = this._entry;
    if (!en || !en.taskId) return;
    this._entry = null;
    const id = Number(en.taskId);
    const action = en.action || '';
    const task = (this._all || []).find((x) => x.id === id);
    if (!task) {
      wx.showToast({ title: '未找到该任务，可能已派给其他护理员', icon: 'none' });
      return;
    }
    const tab = task.canCheckIn ? 'todo' : (task.canCheckOut ? 'doing' : task.bucket);
    this.setData({ tab: tab }, () => {
      this.renderTab();
      if (action === 'checkin' && task.canCheckIn) {
        this.onCheckIn({ currentTarget: { dataset: { id: id } } });
      } else if (action === 'checkout' && task.canCheckOut) {
        this.onCheckOut({ currentTarget: { dataset: { id: id } } });
      }
    });
  },

  // 点一下：标记该服务项目「已完成」（服务端记时间戳）/ 再点撤销
  onToggleProc(e) {
    const id = Number(e.currentTarget.dataset.id);
    const key = e.currentTarget.dataset.key;
    if (this._procBusy) return;
    const task = (this._all || []).find((x) => x.id === id);
    const proc = (this._procMap || {})[id];
    if (!task || !proc || proc.readOnly) return;
    const it = (proc.items || []).find((x) => x.key === key);
    if (!it) return;
    this._procBusy = true;
    api.lcpTaskProcessSave(id, {
      key: it.key, code: it.code || null, name: it.name || '', planned: it.planned ? 1 : 0, done: !it.done,
    })
      .then((d) => {
        this._procBusy = false;
        this._procMap[id] = this._mapProc(d, task);
        this.renderTab();
        wx.showToast({ title: it.done ? '已撤销完成' : '已记录完成时间', icon: 'none' });
      })
      .catch((err) => {
        this._procBusy = false;
        wx.showToast({ title: (err && err.message) || '保存失败，请重试', icon: 'none' });
      });
  },

  // 拍过程水印照（选拍）：定位 + 带水印现场照，同时把该项目标记完成
  onProcPhoto(e) {
    const id = Number(e.currentTarget.dataset.id);
    const key = e.currentTarget.dataset.key;
    if (this._procBusy) return;
    const task = (this._all || []).find((x) => x.id === id);
    const proc = (this._procMap || {})[id];
    if (!task || !proc || proc.readOnly) return;
    const it = (proc.items || []).find((x) => x.key === key);
    if (!it) return;
    this._curTask = task;
    this._procBusy = true;
    wx.showLoading({ title: '定位中…', mask: true });
    const onLoc = (loc) => {
      const gpsText = loc.latitude.toFixed(5) + ',' + loc.longitude.toFixed(5);
      wx.showLoading({ title: '拍过程照…', mask: true });
      this.takePhoto('服务过程·' + it.name, gpsText)
        .then((photo) => {
          wx.showLoading({ title: '保存过程照…', mask: true });
          return api.lcpTaskProcessSave(id, {
            key: it.key, code: it.code || null, name: it.name || '', planned: it.planned ? 1 : 0, done: true, photo: photo,
          });
        })
        .then((d) => {
          wx.hideLoading();
          this._procBusy = false;
          this._procMap[id] = this._mapProc(d, task);
          this.renderTab();
          wx.showToast({ title: '过程照已保存', icon: 'success' });
        })
        .catch((err) => {
          wx.hideLoading();
          this._procBusy = false;
          wx.showToast({ title: (err && err.message) || '过程照保存失败', icon: 'none' });
        });
    };
    wx.getLocation({
      type: 'gcj02',
      isHighAccuracy: true,
      success: onLoc,
      fail: () => {
        wx.hideLoading();
        authUtil.ensureLocation({ interactive: true }).then((ok) => {
          if (!ok) {
            this._procBusy = false;
            wx.showModal({ title: '拍不了过程照', content: '没有拿到定位。请打开手机定位后再试一次。', showCancel: false });
            return;
          }
          wx.getLocation({ type: 'gcj02', isHighAccuracy: true, success: onLoc, fail: () => { this._procBusy = false; wx.showToast({ title: '定位失败，请重试', icon: 'none' }); } });
        });
      },
    });
  },

  mapTask(t) {
    const status = t.status || '';
    let bucket = 'todo';
    if (status === 'in_progress') bucket = 'doing';
    else if (status === 'done' || status === 'abnormal') bucket = 'done';
    else if (status === 'cancelled') bucket = 'done';
    // 2027-01-01：打卡进度（签到→服务中→签退）+ 打卡时间，已完成任务也能一眼看到「已打卡」
    const inStamp = this.fmtTime(t.log_start_time || t.start_time);
    const outStamp = this.fmtTime(t.log_end_time || t.end_time);
    const checkedIn = status === 'in_progress' || status === 'done' || status === 'abnormal' || !!t.checkin_log_id || !!inStamp;
    const checkedOut = status === 'done' || status === 'abnormal';
    // 正常派单/待上门任务才有签到按钮；已完成/服务中/已取消都不再显示签到按钮（已完成任务不能再打卡）
    const canCheckIn = status === 'dispatched' || status === 'pending';
    const canCheckOut = status === 'in_progress';
    let checkTip = '';
    if (checkedOut) {
      checkTip = '已打卡完成：' + (inStamp ? ('签到 ' + inStamp + ' ') : '已签到 ') + (outStamp ? ('· 签退 ' + outStamp) : '') + '（已完成任务不能再打卡，如需再服务请让门店新建/派单）';
    } else if (checkedIn) {
      checkTip = '服务中：' + (inStamp ? (inStamp + ' 已签到') : '已签到') + '，做完后点下方「签退打卡」';
    } else if (status === 'cancelled') {
      checkTip = '任务已取消';
    } else {
      checkTip = '尚未打卡：到老人家中后点下方「签到打卡」（定位 + 水印照 + 人脸）';
    }
    return Object.assign({}, t, {
      statusText: STATUS_TEXT[status] || status,
      bucket: bucket,
      dateText: this.fmtDate(t.service_date),
      planText: this.fmtTime(t.log_start_time || t.start_time),
      endText: this.fmtTime(t.log_end_time || t.end_time),
      durationText: t.duration_min ? (t.duration_min + ' 分钟') : '',
      stepCheckin: checkedIn,
      stepService: checkedIn && !checkedOut,
      stepCheckout: checkedOut,
      checkTip: checkTip,
      canCheckIn: canCheckIn,
      canCheckOut: canCheckOut,
      // 合规核验标记（门店后台 / 系统自动审核看这里）
      locFlagText: t.location_flag === 'far' ? ('定位偏离' + (t.distance_m != null ? ' ' + t.distance_m + 'm' : '')) : '',
      durFlagText: t.duration_flag === 'short' ? ('时长不足' + (t.duration_min ? ' ' + t.duration_min + ' 分钟' : '')) : '',
      // 2026-12-31：人脸核验未通过（系统已自动转门店复核）+ 老人是否有基准照
      faceFlagText: Number(t.face_fail_count) > 0 ? '人脸未通过（已转门店复核）' : '',
      applicantHasFace: Number(t.applicant_has_face_base) === 1,
      // 服务记录单状态（逐项勾选 + 老人/家属签字）
      recordId: t.record_id || 0,
      recordStatus: t.record_status || '',
      recordStatusText: RECORD_STATUS_TEXT[t.record_status] || '',
      recordSignerText: t.record_signer_name ? (t.record_signer_name + (t.record_signed_at ? ' ' + this.fmtTime(t.record_signed_at) : '')) : '',
      // 2026-12-31 #9/#10：待确认超时提醒 + 服务审核结果回显
      recordPendingText: (t.record_status === 'pending_confirm')
        ? ('待老人/家属确认' + (t.record_pending_hours != null ? '（已 ' + t.record_pending_hours + ' 小时）' : '') + (t.record_overdue ? ' · 已超时，请提醒老人/家属或联系门店' : ''))
        : '',
      reviewResult: t.review_result || '',
      reviewText: t.review_text || '',
      canFillRecord: status === 'done' && !t.record_id,
      canEditRecord: status === 'done' && t.record_status === 'pending_confirm',
      canOnsiteSign: status === 'done' && t.record_status === 'pending_confirm',
      hasRecord: !!t.record_id,
    });
  },

  fmtDate(s) {
    if (!s) return '未定日期';
    const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? (m[1] + '-' + m[2] + '-' + m[3]) : String(s).slice(0, 10);
  },

  // ISO 串原样 new Date 解析（自动转本地时区）；非 ISO 走 replace 兜底
  fmtTime(s) {
    if (!s) return '';
    const raw = String(s);
    let d = /T/.test(raw) ? new Date(raw) : null;
    if (!d || isNaN(d.getTime())) d = new Date(raw.replace(/-/g, '/'));
    if (isNaN(d.getTime())) return raw.slice(0, 16);
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return (p(d.getMonth() + 1)) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  },

  callElder(e) {
    const phone = e.currentTarget.dataset.phone;
    if (phone) wx.makePhoneCall({ phoneNumber: String(phone) });
  },

  copyAddr(e) {
    const addr = e.currentTarget.dataset.addr || '';
    if (!addr) return;
    wx.setClipboardData({ data: addr, success: () => wx.showToast({ title: '地址已复制', icon: 'none' }) });
  },

  // ===================== 2026-12-27 P0 合规：单独授权 + 人脸失败降级 =====================
  goConsent() {
    const id = this.data.caregiverId;
    if (!id) return wx.showToast({ title: '未绑定护理员档案，请联系门店', icon: 'none' });
    wx.navigateTo({ url: '/pkg-lcp/lcp-consent/lcp-consent?subjectId=' + id });
  },

  // 查询当前护理员单独授权状态（人脸/定位/影像三类是否都签）；结果存 consentOk 控制顶部提示条
  _checkConsent(cg) {
    const id = Number((cg && cg.id) || this.data.caregiverId || 0);
    if (!id) { this.setData({ consentOk: true }); return Promise.resolve(false); }
    return api.lcpConsentStatus('caregiver', id)
      .then((st) => {
        const ok = !!(st && st.all_signed);
        this._consentOk = ok;
        this.setData({ consentOk: ok });
        return ok;
      })
      .catch(() => true); // 查询失败不误报（后端打卡时仍会校验）
  },

  // 打卡前确保已签单独授权：未签 → 弹窗引导去授权页，返回 false 中止本次打卡
  ensureConsent() {
    const id = Number(this.data.caregiverId || 0);
    if (!id) return Promise.resolve(true);
    return api.lcpConsentStatus('caregiver', id)
      .then((st) => {
        const ok = !!(st && st.all_signed);
        this._consentOk = ok;
        this.setData({ consentOk: ok });
        if (ok) return true;
        return new Promise((resolve) => {
          wx.showModal({
            title: '请先签署单独授权',
            content: '长护险服务开始前需签署《生物识别 / 定位 / 服务影像》单独同意书，签署后即可签到。',
            confirmText: '去签署',
            cancelText: '暂不',
            success: (r) => {
              if (r.confirm) wx.navigateTo({ url: '/pkg-lcp/lcp-consent/lcp-consent?subjectId=' + id });
              resolve(false);
            },
            fail: () => resolve(false),
          });
        });
      })
      .catch(() => true);
  },

  // 人脸照采集；拍不到（取消/失败）时引导走人工复核降级：返回 { face } 或 { fallbackId }
  collectFaceOrFallback(scene, taskId, gpsText) {
    return this.takeFacePhoto()
      .then((face) => ({ face: face }))
      .catch(() => this.askFallback(scene, taskId, gpsText));
  },

  askFallback(scene, taskId, gpsText) {
    const label = scene === 'checkin' ? '签到' : '签退';
    return new Promise((resolve, reject) => {
      wx.showModal({
        title: '人脸采集未完成',
        content: '可以重新拍；或走人工复核降级：现场拍1张照 + 录10秒视频，门店24小时内入户复核，' + label + '照常提交不丢时长。',
        confirmText: '人工复核',
        cancelText: '重新拍',
        success: (r) => {
          if (!r.confirm) {
            // 重新拍一次；再失败就中止本次打卡
            return this.takeFacePhoto()
              .then((face) => resolve({ face: face }))
              .catch((err2) => reject(err2));
          }
          wx.showLoading({ title: '准备现场取证…', mask: true });
          this.submitFallback(scene, taskId, gpsText)
            .then((fid) => { wx.hideLoading(); resolve({ fallbackId: fid }); })
            .catch((err) => { wx.hideLoading(); reject(err); });
        },
        fail: () => reject({ message: '已取消打卡' }),
      });
    });
  },

  // 现场照（带水印）+ 10秒短视频 → 提交降级工单 → 返回 fallback_id
  submitFallback(scene, taskId, gpsText) {
    const label = scene === 'checkin' ? '签到' : '签退';
    return this.takePhoto(label, gpsText)
      .then((photo) => this.takeFallbackVideo().then((video) => ({ photo: photo, video: video })))
      .then((m) => {
        wx.showLoading({ title: '提交人工复核…', mask: true });
        return api.lcpFaceFallback({
          task_id: taskId,
          scene: scene,
          reason: '人脸核验未通过（现场采证，申请人工复核）',
          photo_urls: [m.photo],
          video_data: m.video,
        });
      })
      .then((r) => {
        const fid = (r && (r.fallback_id || r.id)) || 0;
        if (!fid) throw { message: '提交降级工单失败，请重试' };
        return fid;
      });
  },

  // 录 10 秒现场短视频 → base64 data URL（降级工单必填）
  takeFallbackVideo() {
    return new Promise((resolve, reject) => {
      wx.chooseMedia({
        count: 1,
        mediaType: ['video'],
        sourceType: ['camera'],
        sizeType: ['compressed'],
        maxDuration: 10,
        camera: 'back',
        success: (res) => {
          const f = res && res.tempFiles && res.tempFiles[0];
          const p = f && f.tempFilePath;
          if (!p) return reject({ message: '没有取到视频，请重录' });
          wx.getFileSystemManager().readFile({
            filePath: p,
            encoding: 'base64',
            success: (r) => resolve('data:video/mp4;base64,' + r.data),
            fail: () => reject({ message: '视频读取失败，请重录' }),
          });
        },
        fail: (err) => {
          const cancel = /cancel/i.test(String(err && err.errMsg));
          reject({ message: cancel ? '已取消录制，人工复核需要现场短视频' : '视频录制失败，请重试' });
        },
      });
    });
  },

  // ===== 签到打卡：确认 → 定位 → 现场拍照 → 提交 =====
  onCheckIn(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (this.data.acting) return;
    this.ensureConsent().then((ok) => {
      if (!ok) return;
      wx.showModal({
        title: '确认签到',
        content: '已到达老人家中，开始长护服务？将采集定位、带水印现场照和本人人脸照作为服务留痕。',
        confirmText: '签到',
        success: (r) => { if (r.confirm) this._doCheckInFlow(id, false); },
      });
    });
  },

  _doCheckInFlow(id, retried) {
    const task = (this._all || []).find((x) => x.id === id) || {};
    this._curTask = task;
    this.setData({ acting: true });
    wx.getLocation({
      type: 'gcj02',
      isHighAccuracy: true,
      success: (loc) => {
        const gpsText = loc.latitude.toFixed(5) + ',' + loc.longitude.toFixed(5);
        wx.showLoading({ title: '现场拍照…', mask: true });
        this.takePhoto('签到', gpsText)
          .then((photo) => {
            wx.hideLoading();
            this._lastPhoto = photo;
            return this.collectFaceOrFallback('checkin', id, gpsText)
              .then((f) => ({ photo: photo, face: f.face, fallbackId: f.fallbackId }));
          })
          .then((r) => {
            wx.showLoading({ title: '正在签到…', mask: true });
            // 时间由服务端生成，避免手机时区/时钟不准导致留痕时间偏差
            const payload = {
              gps_lng: loc.longitude,
              gps_lat: loc.latitude,
              gps_addr: task.address || '',
              photo_urls: [r.photo],
              // 2026-12-31 #12：照片经水印压缩会丢 EXIF，随照上报拍摄时的客户端时间与定位，服务端据此做时间校验
              photo_meta: [{ client_time: new Date().toISOString(), gps_lat: loc.latitude, gps_lng: loc.longitude }],
            };
            // 人脸核验通过走 face_checkin；人脸失败降级走 face_fallback_id（24h 内人工入户复核）
            if (r.fallbackId) payload.face_fallback_id = r.fallbackId;
            else payload.face_checkin = r.face;
            // #16 采集设备/定位环境元信息（模拟定位识别）；#19 断网自动转离线队列
            return this._withEnv(payload, loc).then((p) => this._submitTask('checkin', id, p));
          })
          .then((d) => {
            wx.hideLoading();
            this._onCheckInDone(d, id);
          })
          .catch((err) => {
            wx.hideLoading();
            this.setData({ acting: false });
            if (err && err.offline_queued) { this._onOfflineQueued(err, '签到', id); return; }
            const msg = (err && err.message) || '签到失败';
            if (err && err.code === 400 && /人脸核验/.test(msg)) {
              // enforce 模式：服务端拦下核验不过 → 引导人工复核降级（现场照+10秒视频）并自动重提
              wx.showModal({
                title: '人脸核验未通过',
                content: msg,
                confirmText: '人工复核',
                cancelText: '关闭',
                success: (rr) => { if (rr.confirm) this._fallbackThenRetry('checkin', id, task, loc, gpsText); },
              });
              return;
            }
            if (err && err.code === 400) {
              wx.showModal({ title: '暂时不能签到', content: msg, showCancel: false });
            } else {
              wx.showToast({ title: msg, icon: 'none' });
            }
          });
      },
      fail: () => {
        this.setData({ acting: false });
        // 定位权限被拒走统一引导，开好后自动续跑一次
        authUtil.ensureLocation({ interactive: true }).then((ok) => {
          if (!ok) {
            wx.showModal({ title: '签到失败', content: '没有拿到定位。请确认手机定位开关已打开，到门口或窗边再试一次。', showCancel: false });
            return;
          }
          if (!retried) this._doCheckInFlow(id, true);
        });
      },
    });
  },

  // 签到提交成功的统一收尾（正常核验 / 降级复核共用）
  _onCheckInDone(d, id) {
    this.setData({ acting: false, tab: 'doing', focusId: id });
    const warns = (d && d.warnings) || [];
    const needBase = warns.some((w) => /基准照/.test(String(w)));
    if (warns.length) {
      wx.showModal({
        title: '签到成功（有提醒）',
        content: warns.join('\n') + (needBase ? '\n\n请尽快点下方「现在拍基准照」补采，否则本次人脸核验不算通过（已转门店复核）。' : ''),
        showCancel: needBase,
        confirmText: needBase ? '现在拍基准照' : '知道了',
        cancelText: '稍后',
        success: (r) => {
          if (needBase && r.confirm) this.onCollectCgFace();
          this.load();
        },
      });
    } else {
      wx.showToast({ title: '签到成功', icon: 'success' });
      this.load();
    }
  },

  // enforce 拦截后：提交降级工单（现场照+10秒视频）→ 带 fallback_id 重提打卡
  _fallbackThenRetry(scene, id, task, loc, gpsText) {
    this.setData({ acting: true });
    wx.showLoading({ title: '准备现场取证…', mask: true });
    this.submitFallback(scene, id, gpsText)
      .then((fid) => {
        wx.showLoading({ title: scene === 'checkin' ? '正在签到…' : '正在签退…', mask: true });
        const payload = { gps_lng: loc.longitude, gps_lat: loc.latitude, face_fallback_id: fid };
        if (this._lastPhoto) payload.photo_urls = [this._lastPhoto];
        if (this._lastPhoto) payload.photo_meta = [{ client_time: new Date().toISOString(), gps_lat: loc.latitude, gps_lng: loc.longitude }];
        if (scene === 'checkin') {
          payload.gps_addr = task.address || '';
          return this._withEnv(payload, loc).then((p) => this._submitTask('checkin', id, p))
            .then((d) => { wx.hideLoading(); this._onCheckInDone(d, id); });
        }
        return this._withEnv(payload, loc).then((p) => this._submitTask('checkout', id, p))
          .then((d) => { wx.hideLoading(); this._onCheckOutDone(d, id); });
      })
      .catch((err) => {
        wx.hideLoading();
        this.setData({ acting: false });
        if (err && err.offline_queued) { this._onOfflineQueued(err, scene === 'checkin' ? '签到' : '签退', id); return; }
        wx.showModal({ title: '人工复核提交失败', content: (err && err.message) || '请稍后重试', showCancel: false });
      });
  },

  // 采集设备/定位环境元信息（#16 模拟定位识别）：成功并入 payload，失败不影响打卡
  _withEnv(payload, loc) {
    return deviceEnv.collect(loc || {})
      .then((env) => {
        if (env && env.location_meta) payload.location_meta = env.location_meta;
        if (env && env.device_info) payload.device_info = env.device_info;
        return payload;
      })
      .catch(() => payload);
  },

  // 提交签到/签退；断网时自动写入离线队列（#19），恢复网络后由队列补传
  _submitTask(scene, id, payload) {
    const call = scene === 'checkin' ? api.lcpTaskCheckIn : api.lcpTaskCheckOut;
    return call(id, payload).catch((err) => {
      if (!offlineQueue.isNetworkError(err)) throw err;
      const qid = offlineQueue.enqueue({ scene: scene, task_id: id, payload: payload, device_time: new Date().toISOString() });
      throw { offline_queued: true, queued: !!qid };
    });
  },

  // 离线暂存结果提示（#19）
  _onOfflineQueued(err, label, id) {
    this.setData({ acting: false });
    const queued = !!(err && err.queued);
    wx.showModal({
      title: queued ? '网络不可用，已离线暂存' : '网络不可用',
      content: queued
        ? '本次' + label + '已存在手机本地，网络恢复后自动补传（记录会标注离线补传，服务时长以服务端回传为准）。'
        : '离线暂存失败（手机存储空间不足），请恢复网络后再试一次。',
      showCancel: false,
      success: () => { if (queued) this.load(); },
    });
  },

  // #19 拉取门店规则配置到本地缓存（失败静默，不阻断页面）
  _refreshConfig(storeId) {
    lcpConfigCache.refresh(storeId).catch(() => {});
  },

  // 进入页面时检查离线队列并补传（#19）
  _flushOfflineNotice() {
    if (!offlineQueue.count()) return;
    offlineQueue.flush().then((r) => {
      if (!r) return;
      const synced = r.synced || [];
      const rejected = (r.failed || []).filter((f) => !f.network);
      if (!synced.length && !rejected.length) return;
      const lines = [];
      if (synced.length) lines.push('已补传 ' + synced.length + ' 条离线打卡记录。');
      if (rejected.length) lines.push('有 ' + rejected.length + ' 条未补传：' + rejected.map((f) => f.message).join('；'));
      wx.showModal({ title: '离线记录补传', content: lines.join('\n'), showCancel: false });
      if (synced.length) this.load();
    }).catch(() => {});
  },

  // ===== 签退打卡：确认 → 定位 → 完成照 → 提交（服务端自动算时长） =====
  onCheckOut(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (this.data.acting) return;
    this.ensureConsent().then((ok) => {
      if (!ok) return;
      wx.showModal({
        title: '确认签退',
        content: '本次长护服务已完成？签退将采集定位、完成照和本人人脸照，并计算服务时长写入服务记录。',
        confirmText: '签退',
        success: (r) => { if (r.confirm) this._doCheckOutFlow(id, false); },
      });
    });
  },

  _doCheckOutFlow(id, retried) {
    const task = (this._all || []).find((x) => x.id === id) || {};
    this._curTask = task;
    this.setData({ acting: true });
    wx.getLocation({
      type: 'gcj02',
      isHighAccuracy: true,
      success: (loc) => {
        const gpsText = loc.latitude.toFixed(5) + ',' + loc.longitude.toFixed(5);
        wx.showLoading({ title: '完成拍照…', mask: true });
        this.takePhoto('签退', gpsText)
          .then((photo) => {
            wx.hideLoading();
            this._lastPhoto = photo;
            return this.collectFaceOrFallback('checkout', id, gpsText)
              .then((f) => ({ photo: photo, face: f.face, fallbackId: f.fallbackId }));
          })
          .then((r) => {
            wx.showLoading({ title: '正在签退…', mask: true });
            const payload = {
              gps_lng: loc.longitude,
              gps_lat: loc.latitude,
              photo_urls: [r.photo],
              photo_meta: [{ client_time: new Date().toISOString(), gps_lat: loc.latitude, gps_lng: loc.longitude }],
            };
            if (r.fallbackId) payload.face_fallback_id = r.fallbackId;
            else payload.face_checkout = r.face;
            // #16 设备/定位环境元信息 + #19 断网转离线队列
            return this._withEnv(payload, loc).then((p) => this._submitTask('checkout', id, p));
          })
          .then((d) => {
            wx.hideLoading();
            this._onCheckOutDone(d, id);
          })
          .catch((err) => {
            wx.hideLoading();
            this.setData({ acting: false });
            if (err && err.offline_queued) { this._onOfflineQueued(err, '签退', id); return; }
            const msg = (err && err.message) || '签退失败';
            if (err && err.code === 400 && /人脸核验/.test(msg)) {
              wx.showModal({
                title: '人脸核验未通过',
                content: msg,
                confirmText: '人工复核',
                cancelText: '关闭',
                success: (rr) => { if (rr.confirm) this._fallbackThenRetry('checkout', id, task, loc, gpsText); },
              });
              return;
            }
            if (err && err.code === 400) {
              wx.showModal({ title: '暂时不能签退', content: msg, showCancel: false });
            } else {
              wx.showToast({ title: msg, icon: 'none' });
            }
          });
      },
      fail: () => {
        this.setData({ acting: false });
        authUtil.ensureLocation({ interactive: true }).then((ok) => {
          if (!ok) {
            wx.showModal({ title: '签退失败', content: '没有拿到定位。请确认手机定位开关已打开后再试一次。', showCancel: false });
            return;
          }
          if (!retried) this._doCheckOutFlow(id, true);
        });
      },
    });
  },

  // 签退提交成功的统一收尾（正常核验 / 降级复核共用）：提示时长 → 打开记录单
  _onCheckOutDone(d, id) {
    const mins = (d && d.duration_min) || 0;
    const warns = (d && d.warnings) || [];
    const needBase = warns.some((w) => /基准照/.test(String(w)));
    let content = '本次长护服务 ' + mins + ' 分钟，已写入服务留痕并回传门店后台。';
    if (warns.length) content += '\n\n注意：\n' + warns.join('\n');
    if (needBase) content += '\n\n请尽快在页面顶部「现场采集人脸基准照」，否则人脸核验不算通过（已转门店复核）。';
    wx.showModal({
      title: warns.length ? '签退完成（有提醒）' : '签退完成',
      content: content,
      showCancel: false,
      success: () => { this.openRecFillById(id); },
    });
    this.setData({ acting: false, tab: 'done' });
    this.load();
  },

  /**
   * 拍一张现场照 → 压缩 → 叠水印（时间/地址/护理员/打卡类型）→ 转 data URL 入库
   * @param {string} label 签到 / 签退
   * @param {string} gpsText 经纬度文本（水印展示用）
   */
  takePhoto(label, gpsText) {
    return new Promise((resolve, reject) => {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['camera'],
        sizeType: ['compressed'],
        camera: 'back',
        success: (res) => {
          let src = null;
          if (res && res.tempFiles && res.tempFiles[0]) src = res.tempFiles[0].tempFilePath;
          else if (res && res.tempFilePaths && res.tempFilePaths[0]) src = res.tempFilePaths[0];
          if (!src) return reject({ message: '没有取到照片，请重拍' });
          const task = this._curTask || {};
          const lines = watermark.buildLines({
            label: label,
            staffName: this.data.caregiverName || this.data.staffName,
            address: task.address || '',
            gps: gpsText || '',
          });
          photoCompress.compress(src, { targetKB: 300 })
            .then((path) => watermark.draw(path, lines))
            .then((wmPath) => photoCompress.compressToBase64(wmPath))
            .then(resolve)
            .catch(() => reject({ message: '照片读取失败，请重试' }));
        },
        fail: (err) => {
          const cancel = /cancel/i.test(String(err && err.errMsg));
          reject({ message: cancel ? '已取消拍照，打卡需要现场照' : '拍照失败，请重试' });
        },
      });
    });
  },

  /** 人脸照（前置摄像头）→ 压缩成 data URL，作为 face_checkin / face_checkout 证据 */
  takeFacePhoto() {
    return new Promise((resolve, reject) => {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['camera'],
        sizeType: ['compressed'],
        camera: 'front',
        success: (res) => {
          photoCompress.pickOneAndCompress(res, { targetKB: 250 })
            .then(resolve)
            .catch(() => reject({ message: '人脸照读取失败，请重试' }));
        },
        fail: (err) => {
          const cancel = /cancel/i.test(String(err && err.errMsg));
          reject({ message: cancel ? '已取消人脸拍照，打卡需要本人人脸照' : '人脸拍照失败，请重试' });
        },
      });
    });
  },

  // ===================== 2026-12-31 人脸基准照现场采集（护理员本人 / 当前老人） =====================
  // 之前基准照只能在 PC 工作台拍，护理员在老人家门口缺基准照没法解决；现在现场就能拍
  onCollectCgFace() {
    const id = Number(this.data.caregiverId || 0);
    if (!id) { wx.showToast({ title: '护理员档案还没建好，请下拉刷新后重试', icon: 'none' }); return; }
    this._collectFaceBase('caregiver', id, '护理员本人（' + (this.data.caregiverName || this.data.staffName || '我') + '）');
  },
  onCollectApplicantFace(e) {
    const id = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || 0);
    const name = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.name) || '';
    if (!id) return;
    this._collectFaceBase('applicant', id, '老人' + (name ? ' ' + name : ''));
  },
  _collectFaceBase(type, id, who) {
    wx.showModal({
      title: '现场采集人脸基准照',
      content: '给' + who + '拍一张正面照作为人脸基准照（之后签到、签退、老人确认都以此照比对）。请正对镜头、光线充足、摘掉帽子和口罩，只有本人正面清晰照才管用。',
      confirmText: '开始拍照',
      success: (r) => {
        if (!r.confirm) return;
        this.takeFacePhoto()
          .then((dataUrl) => {
            wx.showLoading({ title: '保存基准照…', mask: true });
            return api.lcpFaceBaseCollect({ subject_type: type, subject_id: id, image: dataUrl, source: 'onsite' });
          })
          .then(() => {
            wx.hideLoading();
            wx.showToast({ title: '人脸基准照已保存', icon: 'success' });
            this.load();
          })
          .catch((err) => {
            wx.hideLoading();
            const msg = (err && err.message) || '';
            if (/取消/.test(msg)) return;
            wx.showModal({ title: '基准照没存上', content: msg || '请重拍再试一次', showCancel: false });
          });
      },
    });
  },

  // ===================== 服务记录单（按次一人一单：逐项勾选实际服务项目 + 双方签字） =====================
  noop() {},

  _recInfoOf(task, d) {
    const t = task || {};
    const dt = (d && d.task) || {};
    return {
      applicant_name: t.applicant_name || dt.applicant_name || '',
      service_date: (dt.service_date ? String(dt.service_date).slice(0, 10) : '') || t.dateText || '',
      duration_min: t.duration_min || null,
      caregiver_name: this.data.caregiverName || this.data.staffName || '',
      address: t.address || dt.address || '',
    };
  },

  // 打开填单（签退后自动进入；已完成列表里「填写/修改记录单」也走这里）
  openRecFill(e) {
    this.openRecFillById(Number(e.currentTarget.dataset.id));
  },
  openRecFillById(id) {
    const task = (this._all || []).find((x) => x.id === id) || {};
    wx.showLoading({ title: '加载记录单…', mask: true });
    api.lcpTaskRecordTemplate(id)
      .then((d) => {
        wx.hideLoading();
        d = d || {};
        const items = (d.items || []).map((x, i) => Object.assign({}, x, {
          key: String(x.code || x.name || ('it_' + i)),
          checked: !!x.checked,
          minutes: x.minutes != null ? String(x.minutes) : '',
        }));
        const catalog = d.catalog || [];
        this.setData({
          showRec: true,
          recMode: 'fill',
          recTaskId: id,
          recRecordId: (d.record && d.record.id) || task.recordId || 0,
          recInfo: this._recInfoOf(task, d),
          recItems: this._sortRecItems(items),
          recCheckedCount: items.filter((x) => x.checked).length,
          recCatalog: catalog,
          recCatalogNames: catalog.map((c) => (c.name || '') + (c.code ? '（' + c.code + '）' : '')),
          recNote: (d.record && d.record.service_note) || '',
          recDetail: null,
          // 2027-01-01：该任务已录的服务录音（可选留痕）
          recAudios: ((this._audioMap || {})[id] || []).map((a) => Object.assign({}, a, { canDelete: !(d.record && d.record.status === 'confirmed') })),
          recRevisionText: (d.record && Number(d.record.revision_count) > 0)
            ? ('本记录单已修改 ' + d.record.revision_count + ' 次，每次修改均重新签名留痕，提交后需老人/家属重新确认。')
            : '',
          recSubmitting: false,
          cgSigned: false,
          cgSignVisible: false,
        });
        this._cgSig = null;
        const sp = this.selectComponent('#cgSign');
        if (sp && sp.reset) sp.reset();
        // 后台刷新该任务录音（其他设备刚录的也能看到）
        this._refreshAudios([{ id: id, status: 'done' }], true).then(() => {
          if (this.data.showRec && this.data.recTaskId === id) {
            const list = ((this._audioMap || {})[id] || []).map((a) => Object.assign({}, a, { canDelete: !(d.record && d.record.status === 'confirmed') }));
            this.setData({ recAudios: list });
          }
          this.renderTab();
        }).catch(() => {});
      })
      .catch((err) => {
        wx.hideLoading();
        wx.showToast({ title: (err && err.message) || '加载记录单失败', icon: 'none' });
      });
  },

  // 已勾选的排前面，计划内在前、计划外在后（稳定排序）
  _sortRecItems(items) {
    const arr = (items || []).slice();
    arr.sort((a, b) => {
      const ca = a.checked ? 0 : 1;
      const cb = b.checked ? 0 : 1;
      if (ca !== cb) return ca - cb;
      const pa = a.planned ? 0 : 1;
      const pb = b.planned ? 0 : 1;
      return pa - pb;
    });
    return arr;
  },

  closeRec() {
    if (this.data.recSubmitting) return;
    this.setData({ showRec: false, cgSignVisible: false, onSiteSignVisible: false });
  },

  toggleRecItem(e) {
    const key = e.currentTarget.dataset.key;
    const idx = (this.data.recItems || []).findIndex((x) => x.key === key);
    const cur = this.data.recItems[idx];
    if (!cur) return;
    const items = this.data.recItems.slice();
    items[idx] = Object.assign({}, cur, { checked: !cur.checked });
    // 勾选/取消时就地更新，不重排列表（避免点一下整行跳走找不到刚才那项）
    this.setData({
      recItems: items,
      recCheckedCount: items.filter((x) => x.checked).length,
    });
  },

  onRecItemMinutes(e) {
    const key = e.currentTarget.dataset.key;
    const idx = (this.data.recItems || []).findIndex((x) => x.key === key);
    if (idx < 0) return;
    this.setData({ ['recItems[' + idx + '].minutes']: e.detail.value });
  },

  // 从 36 项目录里补一项「计划外但实际做了」的服务
  onAddRecItem(e) {
    const idx = Number(e.detail.value);
    const c = (this.data.recCatalog || [])[idx];
    if (!c) return;
    const key = String(c.code || c.name || ('extra_' + idx));
    // 已在列表里的不重复添加
    if ((this.data.recItems || []).some((x) => x.key === key)) {
      wx.showToast({ title: '该项目已在列表中，直接勾选即可', icon: 'none' });
      return;
    }
    const items = (this.data.recItems || []).slice();
    items.push({ key: key, code: c.code || null, name: c.name || c.code, planned: 0, checked: true, minutes: '', note: null, source: 'extra' });
    const catalog = (this.data.recCatalog || []).filter((x, i) => i !== idx);
    this.setData({
      recItems: this._sortRecItems(items),
      recCheckedCount: items.filter((x) => x.checked).length,
      recCatalog: catalog,
      recCatalogNames: catalog.map((x) => (x.name || '') + (x.code ? '（' + x.code + '）' : '')),
    });
  },

  // 删除误添加的「计划外」项目（计划内/派单项目不可删，只能取消勾选）
  onRemoveRecItem(e) {
    const key = e.currentTarget.dataset.key;
    const idx = (this.data.recItems || []).findIndex((x) => x.key === key);
    const cur = this.data.recItems[idx];
    if (!cur || cur.planned) return;
    const items = (this.data.recItems || []).slice();
    items.splice(idx, 1);
    this.setData({
      recItems: items,
      recCheckedCount: items.filter((x) => x.checked).length,
    });
  },

  onRecNote(e) {
    this.setData({ recNote: e.detail.value || '' });
  },

  // ===== 手写签名板（全屏横屏 · 同电子合同已真机验证的签名板）=====
  openCgSign() {
    this.setData({ cgSignVisible: true });
  },
  onCgSignConfirm(e) {
    const d = (e && e.detail) || null;
    if (!d || !d.signature) return;
    this._cgSig = d; // { signature, stroke_data, device, ink_points }
    this.setData({ cgSignVisible: false, cgSigned: true });
  },
  onCgSignCancel() {
    // 返回不丢已确认的签名；已写笔迹保留在组件里，下次打开自动重放
    this.setData({ cgSignVisible: false, cgSigned: !!(this._cgSig && this._cgSig.signature) });
  },

  // 提交服务记录单：至少勾 1 项实际服务 + 护理员本人签名
  submitRec() {
    if (this.data.recSubmitting) return;
    const list = this.data.recItems || [];
    const items = list.map((x) => ({
      code: x.code || null,
      name: x.name || '',
      planned: x.planned ? 1 : 0,
      checked: !!x.checked,
      minutes: x.checked && x.minutes !== '' && x.minutes != null ? Number(x.minutes) : null,
      note: x.note || null,
    }));
    // 同名项目去重（防止重复添加后导出合规表出现重复行）
    const seen = {};
    const dedup = [];
    items.forEach((x) => {
      const k = String(x.code || x.name || '').toLowerCase();
      if (!k || seen[k]) return;
      seen[k] = 1;
      dedup.push(x);
    });
    const checked = dedup.filter((x) => x.checked).length;
    if (!checked) {
      wx.showToast({ title: '请至少勾选一项本次实际服务项目', icon: 'none' });
      return;
    }
    // 2026-12-31 #6：已勾选的每一项目都必须填写用时（分钟）
    const noMin = dedup.filter((x) => x.checked && !(Number(x.minutes) > 0));
    if (noMin.length) {
      wx.showModal({
        title: '请填写服务用时',
        content: '以下已勾选项目还没填用时（分钟）：' + noMin.map((x) => x.name).join('、'),
        showCancel: false,
      });
      return;
    }
    const sig = this._cgSig;
    if (!sig || !sig.signature) {
      wx.showToast({ title: '请点「手写签名」，由护理员本人签名', icon: 'none' });
      return;
    }
    this.setData({ recSubmitting: true });
    api.lcpTaskRecordSubmit(this.data.recTaskId, {
      items: dedup,
      service_note: (this.data.recNote || '').trim(),
      caregiver_signature: sig.signature,
      caregiver_stroke_data: sig.stroke_data || '',
      caregiver_sign_device: sig.device || '',
    })
      .then((d) => {
        const sp = this.selectComponent('#cgSign');
        if (sp && sp.reset) sp.reset();
        this._cgSig = null;
        this.setData({ recSubmitting: false, showRec: false, cgSigned: false, cgSignVisible: false });
        let content = '已发送给老人/家属确认签字。如老人不会用手机，可在「已完成」里点「现场确认签字」，让老人或家属在您手机上直接手写签字。';
        // 2026-12-31 #7/#8：修改留痕 & 与派单不一致提示
        const notes = [];
        if (d && Number(d.revision_count) > 0) notes.push('本次为第 ' + d.revision_count + ' 次修改，原确认痕迹已清空，需老人/家属重新确认签字。');
        if (d && Number(d.order_mismatch) === 1) notes.push('注意：与派单不一致（' + ((d && d.mismatch_note) || '') + '），已如实记录并标记，门店会复核。');
        if (notes.length) content = notes.join('\n') + '\n\n' + content;
        wx.showModal({
          title: d && Number(d.revision_count) > 0 ? '服务记录单已更新' : '服务记录单已提交',
          content,
          showCancel: false,
        });
        this.load();
      })
      .catch((err) => {
        this.setData({ recSubmitting: false });
        wx.showToast({ title: (err && err.message) || '提交失败，请重试', icon: 'none' });
      });
  },

  // 打开现场签字（老人/家属本人在护理员手机上签）
  openOnSiteSign(e) {
    const id = Number(e.currentTarget.dataset.id);
    const task = (this._all || []).find((x) => x.id === id) || {};
    wx.showLoading({ title: '加载记录单…', mask: true });
    api.lcpTaskRecordTemplate(id)
      .then((d) => {
        wx.hideLoading();
        d = d || {};
        const rec = d.record || null;
        if (!rec || !rec.id) {
          wx.showToast({ title: '请先填写服务记录单', icon: 'none' });
          return;
        }
        if (rec.status !== 'pending_confirm') {
          wx.showToast({ title: rec.status === 'confirmed' ? '该记录单已签字确认' : '该记录单已拒签，请联系门店', icon: 'none' });
          this.load();
          return;
        }
        this.setData({
          showRec: true,
          recMode: 'sign',
          recTaskId: id,
          recRecordId: rec.id,
          recInfo: this._recInfoOf(task, d),
          recItems: rec.items || [],
          recNote: rec.service_note || '',
          recSignerRole: 'elder',
          recSignerName: '',
          recSignerRelation: '',
          recRefuseReason: '',
          recSubmitting: false,
          onSiteSigned: false,
          onSiteSignVisible: false,
        });
        this._onSiteSig = null;
        const sp = this.selectComponent('#onSiteSign');
        if (sp && sp.reset) sp.reset();
      })
      .catch((err) => {
        wx.hideLoading();
        wx.showToast({ title: (err && err.message) || '加载记录单失败', icon: 'none' });
      });
  },

  pickSignerRole(e) {
    const v = e.currentTarget.dataset.v === 'family' ? 'family' : 'elder';
    this.setData({ recSignerRole: v, recSignerRelation: '' });
  },
  onSignerName(e) {
    this.setData({ recSignerName: e.detail.value || '' });
  },
  pickSignerRelation(e) {
    this.setData({ recSignerRelation: e.currentTarget.dataset.v || '' });
  },
  onRefuseReason(e) {
    this.setData({ recRefuseReason: e.detail.value || '' });
  },
  openOnSiteSignPad() {
    this.setData({ onSiteSignVisible: true });
  },
  onOnSiteSignConfirm(e) {
    const d = (e && e.detail) || null;
    if (!d || !d.signature) return;
    this._onSiteSig = d;
    this.setData({ onSiteSignVisible: false, onSiteSigned: true });
  },
  onOnSiteSignCancel() {
    this.setData({ onSiteSignVisible: false, onSiteSigned: !!(this._onSiteSig && this._onSiteSig.signature) });
  },

  _onsiteBase() {
    const role = this.data.recSignerRole === 'family' ? 'family' : 'elder';
    const name = (this.data.recSignerName || '').trim();
    if (!name) { wx.showToast({ title: '请填写实际签字人姓名', icon: 'none' }); return null; }
    let rel = '';
    if (role === 'family') {
      rel = this.data.recSignerRelation || '';
      if (!rel) { wx.showToast({ title: '请选择与老人的关系', icon: 'none' }); return null; }
    } else {
      rel = '本人';
    }
    return { signer_role: role, signer_name: name, signer_relation: rel };
  },

  // 现场确认签字（须签字人手写签名）
  submitOnsiteConfirm() {
    if (this.data.recSubmitting) return;
    const base = this._onsiteBase();
    if (!base) return;
    const sig = this._onSiteSig;
    if (!sig || !sig.signature) {
      wx.showToast({ title: '请点「手写签名」，由签字人本人签名', icon: 'none' });
      return;
    }
    this.setData({ recSubmitting: true });
    api.lcpRecordOnsiteSign(this.data.recRecordId, Object.assign({
      action: 'confirm',
      signature: sig.signature,
      stroke_data: sig.stroke_data || '',
      sign_device: sig.device || '',
    }, base))
      .then(() => {
        const sp = this.selectComponent('#onSiteSign');
        if (sp && sp.reset) sp.reset();
        this._onSiteSig = null;
        this.setData({ recSubmitting: false, showRec: false, onSiteSigned: false, onSiteSignVisible: false });
        wx.showToast({ title: '已现场签字确认', icon: 'success' });
        this.load();
      })
      .catch((err) => {
        this.setData({ recSubmitting: false });
        wx.showToast({ title: (err && err.message) || '提交失败，请重试', icon: 'none' });
      });
  },

  // 现场拒签：填原因提交，记录单锁定并自动转门店审核
  submitOnsiteRefuse() {
    if (this.data.recSubmitting) return;
    const base = this._onsiteBase();
    if (!base) return;
    const reason = (this.data.recRefuseReason || '').trim();
    if (!reason) {
      wx.showToast({ title: '拒签请在下方填写原因', icon: 'none' });
      return;
    }
    wx.showModal({
      title: '确认拒签',
      content: '拒签后记录单将锁定并转门店处理，确定提交吗？',
      confirmText: '确认拒签',
      success: (r) => {
        if (!r.confirm) return;
        this.setData({ recSubmitting: true });
        api.lcpRecordOnsiteSign(this.data.recRecordId, Object.assign({ action: 'refuse', reason: reason }, base))
          .then(() => {
            this.setData({ recSubmitting: false, showRec: false });
            wx.showToast({ title: '已记录拒签，门店将跟进', icon: 'none' });
            this.load();
          })
          .catch((err) => {
            this.setData({ recSubmitting: false });
            wx.showToast({ title: (err && err.message) || '提交失败，请重试', icon: 'none' });
          });
      },
    });
  },

  // ===== 2026-12-27 #10 老人侧人脸确认·代理确认（老人无智能手机：护理员代操作 + 现场照） =====
  takeProxyPhoto() {
    return new Promise((resolve, reject) => {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['camera'],
        sizeType: ['compressed'],
        camera: 'back',
        success: (res) => {
          photoCompress.pickOneAndCompress(res, { targetKB: 300 })
            .then(resolve)
            .catch(() => reject({ message: '现场照读取失败，请重拍' }));
        },
        fail: (err) => {
          const cancel = /cancel/i.test(String(err && err.errMsg));
          reject({ message: cancel ? '已取消拍现场照' : '现场照拍摄失败，请重试' });
        },
      });
    });
  },

  /** 代理确认（老人无智能手机场景）：拍 1 张老人在现场的清晰照片 → 提交代理确认存证 */
  onProxyConfirm(e) {
    if (this.data.recSubmitting) return;
    wx.showModal({
      title: '现场照代理确认',
      content: '适用于老人无智能手机且无法手写签名的情况。请当面确认老人同意本次服务，再拍摄 1 张老人在现场的清晰照片，提交后记录单将标注「代理确认」并留存存证。',
      confirmText: '拍现场照',
      success: (r) => {
        if (!r.confirm) return;
        this.setData({ recSubmitting: true });
        wx.showLoading({ title: '请拍老人现场照…', mask: true });
        this.takeProxyPhoto()
          .then((photo) => {
            wx.showLoading({ title: '正在提交代理确认…', mask: true });
            return api.lcpRecordProxyConfirm(this.data.recRecordId, { action: 'confirm', photos: [photo] });
          })
          .then((r) => {
            wx.hideLoading();
            this.setData({ recSubmitting: false, showRec: false });
            const rid = (r && r.review_id) || 0;
            wx.showModal({
              title: '已代理确认',
              content: '现场照已留痕。' + (rid ? '系统已自动转门店复核（服务审核单 #' + rid + '），门店会核实老人真实意愿。' : '门店可在后台复核。'),
              showCancel: false,
              success: () => this.load(),
            });
          })
          .catch((err) => {
            wx.hideLoading();
            this.setData({ recSubmitting: false });
            const msg = (err && err.message) || '提交失败，请重试';
            if (err && err.code === 400) wx.showModal({ title: '代理确认未完成', content: msg, showCancel: false });
            else wx.showToast({ title: msg, icon: 'none' });
          });
      },
    });
  },

  /** 代理拒签：须先在上方填写异议原因，再拍现场照提交 */
  onProxyRefuse() {
    if (this.data.recSubmitting) return;
    const reason = (this.data.recRefuseReason || '').trim();
    if (!reason) { wx.showToast({ title: '请先在上方填写拒签原因', icon: 'none' }); return; }
    wx.showModal({
      title: '现场照代理拒签',
      content: '代老人提交拒签后，记录单将锁定并转门店审核处理。确认后请拍摄 1 张老人在现场的清晰照片作为存证。',
      confirmText: '拍现场照',
      success: (r) => {
        if (!r.confirm) return;
        this.setData({ recSubmitting: true });
        wx.showLoading({ title: '请拍老人现场照…', mask: true });
        this.takeProxyPhoto()
          .then((photo) => {
            wx.showLoading({ title: '正在提交代理拒签…', mask: true });
            return api.lcpRecordProxyConfirm(this.data.recRecordId, { action: 'refuse', reason: reason, photos: [photo] });
          })
          .then(() => {
            wx.hideLoading();
            this.setData({ recSubmitting: false, showRec: false });
            wx.showToast({ title: '已记录代理拒签，门店将跟进', icon: 'none' });
            this.load();
          })
          .catch((err) => {
            wx.hideLoading();
            this.setData({ recSubmitting: false });
            const msg = (err && err.message) || '提交失败，请重试';
            if (err && err.code === 400) wx.showModal({ title: '代理拒签未完成', content: msg, showCancel: false });
            else wx.showToast({ title: msg, icon: 'none' });
          });
      },
    });
  },

  // 只读查看服务记录单（含双方签字图）
  openRecView(e) {
    const rid = Number(e.currentTarget.dataset.rid);
    if (!rid) return;
    wx.showLoading({ title: '加载记录单…', mask: true });
    api.lcpRecordDetail(rid)
      .then((d) => {
        wx.hideLoading();
        const rec = (d && d.record) || null;
        if (!rec) { wx.showToast({ title: '记录单不存在', icon: 'none' }); return; }
        rec.signed_at_text = rec.signed_at ? this.fmtTime(rec.signed_at) : '';
        rec.service_date = rec.service_date ? String(rec.service_date).slice(0, 10) : '';
        const auds = (rec.audios || []).map((a) => Object.assign({}, a, { canDelete: rec.status !== 'confirmed' }));
        if (rec.task_id) {
          if (!this._audioMap) this._audioMap = {};
          this._audioMap[rec.task_id] = rec.audios || [];
        }
        this.setData({ showRec: true, recMode: 'view', recTaskId: rec.task_id || 0, recRecordId: rid, recDetail: rec, recAudios: auds, recSubmitting: false });
      })
      .catch((err) => {
        wx.hideLoading();
        wx.showToast({ title: (err && err.message) || '加载失败', icon: 'none' });
      });
  },
});
