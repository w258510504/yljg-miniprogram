// pages/appointment/appointment.js
const { getStoreDetail, getServiceDetail, createAppointment, getMyAppointments } = require('../../utils/api');
const { wxPay } = require('../../utils/payment');
const app = getApp();

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "预约服务",
    storeId: '',
    store: {},
    services: [],
    selectedService: null,
    preselectedServiceId: '',  // 2026-07-16: 从外部页面跳转时预选服务
    preferredCaregiverId: '', // 从护工详情「立即预约」带入的护工ID（P7）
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
    const { storeId, serviceId, caregiverId } = options;
    if (storeId) {
      this.setData({ storeId, preferredCaregiverId: caregiverId || '' });
      this.loadStoreInfo(storeId, serviceId);
    } else if (serviceId) {
      // 2026-07-16: 无门店ID时，直接加载服务详情并预选
      this.setData({ preselectedServiceId: serviceId });
      this.loadServiceDetail(serviceId);
    } else if (caregiverId) {
      this.setData({ preferredCaregiverId: caregiverId });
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
      // api.request 已解包，res 直接就是门店对象（含 services）
      const store = res || {};
      const services = store.services || [];
      this.setData({
        store: store,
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
        const svc = res.data || {};
        // 2026-11-15 修复：仅传 serviceId 的入口（颐养到家/服务推荐）此前 storeId 恒空，
        // checkCanSubmit 要求 storeId，导致提交按钮永远灰。后端 /api/service/detail 返回完整
        // 服务行（含 store_id），据此补全；再兜底登录用户/全局门店，确保能提交。
        const userInfo = wx.getStorageSync('userInfo') || {};
        const fallbackStoreId = userInfo.storeId || (app.globalData && app.globalData.userInfo && app.globalData.userInfo.storeId) || '';
        const resolvedStoreId = svc.store_id || svc.storeId || fallbackStoreId;
        this.setData({
          selectedService: svc,
          services: [svc],
          showServiceTip: true,  // 顶部显示服务说明
          storeId: resolvedStoreId || '',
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
  // 2026-11-23 修复：提交锁。onSubmit→showModal(异步)→doSubmit 链路上
  // 连点会弹出多个确认框、进而重复建单/重复扣积分（资损）。锁直到 doSubmit 结束才释放。
  async onSubmit() {
    if (this._submitting) return;
    const { storeId, selectedService, selectedDate, selectedTime, durationHours, remark, totalPoints, userPoints } = this.data;

    // 2026-11-19 积分+现金混合支付：积分不足不再拦死，自动积分全抵+现金补差（2026-11-28 口径统一：10积分=1元）
    if (totalPoints > userPoints) {
      const pointsUsed = Math.max(0, userPoints);
      const cashDue = Math.round(((totalPoints - pointsUsed) / 10) * 100) / 100;
      const cashTip = cashDue >= 0.01
        ? `本次需 ${totalPoints} 积分，您的 ${userPoints} 积分将全部抵扣（约${(pointsUsed / 10).toFixed(2)}元），还需现金支付 ${cashDue} 元`
        : `本次需 ${totalPoints} 积分，将直接现金支付 ${(totalPoints / 10).toFixed(2)} 元`;
      wx.showModal({
        title: '积分不足，可现金补差',
        content: cashTip + '\n\n确认后拉起微信支付，支付完成即预约成功',
        confirmText: '去支付',
        cancelText: '取消',
        success: (res) => {
          if (res.confirm) this.doSubmit({ payCash: true });
        }
      });
      return;
    }

    wx.showModal({
      title: '确认预约',
      content: `确认预约「${selectedService.name}」吗？\n将消耗${this.data.totalPoints}积分`,
      success: (res) => {
        if (res.confirm) {
          this.doSubmit({});
        }
      }
    });
  },

  // 执行提交
  async doSubmit(opts) {
    if (this._submitting) return; // 双重保险：直接调 doSubmit 也被锁拦住
    this._submitting = true;
    const { storeId, selectedService, selectedDate, selectedTime, durationHours, remark } = this.data;
    const payCash = opts && opts.payCash;

    wx.showLoading({ title: '提交中...', mask: true }); // mask 防止 loading 期间继续点击底层按钮
    try {
      const result = await createAppointment({
        storeId,
        serviceId: selectedService.id,
        caregiverId: this.data.preferredCaregiverId || '',
        serviceDate: selectedDate,
        serviceTime: selectedTime,
        duration: durationHours,
        remark,
        pay_cash: payCash ? 1 : 0
      });

      // 混合支付：后端返回待支付单，拉起微信支付现金补差部分
      if (result && result.status === 'pending_pay') {
        wx.hideLoading();
        try {
          await wxPay({
            amount: result.cashDue,
            order_no: result.payOrderNo,
            source: 'appointment',
            body: '银龄时光增辉-服务预约'
          });
          wx.showToast({ title: '支付成功，预约完成', icon: 'success' });
          setTimeout(() => {
            wx.navigateTo({ url: '/pages/orders/orders' });
          }, 1500);
        } catch (payErr) {
          // 用户取消/支付失败：预约单保留待支付，可重新发起
          wx.showModal({
            title: '未完成支付',
            content: (payErr && payErr.message || '支付未完成') + '\n预约已保留，可重新发起预约完成支付',
            showCancel: false,
            confirmText: '知道了'
          });
        }
        return;
      }

      // 纯积分路径：走到这里即预约成功
      wx.hideLoading();
      wx.showToast({ title: '预约成功', icon: 'success' });
      setTimeout(() => {
        wx.navigateTo({ url: '/pages/orders/orders' });
      }, 1500);
    } catch (err) {
      wx.hideLoading();
      console.error('预约失败:', err);
      wx.showToast({ title: (err && err.message) || '预约失败，请重试', icon: 'none' });
    } finally {
      // 所有路径（含 pending_pay 分支的 return）都释放锁，避免一次提交后永久卡死
      wx.hideLoading();
      this._submitting = false;
    }
  },

  goBack() {
    wx.navigateBack();
  }

});
