// pages/time-passbook/time-passbook.js
const api = require('../../utils/api');
const identity = require('../../utils/identity');
const dailyCheckin = require('../../utils/daily-checkin');

Page({
  data: {
    // 积分数据
    totalPoints: 0,
    todayPoints: 0,
    consecutiveDays: 0,
    isChecked: false,
    signedSource: '',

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

    // 统一签到结果弹窗（2026-12-04 裂变第2步）
    showSignResult: false,
    srGot: 5,
    srTotal: 0,
    srDays: 0,
    srAlready: false,
  },

  onLoad(options) {
    this._anchor = (options && options.anchor) || '';
    this.loadData().then(() => {
      if (this._anchor === 'records') {
        setTimeout(() => { wx.pageScrollTo({ selector: '#recordsSection', duration: 0 }); }, 350);
      }
    });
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
      ...api.pickToken(),
    }).then(res => {
      // 2026-11-05 签到收敛：复用已拿到的 info，聚合两个入口的今日签到状态
      return dailyCheckin.getTodayStatus(res).then(today => {
        this.setData({
          totalPoints: Number(res.points) || 0,
          // 后端 SUM() 曾返回 decimal 字符串，这里强制转数字，避免签到后加法变成字符串拼接
          todayPoints: Number(res.today_points) || 0,
          consecutiveDays: Number(res.consecutive_days) || 0,
          isChecked: today.signed || !!res.checked,
          signedSource: today.source || '',
          records: res.recent_records || [],
        });
      });
    }).catch(() => {
      // 未登录或接口异常，静默处理
    });
  },

  // 加载社区活动列表
  loadActivities() {
    return api.request({
      url: '/api/time-bank/activities',
      method: 'GET',
      ...api.pickToken(),
    }).then(res => {
      // api.request 自动解包 res.data.data 字段
      // 后端返回 {code:0, data: {list: [...], total, page, pageSize}}
      // 解包后 res = {list: [...], total, page, pageSize}
      const raw = (res.list || res.data || []);
      // 2026-11-18：活动卡之前直接用 item.description / item.signup_count / status==='open'，
      // 但后端字段是 content / enrolled / status='published'，导致描述空白、人数恒 0、状态恒「已结束」。
      // 这里统一映射一次，wxml 只用映射后的字段。
      const list = raw.slice(0, 3).map(it => Object.assign({}, it, {
        typeLabel: this.actTypeLabel(it.activity_type),
        contentText: it.content || '',
        enrolledNum: Number(it.enrolled || 0),
        isOpen: it.status === 'published',
      }));
      this.setData({ activities: list });
    }).catch(() => {
      this.setData({ activities: [] });
    });
  },

  // 活动类型 → 中文标签（后端 activity_type 是自由文本，认不出来就按志愿活动显示）
  actTypeLabel(t) {
    const map = {
      large: '大型活动', medium: '中型活动', normal: '普通活动', small: '小型活动',
      health: '健康讲座', antifraud: '防诈骗', media: '老年自媒体',
      taiji: '太极拳·八段锦', fitness: '健身操', other: '志愿活动',
    };
    return map[t] || '志愿活动';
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
      'service_hour': '⏱️',
      'time_deposit': '🏦',
      'time_deposit_sign': '📆',
      'peace_signin': '🕊️',
    };
    return api.request({
      url: '/api/time-bank/rules',
      method: 'GET',
      ...api.pickToken(),
    }).then(res => {
      // 后端返回 {code:0, data:[...]}，取 data
      // 哪些规则支持申请？签到类（系统自动）和部分活动不能申请
      // 2026-11-18：后端返回的是 rule_code（原来按 r.type 取值恒为 undefined，
      //  导致所有规则都显示"可申请"，包括签到类）→ 改按 rule_code 判定。
      // service_hour（志愿服务时长折算）与 referral_register（邀请街坊）是系统自动发放，
      //  不给"申请"入口，避免用户拿凭证申请白拿分。
      // 2026-11-19 老吴反馈：平安签到首页直接签就直接领分，这里不能再挂"申请"按钮
      //  ——签到类统一「去签到」（就地签，同一通道同一账本），自动发放类显示「自动到账」。
      const notApplyTypes = [
        'daily_checkin', 'consecutive_checkin', 'first_order', 'order',
        'service_hour', 'referral_register', 'time_deposit', 'time_deposit_sign',
      ];
      const GOTO_TYPES = ['peace_signin', 'daily_checkin', 'consecutive_checkin'];
      const AUTO_TYPES = ['first_order', 'order', 'service_hour', 'referral_register',
        'referral_order', 'time_deposit', 'time_deposit_sign'];
      const DESC_OVERRIDE = {
        peace_signin: '每天签到自动到账（首页/存折/签到页哪签都一样），无需申请',
        daily_checkin: '每天签到自动到账，无需申请',
      };
      const list = (res.data || res.list || res || []).map(r => {
        const code = r.rule_code || r.type || '';
        let action = 'apply';
        if (GOTO_TYPES.indexOf(code) >= 0) action = 'goto';
        else if (AUTO_TYPES.indexOf(code) >= 0 || notApplyTypes.indexOf(code) >= 0) action = 'auto';
        else if (r.apply_enabled === 0) action = 'none';
        return {
          ...r,
          icon: iconMap[code] || iconMap[r.type] || '📌',
          description: DESC_OVERRIDE[code] || r.description,
          action,
          can_apply: action === 'apply',
        };
      });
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

  // 2026-11-19：签到类积分与全站同一通道——就地签（onCheckin 内部已防重复，与首页/平安签到共用同一份当日状态）
  goPeaceSignin() {
    this.onCheckin();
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

  // 空函数：弹窗面板阻止点击冒泡到遮罩层（2026-11-28 修复：点弹窗内容误触遮罩导致弹窗直接关闭）
  noop() {},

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
          forceImage: true, // 2026-11-28 修复：拍照返回的临时路径可能没有后缀，强制走压缩，避免原图过大上传失败
        }).then(url => {
          wx.hideLoading();
          this.setData({ applyImage: url || tempFilePath });
        }).catch(() => {
          // 2026-11-28 修复：上传失败不再静默降级用本地临时路径（后端会存无效图），改为明确提示让用户重试
          wx.hideLoading();
          this.setData({ applyImage: '' });
          wx.showToast({ title: '照片上传失败，请重试', icon: 'none' });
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
    if (!applyImage) {
      wx.showToast({ title: '请上传凭证照片', icon: 'none' });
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
  async onCheckin() {
    // 2026-12-04 已签过也弹引导：邀 1 位街坊 = 60 分，不留死胡同
    if (this.data.isChecked) {
      this.setData({ showSignResult: true, srAlready: true, srTotal: Number(this.data.totalPoints) || 0, srDays: Number(this.data.consecutiveDays) || 0 });
      return;
    }

    // 2026-11-05 收敛：提交前复查，防止页面停留期间在「平安签到」已签过
    const today = await dailyCheckin.getTodayStatus();
    if (today.signed) {
      this.setData({ isChecked: true, signedSource: today.source });
      this.setData({ showSignResult: true, srAlready: true, srTotal: Number(this.data.totalPoints) || 0, srDays: Number(this.data.consecutiveDays) || 0 });
      return;
    }

    api.request({
      url: '/api/time-bank/checkin',
      method: 'POST',
      ...api.pickToken(),
    }).then(res => {
      // 2026-11-05 签到合并：全站每天只发 5 分，不再有 +10 分和连签额外奖励
      const { points_awarded = 5, bonus_points = 0, total = 0, consecutive_days = 1 } = res;
      const got = Number(points_awarded) + Number(bonus_points);
      this.setData({
        isChecked: true,
        signedSource: 'timebank',
        totalPoints: total || this.data.totalPoints + got,
        todayPoints: this.data.todayPoints + got,
        consecutiveDays: consecutive_days || this.data.consecutiveDays + 1,
        // 2026-12-04 统一结果弹窗（替换原来只有「知道了」的 wx.showModal）
        showSignResult: true,
        srAlready: false,
        srGot: got,
        srTotal: total || this.data.totalPoints + got,
        srDays: consecutive_days || this.data.consecutiveDays + 1,
      });
    }).catch(err => {
      wx.showToast({
        title: err.message || '签到失败',
        icon: 'none',
        duration: 2000,
      });
    });
  },

  // ===== 统一签到结果弹窗（2026-12-04）=====
  onSRInvite() {
    this.setData({ showSignResult: false });
    wx.navigateTo({ url: '/pages/referral/neighbor' });
  },

  onSRRedeem() {
    this.setData({ showSignResult: false });
    wx.switchTab({ url: '/pages/market/market' });
  },

  onSRClose() {
    this.setData({ showSignResult: false });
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
      ...api.pickToken(),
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

  // 查看全部活动（拉真实列表，不再弹「即将上线」）
  goAllActivities() {
    api.request({
      url: '/api/time-bank/activities',
      method: 'GET',
      data: { page: 1, pageSize: 50 },
      ...api.pickToken(),
    }).then(res => {
      const list = (res && (res.list || res.data)) || [];
      if (!list.length) {
        wx.showToast({ title: '暂无进行中的活动', icon: 'none' });
        return;
      }
      const text = list.map(a => `${a.title || '社区活动'}  +${a.points || 0}积分`).join('\n');
      wx.showModal({ title: '全部活动', content: text, showCancel: false, confirmText: '知道了' });
    }).catch(() => {
      wx.showToast({ title: '活动加载失败，请稍后重试', icon: 'none' });
    });
  },

  // 跳转积分规则
  goRules() {
    api.request({
      url: '/api/time-bank/rules',
      method: 'GET',
      ...api.pickToken(),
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
    wx.navigateBack({ delta: 1, fail: () => identity.safeBack(1) });
  },
});
