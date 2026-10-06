// pages/caregiver-detail/caregiver-detail.js
const api = require('../../utils/api')

Page({
  data: {
    statusBarHeight: 20, // 默认状态栏高度
    loading: true,
    notFound: false,
    employee: null,
    avatarUrl: '',
    skills: [],
    ratingDisplay: '5.0',
  },

  onLoad(options) {
    // 获取系统状态栏高度
    const sysInfo = wx.getSystemInfoSync()
    this.setData({ statusBarHeight: sysInfo.statusBarHeight || 20 })

    const id = options.id
    if (!id) {
      wx.showToast({ title: '参数错误', icon: 'none' })
      wx.navigateBack()
      return
    }
    this.setData({ _employeeId: id })
    this.loadEmployee(id)
  },

  async loadEmployee(id) {
    wx.showLoading({ title: '加载中...' })
    try {
      const res = await api.getEmployeeDetail(id)
      if (!res || typeof res !== 'object') {
        this.setData({ loading: false, notFound: true })
        wx.hideLoading()
        return
      }
      const e = res
      // 处理头像 URL
      let avatarUrl = ''
      if (e.photo) {
        avatarUrl = e.photo.startsWith('http')
          ? e.photo
          : 'https://api.ysjbj.cn' + e.photo
      }
      // 解析技能（可能是 JSON 数组字符串、纯字符串或已为数组）
      let skills = []
      if (Array.isArray(e.skills)) {
        skills = e.skills
      } else if (typeof e.skills === 'string' && e.skills) {
        const s = e.skills.trim()
        if (s.startsWith('[') || s.startsWith('{')) {
          try { const p = JSON.parse(s); skills = Array.isArray(p) ? p : [p] } catch { skills = s.split(/[,，]/).map(x => x.trim()).filter(Boolean) }
        } else {
          skills = s.split(/[,，]/).map(x => x.trim()).filter(Boolean)
        }
      }
      // 评分显示
      const rating = parseFloat(e.rating) || 5.0
      const ratingDisplay = rating % 1 === 0 ? rating.toFixed(1) : rating.toFixed(1)

      this.setData({
        employee: e,
        avatarUrl,
        skills,
        ratingDisplay,
        loading: false,
      })
      wx.hideLoading()
    } catch (err) {
      console.error('加载员工详情失败:', err)
      wx.hideLoading()
      this.setData({ loading: false, notFound: true })
    }
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({ fail: () => wx.switchTab({ url: '/pages/home/home' }) })
  },

  // 立即预约（跳转 tasks 选服务）
  goBook() {
    const e = this.data.employee
    if (!e) return
    // 跳转到 tasks 页面，并带上员工 ID（tasks 可识别 selectedEmployeeId 参数自动选护工）
    wx.navigateTo({
      url: `/pages/tasks/tasks?employeeId=${e.id}&employeeName=${encodeURIComponent(e.name || '')}&role=${encodeURIComponent(e.role || '')}`,
    })
  },
})
