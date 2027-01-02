// 员工端 - 紧急求助处理
const api = require('../../utils/api');
const app = getApp();

Page({
  // 空函数：弹窗面板阻止点击冒泡到遮罩层（2026-11-28 修复弹窗误触关闭）
  noop() {},

  data: {
    pendingList: [],
    processingList: [],
    currentLocation: null,
    // 完成弹窗
    showCompleteModal: false,
    currentEmergencyId: null,
    completeResult: 'resolved',
    completeNote: '',
    submitting: false,
    boundOpenid: false,
    // 2026-11-12：批量处理模式
    batchMode: false,
    selectedIds: [],
    // 2027-01-02 派单（店长/管理员把求助派给本店店员，店员被派单后可看完整电话）
    showDispatchModal: false,
    dispatchAlertId: null,
    dispatchAlertName: '',
    dispatchCandidates: [],
    dispatchTarget: null,
    dispatchSubmitting: false,
    dispatchExpireMin: 15,
  },

  onLoad() {
    this.setData({ boundOpenid: !!wx.getStorageSync('staffBoundOpenid') });
    this.getCurrentLocation();
    this.loadEmergencyList();
    // 每30秒刷新一次
    this.timer = setInterval(() => {
      this.loadEmergencyList();
    }, 30000);
  },

  // 绑定微信，接收紧急求助实时推送
  async bindWechat() {
    try {
      wx.showLoading({ title: '绑定中...' });
      const code = await api.getWxCode();
      await api.bindStaff(code);
      // 绑定成功后引导授权订阅
      const res = await api.getWxTemplates();
      const list = (res && res.list) || [];
      const tmplIds = list.map(t => t.templateId).filter(Boolean);
      if (tmplIds.length) {
        const authRes = await api.subscribeMessage(tmplIds);
        const accepted = tmplIds.filter(tid => authRes[tid] === 'accept');
        if (accepted.length) await api.reportSubscribe(accepted);
      }
      wx.hideLoading();
      wx.setStorageSync('staffBoundOpenid', '1');
      this.setData({ boundOpenid: true });
      wx.showToast({ title: '已开启实时提醒', icon: 'success' });
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: (err && err.message) || '绑定失败', icon: 'none' });
    }
  },

  onShow() {
    this.loadEmergencyList();
  },

  onUnload() {
    if (this.timer) {
      clearInterval(this.timer);
    }
  },

  // 获取当前位置
  getCurrentLocation() {
    wx.getLocation({
      type: 'gcj02',
      success: (res) => {
        this.setData({
          currentLocation: { latitude: res.latitude, longitude: res.longitude }
        });
      },
      fail: () => {
        console.log('获取位置失败');
      }
    });
  },

  // 加载紧急求助列表
  async loadEmergencyList() {
    try {
      const data = await api.request({
        url: '/api/emergency/list',
        method: 'GET',
        staffToken: true,
      });

      const list = (data.list || []).map(item => {
        // 紧急联系人（老人打不通时可拨打家属备用）
        let contacts = item.contacts;
        if (typeof contacts === 'string') {
          try { contacts = JSON.parse(contacts); } catch (e) { contacts = []; }
        }
        if (!Array.isArray(contacts)) contacts = [];
        return {
          id: item.id,
          userName: item.user_name || '长者',
          phone: item.user_phone || '',
          address: item.address || '',
          latitude: item.lat,
          longitude: item.lng,
          status: item.status,
          type: item.type,
          storeName: item.store_name || '',
          contacts,
          sosType: item.type === 'fall' ? '跌倒报警' : '一键SOS',
          can_dispatch: !!item.can_dispatch,
          dispatched_to_me: !!item.dispatched_to_me,
          can_full: !!item.can_full,
          timeAgo: this.formatTimeAgo(item.created_at),
          acceptTime: item.handled_at ? this.formatTimeAgo(item.handled_at) : '',
          distance: this.calculateDistance(item.lat, item.lng),
        };
      });

      // 2026-11-15 修复：WXML 不支持 selectedIds.indexOf() 调用，勾选态恒不显示。
      // 改为按当前 selectedIds 给每条记录预计算 selected 布尔字段。
      const sel = this.data.selectedIds || [];
      this.setData({
        pendingList: list.filter(i => i.status === 0).map(i => ({ ...i, selected: sel.indexOf(i.id) >= 0 })),
        processingList: list.filter(i => i.status === 1).map(i => ({ ...i, selected: sel.indexOf(i.id) >= 0 })),
      });
    } catch (err) {
      // 拉取失败清空，绝不用假数据误导员工
      this.setData({ pendingList: [], processingList: [] });
    }
  },

  // 相对时间显示（x分钟前）
  formatTimeAgo(dateStr) {
    if (!dateStr) return '';
    const diff = Date.now() - new Date(dateStr).getTime();
    if (diff < 0) return '刚刚';
    const min = Math.floor(diff / 60000);
    if (min < 1) return '刚刚';
    if (min < 60) return min + '分钟前';
    const hour = Math.floor(min / 60);
    if (hour < 24) return hour + '小时前';
    return Math.floor(hour / 24) + '天前';
  },

  // 计算距离
  calculateDistance(lat2, lng2) {
    const loc = this.data.currentLocation;
    if (!loc || !lat2 || !lng2) return '未知';

    const rad = (d) => d * Math.PI / 180;
    const R = 6371; // 地球半径 km

    const lat1 = loc.latitude;
    const lng1 = loc.longitude;

    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);

    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(rad(lat1)) * Math.cos(rad(lat2)) *
              Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const d = R * c;

    if (d < 1) {
      return Math.round(d * 1000) + 'm';
    }
    return d.toFixed(1) + 'km';
  },

  // 拨打电话
  callUser(e) {
    const phone = e.currentTarget.dataset.phone;
    if (!phone) {
      wx.showToast({ title: '该用户未留手机号', icon: 'none' });
      return;
    }
    // 2027-01-02 脱敏号码（含 *）不能拨：普通员工看不到完整电话，需店长派单
    if (String(phone).indexOf('*') >= 0) {
      wx.showToast({ title: '完整电话需店长派单后可见', icon: 'none' });
      return;
    }
    wx.makePhoneCall({
      phoneNumber: phone,
      fail: () => {}
    });
  },

  // 导航到老人位置
  navigateToUser(e) {
    const item = e.currentTarget.dataset.item;
    wx.openLocation({
      latitude: parseFloat(item.latitude),
      longitude: parseFloat(item.longitude),
      name: item.userName,
      address: item.address,
      scale: 18
    });
  },

  // 接受紧急求助
  async acceptEmergency(e) {
    const id = e.currentTarget.dataset.id;

    wx.showModal({
      title: '确认接受',
      content: '接受后将由您负责处理此紧急求助，确定接受吗？',
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '处理中...' });

          try {
            await api.request({
              url: `/api/emergency/${id}/handle`,
              method: 'POST',
              data: { action: 'accept' },
              staffToken: true,
            });

            wx.hideLoading();
            wx.showToast({ title: '已接受', icon: 'success' });
            this.loadEmergencyList();
          } catch (err) {
            wx.hideLoading();
            wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
          }
        }
      }
    });
  },

  // 打开完成弹窗
  completeEmergency(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({
      showCompleteModal: true,
      currentEmergencyId: id,
      completeResult: 'resolved',
      completeNote: ''
    });
  },

  closeCompleteModal() {
    this.setData({
      showCompleteModal: false,
      currentEmergencyId: null
    });
  },

  onResultChange(e) {
    this.setData({ completeResult: e.detail.value });
  },

  onNoteInput(e) {
    this.setData({ completeNote: e.detail.value });
  },

  // 提交完成
  async submitComplete() {
    const { currentEmergencyId, completeResult, completeNote, submitting } = this.data;
    if (submitting) return;

    if (!completeNote.trim()) {
      wx.showToast({ title: '请填写处理说明', icon: 'none' });
      return;
    }

    this.setData({ submitting: true });
    wx.showLoading({ title: '提交中...' });

    try {
      const resultText = completeResult === 'referred' ? '已转介' : completeResult === 'false_alarm' ? '误报' : '已解决';
      const remark = resultText + '：' + completeNote.trim();
      await api.request({
        url: `/api/emergency/${currentEmergencyId}/handle`,
        method: 'POST',
        data: { action: 'resolve', remark },
        staffToken: true,
      });

      wx.hideLoading();
      this.setData({
        showCompleteModal: false,
        submitting: false
      });
      wx.showToast({ title: '已完成', icon: 'success' });
      this.loadEmergencyList();
    } catch (err) {
      wx.hideLoading();
      this.setData({ submitting: false });
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
    }
  },

  // ============ 批量处理（2026-11-12） ============
  toggleBatchMode() {
    const on = !this.data.batchMode;
    // 关闭批量模式时清空勾选态，重开时列表项也必须是空心
    this.setData({
      batchMode: on,
      selectedIds: [],
      pendingList: this.data.pendingList.map(i => ({ ...i, selected: false })),
      processingList: this.data.processingList.map(i => ({ ...i, selected: false })),
    });
  },
  toggleSelect(e) {
    const id = Number(e.currentTarget.dataset.id);
    const sel = this.data.selectedIds.slice();
    const i = sel.indexOf(id);
    if (i >= 0) sel.splice(i, 1); else sel.push(id);
    const isSelected = sel.indexOf(id) >= 0;
    // 同步更新列表项的 selected，WXML 直接读 item.selected
    this.setData({
      selectedIds: sel,
      pendingList: this.data.pendingList.map(it => it.id === id ? { ...it, selected: isSelected } : it),
      processingList: this.data.processingList.map(it => it.id === id ? { ...it, selected: isSelected } : it),
    });
  },
  async batchHandle(action, remark) {
    const ids = this.data.selectedIds;
    if (!ids.length) { wx.showToast({ title: '请先勾选求助', icon: 'none' }); return; }
    wx.showLoading({ title: '处理中...' });
    try {
      await api.request({ url: '/api/emergency/batch-handle', method: 'POST', data: { ids, action, remark: remark || '' }, staffToken: true });
      wx.hideLoading();
      wx.showToast({ title: '已处理 ' + ids.length + ' 条', icon: 'success' });
      this.setData({
        selectedIds: [], batchMode: false,
        pendingList: this.data.pendingList.map(i => ({ ...i, selected: false })),
        processingList: this.data.processingList.map(i => ({ ...i, selected: false })),
      });
      this.loadEmergencyList();
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
    }
  },
  batchAccept() { this.batchHandle('accept'); },
  batchResolve() { this.batchHandle('resolve', '批量结案'); },
  batchFalse() { this.batchHandle('false_alarm', '批量误报'); },
  async batchCleanup() {
    const ids = this.data.selectedIds;
    if (!ids.length) { wx.showToast({ title: '请先勾选已处理项', icon: 'none' }); return; }
    wx.showLoading({ title: '清理中...' });
    try {
      await api.request({ url: '/api/emergency/cleanup', method: 'POST', data: { ids }, staffToken: true });
      wx.hideLoading();
      wx.showToast({ title: '已清理', icon: 'success' });
      this.setData({
        selectedIds: [], batchMode: false,
        pendingList: this.data.pendingList.map(i => ({ ...i, selected: false })),
        processingList: this.data.processingList.map(i => ({ ...i, selected: false })),
      });
      this.loadEmergencyList();
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
    }
  },

  // ===== 2027-01-02 派单 =====
  async openDispatch(e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name || '';
    this.setData({ showDispatchModal: true, dispatchAlertId: id, dispatchAlertName: name, dispatchCandidates: [], dispatchTarget: null });
    try {
      const res = await api.getDispatchCandidates(id);
      const d = (res && (res.list ? res : (res.data || res))) || {};
      const list = (d.list || []).map(x => ({ user_id: x.user_id, name: x.name || ('店员' + x.user_id), is_admin: !!x.is_admin }));
      this.setData({ dispatchCandidates: list, dispatchTarget: list.length ? list[0].user_id : null });
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '加载店员失败', icon: 'none' });
    }
  },
  pickDispatchTarget(e) {
    this.setData({ dispatchTarget: e.currentTarget.dataset.id });
  },
  closeDispatchModal() {
    this.setData({ showDispatchModal: false, dispatchSubmitting: false });
  },
  async submitDispatch() {
    if (!this.data.dispatchTarget) { wx.showToast({ title: '请选择店员', icon: 'none' }); return; }
    if (this.data.dispatchSubmitting) return;
    this.setData({ dispatchSubmitting: true });
    try {
      const res = await api.dispatchEmergency(this.data.dispatchAlertId, 'store_accounts', this.data.dispatchTarget, '');
      wx.showToast({ title: (res && res.message) || '已派单', icon: 'success' });
      this.setData({ showDispatchModal: false, dispatchSubmitting: false });
      this.loadEmergencyList();
    } catch (err) {
      this.setData({ dispatchSubmitting: false });
      wx.showToast({ title: (err && err.message) || '派单失败', icon: 'none' });
    }
  },

  goBack() {
    wx.navigateBack();
  }
});
