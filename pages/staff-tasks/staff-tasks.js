// 员工端 · 服务工单：上门签到（定位+现场照）→ 签退
// 2026-11-26：取消接单步。后台派单到人/公共池后员工手机直接打卡，不用先点接单。
// 数据全部走 /api/service-checkin/dispatch/*，与门店后台「服务打卡」同一条记录
const app = getApp();
const api = require('../../utils/api');

Page({
  data: {
    tab: 'todo',           // todo 待打卡 / doing 进行中 / done 已完成
    list: [],
    loading: true,
    summary: {},
    staffName: '',
    storeName: '',
    acting: false,         // 防止重复点
    // 服务项目勾选（2026-11-27 国标）：签退前必选实际完成项目，随签退提交落 item_name
    showItemsPanel: false,
    pendingCheckoutId: null,
    // 部门分类（2026-11-26）：全部 + 本店启用部门，点部门只看该部门工单
    depts: [],             // [{id, name, type}]
    deptId: '',            // 当前选中部门，''=全部
    deptName: '全部',
    // 批量签到（2026-11-26）：一家两位老人一次签，共享定位、各自照片
    batchMode: false,
    batchChecked: {},      // { dispatchId: true }
    batchCount: 0,
    batchAllChecked: false,
    batchSubmitting: false,
  },

  onShow() {
    if (!api.checkStaffLogin || !api.checkStaffLogin()) {
      // 2026-11-17：硬 redirect 会让用户感知「刚登录又被踢」。改成先明确提示，
      // 再用 switchTab 回「我的」由用户主动登录；带 from 参数便于登录页定位来源。
      wx.showToast({ title: '请先以员工身份登录', icon: 'none' });
      setTimeout(() => wx.navigateTo({ url: '/pages/staff-login/staff-login?from=staff-tasks' }), 900);
      return;
    }
    const info = wx.getStorageSync('staffInfo') || {};
    this.setData({ staffName: info.name || '员工', storeName: info.storeName || '' });
    this.loadDepts();
  },

  // 加载本店部门：店长返回全部启用部门，员工返回已分配部门
  loadDepts() {
    return (api.deptMy ? api.deptMy() : Promise.resolve({ departments: [] }))
      .then((d) => {
        // 2026-11-27：日间照料（部门5）独立打卡模块，上门服务工单列表不展示该部门筛选项
        const depts = ((d && d.departments) || []).filter((x) => String(x.id) !== '5');
        this.setData({ depts: depts });
        return this.load();
      })
      .catch(() => this.load()); // 部门接口异常不影响工单主流程
  },

  // 切换部门分类
  switchDept(e) {
    const id = e.currentTarget.dataset.id || '';
    const name = e.currentTarget.dataset.name || '全部';
    if (String(id) === String(this.data.deptId)) return;
    this.setData({ deptId: id, deptName: name, list: [], loading: true });
    this.load();
  },

  onPullDownRefresh() {
    this.load().then(() => wx.stopPullDownRefresh()).catch(() => wx.stopPullDownRefresh());
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (tab === this.data.tab) return;
    // 切页签退出批量模式并清空勾选，避免跨状态误签
    this.setData({ tab, list: [], loading: true, batchMode: false, batchChecked: {}, batchCount: 0, batchAllChecked: false });
    this.load();
  },

  statusQuery() {
    // 2026-11-27 免接单口径统一：accepted=已派单待打卡，与 pending 同属待打卡。
    // 旧口径把 accepted 放"进行中"，日间照料 8 条已派单单看不见，只剩 3 条 pending。
    // 真正服务中只有 serving；rejected 退回单仍列出便于查看，但不再提供接单。
    if (this.data.tab === 'todo') return 'pending,accepted,rejected';
    if (this.data.tab === 'doing') return 'serving';
    return 'done';
  },

  load() {
    this.setData({ loading: true });
    return api.staffDispatchList(this.statusQuery(), this.data.deptId)
      .then((d) => {
        let list = (d && d.list) || [];
        // 2026-11-27 口径：日间照料（部门5）走独立五节点打卡模块（daycare-checkin），
        // 上门服务打卡只含聘用护理员 + 居家上门服务，这里剔除部门5的工单
        list = list.filter((r) => String(r.department_id || '') !== '5');
        // 部门名兜底：员工未被授权某部门时 /api/departments/my 不返回该部门，
        // 旧逻辑会显示"已分部门"看不出归类；这里内置三个常用部门名，接口返回优先。
        const deptMap = { 5: '日间照料', 6: '居家上门服务', 7: '聘用护理员' };
        this.data.depts.forEach(x => { deptMap[x.id] = x.name; });
        this.setData({
          list: list.map((r) => Object.assign({}, r, {
            planText: this.fmt(r.planned_at),
            checkinText: r.checkin_at ? this.fmt(r.checkin_at) : '',
            statusText: this.statusText(r.status),
            deptText: r.department_id ? (deptMap[r.department_id] || '已分部门') : '未分部门',
            // 2026-11-26 免接单：pending/accepted 都可直接打卡，派单即到位
            canCheckIn: r.status === 'pending' || r.status === 'accepted',
            canCheckOut: r.status === 'serving',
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

  fmt(s) {
    if (!s) return '未定';
    const raw = String(s);
    // 2026-11-27：ISO 串（带 T/Z）必须原样 new Date 解析（自动转本地时区）；
    // 先 replace(/-/g,'/') 会把 2026-11-27T08:46 变成 2026/11/27T08:46，T 导致 NaN 而原样显示带 T 原文
    let d = /T/.test(raw) ? new Date(raw) : null;
    if (!d || isNaN(d.getTime())) d = new Date(raw.replace(/-/g, '/'));
    if (isNaN(d.getTime())) return raw.slice(0, 16);
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  statusText(s) {
    // 2026-11-26 免接单口径：pending 直接叫待打卡，不再出现"待接单/已接单"
    return { pending: '待打卡', accepted: '待打卡', serving: '服务中', done: '已完成', canceled: '已取消', rejected: '已退回' }[s] || s;
  },

  // —— 签到：定位 + 现场照 ——
  onCheckIn(e) {
    const id = e.currentTarget.dataset.id;
    if (this.data.acting) return;
    wx.showModal({
      title: '确认签到',
      content: '现在到了老人家里，开始服务并记录定位和现场照片？',
      confirmText: '签到',
      success: (r) => { if (r.confirm) this.doCheckIn(id); },
    });
  },

  doCheckIn(id) {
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
            wx.showToast({ title: '签到成功', icon: 'success' });
            this.setData({ acting: false, tab: 'doing' });
            this.load();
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
            wx.showModal({ title: '签到失败', content: '没有拿到定位。请确认手机定位开关已打开，到门口或窗边再试一次。', showCancel: false });
            return;
          }
          this._doCheckInFlow(id);
        });
      },
    });
  },

  // —— 签退：先勾选本次实际完成的服务项目（国标），再拍完成照提交 ——
  onCheckOut(e) {
    const id = e.currentTarget.dataset.id;
    if (this.data.acting) return;
    this.setData({ showItemsPanel: true, pendingCheckoutId: id });
  },

  // 勾选确认 → 拍照 → 签退（service_items 随签退落 service_checkins.item_name）
  onItemsConfirm(ev) {
    const items = (ev && ev.detail && ev.detail.items) || [];
    const id = this.data.pendingCheckoutId;
    this.setData({ showItemsPanel: false, pendingCheckoutId: null, acting: true });
    wx.showLoading({ title: '正在拍照…', mask: true });
    this.takePhoto()
      .then((photo) => api.staffDispatchCheckOut(id, { checkout_photo: photo, service_items: items }))
      .then((d) => {
        wx.hideLoading();
        const mins = (d && d.duration_min) || 0;
        wx.showModal({
          title: '签退完成',
          content: `本次服务 ${mins} 分钟，已记录 ${items.length} 项服务项目并回传门店后台。`,
          showCancel: false,
        });
        this.setData({ acting: false, tab: 'done' });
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

  // 拍一张压缩后的现场照（base64，签到接口直接存库）
  // 2026-11-26：压缩走统一 photo-compress，压到 400KB 内再读 base64
  takePhoto() {
    const photoCompress = require('../../utils/photo-compress');
    return new Promise((resolve, reject) => {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['camera'],
        sizeType: ['compressed'],
        camera: 'back',
        success: (res) => {
          photoCompress.pickOneAndCompress(res)
            .then(resolve)
            .catch(() => reject({ message: '照片读取失败' }));
        },
        fail: (err) => {
          const cancel = /cancel/i.test(String(err && err.errMsg));
          reject({ message: cancel ? '已取消拍照，签到需要现场照' : '拍照失败，请重试' });
        },
      });
    });
  },

  // ===== 批量签到：一家多位老人一次签，共享定位、各自拍照 =====
  toggleBatchMode() {
    const on = !this.data.batchMode;
    this.setData({ batchMode: on, batchChecked: {}, batchCount: 0, batchAllChecked: false });
  },

  toggleBatchCheck(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    const checked = Object.assign({}, this.data.batchChecked);
    if (checked[id]) delete checked[id];
    else checked[id] = true;
    const count = Object.keys(checked).length;
    const checkable = this.data.list.filter(r => r.canCheckIn).length;
    this.setData({ batchChecked: checked, batchCount: count, batchAllChecked: count > 0 && count === checkable });
  },

  batchSelectAll() {
    if (this.data.batchAllChecked) {
      this.setData({ batchChecked: {}, batchCount: 0, batchAllChecked: false });
      return;
    }
    const checked = {};
    this.data.list.forEach(r => { if (r.canCheckIn) checked[r.id] = true; });
    this.setData({ batchChecked: checked, batchCount: Object.keys(checked).length, batchAllChecked: true });
  },

  // 引导逐人拍照：返回 [{id, checkin_photo}]
  collectBatchPhotos(ids) {
    const self = this;
    const photoCompress = require('../../utils/photo-compress');
    const names = {};
    this.data.list.forEach(r => { names[r.id] = r.elder_name || '老人'; });
    return new Promise((resolve, reject) => {
      const results = [];
      const next = (i) => {
        if (i >= ids.length) return resolve(results);
        const id = ids[i];
        wx.showModal({
          title: '第 ' + (i + 1) + '/' + ids.length + ' 位 · ' + names[id],
          content: '现在给「' + names[id] + '」拍一张现场照，拍完继续下一位。',
          confirmText: '拍照',
          cancelText: '跳过',
          success: (r) => {
            if (!r.confirm) { results.push({ id: id }); return next(i + 1); }
            wx.chooseMedia({
              count: 1, mediaType: ['image'], sourceType: ['camera'],
              sizeType: ['compressed'], camera: 'back',
              success: (res) => {
                photoCompress.pickOneAndCompress(res)
                  .then((b64) => { results.push({ id: id, checkin_photo: b64 }); next(i + 1); })
                  .catch(() => { results.push({ id: id }); next(i + 1); });
              },
              fail: () => { results.push({ id: id }); next(i + 1); },
            });
          },
        });
      };
      next(0);
    });
  },

  onBatchCheckIn() {
    const ids = Object.keys(this.data.batchChecked).map(Number).filter(Boolean);
    if (!ids.length) { wx.showToast({ title: '请先勾选老人', icon: 'none' }); return; }
    if (this.data.batchSubmitting) return;

    wx.getLocation({
      type: 'gcj02',
      isHighAccuracy: true,
      success: (loc) => {
        this.setData({ batchSubmitting: true });
        wx.showLoading({ title: '准备拍照…', mask: true });
        this.collectBatchPhotos(ids)
          .then((items) => {
            wx.showLoading({ title: '正在批量签到…', mask: true });
            return api.staffDispatchBatchCheckIn({
              items: items,
              gps_lng: loc.longitude,
              gps_lat: loc.latitude,
            });
          })
          .then((d) => {
            wx.hideLoading();
            const n = (d && d.count) || ids.length;
            this.setData({
              batchSubmitting: false, batchMode: false,
              batchChecked: {}, batchCount: 0, batchAllChecked: false,
            });
            wx.showModal({
              title: '批量签到成功',
              content: '已为 ' + n + ' 位老人签到并开始服务，各自照片已回传。现在逐位填服务内容、签退即可。',
              showCancel: false,
            });
            this.setData({ tab: 'doing' });
            this.load();
          })
          .catch((err) => {
            wx.hideLoading();
            this.setData({ batchSubmitting: false });
            wx.showToast({ title: (err && err.message) || '批量签到失败', icon: 'none' });
          });
      },
      fail: () => {
        // 2026-11-28：权限被拒走统一四级引导（弹窗→小程序设置→手机系统设置），开好自动重试
        const auth = require('../../utils/authorize');
        auth.ensureLocation({ interactive: true }).then((ok) => {
          if (!ok) {
            wx.showModal({
              title: '定位失败',
              content: '批量签到必须带定位。请确认手机定位开关已打开后重试。',
              showCancel: false,
            });
            return;
          }
          this.onBatchCheckIn();
        });
      },
    });
  },

  callElder(e) {
    const phone = e.currentTarget.dataset.phone;
    if (phone) wx.makePhoneCall({ phoneNumber: String(phone) }).catch(() => {});
  },

  openMap(e) {
    const { addr, lat, lng } = e.currentTarget.dataset;
    if (lat && lng) {
      wx.openLocation({ latitude: Number(lat), longitude: Number(lng), name: addr || '老人住址', scale: 17 });
      return;
    }
    if (addr) {
      wx.setClipboardData({
        data: String(addr),
        success: () => wx.showToast({ title: '地址已复制，可粘贴到地图搜索', icon: 'none' }),
      });
    }
  },
});
