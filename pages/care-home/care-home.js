// pages/care-home/care-home.js
// 关爱端首页：志愿者 / 社区工作者 / 家属 三合一（按 user_type 区分）
const identity = require('../../utils/identity');
const app = getApp();
const api = require('../../utils/api');
const locReporter = require('../../utils/location-report');
const packageData = require('../../utils/package-data');
const claimUtil = require('../../utils/contract-claim');

const ROLE_CFG = {
  volunteer: { title: '志愿者中心', icon: '🤝', type: 'volunteer', desc: '就近响应老人求助，服务赚积分' },
  community: { title: '社区工作者', icon: '🏘️', type: 'community', desc: '服务本片区老人，接收求助与关怀任务' },
  child: { title: '家属中心', icon: '👨‍👩‍👧', type: 'child', desc: '关注父母安全，及时收到紧急求助提醒' },
};

Page({
  data: {
    roleTitle: '关爱中心',
    roleIcon: '❤️',
    userType: '',
    onDuty: false,       // 待命接单开关（志愿者/社区）
    isRescuer: false,    // 是否为救援人员（志愿者/社区）
    elderList: [],       // 家属绑定的父母
    loadingElders: false,
    contractPendingCount: 0,  // 家属待签合同数
    familyAlarms: [],    // 父母预警记录（SOS/无活动等）
    // 2026-11-15：家属最短路径——只绑定长者姓名，自动刷出同姓名的待核对合同
    boundElderName: '',
    candidateContracts: [],
    // 家属门户黄金位展示数据
    pkgList: [],         // 养老服务套餐
    storeList: [],       // 附近门店
    svcList: [],         // 优选服务
    prodList: [],        // 适老好物
    actList: [],         // 社区活动
  },

  onLoad() {
    this.initRole();
  },

  onShow() {
    this.initRole();
  },

  onUnload() {
    locReporter.stop();
  },

  initRole() {
    const info = api.getCareInfo() || {};
    // 2026-11-11 修正：以最后一次登录的身份为准。旧写法 info.user_type || 家属兜底，
    // 会让残留的志愿者 careToken 盖过刚登录的家属，专属宫格全被 wx:if 隐藏、只剩退出按钮。
    const role = identity.resolve().role;
    const utype = role === 'family' ? 'child'
      : role === 'community' ? 'community'
      : role === 'volunteer' ? 'volunteer'
      : (info.user_type || (api.getFamilyIdentity() ? 'child' : 'volunteer'));
    const cfg = ROLE_CFG[utype] || ROLE_CFG.volunteer;
    const isRescuer = utype === 'volunteer' || utype === 'community';
    // 待命开关持久化，onShow 时恢复
    const onDuty = isRescuer ? (wx.getStorageSync('rescue_on_duty') === true) : false;
    this.setData({
      roleTitle: cfg.title,
      roleIcon: cfg.icon,
      userType: utype,
      isRescuer,
      onDuty,
    });
    // 若开关曾开启，静默恢复位置上报（不弹授权窗）
    if (isRescuer && onDuty) {
      locReporter.start(cfg.type, { silent: true });
    }
    if (utype === 'child') {
      this.loadElders();
      // 2026-12-04：订阅授权不再一进家属首页就弹。
      // 新用户在 bind-family 绑定成功时弹；老用户由首页一次性设置卡片承接。
      this.loadElderStatus();
      this.loadContractPendingCount();
      this.loadFamilyAlarms();
      // 家属门户黄金位：套餐 / 门店 / 服务 / 好物 / 活动
      this.loadShowcase();
      // 2026-12-14 加固：一次性订阅用完后引导续订（低频、不打扰）
      // 之前家属只在绑定时订阅一次，用完再也收不到父母 SOS/预警推送
      this.checkFamilySubscribe();
      // 2026-12-26 引导关注「银龄守望者」服务号（长期收提醒，与订阅授权分开）
      this._showFollowGuide('family');
    } else {
      this.setData({ contractPendingCount: 0, familyAlarms: [] });
    }
  },

  // 引导关注服务号：延迟避开订阅授权原生弹窗，组件内部做已关注/去重判定
  _showFollowGuide(role) {
    setTimeout(() => {
      const c = this.selectComponent('#followMpGuide');
      if (c && c.guide) c.guide(role);
    }, 800);
  },

  // 家属待签合同数 + 按绑定长者姓名刷出的「待核对」合同（api 已解包）
  // 2026-11-15：微信一键登录可能没有手机号，后端不再因此 403；绑定姓名后合同直接出现在这里。
  async loadContractPendingCount() {
    try {
      const res = await api.getMyContracts();
      const pending = (res && Array.isArray(res.pending)) ? res.pending : [];
      const candidates = (res && Array.isArray(res.candidates)) ? res.candidates : [];
      this.setData({
        contractPendingCount: pending.length + candidates.length,
        candidateContracts: claimUtil.decorateCandidates(candidates),
        boundElderName: (res && res.boundElderName) || '',
      });
    } catch (e) {
      // 未登录/未登记时静默，不打扰关爱端主页
      this.setData({ contractPendingCount: 0, candidateContracts: [] });
    }
  },

  goContracts() {
    wx.navigateTo({ url: '/pages/contracts/contracts' });
  },

  // 家属：替父母下单 → 商城
  goShopForParents() {
    wx.switchTab({ url: '/pages/market/market' });
  },

  // 家属：帮长者下单三步指引（不新建页面，避免再走一次审核）
  showOrderGuide() {
    wx.showModal({
      title: '怎么帮长辈下单',
      content: '① 点「替父母下单」进乐龄商城，选上门服务或适老套餐\n② 服务地址填长辈住址，联系人填长辈姓名和手机号\n③ 确认后支付，订单记在您的账号下，可在「我的订单」随时查看进度\n\n如需先签服务合同，请到「电子合同」手写签名；订单与合同由门店后台同步。',
      confirmText: '去下单',
      cancelText: '知道了',
      success: (res) => { if (res.confirm) wx.switchTab({ url: '/pages/market/market' }); }
    });
  },

  // 家属：我的订单（child 用户用 careToken 查自己的订单）
  goMyOrders() {
    wx.navigateTo({ url: '/pages/my-orders/my-orders' });
  },

  // 2026-12-15：家属查看父母健康档案（只读，后端按 family_elder_binds 过滤；token 由档案页 pickToken 自动带）
  goHealthArchive() {
    wx.navigateTo({ url: '/pages/health-archive/health-archive' });
  },

  // 家属：父母预警记录（careToken，后端只返回绑定父母的预警，防越权）
  loadFamilyAlarms() {
    api.getFamilyAlarms().then(data => {
      const list = (data && data.list) || [];
      this.setData({ familyAlarms: list.map(a => Object.assign({}, a, {
        time: a.time ? String(a.time).replace('T', ' ').slice(0, 16) : ''
      })) });
    }).catch(() => { /* 未绑定/未登记时静默 */ });
  },

  scrollToAlarms() {
    wx.createSelectorQuery().select('#alarm-card').boundingClientRect(rect => {
      if (rect) wx.pageScrollTo({ scrollTop: rect.top + 10, duration: 300 });
    }).exec();
  },

  // ===== 家属门户：黄金位内容加载（套餐 / 门店 / 服务 / 好物 / 活动）=====
  // 每个请求独立 try/catch，单个失败不影响其余区块展示
  loadShowcase() {
    // 1) 养老服务套餐：取自平台模板（忽略门店 scope，门户只做目录展示，下单再选门店）
    try { this.setData({ pkgList: packageData.getShowcasePackages() }); } catch (e) {}

    // 2) 附近门店：公开接口，无需登录
    api.request({ url: '/api/saas/public/stores', noToken: true }).then(res => {
      const list = (res && res.stores) || [];
      this.setData({ storeList: list.slice(0, 10).map(s => ({
        id: s.id, name: s.name, address: s.address || '', businessHours: s.business_hours || ''
      })) });
    }).catch(() => {});

    // 3) 优选服务：门店服务列表（store_id 默认 2，与套餐同源门店）
    const svcStoreId = api.getCurrentStoreId() || 2;
    api.request({ url: `/api/service/list/pre?store_id=${svcStoreId}&pageSize=8`, noToken: true }).then(res => {
      const list = Array.isArray(res) ? res : ((res && res.list) || []);
      this.setData({ svcList: list.slice(0, 10).map(s => ({
        id: s.id, name: s.name, cover_image: s.cover_image || '', price: Number(s.price) || 0
      })) });
    }).catch(() => {});

    // 4) 适老好物：商城商品预览（公开）
    api.getProducts('', 1, 8).then(res => {
      const list = (res && res.list) || [];
      this.setData({ prodList: list.slice(0, 10).map(p => ({
        id: p.id, name: p.name, cover_image: p.cover_image || p.image_url || '', price: Number(p.price) || Number(p.price_cash) || 0
      })) });
    }).catch(() => {});

    // 5) 社区活动：时间银行社区活动（公开）
    api.getTimeBankActivities(1, 8).then(res => {
      const list = (res && res.list) || [];
      this.setData({ actList: list.slice(0, 10).map(a => Object.assign({}, a, {
        start_time_text: this.fmtActivityTime(a.start_time)
      })) });
    }).catch(() => {});
  },

  fmtActivityTime(t) {
    if (!t) return '';
    const d = new Date(t);
    if (isNaN(d.getTime())) return '';
    const p = n => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  },

  // —— 黄金位跳转 ——
  goPackage(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/package-detail/package-detail?id=${id}`, fail: () => wx.showToast({ title: '页面暂不可用', icon: 'none' }) });
  },
  goAllPackages() { wx.navigateTo({ url: '/pages/packages/packages', fail: () => wx.showToast({ title: '页面暂不可用', icon: 'none' }) }); },
  goStore(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/store-detail/store-detail?id=${id}`, fail: () => wx.showToast({ title: '页面暂不可用', icon: 'none' }) });
  },
  goAllStores() { wx.navigateTo({ url: '/pages/stores/stores', fail: () => wx.showToast({ title: '页面暂不可用', icon: 'none' }) }); },
  goService(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/service-detail/service-detail?id=${id}`, fail: () => wx.showToast({ title: '页面暂不可用', icon: 'none' }) });
  },
  goAllServices() { wx.navigateTo({ url: '/pages/service/recommend/recommend', fail: () => wx.showToast({ title: '页面暂不可用', icon: 'none' }) }); },
  goProduct(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/product-detail/product-detail?id=${id}`, fail: () => wx.showToast({ title: '页面暂不可用', icon: 'none' }) });
  },
  goMarket() { wx.switchTab({ url: '/pages/market/market' }); },

  // 社区活动：点开看详情 + 报名
  onActivityTap(e) {
    const id = e.currentTarget.dataset.id;
    const local = (this.data.actList || []).find(a => String(a.id) === String(id)) || {};
    wx.showLoading({ title: '加载中...' });
    api.request({ url: `/api/time-bank/activities/${id}`, noToken: true }).then(res => {
      wx.hideLoading();
      const a = res || local;
      const content = [
        a.content || '欢迎参加社区活动',
        '',
        a.location ? '地点：' + a.location : '',
        a.start_time ? '时间：' + this.fmtActivityTime(a.start_time) : '',
        (a.points ? '报名可得积分：' + a.points : '')
      ].filter(Boolean).join('\n');
      wx.showModal({
        title: a.title || '社区活动',
        content,
        confirmText: '我要报名',
        cancelText: '关闭',
        success: (r) => {
          if (r.confirm) {
            api.signupTimeBankActivity(id).then(() => wx.showToast({ title: '报名成功', icon: 'success' }))
              .catch(err => wx.showToast({ title: err.message || '报名失败', icon: 'none' }));
          }
        }
      });
    }).catch(() => {
      wx.hideLoading();
      wx.showToast({ title: '活动详情加载失败', icon: 'none' });
    });
  },

  // ===== 待命接单（志愿者/社区）=====
  async toggleDuty() {
    const onDuty = !this.data.onDuty;
    this.setData({ onDuty });
    wx.setStorageSync('rescue_on_duty', onDuty);
    if (onDuty) {
      // 开启待命：先引导授权订阅（否则 5 公里内也收不到求助推送），再启动位置上报
      await this.ensureSubscribe();
      locReporter.start(this.data.userType);
      wx.showToast({ title: '已开启待命，就近接单中', icon: 'success' });
      // 打开待命接单时引导关注服务号，保证求助推送能触达
      this._showFollowGuide('rescuer');
    } else {
      locReporter.stop();
      wx.showToast({ title: '已关闭待命', icon: 'none' });
    }
  },

  // 2026-12-14 家属续订引导：一次性订阅用完后低频提示续订
  async checkFamilySubscribe() {
    try {
      // 家属只有 careToken，须显式带上，否则后端按老人端 token 解析 → 401/查错账号
      const status = await api.request({ url: '/api/wx/subscribe-status', careToken: true });
      const list = (status && status.data && status.data.list) || [];
      const sosStat = list.find(s => s.key === 'sos');
      // 查不到状态（模板未配/账号异常）或有剩余次数 → 不打扰
      if (!sosStat || (sosStat.remain || 0) > 0) return;
      // 距上次引导 <24 小时不重复弹（家属端比长者端更克制）
      const last = Number(wx.getStorageSync('familySubscribeGuideAt') || 0);
      if (Date.now() - last < 24 * 60 * 60 * 1000) return;
      wx.showModal({
        title: '续订父母紧急提醒',
        content: '提醒次数已用完。续订后，父母一键求助或有异常时才能通知到您。',
        confirmText: '立即续订',
        cancelText: '暂不',
        success: async (r) => {
          wx.setStorageSync('familySubscribeGuideAt', Date.now());
          if (r.confirm) await this.ensureSubscribe();
        },
      });
    } catch (e) {
      console.error('家属订阅状态检查失败:', e);
    }
  },

  // 引导授权订阅（一次性订阅，攒发送次数；关爱端用 careToken 上报）
  // 覆盖：SOS 紧急求助、设备告警、移位、老人无活动提醒。家属/志愿者/社区均适用。
  async ensureSubscribe() {
    try {
      const res = await api.getWxTemplates();
      const list = (res && res.list) || [];
      const tmplIds = list.map((t) => t.templateId).filter(Boolean);
      if (!tmplIds.length) return;
      const authRes = await api.subscribeMessage(tmplIds);
      const accepted = tmplIds.filter((tid) => authRes[tid] === 'accept');
      if (accepted.length) await api.reportSubscribe(accepted, { careToken: true });
    } catch (e) {
      console.error('订阅授权失败:', e);
    }
  },

  // ===== 家属：父母 =====
  loadElders() {
    this.setData({ loadingElders: true });
    api.getMyElders().then(data => {
      this.setData({ elderList: (data && data.list) || [], loadingElders: false });
      this.loadElderStatus();
    }).catch(() => {
      this.setData({ loadingElders: false });
    });
  },

  // 拉取父母「今日活动状态」（无活动监测用）：是否纳入监测、今日是否活跃、最后活跃时间
  loadElderStatus() {
    api.request({ url: '/api/elder-monitor/elder-status', careToken: true }).then(data => {
      const list = (data && data.list) || [];
      const map = {};
      list.forEach(s => { map[s.elderId] = s; });
      const elderList = (this.data.elderList || []).map(e => {
        const st = map[e.id];
        if (!st) return e;
        return Object.assign({}, e, {
          monitored: st.monitored,
          todayActive: st.todayActive,
          lastActiveAt: st.lastActiveAt,
          lastNotifiedAt: st.lastNotifiedAt,
        });
      });
      this.setData({ elderList });
    }).catch(() => {});
  },

  // 2026-11-15 老吴定稿：只填长者姓名，不再要手机号、不再跳登记页。
  // 姓名只存服务端；绑定成功后立刻刷新同姓名的待签合同（同名同姓在签署前再核对一次）。
  bindElder() {
    wx.showModal({
      title: '绑定长者',
      editable: true,
      placeholderText: '请输入长者姓名（如：张建国）',
      confirmText: '绑定',
      success: (res) => {
        if (!res.confirm) return;
        const name = String(res.content || '').trim();
        if (!name || name.length < 2 || name.length > 20) {
          wx.showToast({ title: '请输入 2-20 位长者姓名', icon: 'none' });
          return;
        }
        wx.showLoading({ title: '绑定中...' });
        api.bindElderName(name).then(() => {
          wx.hideLoading();
          wx.showToast({ title: '绑定成功', icon: 'success' });
          this.setData({ boundElderName: name });
          this.loadContractPendingCount();
        }).catch(err => {
          wx.hideLoading();
          wx.showToast({ title: (err && err.message) || '绑定失败', icon: 'none' });
        });
      }
    });
  },

  // 防同名同姓签错：核对逻辑统一在 utils/contract-claim.js，前端与服务端各校验一次
  confirmCandidate(e) {
    const id = e.currentTarget.dataset.id;
    const c = (this.data.candidateContracts || []).find(x => String(x.id) === String(id));
    claimUtil.confirmAndClaim(c, this.data.boundElderName);
  },

  viewElder(e) {
    const id = e.currentTarget.dataset.id;
    // 展示已绑定长辈的真实信息，并可一键拨打（不再弹「开发中」）
    const elder = (this.data.elderList || []).find(x => String(x.id) === String(id));
    if (!elder) {
      wx.showToast({ title: '未找到该长辈信息', icon: 'none' });
      return;
    }
    const phone = elder.phone ? String(elder.phone) : '';
    wx.showModal({
      title: elder.name || '长辈信息',
      content: phone ? `联系电话：${phone}` : '尚未留存联系电话，可到门店补充',
      confirmText: phone ? '拨打电话' : '知道了',
      cancelText: '关闭',
      success: (res) => {
        if (res.confirm && phone) {
          wx.makePhoneCall({ phoneNumber: phone, fail: () => {} });
        }
      }
    });
  },

  // ===== 通用：任何入口进来都能返回 =====
  goBack() {
    // 返回：长者回首页，其他身份回「我的」，避免非长者被丢到长者首页
    identity.safeBack(1);
  },
  goProfile() { wx.switchTab({ url: '/pages/profile/profile' }); },
  // 2026-11-15：切换身份统一入口，位于胶囊避让区下方，不被微信原生菜单遮挡
  goSwitchRole() {
    const id = identity.resolve();
    wx.navigateTo({ url: '/pages/login/login?from=care-home&tab=' + (id.loginTab || 0) });
  },
  goElderHome() {
    wx.switchTab({ url: '/pages/home/home' });
  },

  onLogout() {
    wx.showModal({
      title: '确认退出',
      content: '确定要退出当前登录吗？',
      success: (res) => {
        if (res.confirm) {
          locReporter.stop();
          wx.removeStorageSync('rescue_on_duty');
          api.careLogout();
          // 2026-11-11：家属签署端（guardian_token）登录的家属也从这里登出，一并清理
          try {
            wx.removeStorageSync('guardian_token');
            wx.removeStorageSync('guardian_info');
          } catch (e) {}
          identity.setActive('guest');
          wx.switchTab({ url: '/pages/profile/profile' });
        }
      }
    });
  },
});
