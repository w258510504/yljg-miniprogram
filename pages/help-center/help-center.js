// pages/help-center/help-center.js
const api = require('../../utils/api');
const identity = require('../../utils/identity');
const { SERVICE_PHONE } = require('../../utils/constants');

Page({
  data: {
    searchKeyword: '',
    currentCategory: 'all',
    currentCategoryName: '全部问题',
    categories: [
      { key: 'all', label: '全部', icon: '📋' },
      { key: 'guide', label: '使用指南', icon: '📖' },
      { key: 'faq', label: '常见问题', icon: '❓' },
      { key: 'service', label: '联系客服', icon: '📞' },
    ],
    questions: [],
    filteredQuestions: [],
    loading: false,
    servicePhone: SERVICE_PHONE,
  },

  onLoad() {
    this.loadQuestions();
  },

  // ===== 加载帮助问题和分类 =====
  async loadQuestions() {
    this.setData({ loading: true });
    // 直接使用本地默认数据（后端暂无帮助中心API）
    this.loadDefaultData();
  },

  loadDefaultData() {
    const questions = [
      // 使用指南
      { id: 'g1', question: '如何绑定智能健康设备？', answer: '进入"设备管理"页面，点击底部"添加设备"按钮，选择设备类型后按照提示进行蓝牙配对或扫码绑定。绑定成功后可在设备列表中查看设备状态和健康数据。', category: 'guide', expanded: false },
      { id: 'g2', question: '如何使用时间银行服务？', answer: '在首页点击"时间银行"入口，每日签到可获得积分。参与志愿服务、完成平台任务均可获得时间积分。积分可在"时间存折"中查看和使用，兑换相应服务或商品。', category: 'guide', expanded: false },
      { id: 'g3', question: '如何进行服务预约？', answer: '在首页选择需要的服务项目，填写预约时间、地址等信息后提交。预约成功后可在"我的订单"中查看订单状态。如有需要可提前取消预约。', category: 'guide', expanded: false },
      { id: 'g4', question: '如何查看智能设备数据？', answer: '绑定智能设备后，进入"智能设备"页面可查看设备运行状态和数据记录。系统会自动汇总数据，帮助您了解日常使用情况。', category: 'guide', expanded: false },
      // 常见问题
      { id: 'f1', question: '忘记登录密码怎么办？', answer: '在登录页面点击"忘记密码"，输入注册手机号获取验证码后即可重新设置新密码。建议设置6位以上、包含字母和数字的密码。', category: 'faq', expanded: false },
      { id: 'f2', question: '积分如何获得和使用？', answer: '每日签到、参与志愿服务、完成日常任务均可获得积分。积分可在"积分商城"中兑换生活用品、服务抵扣券等。积分仅限本平台内使用，不可转让。', category: 'faq', expanded: false },
      { id: 'f3', question: '如何联系紧急求助？', answer: '在"银龄守护"页面点击"紧急求助"按钮，系统将自动联系您预设的紧急联系人及社区服务中心。建议提前在设置中配置紧急联系人信息。', category: 'faq', expanded: false },
      { id: 'f4', question: '订单如何取消？', answer: '在"我的订单"页面，选择待服务的订单，点击"取消订单"按钮并确认即可。已完成的订单无法取消。如有疑问可联系客服处理。', category: 'faq', expanded: false },
      { id: 'f5', question: '服务完成后如何评价？', answer: '服务完成后，在"我的订单"中找到已完成订单，点击"去评价"按钮即可对服务进行评分和留言。您的反馈将帮助我们提升服务质量。', category: 'faq', expanded: false },
    ];
    this.setData({ questions, filteredQuestions: questions, loading: false });
  },

  // ===== 搜索输入 =====
  onSearchInput(e) {
    // 同一个函数同时绑在输入框(bindinput)和清空按钮(bindtap)上：
    // 点击事件没有 e.detail.value，直接 .trim() 会抛异常，点「✕」清空就报错。
    let keyword = '';
    if (e && e.detail && typeof e.detail.value === 'string') {
      keyword = e.detail.value;
    } else if (e && e.currentTarget && e.currentTarget.dataset) {
      keyword = e.currentTarget.dataset.value || '';
    }
    keyword = keyword.trim();
    this.setData({ searchKeyword: keyword });
    this.filterQuestions();
  },

  // ===== 切换分类 =====
  onSwitchCategory(e) {
    const category = e.currentTarget.dataset.key;
    const cat = this.data.categories.find(c => c.key === category);
    const label = cat ? cat.label : '问题';
    this.setData({ currentCategory: category, currentCategoryName: category === 'all' ? '全部问题' : label });
    this.filterQuestions();
  },

  // ===== 筛选问题 =====
  filterQuestions() {
    const { questions, currentCategory, searchKeyword } = this.data;
    let filtered = questions;

    // 分类筛选
    if (currentCategory === 'service') {
      // "联系客服"分类直接跳转
      this.goContactService();
      this.setData({ filteredQuestions: [] });
      return;
    }
    if (currentCategory !== 'all') {
      filtered = questions.filter(q => q.category === currentCategory);
    }

    // 搜索筛选
    if (searchKeyword) {
      filtered = filtered.filter(q =>
        q.question.includes(searchKeyword) || q.answer.includes(searchKeyword)
      );
    }

    this.setData({ filteredQuestions: filtered });
  },

  // ===== 切换折叠展开 =====
  onToggleQuestion(e) {
    const index = Number(e.currentTarget.dataset.index);
    const list = this.data.filteredQuestions || [];
    if (!list[index]) return;   // 列表刷新后下标可能失效，避免读 undefined 崩溃
    const key = `filteredQuestions[${index}].expanded`;
    this.setData({ [key]: !list[index].expanded });
  },

  // ===== 页面跳转 =====
  goBack() {
    wx.navigateBack({ delta: 1, fail: () => identity.safeBack(1) });
  },

  goContactService() {
    wx.navigateTo({ url: '/pages/contact-us/contact-us' });
  },

  onCallService() {
    wx.makePhoneCall({ phoneNumber: SERVICE_PHONE });
  },
});
