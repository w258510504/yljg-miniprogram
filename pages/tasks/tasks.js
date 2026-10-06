// miniprogram/pages/tasks/tasks.js
const api = require('../../utils/api')
const app = getApp()

// 2026-07-16: 分类从后端 API 动态读取（service_categories 表），不再硬编码
// bgColor 按 code 映射，保持原硬编码配色
const BG_COLOR_BY_CODE = {
  nursing: '#e8f5e9',
  cleaning: '#fff3e0',
  meal: '#fce4ec',
  medical: '#e3f2fd',
  companion: '#f3e5f5',
  rehab: '#e0f7fa',
  pharmacy: '#fff8e1',
  shopping: '#e8eaf6',
}
const DEFAULT_BG_COLOR = '#f5f5f5'

// 格式化价格显示
function formatPrice(price) {
  if (!price && price !== 0) return '0.00'
  const n = parseFloat(price)
  if (isNaN(n)) return 0;
  return n % 1 === 0 ? n.toFixed(0) : n.toFixed(2)
}

Page({
  data: {
    statusBarHeight: 20,
    categories: [],
    allCategoryCount: 0,
    allServices: [],
    featuredServices: [],
    filteredServices: [],
    displayServices: [], // 当前展示的服务列表（热门/分类筛选）
    caregivers: [],
    filteredCaregivers: [], // 工种筛选后的员工
    employeeRoles: [], // [{name:'保姆护工',count:3}] 工种统计
    employeeRoleFilter: 'all', // 当前选中的工种
    caregiversLoading: true,
    servicesLoading: true,
    selectedCategory: null,
    userPoints: 0,
    userAvatarText: '我',
    showCaregiverDetail: false,
    selectedCaregiver: null,
    selectedService: null,
    points: 0,
    paymentType: 'cash',
    payPoints: 0,
    payCash: 0,
    payCashDisplay: '0.00',
    maxPoints: 0,
    canUsePoints: false,
    records: [],
    categoryFilter: 'all',
    currentCategoryName: '全部服务',
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({ statusBarHeight: systemInfo.statusBarHeight || 20 });
    // 设置头像文字
    const userInfo = wx.getStorageSync('userInfo') || {};
    const name = userInfo.name || userInfo.nickname || userInfo.realName || '';
    this.setData({ userAvatarText: name ? name[0].toUpperCase() : '我' });
    // 加载顺序：分类 → 服务 → 护工（服务依赖分类数据）
    this.loadAllData();
  },

  // 顺序加载数据，确保依赖关系
  async loadAllData() {
    await this.loadServiceCategories();
    await this.loadServices();
    await this.loadCaregivers();
    await this.loadUserPoints();
  },

  // ===== 分类列表（从 API 读取）=====
  async loadServiceCategories() {
    try {
      console.log('[tasks] 开始加载分类...')
      const data = await api.request({ url: '/api/service/types', noToken: true })
      console.log('[tasks] 分类API返回:', data)
      // api.request 已经解包 res.data.data，这里直接用
      const raw = Array.isArray(data) ? data : []
      // 转成统一格式：{key, id, name, icon, bgColor, count}（不含"全部"）
      const categories = raw.map(c => ({
        key: c.code || ('cat_' + c.id),
        id: c.id,
        name: c.name,
        icon: c.icon || '✨',
        bgColor: BG_COLOR_BY_CODE[c.code] || DEFAULT_BG_COLOR,
        count: 0,
      }))
      console.log('[tasks] 分类处理后:', categories)
      // "全部" 单独存为 allCategoryCount（tab 里显示），不再塞进 categories 数组
      this.setData({ categories, allCategoryCount: 0 })
    } catch (err) {
      console.error('[tasks] 加载服务分类失败:', err)
      this.setData({ categories: [], allCategoryCount: 0 })
    }
  },

  // onShow：每次进页面刷新用户积分余额
  onShow() {
    this.loadUserPoints()
  },

  // ===== 积分余额 =====
  async loadUserPoints() {
    try {
      const data = await api.getPointsBalance()
      this.setData({ userPoints: (data && data.balance) || (data && data.total) || 0 })
    } catch (err) {
      // 降级：从 userInfo 尝试拿
      const userInfo = wx.getStorageSync('userInfo') || {}
      this.setData({ userPoints: userInfo.points || 0 })
    }
  },

  // ===== 服务列表 =====
  async loadServices() {
    try {
      console.log('[tasks] 开始加载服务列表...')
      const userInfo = wx.getStorageSync('userInfo') || {}
      const storeId = userInfo.storeId || userInfo.store_id || 1
      console.log('[tasks] storeId:', storeId)
      const data = await api.request({ url: `/api/service/list?store_id=${storeId}&pageSize=200`, noToken: true })
      console.log('[tasks] 服务API返回:', data)
      // api.request 已经解包 res.data.data，这里直接用
      const services = Array.isArray(data) ? data : []
      // 过滤无效服务（price=0 且 points=0 的内部服务）
      const validServices = services.filter(s => !(parseFloat(s.price) <= 0 && parseInt(s.points) <= 0))
      // 挂载分类信息 + 格式化显示
      // 2026-07-16: 用 category_id 关联分类（之前用 category 字符串对不上）
      const categoryList = this.data.categories || []
      console.log('[tasks] 服务加载时分类列表:', categoryList)
      const findCatById = (id) => categoryList.find(c => parseInt(c.id) === parseInt(id))
      const enriched = validServices.map(s => {
        const cat = findCatById(s.category_id)
        return {
          ...s,
          icon: cat ? cat.icon : '✨',
          bgColor: cat ? cat.bgColor : '#f7fafc',
          categoryName: cat ? cat.name : '其他服务',
          isFeatured: s.featured === 1 || s.featured === true,
          // 格式化后的显示文本
          priceDisplay: formatPrice(s.price),
          pointsDisplay: (parseInt(s.points) || 0).toString(),
        }
      })
      // 精选服务：优先取 featured=1；无 featured 时打乱顺序取前6（避免同类扎堆）
      const featured = enriched.filter(s => s.isFeatured).slice(0, 8)
      const rest = enriched.filter(s => !s.isFeatured)
      // 打乱兜底池顺序，确保多分类展示
      const shuffled = [...rest].sort(() => Math.random() - 0.5)
      const featuredServices = featured.length >= 4 ? featured : featured.concat(shuffled).slice(0, 6)
      // 统计每个分类的服务数量（按 category_id 数字匹配）
      const catCounts = {}
      enriched.forEach(s => {
        if (s.category_id) catCounts[s.category_id] = (catCounts[s.category_id] || 0) + 1
      })
      // 更新分类的 count 字段
      const categories = categoryList.map(c => ({
        ...c,
        count: catCounts[c.id] || 0
      }))
      console.log('[tasks] 设置数据:', {
        categoriesCount: categories.length,
        allServicesCount: enriched.length,
        featuredCount: featuredServices.length
      })
      this.setData({
        categories: categories,
        allCategoryCount: enriched.length,
        allServices: enriched,
        featuredServices: featuredServices,
        filteredServices: enriched,
        displayServices: enriched, // 默认展示全部服务
        servicesLoading: false,
      })
    } catch (err) {
      console.error('[tasks] 加载服务列表失败:', err)
      this.setData({
        allServices: [],
        featuredServices: [],
        filteredServices: [],
        displayServices: [],
        servicesLoading: false,
      })
    }
  },

  // ===== 员工列表（含工种统计） =====
  async loadCaregivers() {
    const storeId = (app.globalData.userInfo || {}).storeId || (app.globalData.userInfo || {}).store_id || 1;
    try {
      console.log('[tasks] 开始加载员工列表, storeId:', storeId)
      const list = await api.getEmployees(storeId)
      console.log('[tasks] 员工API返回:', list)
      // 修复：photo→avatar + 相对路径补域名
      const mapped = (list || []).map(e => ({
        ...e,
        avatar: e.photo && e.photo.startsWith('http')
          ? e.photo
          : e.photo
            ? 'https://api.ysjbj.cn' + e.photo
            : ''
      }))
      // 按角色分组统计（用于工种筛选 tab）
      const roleGroups = {}
      mapped.forEach(e => {
        const r = e.role || '其他'
        roleGroups[r] = (roleGroups[r] || 0) + 1
      })
      const roleTabs = Object.keys(roleGroups).map(r => ({ name: r, count: roleGroups[r] }))
      console.log('[tasks] 员工处理后:', { count: mapped.length, roles: roleTabs })
      this.setData({
        caregivers: mapped,
        caregiversLoading: false,
        employeeRoles: roleTabs, // [{name:'保姆护工',count:3},{name:'舒缓舒缓护理师',count:2}]
        filteredCaregivers: mapped // 初始显示全部
      })
    } catch (err) {
      console.error('[tasks] 加载员工失败:', err)
      this.setData({ caregivers: [], caregiversLoading: false })
    }
  },

  // ===== 分类筛选 =====
  setCategoryFilter(e) {
    const key = e.currentTarget.dataset.key
    const catId = parseInt(e.currentTarget.dataset.id || 0)
    // 2026-07-16: 用 category_id 数字匹配（之前用 s.category 字符串对不上）
    const filtered = (key === 'all' || !catId)
      ? this.data.allServices
      : this.data.allServices.filter(s => parseInt(s.category_id) === catId)
    const cat = this.data.categories.find(c => c.key === key)
    const catName = cat ? cat.name : '全部服务'
    this.setData({
      categoryFilter: key,
      filteredServices: filtered,
      displayServices: filtered, // 同步更新展示列表
      selectedService: null,
      currentCategoryName: catName,
    })
    // 视觉反馈
    if (key === 'all') {
      wx.showToast({ title: '返回全部分类', icon: 'none', duration: 1000 })
    } else {
      wx.showToast({ title: `查看${catName}（${filtered.length}项）`, icon: 'none', duration: 1200 })
    }
    // 滚动到服务列表区域
    setTimeout(() => {
      wx.createSelectorQuery().select('#hot-services').boundingClientRect(rect => {
        if (rect) wx.pageScrollTo({ scrollTop: rect.top + wx.getScrollTop() - 100, duration: 300 })
      }).exec()
    }, 100)
  },

  // 滚动到热门服务区域
  scrollToAll() {
    this.setData({ categoryFilter: 'all', displayServices: this.data.allServices, currentCategoryName: '全部服务' })
    wx.createSelectorQuery().select('#hot-services').boundingClientRect(rect => {
      if (rect) wx.pageScrollTo({ scrollTop: rect.top + wx.getScrollTop() - 100, duration: 300 })
    }).exec()
  },

  // ===== 选中服务 =====
  _selectService(svc) {
    if (!svc) return
    const userPoints = this.data.userPoints
    const svcPoints = parseInt(svc.points) || 0
    const svcPrice = parseFloat(svc.price) || 0
    // 计算该服务最大可用积分
    const maxPoints = Math.min(svcPoints, userPoints)
    const canUsePoints = maxPoints > 0
    // 默认选全现金
    this.setData({
      selectedService: svc,
      points: svcPoints,
      duration: '',
      // 支付相关
      paymentType: canUsePoints ? 'cash' : 'cash', // 没积分时默认全现金
      payPoints: 0,
      payCash: svcPrice,
      payCashDisplay: formatPrice(svcPrice),
      maxPoints: maxPoints,
      canUsePoints: canUsePoints,
    })
  },

  // 点服务卡片 → 弹出预约面板 + 跳转详情
  onServiceTap(e) {
    const id = e.currentTarget.dataset.id
    const svc = this.data.allServices.find(s => s.id == id)
    if (!svc) return
    // 初始化支付参数并显示预约面板
    this._selectService(svc)
    // 同时跳转详情页
    wx.navigateTo({ url: `/pages/service-detail/service-detail?id=${id}` })
  },

  onFeaturedTap(e) {
    // 精选卡片也走 onServiceTap 逻辑
    this.onServiceTap(e)
  },

  // ===== 支付计算核心 =====
  // 10积分 = 1元
  calcPayment(type, customPts) {
    const svc = this.data.selectedService
    if (!svc) return
    const svcPoints = parseInt(svc.points) || 0
    const svcPrice = parseFloat(svc.price) || 0
    const userPoints = this.data.userPoints
    const maxPoints = Math.min(svcPoints, userPoints)
    const canUsePoints = maxPoints > 0

    let payPoints = 0
    let payCash = svcPrice

    if (type === 'points') {
      payPoints = maxPoints
      payCash = Math.max(0, parseFloat((svcPrice - payPoints / 10).toFixed(2)))
    } else if (type === 'cash') {
      payPoints = 0
      payCash = svcPrice
    } else if (type === 'custom') {
      payPoints = Math.max(0, Math.min(customPts, maxPoints))
      const cashDiscount = payPoints / 10
      payCash = Math.max(0, parseFloat((svcPrice - cashDiscount).toFixed(2)))
    }

    this.setData({
      paymentType: type,
      payPoints,
      payCash,
      payCashDisplay: formatPrice(payCash),
      maxPoints,
      canUsePoints,
    })
  },

  // 选择支付方式 tab
  setPaymentType(e) {
    const type = e.currentTarget.dataset.type
    this.calcPayment(type, 0)
  },

  // 用户输入积分
  onPayPointsInput(e) {
    const pts = parseInt(e.detail.value) || 0
    this.calcPayment('custom', pts)
  },

  // 一键最大积分
  setMaxPoints() {
    this.calcPayment('custom', this.data.maxPoints)
  },

  // ===== 签到 =====
  async signIn() {
    if (!this.data.selectedService) {
      wx.showToast({ title: '请先选择服务', icon: 'none' })
      return
    }
    wx.showLoading({ title: '签到中...' })
    try {
      const svc = this.data.selectedService
      const cat = this.data.categories.find(c => String(c.id) === String(svc.category_id))
      let latitude = null, longitude = null
      try {
        const loc = await wx.getLocation({ type: 'gcj02' })
        latitude = loc.latitude
        longitude = loc.longitude
      } catch(e) {}
      const result = await api.request({
        url: '/api/user/time-records',
        method: 'POST',
        data: {
          service_type: cat ? cat.name : (svc ? svc.name : '其他服务'),
          latitude,
          longitude,
          remark: `服务: ${svc ? svc.name : ''}`,
        }
      })
      wx.hideLoading()
      const now = this.formatTime(new Date())
      this.setData({
        isSignedIn: true,
        signInTime: now,
        signOutTime: '',
        duration: '',
        _checkInRecordId: result.id || null,
      })
      wx.showToast({ title: '签到成功', icon: 'success' })
    } catch (err) {
      wx.hideLoading()
      const now = this.formatTime(new Date())
      this.setData({ isSignedIn: true, signInTime: now, signOutTime: '', duration: '' })
      wx.showToast({ title: '签到成功（离线模式）', icon: 'none' })
    }
  },

  // ===== 签退 =====
  async signOut() {
    if (!this.data.isSignedIn) return
    wx.showLoading({ title: '签退中...' })
    try {
      if (this.data._checkInRecordId) {
        await api.request({
          url: `/api/user/time-records/${this.data._checkInRecordId}/checkout`,
          method: 'PUT',
          data: {}
        })
      }
      wx.hideLoading()
      const out = this.formatTime(new Date())
      const dur = this.calcDuration(this.data.signInTime, out)
      this.setData({ isSignedIn: false, signOutTime: out, duration: dur })
      wx.showToast({ title: '签退成功', icon: 'success' })
    } catch (err) {
      wx.hideLoading()
      const out = this.formatTime(new Date())
      const dur = this.calcDuration(this.data.signInTime, out)
      this.setData({ isSignedIn: false, signOutTime: out, duration: dur })
      wx.showToast({ title: '签退成功（离线模式）', icon: 'none' })
    }
  },

  // ===== 提交记录 =====
  async submitRecord() {
    if (!this.data.signInTime || !this.data.signOutTime || !this.data.duration) {
      wx.showToast({ title: '请先签到并签退', icon: 'none' })
      return
    }
    const svc = this.data.selectedService
    const cat = this.data.categories.find(c => String(c.id) === String(svc.category_id))

    // 积分不足提示
    if (this.data.payPoints > 0 && this.data.payPoints > (this.data.userPoints)) {
      wx.showToast({ title: '积分余额不足', icon: 'none' })
      return
    }

    wx.showLoading({ title: '提交中...' })
    try {
      await api.request({
        url: '/api/user/time-records',
        method: 'POST',
        data: {
          service_id: svc.id,
          service_name: svc.name,
          category: svc.category,
          sign_in_time: this.data.signInTime,
          sign_out_time: this.data.signOutTime,
          duration: this.data.duration,
          points: this.data.points,
          // v3.1 支付信息
          pay_points: this.data.payPoints,
          pay_cash: this.data.payCash,
        }
      }).catch(() => {})
      wx.hideLoading()
    } catch (err) {
      wx.hideLoading()
    }

    // 无论后端是否成功，本地记录
    const record = {
      id: this.data._checkInRecordId || Date.now(),
      categoryIcon: svc.icon || (cat && cat.icon) || '📋',
      categoryName: svc.categoryName || (cat && cat.name) || '其他服务',
      serviceName: svc.name,
      signInTime: this.data.signInTime,
      signOutTime: this.data.signOutTime,
      duration: this.data.duration,
      points: this.data.points,
      // v3.1 支付记录
      payPoints: this.data.payPoints,
      payCash: this.data.payCash,
      status: '待审核',
      statusClass: 'reviewing',
    }
    const records = [record, ...this.data.records]
    this.setData({
      records,
      selectedService: null,
      isSignedIn: false,
      signInTime: '',
      signOutTime: '',
      duration: '',
      points: 0,
      payPoints: 0,
      payCash: 0,
      payCashDisplay: '0.00',
      _checkInRecordId: null,
    })
    wx.showToast({ title: '已提交，等待门店审核', icon: 'success' })
  },

  // ===== 立即预约（2026-07-16）=====
  goToAppointment() {
    const svc = this.data.selectedService
    if (!svc) {
      wx.showToast({ title: '请先选择一个服务项目', icon: 'none' })
      return
    }
    wx.navigateTo({
      url: `/pages/appointment/appointment?serviceId=${svc.id}&from=tasks`,
    })
  },

  // ===== 取消预约 =====
  cancelBooking() {
    this.setData({
      selectedService: null,
      points: 0,
      payPoints: 0,
      payCash: 0,
      payCashDisplay: '0.00',
    })
  },

  cancel() {
    // alias for backward compat
    this.cancelBooking()
  },


  goTimePassbook() {
    wx.navigateTo({ url: '/pages/time-passbook/time-passbook' })
  },

  goProfile() {
    wx.switchTab({ url: '/pages/profile/profile' })
  },

  openGuardian() {
    wx.navigateTo({ url: '/pages/silver-guardian/silver-guardian' })
  },

  stopPropagation() {},

  // ===== 调试测试 =====
  debugTest() {
    console.log('✅ debugTest 被触发！bindtap 正常！')
    console.log('allServices数量:', this.data.allServices.length)
    console.log('featuredServices数量:', this.data.featuredServices.length)
    console.log('categories数量:', this.data.categories.length)
    wx.showToast({ title: '✅ bindtap正常！', icon: 'none', duration: 2000 })
  },

  formatTime(date) {
    const h = String(date.getHours()).padStart(2, '0')
    const m = String(date.getMinutes()).padStart(2, '0')
    const s = String(date.getSeconds()).padStart(2, '0')
    return `${h}:${m}:${s}`
  },

  calcDuration(start, end) {
    const toSec = t => {
      const [h, m, s] = t.split(':').map(Number)
      return h * 3600 + m * 60 + s
    }
    const diff = Math.max(0, toSec(end) - toSec(start))
    const h = Math.floor(diff / 3600)
    const m = Math.floor((diff % 3600) / 60)
    const s = diff % 60
    return `${h}时${m}分${s}秒`
  },

  // ===== 护工相关 =====
  goCaregiverDetail(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: `/pages/caregiver-detail/caregiver-detail?id=${id}` })
  },
  goAllCaregivers() {
    // 滚动到护工板块 + 可扩展为全部列表页
    wx.showToast({ title: '点击员工卡片查看详情', icon: 'none' })
  },

  // ===== 工种筛选 =====
  setEmployeeRoleFilter(e) {
    const role = e.currentTarget.dataset.role || 'all'
    const filtered = role === 'all'
      ? this.data.caregivers
      : this.data.caregivers.filter(c => c.role === role)
    this.setData({ employeeRoleFilter: role, filteredCaregivers: filtered })
  },

  closeCaregiverDetail() {
    this.setData({ showCaregiverDetail: false })
  },
  bookCaregiver() {
    const c = this.data.selectedCaregiver
    wx.showModal({
      title: '预约确认',
      content: `预约${c.role}「${c.name}」？\n费用：${c.hourlyPoints}积分/小时\n我们将尽快与您联系确认服务时间。`,
      confirmText: '预约',
      success: res => {
        if (res.confirm) {
          wx.showToast({ title: '预约成功，稍后联系您', icon: 'success' })
          this.setData({ showCaregiverDetail: false })
        }
      },
    })
  },
})