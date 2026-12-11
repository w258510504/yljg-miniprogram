// pages/health-archive/health-archive.js
// 健康档案 · 一人一档（2026-12-11）
// 身份：员工/社区社工=看+建，家属=只读（仅绑定老人）；长者/守望者/志愿者无入口。
const api = require('../../utils/api');
const identity = require('../../utils/identity');

const CATEGORIES = ['基础信息', '既往病史', '过敏史', '用药记录', '护理备注', '日常记录'];

Page({
  data: {
    statusBarHeight: 20,
    role: 'guest',        // staff / community / family
    roleLabel: '',
    canWrite: false,
    scopeLabel: '',       // 当前归属门店/社区（建档归属，不提供切换）
    loading: true,
    elders: [],
    // 搜不到时现场新建老人
    showNewElder: false,
    newName: '',
    newPhone: '',
    newGender: 0,         // 0未知 1男 2女
    newBirthday: '',
    newAddress: '',
    newSaving: false,
    elderId: 0,
    elder: null,           // 当前选中老人（列表项）
    archive: null,         // 聚合档案
    avatarChar: '老',      // 头像首字（WXML 不支持 slice，JS 预算）
    keyword: '',
    // 建档弹窗
    showEditor: false,
    editId: 0,
    editCategory: '日常记录',
    editCategories: CATEGORIES,
    editCategoryIndex: CATEGORIES.indexOf('日常记录'), // picker value 用（WXML 不支持 indexOf）
    editTitle: '',
    editContent: '',
    editDate: '',
    saving: false,
  },

  onLoad(options) {
    let sys = {};
    try { sys = wx.getSystemInfoSync(); } catch (e) {}
    const id = identity.resolve();
    const role = id.role === 'staff' ? 'staff' : (id.role === 'community' ? 'community' : (id.role === 'family' ? 'family' : 'guest'));
    // 无权限身份直接拦截
    if (role === 'guest') {
      wx.showModal({
        title: '无访问权限',
        content: '健康档案仅对门店员工、社区工作人员和家属开放。',
        showCancel: false,
        success: () => identity.safeBack(),
      });
      return;
    }
    const preset = Number(options.elderId || 0) || 0;
    this.setData({
      statusBarHeight: sys.statusBarHeight || 20,
      role: role,
      roleLabel: id.label || '',
      canWrite: (role === 'staff' || role === 'community'),
      elderId: preset,
      editDate: this._today(),
    });
    this.loadElders(preset);
  },

  _today() {
    const d = new Date(Date.now() + 8 * 3600 * 1000);
    const m = (d.getUTCMonth() + 1) < 10 ? '0' + (d.getUTCMonth() + 1) : '' + (d.getUTCMonth() + 1);
    const day = d.getUTCDate() < 10 ? '0' + d.getUTCDate() : '' + d.getUTCDate();
    return d.getUTCFullYear() + '-' + m + '-' + day;
  },

  // 请求选项：按身份选 token
  _opt(method, data) {
    return Object.assign({ method: method || 'GET', data: data || {} }, api.pickToken());
  },

  loadElders(preset, after) {
    this.setData({ loading: true });
    return api.request({ url: '/api/health-archive/elders', data: { keyword: this.data.keyword }, ...api.pickToken() })
      .then(res => {
        const list = (res && res.list) || [];
        let elderId = preset || this.data.elderId;
        // 家属无 preload 时默认第一个（已绑定）
        if (!elderId && list.length) elderId = list[0].id;
        const elder = list.find(x => x.id === elderId) || null;
        this.setData({
          elders: list, elderId: elderId, elder: elder, loading: false,
          scopeLabel: (res && res.scopeLabel) ? res.scopeLabel : '',
        }, () => {
          if (elderId) this.loadProfile(elderId);
          if (typeof after === 'function') after(elderId, list);
        });
      })
      .catch(err => {
        this.setData({ loading: false });
        wx.showToast({ title: (err && err.message) || '加载失败', icon: 'none' });
      });
  },

  onKeywordInput(e) {
    this.setData({ keyword: e.detail.value });
  },
  onSearch() {
    this.loadElders(0);
  },

  /* ===== 搜不到时现场新建老人（员工/社工/总部可建，家属无此入口） ===== */
  openNewElder() {
    if (!this.data.canWrite) {
      wx.showToast({ title: '当前身份不能建档', icon: 'none' });
      return;
    }
    this.setData({
      showNewElder: true,
      newName: this.data.keyword || '',  // 把搜索词带入姓名，少打一次
      newPhone: '', newGender: 0, newBirthday: '', newAddress: '',
    });
  },
  closeNewElder() { this.setData({ showNewElder: false }); },
  onNewName(e) { this.setData({ newName: e.detail.value }); },
  onNewPhone(e) { this.setData({ newPhone: e.detail.value }); },
  onNewGender(e) { this.setData({ newGender: Number(e.currentTarget.dataset.g) }); },
  onNewBirthday(e) { this.setData({ newBirthday: e.detail.value }); },
  onNewAddress(e) { this.setData({ newAddress: e.detail.value }); },

  // 新建老人 → 自动选中 → 弹出「新增健康档案」
  saveNewElder() {
    if (this.data.newSaving) return;
    const name = (this.data.newName || '').trim();
    if (!name) { wx.showToast({ title: '请填写姓名', icon: 'none' }); return; }
    this.setData({ newSaving: true });
    api.request({
      url: '/api/health-archive/elder',
      method: 'POST',
      data: {
        name: name,
        phone: (this.data.newPhone || '').trim(),
        gender: this.data.newGender,
        birthday: this.data.newBirthday || '',
        address: (this.data.newAddress || '').trim(),
      },
      ...api.pickToken(),
    }).then(res => {
      const newId = (res && (res.id || (res.data && res.data.id))) || 0;
      this.setData({ newSaving: false, showNewElder: false, keyword: '' });
      wx.showToast({ title: '已新建，接着填健康档案', icon: 'none' });
      // 刷新列表并锁定到新老人，再弹建档框
      this.loadElders(newId || 0, () => {
        if (newId) this.openEditorFor(newId);
      });
    }).catch(err => {
      this.setData({ newSaving: false });
      wx.showToast({ title: (err && err.message) || '新建失败', icon: 'none' });
    });
  },

  // 指定老人建档（新建后专用）：确保 elderId 指向新老人再开编辑框
  openEditorFor(elderId) {
    this.setData({ elderId: elderId, editId: 0, editCategory: '日常记录', editCategoryIndex: CATEGORIES.indexOf('日常记录'),
      editTitle: '', editContent: '', editDate: this._today(), showEditor: true });
  },

  selectElder(e) {
    const id = Number(e.currentTarget.dataset.id);
    const elder = this.data.elders.find(x => x.id === id) || null;
    this.setData({ elderId: id, elder: elder, archive: null }, () => this.loadProfile(id));
  },

  loadProfile(elderId) {
    if (!elderId) return;
    wx.showLoading({ title: '加载中', mask: true });
    api.request({ url: '/api/health-archive/profile', data: { elderId: elderId }, ...api.pickToken() })
      .then(res => {
        wx.hideLoading();
        const arch = res || null;
        const nm = (arch && arch.profile && arch.profile.name) || '老';
        this.setData({ archive: arch, avatarChar: nm.slice(0, 1) });
      })
      .catch(err => {
        wx.hideLoading();
        wx.showToast({ title: (err && err.message) || '读取失败', icon: 'none' });
      });
  },

  onPullDownRefresh() {
    this.loadElders(this.data.elderId).then(() => wx.stopPullDownRefresh());
  },

  // ===== 建档（仅员工/社工）=====
  openEditor(e) {
    if (!this.data.canWrite) {
      wx.showToast({ title: '当前身份只读', icon: 'none' });
      return;
    }
    const entry = e && e.currentTarget && e.currentTarget.dataset.entry;
    if (entry) {
      const cat = entry.category || '日常记录';
      this.setData({
        showEditor: true, editId: entry.id, editCategory: cat, editCategoryIndex: CATEGORIES.indexOf(cat),
        editTitle: entry.title || '', editContent: entry.content || '',
        editDate: entry.recordDate || this._today(),
      });
    } else {
      this.setData({
        showEditor: true, editId: 0, editCategory: '日常记录', editCategoryIndex: CATEGORIES.indexOf('日常记录'),
        editTitle: '', editContent: '', editDate: this._today(),
      });
    }
  },

  closeEditor() {
    this.setData({ showEditor: false });
  },

  noop() {},

  onCategoryChange(e) {
    const idx = Number(e.detail.value);
    this.setData({ editCategoryIndex: idx, editCategory: this.data.editCategories[idx] || '日常记录' });
  },
  onTitleInput(e) { this.setData({ editTitle: e.detail.value }); },
  onContentInput(e) { this.setData({ editContent: e.detail.value }); },
  onDateChange(e) { this.setData({ editDate: e.detail.value }); },

  saveEntry() {
    if (!this.data.canWrite) return;
    const content = (this.data.editContent || '').trim();
    if (!content) { wx.showToast({ title: '请填写内容', icon: 'none' }); return; }
    if (this.data.saving) return;
    this.setData({ saving: true });
    const body = {
      elderId: this.data.elderId,
      category: this.data.editCategory,
      title: this.data.editTitle || '',
      content: content,
      recordDate: this.data.editDate || null,
    };
    const isEdit = !!this.data.editId;
    const url = isEdit ? '/api/health-archive/entries/' + this.data.editId : '/api/health-archive/entries';
    const method = isEdit ? 'PUT' : 'POST';
    api.request({ url, method, data: body, ...api.pickToken() })
      .then(() => {
        this.setData({ saving: false, showEditor: false });
        wx.showToast({ title: isEdit ? '已保存' : '已建档', icon: 'success' });
        this.loadProfile(this.data.elderId);
      })
      .catch(err => {
        this.setData({ saving: false });
        wx.showToast({ title: (err && err.message) || '保存失败', icon: 'none' });
      });
  },

  deleteEntry(e) {
    if (!this.data.canWrite) return;
    const id = Number(e.currentTarget.dataset.id);
    wx.showModal({
      title: '删除确认', content: '确定删除这条健康档案记录？',
      success: (r) => {
        if (!r.confirm) return;
        api.request({ url: '/api/health-archive/entries/' + id, method: 'DELETE', ...api.pickToken() })
          .then(() => {
            wx.showToast({ title: '已删除', icon: 'success' });
            this.loadProfile(this.data.elderId);
          })
          .catch(err => wx.showToast({ title: (err && err.message) || '删除失败', icon: 'none' }));
      },
    });
  },

  // 打开体检报告文件
  openFile(e) {
    const url = e.currentTarget.dataset.url;
    if (!url) return;
    wx.navigateTo({ url: '/pages/webview/webview?url=' + encodeURIComponent(url), fail: () => {} });
  },

  goBack() { identity.safeBack(); },
});
