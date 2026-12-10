// miniprogram/pages/tasks/tasks.js
const api = require('../../utils/api')
const identity = require('../../utils/identity')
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

// ===== 服务板块定义（2026-11-18 v6.0 视觉重做）=====
// 不用 emoji，统一「淡彩色块 + 单字」图标，色块即分类识别色
const SERVICE_GROUPS = [
  { key: 'life', name: '生活照料', short: '生', color: '#FFF1E8', ink: '#C2570B', desc: '助餐 · 保姆 · 洗衣 · 维修' },
  { key: 'housekeeping', name: '家政服务', short: '家', color: '#EAF4EC', ink: '#2F7D46', desc: '开荒保洁 · 家电清洗 · 软装洗护' },
  { key: 'nursing', name: '护理康养', short: '护', color: '#F3EBF7', ink: '#7A4E9E', desc: '理疗 · 按摩 · 健康监测' },
  { key: 'medical', name: '陪诊就医', short: '医', color: '#E8F0FB', ink: '#2F5FA8', desc: '陪诊 · 陪护 · 取药代办' },
  { key: 'adapt', name: '适老改造', short: '改', color: '#E6F4F5', ink: '#1F7A85', desc: '扶手 · 防滑 · 紧急呼叫' },
]

// 关键词归类（后端分类名与内容有错位，按服务名实际含义归类）
const GROUP_KEYWORDS = {
  housekeeping: ['保洁', '开荒', '钟点工', '空调清洗', '油烟机', '冰箱清洗', '洗衣机清洗',
    '热水器清洗', '微波炉清洗', '沙发清洗', '床垫清洗', '窗帘清洗', '地毯清洗',
    '管道疏通', '除甲醛', '家具保养', '收纳整理', '玻璃清洗', '家政'],
  nursing: ['艾灸', '理疗', '按摩', '康复', '关节', '健康管理', '睡眠监测', '护理', '熏蒸'],
  medical: ['陪诊', '陪同', '陪护', '取药', '取号', '代取', '购药', '体检报告', '检查报告', '手术'],
  adapt: ['扶手', '地胶', '呼叫按钮', '手环', '适老', '定位'],
}

function pickGroup(svc) {
  const cid = parseInt(svc.category_id) || 0
  const name = String(svc.name || '')
  if (cid === 1745) return 'housekeeping'
  for (const key of Object.keys(GROUP_KEYWORDS)) {
    if (GROUP_KEYWORDS[key].some(k => name.indexOf(k) >= 0)) return key
  }
  return 'life' // 其余归生活照料（助餐、保姆、洗衣熨烫、家电维修、餐配送）
}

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
    housekeepingServices: [], // 兼容旧字段（v5.0 起由 serviceGroups 取代）
    serviceGroups: [], // 板块化服务：[{key,name,icon,color,desc,total,preview,services,expanded}]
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
    serviceLimit: 10, // 服务列表分页条数（2026-11-18 重排）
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
    needSelectStore: false, // 无门店时提示先选门店（2026-11-14）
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
      // 公开页展示逻辑：不限定门店时拉全平台分类；本门店无内容时自动回退全平台，
      // 避免审核员/未登录访客打开看到空白页（之前默认门店1无服务，导致整页「暂无服务」被拒审）
      const userInfo = wx.getStorageSync('userInfo') || {}
      const storeId = userInfo.storeId || userInfo.store_id
      const typesUrl = storeId ? `/api/service/types?store_id=${storeId}` : `/api/service/types`
      let data = await api.request({ url: typesUrl, noToken: true })
      let raw = Array.isArray(data) ? data : []
      if (raw.length === 0 && storeId) {
        const allData = await api.request({ url: `/api/service/types`, noToken: true })
        raw = Array.isArray(allData) ? allData : []
      }
      // 转成统一格式：{key, id, name, icon, bgColor, count}（不含"全部"）
      const categories = raw.map(c => ({
        key: c.code || ('cat_' + c.id),
        id: c.id,
        name: c.name,
        icon: c.icon || '✨',
        bgColor: BG_COLOR_BY_CODE[c.code] || DEFAULT_BG_COLOR,
        count: 0,
      }))
      // "全部" 单独存为 allCategoryCount（tab 里显示），不再塞进 categories 数组
      this.setData({ categories, allCategoryCount: 0 })
    } catch (err) {
      console.error('[tasks] 加载服务分类失败:', err)
      this.setData({ categories: [], allCategoryCount: 0 })
    }
  },

  // onShow：每次进页面刷新用户积分余额
  onShow() {
    if (identity && identity.noteBoardVisit) identity.noteBoardVisit('/pages/tasks/tasks')
    this.loadUserPoints()
  },

  // ===== 积分余额 =====
  async loadUserPoints() {
    try {
      const data = await api.getPointsBalance()
      const bal = (data && data.balance) || (data && data.total) || 0
      const rising = !this._numRisen && bal > 0
      if (rising) this._numRisen = true
      this.setData({ userPoints: bal, numRising: rising })
      if (rising) setTimeout(() => this.setData({ numRising: false }), 700)
    } catch (err) {
      // 降级：从 userInfo 尝试拿
      const userInfo = wx.getStorageSync('userInfo') || {}
      this.setData({ userPoints: userInfo.points || 0 })
    }
  },

  // ===== 服务列表 =====
  async loadServices() {
    try {
      const userInfo = wx.getStorageSync('userInfo') || {}
      const storeId = userInfo.storeId || userInfo.store_id
      // 公开页展示逻辑：不限定门店时拉全平台服务；本门店无内容时自动回退全平台，
      // 避免审核员/未登录访客打开看到空白页（之前默认门店1无服务，导致整页「暂无服务」被拒审）
      const listUrl = storeId ? `/api/service/list?store_id=${storeId}&pageSize=200` : `/api/service/list?pageSize=200`
      let data = await api.request({ url: listUrl, noToken: true })
      let services = Array.isArray(data) ? data : []
      if (services.length === 0 && storeId) {
        const allData = await api.request({ url: `/api/service/list?pageSize=200`, noToken: true })
        services = Array.isArray(allData) ? allData : []
      }
      // 过滤无效服务（price=0 且 points=0 的内部服务）
      // 2026-11-18 v5.0：同时过滤门店测试数据和同名重复项，避免页面出现两条一样的服务
      const seenNames = {}
      const validServices = services.filter(s => {
        if (parseFloat(s.price) <= 0 && parseInt(s.points) <= 0) return false
        const nm = String(s.name || '').trim()
        if (!nm) return false
        if (nm.indexOf('测试') >= 0) return false
        if (seenNames[nm]) return false
        seenNames[nm] = true
        return true
      })
      // 挂载分类信息 + 格式化显示
      // 2026-07-16: 用 category_id 关联分类（之前用 category 字符串对不上）
      const categoryList = this.data.categories || []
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
          // 2026-12-10：现金价与积分价双标价（服务/商品统一两种显示方式）
          // 现金取 price_cash（兜底 price），积分取 price_points（兜底 points / 现金×10）
          priceDisplay: formatPrice(s.price_cash || s.price),
          pointsDisplay: (parseInt(s.price_points || s.points) || Math.round(parseFloat(s.price_cash || s.price || 0) * 10) || 0).toString(),
        }
      })
      // ===== 板块化分组（v5.0）=====
      // 每个板块：preview 给横滑展示前 6 项，services 是展开后的全部
      const grouped = {}
      enriched.forEach(s => {
        const gk = pickGroup(s)
        if (!grouped[gk]) grouped[gk] = []
        grouped[gk].push(s)
      })
      // 板块内排序：有价格的在前，同价按名称
      const serviceGroups = SERVICE_GROUPS
        .map(g => {
          const list = (grouped[g.key] || []).sort((a, b) => {
            const pa = parseFloat(a.price) || 0
            const pb = parseFloat(b.price) || 0
            if (pb !== pa) return pb - pa
            return String(a.name).localeCompare(String(b.name), 'zh')
          })
          return {
            key: g.key,
            name: g.name,
            short: g.short,
            color: g.color,
            ink: g.ink,
            desc: g.desc,
            total: list.length,
            services: list,
            displayList: list.slice(0, 4), // 默认两列两行，点「全部」展开
            expanded: false,
          }
        })
        .filter(g => g.total > 0)

      this.setData({
        categories: categoryList,
        allCategoryCount: enriched.length,
        allServices: enriched,
        serviceGroups: serviceGroups,
        filteredServices: enriched,
        displayServices: enriched,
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
    const userInfo = app.globalData.userInfo || {};
    const storeId = userInfo.storeId || userInfo.store_id;
    // 无门店：不默认拉门店 1，提示先选门店（2026-11-14 修正）
    if (!storeId) {
      this.setData({ caregivers: [], filteredCaregivers: [], employeeRoles: [], needSelectStore: true });
      return;
    }
    this.setData({ needSelectStore: false });
    try {
      const list = await api.getEmployees(storeId)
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

  // ===== 板块展开 / 收起（2026-11-18 v5.0 板块化展示）=====
  toggleGroup(e) {
    const key = e.currentTarget.dataset.key
    if (!key) return
    const groups = (this.data.serviceGroups || []).map(g => {
      if (g.key !== key) return g
      const expanded = !g.expanded
      return { ...g, expanded, displayList: expanded ? g.services : g.services.slice(0, 4) }
    })
    this.setData({ serviceGroups: groups })
    // 展开 / 收起后把该板块头滚到视野内，避免用户丢失位置
    setTimeout(() => {
      const q = wx.createSelectorQuery()
      q.select('#grp-' + key).boundingClientRect()
      q.selectViewport().scrollTop()
      q.exec(res => {
        const rect = res[0]; const viewportTop = res[1] || 0
        if (rect && (rect.top < 0 || rect.top > 400)) {
          wx.pageScrollTo({ scrollTop: Math.max(0, rect.top + viewportTop - 50), duration: 240 })
        }
      })
    }, 80)
  },

  // 滚动到指定板块（保留：别处可能调用）
  scrollToSection(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    const q = wx.createSelectorQuery()
    q.select('#' + id).boundingClientRect()
    q.selectViewport().scrollTop()
    q.exec(res => {
      const rect = res[0]; const viewportTop = res[1] || 0
      if (rect) wx.pageScrollTo({ scrollTop: Math.max(0, rect.top + viewportTop - 50), duration: 300 })
    })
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
    // 门店优先取真实门店；无门店则提示先选店，避免把积分记到门店 1（P12）
    const u = wx.getStorageSync('userInfo') || {}
    let storeId = u.storeId || u.store_id || ''
    if (!storeId) {
      try { const s = wx.getStorageSync('ledgerCurrentSubStore'); if (s && s.id) storeId = s.id; } catch (e) {}
    }
    if (!storeId) {
      wx.showToast({ title: '请先在「我的店铺」选择门店后再签到', icon: 'none' })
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
      // 后端 POST /api/user/time-records 强制要 store_id，缺了直接 400；
      // 且只接收 category / remark，不接收 service_type（2026-11-05 修正）
      const result = await api.request({
        url: '/api/user/time-records',
        method: 'POST',
        data: {
          store_id: storeId,
          latitude,
          longitude,
          category: cat ? cat.name : (svc ? svc.name : '其他服务'),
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
      // 签到失败不再伪造本地成功状态，否则签退会打到一个不存在的记录上
      wx.showToast({ title: (err && err.message) || '签到失败，请检查网络后重试', icon: 'none' })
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
      // 签退失败保持在签到状态，允许原地重试，不产生一条没有落库的假记录
      wx.showToast({ title: (err && err.message) || '签退失败，请重试', icon: 'none' })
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

    // 2026-11-05：去掉这里重复 POST /api/user/time-records。
    // signIn 已建记录、signOut 已 checkout；后端该接口也不接收
    // service_id / sign_in_time / points 这些字段，再 POST 只会多插一条脏记录或直接 400。
    // 待审核记录由 signIn 落库的 time_records 提供，门店后台可见。

    // 本地记录（用于本页即时展示）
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
    wx.showToast({ title: '记录已生成，请以门店审核结果为准', icon: 'none' })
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

  // 无门店：跳转到门店选择页
  goSelectStore() {
    wx.navigateTo({ url: '/pages/select-store/select-store' });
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