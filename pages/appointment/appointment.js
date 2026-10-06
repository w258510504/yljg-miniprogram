// pages/appointment/appointment.js
const { getStoreDetail, getServiceDetail, createAppointment, getMyAppointments } = require('../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "预约服务",
    storeId: '',
    store: {},
    services: [],
    selectedService: null,
    preselectedServiceId: '',  // 2026-07-16: 从外部页面跳转时预选服务
    showServiceTip: false,   // 2026-07-16: 是否显示服务说明浮条
    selectedDate: '',
    selectedTime: '',
    remark: '',
    durationOptions: [
      { value: 1, text: '1小时' },
      { value: 2, text: '2小时' },
      { value: 3, text: '3小时' },
      { value: 4, text: '4小时' },
      { value: 5, text: '5小时' },
      { value: 6, text: '6小时' },
      { value: 8, text: '8小时（整天）' }
    ],
    durationIndex: 1,
    durationHours: 2,
    totalPoints: 0,
    userPoints: 0,
    canSubmit: false
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    const { storeId, serviceId } = options;
    if (storeId) {
      this.setData({ storeId });
      this.loadStoreInfo(storeId, serviceId);
    } else if (serviceId) {
      // 2026-07-16: 无门店ID时，直接加载服务详情并预选
      this.setData({ preselectedServiceId: serviceId });
      this.loadServiceDetail(serviceId);
    }
    // 获取用户积分
    const userInfo = wx.getStorageSync('userInfo') || {};
    this.setData({ userPoints: userInfo.points || 0 });
    // 设置默认日期为明天
    this.setDefaultDate();
  },

  // 设置默认日期
  setDefaultDate() {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dateStr = tomorrow.toISOString().split('T')[0];
    this.setData({ selectedDate: dateStr });
  },

  // 加载门店信息（2026-07-16 支持 serviceId 预选）
  async loadStoreInfo(storeId, preselectedServiceId) {
    wx.showLoading({ title: '加载中...' });
    try {
      const res = await getStoreDetail(storeId);
      if (res.code === 0) {
        const services = (res.data && res.data.services) || [];
        this.setData({
          store: res.data || {},
          services: services
        });
        // 如果有预选服务ID，自动选中
        if (preselectedServiceId) {
          const svc = services.find(s => String(s.id) === String(preselectedServiceId));
          if (svc) {
            this.setData({ selectedService: svc });
            this.calculateCost();
            this.checkCanSubmit();
          }
        }
      }
    } catch (err) {
      console.error('加载门店信息失败:', err);
    } finally {
      wx.hideLoading();
    }
  },

  // 2026-07-16: 无门店时直接加载服务详情
  async loadServiceDetail(serviceId) {
    wx.showLoading({ title: '加载中...' });
    try {
      const res = await getServiceDetail(serviceId);
      if (res.code === 0) {
        const svc = res.data;
        this.setData({
          selectedService: svc,
          services: [svc],
          showServiceTip: true,  // 顶部显示服务说明
        });
        this.calculateCost();
        this.checkCanSubmit();
      }
    } catch (err) {
      console.error('加载服务详情失败:', err);
    } finally {
      wx.hideLoading();
    }
  },

  // 选择服务
  onSelectService(e) {
    const { item } = e.currentTarget.dataset;
    this.setData({ selectedService: item });
    this.calculateCost();
    this.checkCanSubmit();
  },

  // 日期选择
  onDateChange(e) {
    this.setData({ selectedDate: e.detail.value });
    this.checkCanSubmit();
  },

  // 时间选择
  onTimeChange(e) {
    this.setData({ selectedTime: e.detail.value });
    this.checkCanSubmit();
  },

  // 时长选择
  onDurationChange(e) {
    const index = e.detail.value;
    const option = this.data.durationOptions[index];
    this.setData({
      durationIndex: index,
      durationHours: option.value
    });
    this.calculateCost();
    this.checkCanSubmit();
  },

  // 备注输入
  onRemarkInput(e) {
    this.setData({ remark: e.detail.value });
  },

  // 计算费用
  calculateCost() {
    const { selectedService, durationHours } = this.data;
    if (selectedService) {
      const total = selectedService.price * durationHours;
      this.setData({ totalPoints: total });
    }
  },

  // 检查是否可提交
  checkCanSubmit() {
    const { storeId, selectedService, selectedDate, selectedTime } = this.data;
    const canSubmit = !!(storeId && selectedService && selectedDate && selectedTime);
    this.setData({ canSubmit });
  },

  // 提交预约
  async onSubmit() {
    const { storeId, selectedService, selectedDate, selectedTime, durationHours, remark } = this.data;

    // 校验积分是否足够
    if (this.data.totalPoints > this.data.userPoints) {
      wx.showModal({
        title: '积分不足',
        content: `您的积分余额为${this.data.userPoints}，本次需要${this.data.totalPoints}积分`,
        confirmText: '去充值',
        cancelText: '取消',
        success: (res) => {
          if (res.confirm) {
            wx.showToast({ title: '积分充值功能开发中', icon: 'none' });
          }
        }
      });
      return;
    }

    wx.showModal({
      title: '确认预约',
      content: `确认预约「${selectedService.name}」吗？\n将消耗${this.data.totalPoints}积分`,
      success: (res) => {
        if (res.confirm) {
          this.doSubmit();
        }
      }
    });
  },

  // 执行提交
  async doSubmit() {
    const { storeId, selectedService, selectedDate, selectedTime, durationHours, remark } = this.data;

    wx.showLoading({ title: '提交中...' });
    try {
      const res = await createAppointment({
        storeId,
        serviceId: selectedService.id,
        serviceDate: selectedDate,
        serviceTime: selectedTime,
        duration: durationHours,
        remark
      });

      if (res.code === 0) {
        wx.showToast({ title: '预约成功', icon: 'success' });
        setTimeout(() => {
          wx.navigateTo({ url: '/pages/orders/orders' });
        }, 1500);
      } else {
        wx.showToast({ title: res.message || '预约失败', icon: 'none' });
      }
    } catch (err) {
      console.error('预约失败:', err);
      wx.showToast({ title: '网络错误', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },

  goBack() {
    wx.navigateBack();
  }

});
