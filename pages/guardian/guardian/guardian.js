// pages/guardian/guardian/guardian.js - 银龄守护 v3.0
const api = require('../../../utils/api');
const identity = require('../../../utils/identity');

Page({
  // 空函数：弹窗面板阻止点击冒泡到遮罩层（2026-11-28 修复弹窗误触关闭）
  noop() {},

  data: {
    curCat: 'companion',
    loading: false,
    showBooking: false,
    bookingItem: {},
    submitting: false,

    // 外出陪同人
    patients: [],
    bfPatientId: '',
    bfName: '',
    bfPhone: '',
    bfGender: '',
    bfHospital: '',
    bfAddress: '',
    bfRemark: '',
    hospitals: [],

    // 预约日期/时间
    bfDate: '',
    bfTime: '09:00',
    minDate: '',
    genders: ['男', '女'],

    // 8大服务分类
    categories: [
      { key: 'companion', name: '陪同服务', icon: '🏥' },
      { key: 'visit', name: '上门探访', icon: '🏠' },
      { key: 'nursing', name: '养老院咨询', icon: '🏡' },
      { key: 'farm', name: '农活帮护', icon: '🌾' },
      { key: 'birthday', name: '生日陪伴', icon: '🎂' },
      { key: 'errand', name: '跑腿代劳', icon: '🛒' },
      { key: 'renovation', name: '适老改造', icon: '🔧' },
      { key: 'health', name: '智能设备', icon: '📱' },
    ],

    // 各分类完整数据
    allServices: {
      companion: [
        { id: 'c1', icon: '🕐', name: '半天陪同（4小时）', desc: '陪伴出行办事、代排队沟通', priceText: '¥200起', price: 200, bgColor: '#e3f2fd', showHospital: true, tags: ['半天', '代跑腿', '帮沟通'] },
        { id: 'c2', icon: '🕗', name: '全天陪同（8小时）', desc: '陪伴出行，子女更放心', priceText: '¥400起', price: 400, bgColor: '#e8f5e9', showHospital: true, tags: ['全天', '全程陪伴'] },
        { id: 'c3', icon: '💊', name: '代取物品', desc: '代取生活物品，可送上门', priceText: '¥150起', price: 150, bgColor: '#fff3e0', showHospital: true, tags: ['代取', '可上门'] },
        { id: 'c4', icon: '📋', name: '代办事项', desc: '代替跑腿，办理各类手续', priceText: '¥200起', price: 200, bgColor: '#fce4ec', showHospital: true, tags: ['代办', '代沟通'] },
        { id: 'c5', icon: '🔬', name: '专项事项陪同', desc: '协助办理各类专项事务', priceText: '¥250起', price: 250, bgColor: '#e8eaf6', showHospital: true, tags: ['专项', '长事务'] },
      ],
      visit: [
        { id: 'v1', icon: '👋', name: '定期探访关怀', desc: '陪老人聊天、读报、散步', priceText: '¥50起/次', price: 50, bgColor: '#e3f2fd', showHospital: false, tags: ['上门', '1-2小时'] },
        { id: 'v2', icon: '📞', name: '电话情感陪伴', desc: '定期电话慰问，倾听陪伴', priceText: '¥20/次', price: 20, bgColor: '#e8f5e9', showHospital: false, tags: ['电话', '30分钟'] },
        { id: 'v3', icon: '🧩', name: '兴趣活动陪伴', desc: '下棋、书法、手工等兴趣陪伴', priceText: '¥60起/次', price: 60, bgColor: '#fff3e0', showHospital: false, tags: ['兴趣', '陪活动'] },
        { id: 'v4', icon: '📺', name: '数字生活助手', desc: '教老人用手机、看视频', priceText: '¥30/次', price: 30, bgColor: '#fce4ec', showHospital: false, tags: ['教学', '1小时'] },
      ],
      nursing: [
        { id: 'n1', icon: '🏥', name: '养老院筛选推荐', desc: '根据需求推荐合适的养老机构', priceText: '免费咨询', price: 0, bgColor: '#e3f2fd', showHospital: false, tags: ['免费', '咨询'] },
        { id: 'n2', icon: '🗺️', name: '实地参观陪同', desc: '专人陪同参观养老院，实地评估', priceText: '¥100/次', price: 100, bgColor: '#e8f5e9', showHospital: false, tags: ['陪同', '实地'] },
        { id: 'n3', icon: '📝', name: '入住手续代办', desc: '全程代办入住手续和资料准备', priceText: '¥150', price: 150, bgColor: '#fff3e0', showHospital: false, tags: ['代办', '全流程'] },
        { id: 'n4', icon: '🏠', name: '适老化评估', desc: '上门评估居家适老化改造需求', priceText: '免费', price: 0, bgColor: '#e8eaf6', showHospital: false, tags: ['免费', '上门'] },
        { id: 'n5', icon: '🔄', name: '试住安排', desc: '安排短期试住体验', priceText: '面议', price: -1, bgColor: '#f3e5f5', showHospital: false, tags: ['试住'] },
      ],
      farm: [
        { id: 'f1', icon: '🌾', name: '农作物抢收', desc: '水稻、小麦等粮食作物抢收', priceText: '¥100/亩', price: 100, bgColor: '#e8f5e9', showHospital: false, tags: ['按亩计费'] },
        { id: 'f2', icon: '🥬', name: '蔬菜种植协助', desc: '翻地、播种、栽苗', priceText: '¥80起/天', price: 80, bgColor: '#e3f2fd', showHospital: false, tags: ['按天计费'] },
        { id: 'f3', icon: '🌱', name: '菜地日常打理', desc: '除草、浇水、施肥', priceText: '¥50/次', price: 50, bgColor: '#fff3e0', showHospital: false, tags: ['2-3小时'] },
        { id: 'f4', icon: '🐔', name: '家禽喂养', desc: '喂鸡、喂鸭等，可包月', priceText: '¥10/次', price: 10, bgColor: '#fce4ec', showHospital: false, tags: ['可包月'] },
        { id: 'f5', icon: '🛒', name: '农产品代销', desc: '帮老人拓宽销售渠道', priceText: '服务费5-10%', price: 0, bgColor: '#e8eaf6', showHospital: false, tags: ['服务费制'] },
        { id: 'f6', icon: '🚜', name: '农资代购', desc: '代购种子、化肥、农药', priceText: '¥20/次', price: 20, bgColor: '#fff8e1', showHospital: false, tags: ['代购'] },
      ],
      birthday: [
        { id: 'b1', icon: '📞', name: '电话生日祝福', desc: '客服人员老人生日当天致电', priceText: '免费', price: 0, bgColor: '#fce4ec', showHospital: false, tags: ['免费'] },
        { id: 'b2', icon: '🎁', name: '上门生日祝福', desc: '送蛋糕、鲜花、礼品上门', priceText: '¥80起', price: 80, bgColor: '#fff3e0', showHospital: false, tags: ['上门', '含礼品'] },
        { id: 'b3', icon: '🎉', name: '生日会组织', desc: '同月老人生日会，含餐点', priceText: '¥300起', price: 300, bgColor: '#e8f5e9', showHospital: false, tags: ['集体活动'] },
        { id: 'b4', icon: '🍰', name: '生日蛋糕代购', desc: '代购品牌蛋糕送上门', priceText: '商品价+¥20', price: 20, bgColor: '#e3f2fd', showHospital: false, tags: ['代购', '送上门'] },
        { id: 'b5', icon: '👨‍👩‍👧', name: '家属通知提醒', desc: '提前通知家属老人生日', priceText: '免费', price: 0, bgColor: '#f3e5f5', showHospital: false, tags: ['免费'] },
      ],
      errand: [
        { id: 'e1', icon: '🛒', name: '代购生活用品', desc: '3公里内10元，超出每公里+2元', priceText: '¥10起', price: 10, bgColor: '#e3f2fd', showHospital: false, tags: ['3公里内'] },
        { id: 'e2', icon: '💡', name: '代缴水电煤气', desc: '水电煤气话费等', priceText: '¥5/次', price: 5, bgColor: '#fff3e0', showHospital: false, tags: ['代缴'] },
        { id: 'e3', icon: '📦', name: '代取快递', desc: '3公里内5元', priceText: '¥5起', price: 5, bgColor: '#e8f5e9', showHospital: false, tags: ['3公里内'] },
        { id: 'e4', icon: '🪪', name: '代办证件', desc: '老年证、公交卡等', priceText: '¥30起', price: 30, bgColor: '#fce4ec', showHospital: false, tags: ['代办'] },
        { id: 'e5', icon: '🍲', name: '代买菜做饭', desc: '代买食材+上门做餐', priceText: '¥50起', price: 50, bgColor: '#fff8e1', showHospital: false, tags: ['含食材'] },
      ],
      renovation: [
        { id: 'r1', icon: '🚿', name: '浴室防滑改造', desc: '安装扶手、防滑垫', priceText: '¥200起', price: 200, bgColor: '#e3f2fd', showHospital: false, tags: ['安全'] },
        { id: 'r2', icon: '🦯', name: '走廊扶手安装', desc: '室内走廊安装安全扶手', priceText: '¥150/米', price: 150, bgColor: '#e8f5e9', showHospital: false, tags: ['按米计费'] },
        { id: 'r3', icon: '🪜', name: '门槛坡道改造', desc: '消除高低差，防绊倒', priceText: '¥300起', price: 300, bgColor: '#fff3e0', showHospital: false, tags: ['安全'] },
        { id: 'r4', icon: '💡', name: '智能感应灯', desc: '安装夜间感应灯，夜起不摸黑', priceText: '¥80起', price: 80, bgColor: '#fce4ec', showHospital: false, tags: ['智能'] },
        { id: 'r5', icon: '📱', name: '紧急呼叫器', desc: '一键呼叫，子女手机通知', priceText: '¥100起', price: 100, bgColor: '#e8eaf6', showHospital: false, tags: ['智能'] },
      ],
      health: [
        { id: 'h1', icon: '🩺', name: '智能设备协助', desc: '智能设备使用协助与提醒', priceText: '¥30/次', price: 30, bgColor: '#e3f2fd', showHospital: false, tags: ['智能设备'] },
        { id: 'h2', icon: '📊', name: '家庭信息建档', desc: '为老人建立家庭信息档案', priceText: '免费', price: 0, bgColor: '#e8f5e9', showHospital: false, tags: ['免费'] },
        { id: 'h3', icon: '💊', name: '生活提醒', desc: '定期电话提醒生活事务', priceText: '¥15/月', price: 15, bgColor: '#fff3e0', showHospital: false, tags: ['按月', '提醒'] },
        { id: 'h4', icon: '🍵', name: '养生茶饮指导', desc: '为您推荐适宜的日常茶饮', priceText: '免费', price: 0, bgColor: '#fce4ec', showHospital: false, tags: ['免费'] },
        { id: 'h5', icon: '🧘', name: '简易舒缓指导', desc: '指导居家休闲活动安排', priceText: '¥60/次', price: 60, bgColor: '#e8eaf6', showHospital: false, tags: ['舒缓'] },
      ],
    },

    curServices: [],
    curCategory: {},
    contractPendingCount: 0,
  },

  onLoad(options) {
    const cat = options.category || 'companion';
    const today = this.fmtDate(new Date());
    const tomorrow = this.fmtDate(new Date(Date.now() + 24 * 3600 * 1000));
    this.setData({ curCat: cat, minDate: today, bfDate: tomorrow });
    this.loadPatients();
    this.loadHospitals();
    this.switchCat({ currentTarget: { dataset: { key: cat } } });
  },

  onShow() {
    this.loadContractCount();
  },

  // 待签署合同数量（家属端电子合同入口）
  async loadContractCount() {
    try {
      // api.request 已解包，返回体就是 { pending, signed, others }
      const res = await api.getMyContracts();
      if (res && Array.isArray(res.pending)) {
        this.setData({ contractPendingCount: res.pending.length });
      }
    } catch (e) { /* 静默 */ }
  },

  goContracts() {
    wx.navigateTo({ url: '/pages/contracts/contracts' });
  },

  // 日期格式化 yyyy-MM-dd
  fmtDate(d) {
    const p = n => (n < 10 ? '0' + n : '' + n);
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  },

  // 加载外出陪同人（注意：api.request 已解包，返回值就是数组本身）
  async loadPatients() {
    try {
      const res = await api.getGuardianPatients();
      const list = Array.isArray(res) ? res : ((res && res.list) || []);
      this.setData({ patients: list });
    } catch (e) {
      console.error('加载服务对象失败:', e);
      this.setData({ patients: [] });
    }
  },

  // 加载服务机构
  async loadHospitals() {
    try {
      const res = await api.getGuardianHospitals();
      const list = Array.isArray(res) ? res : ((res && res.list) || []);
      this.setData({ hospitals: list });
    } catch (e) {
      console.error('加载服务机构失败:', e);
      this.setData({ hospitals: [] });
    }
  },

  // 切换分类
  switchCat(e) {
    const key = e.currentTarget.dataset.key;
    const cat = this.data.categories.find(c => c.key === key) || {};
    const descMap = {
      companion: '专业陪伴，全程代办，让外出办事不再孤单',
      visit: '上门陪伴，用心关怀，让老人不再寂寞',
      nursing: '甄选优质养老机构，让养老选择更明智',
      farm: '农忙时节有人帮，庄稼活儿不再愁',
      birthday: '生日祝福送到家，让爱不再缺席',
      errand: '代跑代买代缴，让老人省心省力',
      renovation: '适老化改造，让家更安全',
      health: '健康管理，守护健康每一天',
    };
    this.setData({
      curCat: key,
      curCategory: { ...cat, desc: descMap[key] || '' },
      curServices: this.data.allServices[key] || [],
      showBooking: false,
    });
  },

  // 选择服务
  onService(e) {
    const item = e.currentTarget.dataset.item;
    const tomorrow = this.fmtDate(new Date(Date.now() + 24 * 3600 * 1000));
    this.setData({
      showBooking: true,
      bookingItem: item,
      bfPatientId: '',
      bfName: '',
      bfPhone: '',
      bfGender: '',
      bfHospital: '',
      bfAddress: '',
      bfRemark: '',
      bfDate: tomorrow,
      bfTime: '09:00',
    });
    // 预填手机号
    const userInfo = getApp().globalData.userInfo || {};
    if (userInfo.phone) {
      this.setData({ bfPhone: userInfo.phone });
    }
  },

  closeBooking() {
    this.setData({ showBooking: false });
  },

  // 选择已有服务对象
  selectPatient(e) {
    const id = e.currentTarget.dataset.id;
    const patient = this.data.patients.find(p => String(p.id) === String(id));
    if (patient) {
      this.setData({
        bfPatientId: patient.id,
        bfName: patient.name || '',
        bfPhone: patient.phone || '',
        bfGender: patient.gender || '',
      });
    }
  },

  // 添加服务对象
  async addPatient() {
    const name = await this.inputDialog('服务对象姓名', '如：张大爷');
    if (!name) return;
    const phone = await this.inputDialog('联系电话', '11 位手机号');
    if (!phone) return;
    if (!/^1[3-9]\d{9}$/.test(phone)) {
      wx.showToast({ title: '手机号格式不正确', icon: 'none' });
      return;
    }
    const gender = await this.chooseGender();
    if (!gender) return;
    try {
      await api.addGuardianPatient({ name, phone, gender, relation: '本人' });
      wx.showToast({ title: '添加成功', icon: 'success' });
      this.loadPatients();
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '添加失败', icon: 'none' });
    }
  },

  // 选择性别
  chooseGender() {
    return new Promise(resolve => {
      wx.showActionSheet({
        itemList: ['男', '女'],
        success: res => resolve(res.tapIndex === 0 ? '男' : '女'),
        fail: () => resolve(''),
      });
    });
  },

  onGenderChange(e) {
    this.setData({ bfGender: String(e.detail.value) === '0' ? '男' : '女' });
  },

  // 输入对话框
  inputDialog(title, placeholder = '') {
    return new Promise(resolve => {
      wx.showModal({
        title,
        editable: true,
        placeholderText: placeholder,
        success: res => {
          resolve(res.confirm ? res.content : '');
        },
        fail: () => resolve(''),
      });
    });
  },

  onNameInput(e) { this.setData({ bfName: e.detail.value }); },
  onPhoneInput(e) { this.setData({ bfPhone: e.detail.value }); },
  onHospitalChange(e) {
    const hospital = this.data.hospitals[e.detail.value];
    this.setData({ bfHospital: hospital });
  },
  onDateChange(e) { this.setData({ bfDate: e.detail.value }); },
  onTimeChange(e) { this.setData({ bfTime: e.detail.value }); },
  onRemarkInput(e) { this.setData({ bfRemark: e.detail.value }); },

  // 获取位置
  chooseLocation() {
    wx.chooseLocation({
      success: res => {
        this.setData({ bfAddress: res.address + (res.name ? ' ' + res.name : '') });
      },
      fail: () => {
        wx.showToast({ title: '请允许获取位置', icon: 'none' });
      },
    });
  },

  // 提交预约
  async submitBooking() {
    const {
      bookingItem, bfPatientId, bfName, bfPhone, bfGender,
      bfHospital, bfAddress, bfRemark, bfDate, bfTime, curCat, patients,
    } = this.data;

    // ===== 校验 =====
    const patientName = bfName || ((patients.find(p => String(p.id) === String(bfPatientId)) || {}).name || '');
    if (!patientName) {
      wx.showToast({ title: '请填写服务对象姓名', icon: 'none' });
      return;
    }
    if (!bfPhone || !/^1[3-9]\d{9}$/.test(bfPhone)) {
      wx.showToast({ title: '请输入正确手机号', icon: 'none' });
      return;
    }
    // 陪诊类必须选医院
    if (curCat === 'companion' && !(bfHospital && bfHospital.id)) {
      wx.showToast({ title: '请选择服务机构/医院', icon: 'none' });
      return;
    }
    // 陪诊类必须选时间
    if (curCat === 'companion' && !bfDate) {
      wx.showToast({ title: '请选择预约日期', icon: 'none' });
      return;
    }
    if (!bfAddress) {
      wx.showToast({ title: '请填写服务地址', icon: 'none' });
      return;
    }

    this.setData({ submitting: true });

    const postData = {
      service_id: bookingItem.id,
      service_name: bookingItem.name,
      patient_name: patientName,
      patient_phone: bfPhone,
      patient_gender: bfGender || '',
      patient_age: '',
      service_address: bfAddress,
      appointment_date: bfDate || '',
      appointment_time: bfTime || '',
      remarks: bfRemark,
      guardian_service_cat: curCat,           // 服务分类
      guardian_service_icon: bookingItem.icon, // 服务图标
    };
    if (bfHospital && bfHospital.id) {
      postData.hospital_name = bfHospital.name;
      postData.department = '';
    }

    try {
      // 注意：api.request 已解包，成功直接返回 data；失败会 reject
      const res = await api.createGuardianOrder(postData);
      this.setData({ submitting: false, showBooking: false });
      wx.showToast({ title: '预约成功！', icon: 'success' });
      setTimeout(() => {
        // 跳到「用户自己的」陪诊订单页（原来错跳到陪诊师工作台，用户会被卡住）
        wx.navigateTo({
          url: `/pages/guardian-order-detail/guardian-order-detail?id=${res && (res.order_id || res.id) || ''}`,
          fail: () => wx.navigateTo({ url: '/pages/guardian-my-orders/guardian-my-orders' }),
        });
      }, 1200);
    } catch (err) {
      this.setData({ submitting: false });
      wx.showToast({ title: (err && err.message) || '预约失败，请重试', icon: 'none' });
    }
  },

  goBack() {
    wx.navigateBack({ fail: () => identity.safeBack(1) });
  },
});
