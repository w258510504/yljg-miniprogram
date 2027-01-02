// 银龄守望者 - 我的工单（接单、打卡）
const api = require('../../utils/api');
const permission = require('../../utils/permission');
const app = getApp();

Page({
  // 空函数：弹窗面板阻止点击冒泡到遮罩层（2026-11-28 修复弹窗误触关闭）
  noop() {},

  data: {
    currentStatus: 'pending',
    orders: [],
    pendingCount: 0,
    loading: true,
    // 完成弹窗
    showCompleteModal: false,
    currentOrder: null,
    servicePhotos: [],
    serviceNote: '',
    submitting: false,
    // 服务项目勾选（守望者可选，不做强制校验）
    showItemsPanel: false,
    selectedItems: [],
    // 计时器
    timer: null,
    // 当前Tab文案（字符串，供空状态提示用）
    statusText: '待接单',
    // 订单跟踪弹窗
    showTrackModal: false,
    trackOrder: null,
    trackBefore: [],
    trackDuring: [],
    trackAfter: [],
    trackPhotos: [],
    trackReport: ''
  },

  onLoad() {
    this.loadOrders();
  },

  onShow() {
    this.loadOrders();
    // 启动计时器更新服务时长
    this.startTimer();
    // 首次进守望者工单台引导关注服务号（长期收派单/SOS 提醒，组件内部去重）
    // 定时器要留句柄：页面卸载后必须清掉，否则回调里 selectComponent 已不可用会报错
    if (this._guideTimer) clearTimeout(this._guideTimer);
    this._guideTimer = setTimeout(() => {
      this._guideTimer = null;
      if (typeof this.selectComponent !== 'function') return;
      const c = this.selectComponent('#followMpGuide');
      if (c && c.guide) c.guide('guardian');
    }, 1000);
  },

  onUnload() {
    this.stopTimer();
    if (this._guideTimer) { clearTimeout(this._guideTimer); this._guideTimer = null; }
  },

  // 加载订单列表（2026-10-25 对接真实后端）
  // 后端状态: pending_grab(待抢单) service_assigned(已派单) service_start(服务中) pending_check(待验收) completed
  // 前端 Tab: pending / accepted / in_service / completed
  STATUS_MAP: {
    accepted: 'service_assigned',
    in_service: 'service_start',
    completed: 'completed'
  },

  // Tab 文案（字符串，供空状态提示）
  STATUS_TEXT_MAP: {
    pending: '待接单',
    accepted: '已接单',
    in_service: '服务中',
    completed: '已完成'
  },

  // 解析服务照片（JSON 列可能是数组或字符串）
  parsePhotos(v) {
    if (!v) return [];
    if (Array.isArray(v)) return v;
    try {
      const arr = JSON.parse(v);
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  },

  async loadOrders() {
    this.setData({ loading: true });
    const tab = this.data.currentStatus;

    try {
      // 「待接单」Tab 拉抢单大厅；其余 Tab 拉我的接单（按状态筛选）
      const url = tab === 'pending'
        ? '/api/guardian/grab-orders'
        : '/api/guardian/orders?status=' + this.STATUS_MAP[tab];
      const data = await api.request({
        url,
        method: 'GET',
        guardianToken: true
      });

      const STATUS_TEXT = {
        pending_grab: '待接单',
        service_assigned: '已接单',
        service_start: '服务中',
        pending_check: '待验收',
        completed: '已完成'
      };
      // 后端状态 → 前端 Tab 状态（wxml 按 pending/accepted/in_service/completed 分支渲染按钮）
      const TAB_OF = {
        pending_grab: 'pending',
        service_assigned: 'accepted',
        service_start: 'in_service',
        pending_check: 'completed',
        completed: 'completed'
      };
      const orders = (data.orders || []).map(o => ({
        id: o.id,
        orderNo: o.order_no,
        serviceName: o.service_name || o.service_type || '服务订单',
        serviceType: o.service_type || '',
        customerName: o.elder_name || '长者',
        customerPhone: o.elder_phone_mask || o.elder_phone || '',
        address: o.service_address || '',
        // 服务地址坐标（后端若回传则映射，否则置空，导航时兜底，P6）
        latitude: o.service_lat || o.latitude || o.lat || '',
        longitude: o.service_lng || o.longitude || o.lng || '',
        price: o.final_price || o.service_price || 0,
        status: TAB_OF[o.status] || o.status,
        statusText: STATUS_TEXT[o.status] || o.status,
        serviceTime: o.scheduled_at || '',
        // —— 订单跟踪（服务前/中/后）字段 ——
        createdAt: o.created_at || '',
        grabbedAt: o.grabbed_at || '',
        assignedAt: o.assigned_at || '',
        scheduledAt: o.scheduled_at || '',
        checkInAt: o.check_in_at || '',
        checkInLoc: (o.check_in_lat && o.check_in_lng) ? (o.check_in_lat + ', ' + o.check_in_lng) : '',
        checkOutAt: o.check_out_at || '',
        checkOutPhotos: this.parsePhotos(o.check_out_photos).map(p => p.indexOf('http') === 0 ? p : ('https://api.ysjbj.cn' + p)),
        serviceReport: o.service_report || '',
        checkStatus: o.check_status || 'pending',
        completedAt: o.completed_at || '',
        startTime: o.check_in_at ? new Date(o.check_in_at).getTime() : null,
        completeTime: o.completed_at || ''
      }));
      this.setData({
        orders,
        filteredOrders: orders,
        pendingCount: tab === 'pending' ? orders.length : this.data.pendingCount,
        statusText: this.STATUS_TEXT_MAP[tab] || '',
        loading: false
      });
    } catch (err) {
      this.setData({ orders: [], filteredOrders: [], loading: false });
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  // 切换状态
  switchStatus(e) {
    const status = e.currentTarget.dataset.status;
    if (status === this.data.currentStatus) return;
    this.setData({ currentStatus: status, statusText: this.STATUS_TEXT_MAP[status] || '' });
    this.loadOrders();
  },

  // 接单
  async acceptOrder(e) {
    const id = e.currentTarget.dataset.id;

    wx.showModal({
      title: '确认接单',
      content: '接受后将由您负责此订单，确定接单吗？',
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '处理中...' });

          try {
            await api.request({
              url: `/api/guardian/grab-orders/${id}/grab`,
              method: 'POST',
              guardianToken: true
            });

            wx.hideLoading();
            wx.showToast({ title: '接单成功', icon: 'success' });
            this.loadOrders();
          } catch (err) {
            wx.hideLoading();
            wx.showToast({ title: err.message || '接单失败', icon: 'none' });
          }
        }
      }
    });
  },

  // 拨打客户电话
  callCustomer(e) {
    const phone = e.currentTarget.dataset.phone;
    wx.makePhoneCall({
      phoneNumber: phone,
      fail: () => {}
    });
  },

  // 导航到客户地址
  navigateToAddress(e) {
    const item = e.currentTarget.dataset.item;
    const lat = parseFloat(item.latitude);
    const lng = parseFloat(item.longitude);
    if (isNaN(lat) || isNaN(lng)) {
      // 后端未回传坐标时，复制地址给用户自行粘贴到地图 App（避免 NaN 导致 openLocation 失败）
      if (item.address) {
        wx.setClipboardData({
          data: item.address,
          success: () => wx.showToast({ title: '已复制地址，请粘贴到地图', icon: 'none' }),
          fail: () => wx.showToast({ title: '暂无位置坐标', icon: 'none' })
        });
      } else {
        wx.showToast({ title: '暂无位置信息', icon: 'none' });
      }
      return;
    }
    wx.openLocation({
      latitude: lat,
      longitude: lng,
      name: item.customerName + '家',
      address: item.address,
      scale: 18
    });
  },

  // 开始服务（打卡）
  async startService(e) {
    const id = e.currentTarget.dataset.id;

    wx.showModal({
      title: '开始服务',
      content: '确定要开始服务吗？将记录当前位置作为服务开始地点。',
      success: async (res) => {
        if (res.confirm) {
          wx.showLoading({ title: '打卡中...' });

          // 获取当前位置
          const location = await new Promise((resolve, reject) => {
            wx.getLocation({
              type: 'gcj02',
              success: resolve,
              fail: reject
            });
          }).catch(() => null);

          try {
            await api.request({
              url: `/api/guardian/orders/${id}/check-in`,
              method: 'POST',
              guardianToken: true,
              data: {
                lat: location && location.latitude,
                lng: location && location.longitude
              }
            });

            wx.hideLoading();
            wx.showToast({ title: '开始服务', icon: 'success' });
            this.loadOrders();
          } catch (err) {
            wx.hideLoading();
            wx.showToast({ title: err.message || '签到失败', icon: 'none' });
          }
        }
      }
    });
  },

  // 打开完成服务弹窗
  openCompleteModal(e) {
    const item = e.currentTarget.dataset.item;
    this.setData({
      showCompleteModal: true,
      currentOrder: item,
      servicePhotos: [],
      serviceNote: '',
      selectedItems: []
    });
  },

  closeCompleteModal() {
    this.setData({
      showCompleteModal: false,
      currentOrder: null
    });
  },

  // 添加照片（走统一权限封装，含隐私协议兜底）
  addPhoto() {
    const that = this;
    permission.chooseImageWithPermission({
      count: Math.max(3 - this.data.servicePhotos.length, 1),
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success(res) {
        const photos = (res.tempFilePaths || []).concat(
          (res.tempFiles || []).map(function(f) { return f.tempFilePath; })
        );
        that.setData({
          servicePhotos: that.data.servicePhotos.concat(photos).slice(0, 3)
        });
      },
      fail(err) {
        if (err && err.errMsg && err.errMsg.includes('cancel')) return;
        wx.showToast({ title: '选择图片失败，请重试', icon: 'none' });
      }
    });
  },

  removePhoto(e) {
    const index = e.currentTarget.dataset.index;
    const photos = this.data.servicePhotos.filter((_, i) => i !== index);
    this.setData({ servicePhotos: photos });
  },

  onNoteInput(e) {
    this.setData({ serviceNote: e.detail.value });
  },

  // ===== 服务项目勾选（守望者可选，不强制至少1项） =====
  onPickServiceItems() {
    this.setData({ showItemsPanel: true });
  },
  onItemsConfirm(e) {
    const items = (e && e.detail && e.detail.items) || [];
    this.setData({ selectedItems: items, showItemsPanel: false });
  },
  onItemsCancel() {
    this.setData({ showItemsPanel: false });
  },
  onClearServiceItems() {
    this.setData({ selectedItems: [] });
  },

  // 提交完成
  // 上传单张图片到服务器，返回完整URL
  uploadImage(filePath) {
    return new Promise((resolve, reject) => {
      const token = wx.getStorageSync('guardian_token') || wx.getStorageSync('token') || '';
      wx.uploadFile({
        url: 'https://api.ysjbj.cn/api/upload/image',
        filePath,
        name: 'file',
        header: { Authorization: `Bearer ${token}` },
        success(uploadRes) {
          try {
            const data = JSON.parse(uploadRes.data);
            if (data.code === 0) {
              const url = (data.url && data.url.startsWith('http'))
                ? data.url
                : (data.url ? 'https://api.ysjbj.cn' + data.url : '');
              resolve(url);
            } else {
              reject(new Error(data.message || '上传失败'));
            }
          } catch (e) {
            reject(new Error('上传失败'));
          }
        },
        fail() { reject(new Error('上传失败，请重试')); }
      });
    });
  },

  async submitComplete() {
    const { currentOrder, serviceNote, submitting, servicePhotos, selectedItems } = this.data;
    if (submitting) return;

    this.setData({ submitting: true });
    wx.showLoading({ title: '提交中...' });

    // 获取当前位置（结束打卡）
    const location = await new Promise((resolve, reject) => {
      wx.getLocation({
        type: 'gcj02',
        success: resolve,
        fail: reject
      });
    }).catch(() => null);

    // 上传服务照片（只上传本地临时路径的文件）
    let photoUrls = [];
    if (servicePhotos && servicePhotos.length > 0) {
      try {
        wx.showLoading({ title: '上传照片...' });
        for (const p of servicePhotos) {
          if (p.startsWith('http')) {
            // 已经是服务器URL，直接用
            photoUrls.push(p);
          } else {
            // 本地临时路径，需要上传
            const url = await this.uploadImage(p);
            photoUrls.push(url);
          }
        }
      } catch (err) {
        wx.hideLoading();
        this.setData({ submitting: false });
        wx.showToast({ title: '照片上传失败：' + err.message, icon: 'none' });
        return;
      }
    }

    try {
      await api.request({
        url: `/api/guardian/orders/${currentOrder.id}/check-out`,
        method: 'POST',
        guardianToken: true,
        data: {
          lat: location && location.latitude,
          lng: location && location.longitude,
          photos: photoUrls,           // 后端要数组，存库时 JSON.stringify
          service_report: serviceNote,  // 服务报告
          service_items: selectedItems || []  // 可选服务项目，随签退留痕供家属端查看
        }
      });

      wx.hideLoading();
      this.setData({
        showCompleteModal: false,
        submitting: false
      });
      wx.showToast({ title: '服务完成', icon: 'success' });
      this.loadOrders();
    } catch (err) {
      wx.hideLoading();
      this.setData({ submitting: false });
      wx.showToast({ title: err.message || '签退失败', icon: 'none' });
    }
  },

  // 打开订单跟踪（服务前/中/后）
  openTrack(e) {
    const item = e.currentTarget.dataset.item;
    const fmt = (t) => t ? String(t).replace('T', ' ').slice(0, 16) : '';
    const CHECK_STATUS_TEXT = {
      pending: '待平台验收',
      approved: '验收已通过',
      rejected: '验收未通过，请联系平台'
    };

    const before = [
      { title: '工单生成', time: fmt(item.createdAt), desc: '工单已进入系统', done: !!item.createdAt },
      { title: '守望者接单', time: fmt(item.grabbedAt || item.assignedAt),
        desc: (item.grabbedAt || item.assignedAt) ? '已确定由您负责此工单' : '等待守望者接单',
        done: !!(item.grabbedAt || item.assignedAt) },
      { title: '预约上门', time: fmt(item.scheduledAt), desc: '', done: !!item.scheduledAt }
    ];

    const during = [
      { title: '上门签到', time: fmt(item.checkInAt),
        desc: item.checkInAt ? (item.checkInLoc ? '已记录打卡定位' : '已到达服务地点') : '尚未签到',
        done: !!item.checkInAt }
    ];

    const after = [
      { title: '服务签退', time: fmt(item.checkOutAt), desc: '服务完成后签退', done: !!item.checkOutAt },
      { title: '平台验收', time: fmt(item.completedAt),
        desc: CHECK_STATUS_TEXT[item.checkStatus] || '待平台验收',
        done: item.checkStatus === 'approved' }
    ];
    // 计算服务时长
    if (item.checkInAt && item.checkOutAt) {
      const mins = Math.max(0, Math.round((new Date(item.checkOutAt) - new Date(item.checkInAt)) / 60000));
      after[0].desc = '服务完成，时长约 ' + mins + ' 分钟';
    }

    this.setData({
      showTrackModal: true,
      trackOrder: item,
      trackBefore: before,
      trackDuring: during,
      trackAfter: after,
      trackPhotos: item.checkOutPhotos || [],
      trackReport: item.serviceReport || ''
    });
  },

  closeTrack() {
    this.setData({ showTrackModal: false, trackOrder: null });
  },

  // 预览跟踪里的服务照片
  previewTrackPhoto(e) {
    const url = e.currentTarget.dataset.url;
    wx.previewImage({ current: url, urls: this.data.trackPhotos });
  },

  // 启动计时器
  startTimer() {
    this.stopTimer();
      this.timer = setInterval(() => {
      const orders = this.data.orders.map(o => {
        if (o.status === 'in_service' && o.startTime) {
          const elapsed = Math.floor((Date.now() - o.startTime) / 1000);
          const hours = Math.floor(elapsed / 3600);
          const minutes = Math.floor((elapsed % 3600) / 60);
          const seconds = elapsed % 60;
          o.serviceDuration = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
        }
        return o;
      });
      this.setData({ orders, filteredOrders: orders });
    }, 1000);
  },

  stopTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  },

  goBack() {
    wx.navigateBack();
  }
});
