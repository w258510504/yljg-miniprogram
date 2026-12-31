// pages/appointment/appointment.js
const { getStoreDetail, getServiceDetail, createAppointment, getMyAppointments, getPointsBalance } = require('../../utils/api');
// 2026-12-19 移除线上预支付：微信位置服务「在线预约」类型禁止预付款，
// 费用改为到店/上门现场结算，不再引入 wxPay。
const { currentStoreId, loadStores } = require('../../utils/package-store');
const app = getApp();

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "预约服务",
    storeId: '',
    store: {},
    showStoreSwitch: false, // 2026-12-31 仅无参裸进兜底时显示「切换门店」，带 storeId 正常进不显示
    services: [],
    selectedService: null,
    preselectedServiceId: '',  // 2026-07-16: 从外部页面跳转时预选服务
    preferredCaregiverId: '', // 从护工详情「立即预约」带入的护工ID（P7）
    showServiceTip: false,   // 2026-07-16: 是否显示服务说明浮条
    selectedDate: '',
    selectedTime: '',
    today: '',          // 2026-12-22：picker 最小可选日期
    datePrefilled: false,
    timePrefilled: false,
    remark: '',
    // 2026-12-10 修正：服务按「次/套/半天/张」计价，不是按小时。
    // 原来默认 2 小时 → 200元服务被算成 400元（资损+误导），改为默认 1 份。
    durationOptions: [
      { value: 1, text: '1份' },
      { value: 2, text: '2份' },
      { value: 3, text: '3份' },
      { value: 4, text: '4份' },
      { value: 5, text: '5份' },
      { value: 6, text: '6份' },
      { value: 8, text: '8份' }
    ],
    durationIndex: 0,
    durationHours: 1,
    totalPoints: 0,       // 所需总积分（price_points × 时长）
    totalCash: 0,         // 服务现金总价（price_cash × 时长）
    pointsDeduct: 0,      // 本次积分抵扣
    pointsDeductCashText: '0.00', // 抵扣折合现金（WXML 不能调 toFixed，JS 算好）
    cashDue: 0,           // 本次现金补差
    cashDueText: '0.00',
    totalCashText: '0.00',
    userPoints: 0,
    canSubmit: false
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    const { storeId, serviceId, caregiverId, date } = options || {};
    let time = '';
    try { time = options && options.time ? decodeURIComponent(String(options.time)) : ''; } catch (e) { time = String((options && options.time) || ''); }
    // 2026-12-22：AI 助手 handoff 带 date/time 预填（getServiceAvailability 的 query）
    // 只认严格格式，非法值直接忽略，回落默认（明天 09:00）
    this._preDate = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : '';
    this._preTime = /^\d{2}:\d{2}$/.test(time || '') ? time : '';
    if (storeId) {
      this.setData({ storeId, preferredCaregiverId: caregiverId || '' });
      this.loadStoreInfo(storeId, serviceId);
    } else if (serviceId) {
      // 2026-07-16: 无门店ID时，直接加载服务详情并预选
      this.setData({ preselectedServiceId: serviceId });
      this.loadServiceDetail(serviceId);
    } else if (caregiverId) {
      this.setData({ preferredCaregiverId: caregiverId });
    } else {
      // 2026-12-31 根治「白屏、无法加载」：无参裸打开（微信位置服务审核员预览服务定义、
      // 未登录、无门店上下文）时，绝不弹 ActionSheet 遮挡页面——审核员看到空壳+弹窗即判白屏。
      // 改为静默加载门店服务把页面填满：先用统一门店口径（浏览态>归属>台账），
      // 都没有则动态取公开门店列表挨个试到有服务的门店，绝不写死任何一家 ID。
      // 带 storeId 进来的正常位置扫码走上面 if 分支，各店各显示自己的模板，不受影响。
      const sid = currentStoreId();
      if (sid) {
        this.setData({ storeId: String(sid) });
        this.loadStoreInfo(sid, '');
      } else {
        this.setData({ showStoreSwitch: true });
        this.loadDefaultStore();
      }
    }
    // 获取用户积分：先用缓存秒显，再拉实时值覆盖（缓存积分可能过期，影响组合支付抵扣）
    const userInfo = wx.getStorageSync('userInfo') || {};
    this.setData({ userPoints: userInfo.points || 0 });
    this.refreshUserPoints();
    // 设置默认日期为明天
    this.setDefaultDate();
  },

  // 实时积分：以服务端账本为准，避免拿缓存旧值算错抵扣/现金补差
  async refreshUserPoints() {
    // 未登录时接口恒返回 balance:0，别用 0 覆盖缓存；预约提交后端也会 401 拦截
    if (!wx.getStorageSync('token')) return;
    try {
      const res = await getPointsBalance();
      const pts = res && (res.points !== undefined ? res.points : (res.balance !== undefined ? res.balance : (res.data && res.data.points)));
      if (pts !== undefined && pts !== null) {
        const n = Math.max(0, Number(pts) || 0);
        this.setData({ userPoints: n });
        this.calculateCost();
      }
    } catch (e) {
      // 拉不到就沿用缓存值，不阻断预约
      console.warn('实时积分获取失败，沿用缓存:', e);
    }
  },

  // 设置默认日期与时间（2026-12-10：默认补齐时间，避免按钮灰着却不知道卡在哪）
  // 2026-12-22：有 AI 助手预填的 date/time 时优先用预填值；早于今天的日期回落到今天
  setDefaultDate() {
    const pad = (n) => (n < 10 ? '0' + n : String(n));
    const fmt = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const now = new Date();
    const today = fmt(now);
    const tomorrow = new Date(now.getTime() + 24 * 3600 * 1000);
    let dateStr = fmt(tomorrow);
    if (this._preDate) {
      dateStr = this._preDate < today ? today : this._preDate;
    }
    const timeStr = this._preTime || '09:00';
    this.setData({
      today,
      selectedDate: dateStr,
      selectedTime: timeStr,
      datePrefilled: !!this._preDate,
      timePrefilled: !!this._preTime,
    }, () => {
      this.checkCanSubmit();
    });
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

  // 计算费用（2026-12-10 修正：现金+积分组合计价，10积分=1元）
  // 积分标价取 price_points，现金标价取 price_cash；缺字段时按现金价×10 兜底。
  calculateCost() {
    const { selectedService, durationHours, userPoints } = this.data;
    if (!selectedService) return;
    const POINTS_PER_YUAN = 10;
    const svc = selectedService;
    const cashUnit = Number(svc.price_cash || svc.price || 0);
    const pointUnit = Number(svc.price_points || svc.points || 0) || Math.round(cashUnit * POINTS_PER_YUAN);
    const totalPoints = Math.round(pointUnit * durationHours);
    const totalCash = Math.round(cashUnit * durationHours * 100) / 100;
    // 积分够→全积分抵扣、现金0；不够→积分全抵、现金补差
    const pointsDeduct = Math.min(userPoints || 0, totalPoints);
    const cashDue = Math.round(((totalPoints - pointsDeduct) / POINTS_PER_YUAN) * 100) / 100;
    this.setData({
      totalPoints, totalCash, pointsDeduct, cashDue,
      totalCashText: totalCash.toFixed(2),
      cashDueText: cashDue.toFixed(2),
      pointsDeductCashText: (pointsDeduct / POINTS_PER_YUAN).toFixed(2)
    });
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
  // 2026-12-19 改为纯预约：不拉微信支付，费用到店/上门现场结算（微信位置服务审核要求）。
  async onSubmit() {
    if (this._submitting) return;
    const { selectedService } = this.data;
    // 进入提交前按最新 userPoints 重算一次，防止缓存积分与本次抵扣不一致
    this.calculateCost();
    const cost = this.data;
    const settleTip = cost.cashDue > 0
      ? `预约时抵扣 ${cost.pointsDeduct} 积分，余 ¥${cost.cashDue} 到店/上门后现场结算`
      : `将消耗 ${cost.totalPoints} 积分（全额抵扣，无需现金）`;
    wx.showModal({
      title: '确认预约',
      content: `确认预约「${selectedService.name}」吗？\n${settleTip}`,
      confirmText: '确认预约',
      cancelText: '取消',
      success: (res) => {
        if (res.confirm) this.doSubmit({});
      }
    });
  },

  // 执行提交
  // 2026-12-19 纯预约：不传 pay_cash、不拉微信支付，后端返回 confirmed + 现场应付金额。
  async doSubmit() {
    if (this._submitting) return; // 双重保险：直接调 doSubmit 也被锁拦住
    this._submitting = true;
    const { storeId, selectedService, selectedDate, selectedTime, durationHours, remark } = this.data;

    wx.showLoading({ title: '提交中...', mask: true }); // mask 防止 loading 期间继续点击底层按钮
    try {
      const result = await createAppointment({
        storeId,
        serviceId: selectedService.id,
        caregiverId: this.data.preferredCaregiverId || '',
        serviceDate: selectedDate,
        serviceTime: selectedTime,
        duration: durationHours,
        remark
      });

      wx.hideLoading();
      // 现场结算：现金部分到店/上门后支付，页面不出现任何线上预支付动作
      const cashTip = (result && result.cashDue > 0)
        ? `，余 ¥${result.cashDue} 到店/上门后现场结算`
        : '';
      wx.showModal({
        title: '预约成功',
        content: `门店会尽快与您确认服务时间${cashTip}。`,
        showCancel: false,
        confirmText: '知道了',
        success: () => {
          wx.navigateTo({ url: '/pages/orders/orders' });
        }
      });
    } catch (err) {
      wx.hideLoading();
      console.error('预约失败:', err);
      wx.showToast({ title: (err && err.message) || '预约失败，请重试', icon: 'none' });
    } finally {
      wx.hideLoading();
      this._submitting = false;
    }
  },

  // 2026-12-31 审核裸进兜底：静默加载一家有服务的门店填满页面，不弹窗、不写死任何 ID。
  // 门店全部来自公开列表，取到哪家由后端数据决定；用户/审核员可点「切换门店」看别家模板。
  async loadDefaultStore() {
    try {
      const stores = await loadStores();
      const list = (stores || []).filter(s => s && s.id && s.name);
      for (const s of list) {
        try {
          const detail = await getStoreDetail(s.id);
          const services = (detail && detail.services) || [];
          if (services.length) {
            this.setData({ storeId: String(s.id), store: detail || s, services, showStoreSwitch: true });
            this.checkCanSubmit();
            return;
          }
        } catch (e) {}
      }
    } catch (e) {
      console.warn('默认门店加载失败:', e);
    }
  },

  // 顶部门店卡「切换门店」入口（用户主动点才弹，不在进页面时自动弹）
  async pickStore() {
    wx.showLoading({ title: '加载门店...', mask: true });
    try {
      const stores = await loadStores();
      wx.hideLoading();
      const list = (stores || []).filter(s => s && s.id && s.name).slice(0, 6);
      if (!list.length) {
        wx.showToast({ title: '暂无可选门店', icon: 'none' });
        return;
      }
      wx.showActionSheet({
        itemList: list.map(s => s.name),
        success: (res) => {
          const picked = list[res.tapIndex];
          if (picked && picked.id) {
            this.setData({ storeId: String(picked.id) });
            this.loadStoreInfo(picked.id, '');
          }
        },
        fail: () => {}
      });
    } catch (e) {
      wx.hideLoading();
      console.warn('门店列表加载失败:', e);
    }
  },

  goBack() {
    wx.navigateBack();
  }

});
