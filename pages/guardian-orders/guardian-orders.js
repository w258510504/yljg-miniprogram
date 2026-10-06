// 银龄守望者 - 我的工单（接单、打卡）
const api = require('../../utils/api');
const permission = require('../../utils/permission');
const app = getApp();

Page({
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
    // 计时器
    timer: null,
    statusText: {
      pending: '待接单',
      accepted: '已接单',
      in_service: '服务中',
      completed: '已完成'
    }
  },

  onLoad() {
    this.loadOrders();
  },

  onShow() {
    this.loadOrders();
    // 启动计时器更新服务时长
    this.startTimer();
  },

  onUnload() {
    this.stopTimer();
  },

  // 加载订单列表
  async loadOrders() {
    this.setData({ loading: true });

    try {
      const data = await api.request({
        url: '/api/guardian/my-orders',
        method: 'GET',
      });

      const pending = (data.orders || []).filter(o => o.status === 'pending');
      this.setData({
        orders: data.orders || [],
        pendingCount: pending.length,
        loading: false
      });
    } catch (err) {
      // 使用 mock 数据
      this.setData({
        orders: [
          {
            id: 1,
            orderNo: 'GD20260628001',
            serviceName: '日常探访陪护',
            serviceType: '探访陪护',
            customerName: '张大爷',
            customerPhone: '13800138001',
            address: '北京市朝阳区望京街道花家地小区3号楼201',
            latitude: 39.995,
            longitude: 116.481,
            price: 80,
            status: 'pending',
            statusText: '待接单',
            serviceTime: '2026-06-28 14:00'
          },
          {
            id: 2,
            orderNo: 'GD20260628002',
            serviceName: '上门生活服务',
            serviceType: '生活服务健康',
            customerName: '李奶奶',
            customerPhone: '13800138002',
            address: '北京市朝阳区南湖西园小区',
            latitude: 39.99,
            longitude: 116.47,
            price: 150,
            status: 'accepted',
            statusText: '已接单',
            serviceTime: '2026-06-28 15:30'
          },
          {
            id: 3,
            orderNo: 'GD20260628003',
            serviceName: '居家生活照料',
            serviceType: '生活代办',
            customerName: '王阿姨',
            customerPhone: '13800138003',
            address: '北京市朝阳区望京西园四区',
            latitude: 39.99,
            longitude: 116.46,
            price: 60,
            status: 'in_service',
            statusText: '服务中',
            startTime: Date.now() - 3600000, // 1小时前开始
            serviceDuration: '01:00'
          }
        ],
        pendingCount: 1,
        loading: false
      });
    }
  },

  // 切换状态
  switchStatus(e) {
    const status = e.currentTarget.dataset.status;
    this.setData({ currentStatus: status });
  },

  // 过滤订单
  get filteredOrders() {
    return this.data.orders.filter(o => o.status === this.data.currentStatus);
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
              url: `/api/guardian/orders/${id}/check-in`,
              method: 'POST',
            });

            wx.hideLoading();
            wx.showToast({ title: '接单成功', icon: 'success' });
            this.loadOrders();
          } catch (err) {
            wx.hideLoading();
            // Mock 成功
            const orders = this.data.orders.map(o => {
              if (o.id === id) {
                o.status = 'accepted';
                o.statusText = '已接单';
              }
              return o;
            });
            this.setData({
              orders,
              pendingCount: this.data.pendingCount - 1
            });
            wx.showToast({ title: '接单成功（预览模式）', icon: 'none' });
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
    wx.openLocation({
      latitude: parseFloat(item.latitude),
      longitude: parseFloat(item.longitude),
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
              data: {
                latitude: location && location.latitude,
                longitude: location && location.longitude
              }
            });

            wx.hideLoading();
            wx.showToast({ title: '开始服务', icon: 'success' });
            this.loadOrders();
          } catch (err) {
            wx.hideLoading();
            // Mock 成功
            const orders = this.data.orders.map(o => {
              if (o.id === id) {
                o.status = 'in_service';
                o.statusText = '服务中';
                o.startTime = Date.now();
              }
              return o;
            });
            this.setData({ orders });
            wx.showToast({ title: '开始服务（预览模式）', icon: 'none' });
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
      serviceNote: ''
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
    const { currentOrder, serviceNote, submitting, servicePhotos } = this.data;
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
        data: {
          note: serviceNote,
          latitude: location && location.latitude,
          longitude: location && location.longitude,
          photos: photoUrls.join(',')  // 逗号分隔的URL字符串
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
      // Mock 成功
      const orders = this.data.orders.map(o => {
        if (o.id === currentOrder.id) {
          o.status = 'completed';
          o.statusText = '已完成';
          o.completeTime = new Date().toLocaleString('zh-CN');
          o.totalDuration = '01:30';
        }
        return o;
      });
      this.setData({
        orders,
        showCompleteModal: false,
        submitting: false
      });
      wx.showToast({ title: '服务完成（预览模式）', icon: 'none' });
    }
  },

  // 查看详情
  viewDetail(e) {
    const item = e.currentTarget.dataset.item;
    wx.showModal({
      title: '订单详情',
      content: `订单号：${item.orderNo}\n服务：${item.serviceName}\n客户：${item.customerName}\n地址：${item.address}\n金额：¥${item.price}`,
      showCancel: false
    });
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
      this.setData({ orders });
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
