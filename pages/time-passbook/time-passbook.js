// pages/time-passbook/time-passbook.js
const api = require('../../utils/api');

Page({
  data: {
    // 积分数据
    totalPoints: 0,
    todayPoints: 0,
    consecutiveDays: 0,
    isChecked: false,

    // 列表数据
    records: [],
    activities: [],
    rules: [],

    // 申请积分弹窗
    showApplyModal: false,
    applyRule: null,
    applyRemark: '',
    applyImage: '',
    applySubmitting: false,

    // 加载状态
    loading: false,
  },

  onLoad() {
    this.loadData();
  },

  onShow() {
    this.loadData();
  },

  // 下拉刷新
  onPullDownRefresh() {
    this.loadData().finally(() => {
      wx.stopPullDownRefresh();
    });
  },

  // 加载全部数据
  loadData() {
    this.setData({ loading: true });
    return Promise.all([
      this.loadInfo(),
      this.loadActivities(),
      this.loadRules(),
    ]).finally(() => {
      this.setData({ loading: false });
    });
  },

  // 加载用户信息（积分、签到状态）
  loadInfo() {
    return api.request({
      url: '/api/time-bank/info',
      method: 'GET',
    }).then(res => {
      this.setData({
        totalPoints: res.points || 0,
        todayPoints: res.today_points || 0,
        consecutiveDays: res.consecutive_days || 0,
        isChecked: !!res.checked,
        records: res.recent_records || [],
      });
    }).catch(() => {
      // 未登录或接口异常，静默处理
    });
  },

  // 加载公益活动列表
  loadActivities() {
    return api.request({
      url: '/api/time-bank/activities',
      method: 'GET',
    }).then(res => {
      // api.request 自动解包 res.data.data 字段
      // 后端返回 {code:0, data: {list: [...], total, page, pageSize}}
      // 解包后 res = {list: [...], total, page, pageSize}
      const list = (res.list || res.data || []).slice(0, 3); // 首页只显示前3个
      this.setData({ activities: list });
    }).catch(() => {
      this.setData({ activities: [] });
    });
  },

  // 加载积分规则
  loadRules() {
    // 积分类型 → 图标映射
    const iconMap = {
      'daily_checkin': '📅',
      'consecutive_checkin': '🔥',
      'profile_complete': '✏️',
      'first_order': '🛒',
      'referral_register': '👥',
      'referral_order': '🎁',
      'activity_small': '🎯',
      'activity_medium': '🏆',
      'activity_large': '🏅',
      'volunteer': '🤝',
    };
    return api.request({
      url: '/api/time-bank/rules',
      method: 'GET',
    }).then(res => {
      // 后端返回 {code:0, data:[...]}，取 data
      // 哪些规则支持申请？签到类（系统自动）和部分活动不能申请
      const notApplyTypes = ['daily_checkin', 'consecutive_checkin', 'first_order', 'order'];
      const list = (res.data || res.list || res || []).map(r => ({
        ...r,
        icon: iconMap[r.type] || '📌',
        can_apply: !notApplyTypes.includes(r.type) && r.apply_enabled !== 0,
      }));
      this.setData({ rules: list });
    }).catch(() => {
      this.setData({ rules: [] });
    });
  },

  // ===== 申请积分弹窗 =====
  onApplyRule(e) {
    const rule = e.currentTarget.dataset.rule;
    if (!rule) return;
    if (!rule.can_apply) {
      wx.showToast({ title: '该规则不支持申请', icon: 'none' });
      return;
    }
    this.setData({
      showApplyModal: true,
      applyRule: rule,
      applyRemark: '',
      applyImage: '',
    });
  },

  closeApplyModal() {
    this.setData({
      showApplyModal: false,
      applyRule: null,
      applyRemark: '',
      applyImage: '',
      applySubmitting: false,
    });
  },

  onApplyRemarkInput(e) {
    this.setData({ applyRemark: e.detail.value });
  },

  onChooseImage() {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const tempFilePath = res.tempFilePaths[0];
        if (!tempFilePath) return;
        // 上传到后端获取 URL
        wx.showLoading({ title: '上传中...' });
        api.uploadFile({
          url: '/api/upload/image',
          filePath: tempFilePath,
          name: 'file',
        }).then(url => {
          wx.hideLoading();
          this.setData({ applyImage: url || tempFilePath });
        }).catch(() => {
          wx.hideLoading();
          this.setData({ applyImage: tempFilePath });
        });
      },
      fail: () => {
        // 用户取消或失败，静默处理
      },
    });
  },

  onRemoveImage() {
    this.setData({ applyImage: '' });
  },

  submitApply() {
    const { applyRule, applyRemark, applyImage, applySubmitting } = this.data;
    if (applySubmitting) return;
    if (!applyRule || !applyRemark.trim()) {
      wx.showToast({ title: '请填写申请说明', icon: 'none' });
      return;
    }
    this.setData({ applySubmitting: true });
    api.applyPoints({
      rule_id: applyRule.id,
      rule_name: applyRule.name,
      points: applyRule.points,
      remark: applyRemark.trim(),
      image: applyImage,
    }).then(() => {
      this.setData({ applySubmitting: false });
      wx.showToast({ title: '已提交，等待审核', icon: 'success', duration: 2000 });
      setTimeout(() => this.closeApplyModal(), 1500);
    }).catch(err => {
      this.setData({ applySubmitting: false });
      wx.showToast({ title: err.message || '提交失败', icon: 'none' });
    });
  },

  // 签到
  onCheckin() {
    if (this.data.isChecked) return;

    api.request({
      url: '/api/time-bank/checkin',
      method: 'POST',
    }).then(res => {
      const { points_awarded = 10, bonus_points = 0, total = 0, consecutive_days = 1 } = res;
      this.setData({
        isChecked: true,
        totalPoints: total || this.data.totalPoints + points_awarded + bonus_points,
        todayPoints: this.data.todayPoints + points_awarded + bonus_points,
        consecutiveDays: consecutive_days || this.data.consecutiveDays + 1,
      });
      wx.showModal({
        title: '🎉 签到成功！',
        content: bonus_points > 0
          ? `基础 +${points_awarded} 积分，连签奖励 +${bonus_points} 积分！`
          : `获得 +${points_awarded} 积分，明天继续签到哦！`,
        showCancel: false,
        confirmText: '知道了',
      });
    }).catch(err => {
      wx.showToast({
        title: err.message || '签到失败',
        icon: 'none',
        duration: 2000,
      });
    });
  },

  // 查看活动详情
  showActivityDetail(e) {
    const item = e.currentTarget.dataset.item;
    if (!item) return;

    wx.showModal({
      title: item.title,
      content: `${item.description || ''}\n\n⏰ ${item.start_time} ~ ${item.end_time}\n🎁 参与奖励：+${item.points}积分\n👥 已报名：${item.signup_count || 0}人`,
      confirmText: '立即报名',
      cancelText: '关闭',
      success: res => {
        if (res.confirm) {
          this.signupActivity(item.id);
        }
      },
    });
  },

  // 报名活动
  signupActivity(activityId) {
    api.request({
      url: `/api/time-bank/activities/${activityId}/signup`,
      method: 'POST',
    }).then(() => {
      wx.showToast({ title: '报名成功！', icon: 'success' });
      this.loadActivities();
    }).catch(err => {
      wx.showToast({ title: err.message || '报名失败', icon: 'none' });
    });
  },

  // 跳转积分记录
  goRecords() {
    wx.navigateTo({ url: '/pages/time-passbook/time-passbook' });
  },

  // 跳转全部活动
  goAllActivities() {
    // 如果有独立活动列表页就跳转，否则当前页显示全部
    wx.showToast({ title: '全部活动即将上线', icon: 'none' });
  },

  // 跳转积分规则
  goRules() {
    api.request({
      url: '/api/time-bank/rules',
      method: 'GET',
    }).then(res => {
      const rules = res.list || res || [];
      const text = rules.map(r => `${r.icon} ${r.name}：+${r.points}分`).join('\n');
      wx.showModal({
        title: '📋 积分规则',
        content: text || '积分规则加载中...',
        showCancel: false,
        confirmText: '知道了',
      });
    }).catch(() => {
      wx.showToast({ title: '加载失败', icon: 'none' });
    });
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({ delta: 1, fail: () => wx.switchTab({ url: '/pages/home/home' }) });
  },
});
