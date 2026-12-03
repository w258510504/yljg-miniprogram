// pages/task/create/create.js
const api = require('../../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "创建任务",
    // 服务信息（从上一个页面传入）
    serviceType: '',
    serviceName: '',
    serviceId: '',
    lat: '',
    lng: '',

    // 表单数据
    address: '',
    contactName: '',
    contactPhone: '',
    appointmentDate: '',
    appointmentTime: '',
    remark: '',

    // 定位
    userLocation: null,

    // 指定护工
    showCaregiverPicker: false,
    caregivers: [],
    selectedCaregiver: null,
    caregiversLoading: false,

    // 提交状态
    submitting: false,
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({ statusBarHeight: systemInfo.statusBarHeight || 20 });
    const { serviceType, serviceName, lat, lng, service_id, serviceId } = options;
    this.setData({
      serviceType: serviceType || '',
      serviceName: serviceName || '',
      serviceId: service_id || serviceId || '',
      lat: lat || '',
      lng: lng || '',
    });
    // 自动获取当前位置
    this.getLocation();
    // 加载可选护工列表
    this.loadCaregivers();
  },

  // 自动获取当前位置
  getLocation() {
    wx.getLocation({
      type: 'gcj02',
      success: (res) => {
        this.setData({
          userLocation: { lat: res.latitude, lng: res.longitude },
          lat: res.latitude,
          lng: res.longitude,
        });
        // 2026-11-15 修复：定位成功后才拿到坐标，必须在这里重新加载护工列表，
        // 否则 onLoad 同步那次因 lat/lng 为空直接 return，列表永远空。
        this.loadCaregivers();
      },
      fail: () => {
        // 定位失败不影响表单
      },
    });
  },

  // 选择位置（打开地图选点）
  chooseLocation() {
    wx.chooseLocation({
      success: (res) => {
        this.setData({
          address: res.name || res.address,
          lat: res.latitude,
          lng: res.longitude,
          userLocation: { lat: res.latitude, lng: res.longitude },
        });
        // 手选地址后按新坐标刷新附近护工
        this.loadCaregivers();
      },
    });
  },

  // 加载附近护工
  async loadCaregivers() {
    const { lat, lng } = this.data;
    if (!lat || !lng) return;

    this.setData({ caregiversLoading: true });
    try {
      const workers = await api.getNearbyWorkers(lat, lng, 5000);
      // 过滤有空位的护工
      const available = (workers || []).filter(w => w.status === 'available' || !w.status);
      this.setData({ caregivers: available, caregiversLoading: false });
    } catch (err) {
      console.error('获取护工列表失败', err);
      this.setData({ caregiversLoading: false });
    }
  },

  // 显示/隐藏护工选择器
  toggleCaregiverPicker() {
    this.setData({ showCaregiverPicker: !this.data.showCaregiverPicker });
  },

  // 选择护工
  selectCaregiver(e) {
    const idx = e.currentTarget.dataset.idx;
    const caregiver = this.data.caregivers[idx];
    this.setData({ selectedCaregiver: caregiver, showCaregiverPicker: false });
  },

  // 清除已选护工
  clearCaregiver() {
    this.setData({ selectedCaregiver: null });
  },

  // 选择预约日期
  bindDateChange(e) {
    this.setData({ appointmentDate: e.detail.value });
  },

  // 选择预约时间
  bindTimeChange(e) {
    this.setData({ appointmentTime: e.detail.value });
  },

  // 联系人姓名输入
  onContactNameInput(e) {
    this.setData({ contactName: e.detail.value });
  },

  // 联系电话输入
  onContactPhoneInput(e) {
    this.setData({ contactPhone: e.detail.value });
  },

  // 备注输入
  onRemarkInput(e) {
    this.setData({ remark: e.detail.value });
  },

  // 验证表单
  validate() {
    const { address, contactName, contactPhone, appointmentDate, appointmentTime } = this.data;
    if (!address) {
      wx.showToast({ title: '请填写服务地址', icon: 'none' }); return false;
    }
    if (!contactName) {
      wx.showToast({ title: '请填写联系人姓名', icon: 'none' }); return false;
    }
    if (!contactPhone) {
      wx.showToast({ title: '请填写联系电话', icon: 'none' }); return false;
    }
    if (!/^1[3-9]\d{9}$/.test(contactPhone)) {
      wx.showToast({ title: '请输入正确的手机号', icon: 'none' }); return false;
    }
    if (!appointmentDate) {
      wx.showToast({ title: '请选择预约日期', icon: 'none' }); return false;
    }
    if (!appointmentTime) {
      wx.showToast({ title: '请选择预约时间', icon: 'none' }); return false;
    }
    return true;
  },

  // 提交订单
  submitOrder() {
    if (this.data.submitting) return;
    if (!this.validate()) return;

    const { serviceType, serviceName, serviceId, address, contactName, contactPhone, lat, lng, appointmentDate, appointmentTime, remark, selectedCaregiver } = this.data;

    const appointmentDatetime = `${appointmentDate} ${appointmentTime}:00`;

    const taskData = {
      service_id: serviceId || '',
      service_type: serviceType || 'other',
      service_name: serviceName || '综合服务',
      address,
      contact_name: contactName,
      contact_phone: contactPhone,
      lat,
      lng,
      appointment_time: appointmentDatetime,
      remark: remark || '',
      // 指定的护工ID（可选）
      designated_worker_id: (selectedCaregiver && selectedCaregiver.id) || '',
    };

    this.setData({ submitting: true });
    wx.showLoading({ title: '提交中...' });

    api.createTaskWithLocation(taskData).then(res => {
      wx.hideLoading();
      wx.showModal({
        title: '提交成功',
        content: '您的服务请求已提交，门店将尽快与您联系确认。',
        showCancel: false,
        success: () => {
          // 跳转到工单记录页
          wx.navigateBack();
        },
      });
    }).catch(err => {
      wx.hideLoading();
      this.setData({ submitting: false });
      wx.showToast({ title: err.message || '提交失败，请重试', icon: 'none' });
    });
  },

  goBack() {
    wx.navigateBack();
  }

});
