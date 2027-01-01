// utils/identity.js
// 多身份单一数据源：谁登录了，「我的」就显示谁的界面。
// 2026-11-11 定稿：首页 / 颐养到家 / 乐龄商城 三个 tabBar 页各身份共用不变，
// 「我的」(pages/profile/profile) 按当前身份渲染专属板块，禁止回落长者界面。
//
// 六套登录态（历史遗留，不能合并，否则后端鉴权全乱）：
//   token+userInfo          长者
//   staffToken+staffInfo    员工 / 店长
//   guardian_token+guardian_info(account_type='family')  家属（签署端）
//   guardian_token+guardian_info(无 family)              守望者
//   careToken+careInfo(user_type=child|volunteer|community) 关爱端三身份
// 同一台手机可能同时存在多套 token，因此以「最后一次主动登录写入的 activeRole」为准，
// activeRole 失效时才按 token 推断（员工优先于长者，避免员工被当成长者）。

const ACTIVE_KEY = 'activeRole';

const ROLE = {
  ELDER: 'elder',
  FAMILY: 'family',
  STAFF: 'staff',
  GUARDIAN: 'guardian',
  VOLUNTEER: 'volunteer',
  COMMUNITY: 'community',
  GUEST: 'guest',
};

const ROLE_META = {
  elder:     { label: '长者',   icon: '/images/icons/ic_guardian.png', loginTab: 0, workbench: '',                      workbenchName: '' },
  family:    { label: '家属',   icon: '/images/icons/ic_family.png',    loginTab: 5, workbench: '/pages/care-home/care-home',           workbenchName: '家属门户' },
  staff:     { label: '员工',   icon: '/images/icons/m_staff.png',      loginTab: 1, workbench: '/pages/staff-home/staff-home',          workbenchName: '员工工作台' },
  guardian:  { label: '守望者', icon: '/images/icons/m_guardian.png',   loginTab: 2, workbench: '/pages/guardian-orders/guardian-orders', workbenchName: '守望者工单台' },
  volunteer: { label: '志愿者', icon: '/images/icons/ic_volunteer.png', loginTab: 3, workbench: '/pages/care-home/care-home',           workbenchName: '志愿者中心' },
  community: { label: '社区工作者', icon: '/images/icons/ic_community.png', loginTab: 4, workbench: '/pages/care-home/care-home',        workbenchName: '社区工作台' },
  guest:     { label: '未登录', icon: '/images/icons/m_login.png',      loginTab: 0, workbench: '',                      workbenchName: '' },
};

function has(k) { try { return !!wx.getStorageSync(k); } catch (e) { return false; } }
function get(k) { try { return wx.getStorageSync(k) || null; } catch (e) { return null; } }

// 每个角色还「活着」的条件
function isAlive(role) {
  switch (role) {
    case ROLE.ELDER:     return has('token');
    case ROLE.STAFF:     return has('staffToken');
    case ROLE.FAMILY:    return has('guardian_token') || (has('careToken') && ['child','family'].includes((get('careInfo') || {}).user_type));
    case ROLE.GUARDIAN:  return has('guardian_token');
    case ROLE.VOLUNTEER: return has('careToken') && (get('careInfo') || {}).user_type === 'volunteer';
    case ROLE.COMMUNITY: return has('careToken') && (get('careInfo') || {}).user_type === 'community';
    default: return false;
  }
}

// 无 activeRole（老版本用户 / 清过缓存）时的推断顺序
function detectByTokens() {
  if (has('guardian_token')) {
    const g = get('guardian_info') || {};
    if (g.account_type === 'family') return ROLE.FAMILY;
    // 家属 Tab5 降级登录写 guardian_info 也带 family；其余按守望者
    return ROLE.GUARDIAN;
  }
  if (has('staffToken')) return ROLE.STAFF;
  if (has('careToken')) {
    const u = (get('careInfo') || {}).user_type;
    if (u === 'child' || u === 'family') return ROLE.FAMILY;
    if (u === 'community') return ROLE.COMMUNITY;
    return ROLE.VOLUNTEER;
  }
  if (has('token')) return ROLE.ELDER;
  return ROLE.GUEST;
}

function hasAnyToken() {
  return has('token') || has('staffToken') || has('guardian_token') || has('careToken');
}

function resolve() {
  const active = get(ACTIVE_KEY);
  // 用户主动退出后写 guest：尊重这个选择；但主动退出会清掉 token（见各页 logout），
  // 所以下方 hasAnyToken() 为 false 时才真正回落访客。
  // 若 storage 残留 guest 却仍有有效 token（旧包脏数据 / 未上传的重构前版本），
  // 以 token 为准重新判定，避免「回到我的又变登录界面」这类回退登录态的问题。
  if (active === ROLE.GUEST && !hasAnyToken()) return Object.assign({ role: ROLE.GUEST }, ROLE_META.guest, { displayName: '' });
  const role = (active && isAlive(active)) ? active : detectByTokens();
  // 推断结果回写，保证下次各页判定一致
  if (role !== active) setActive(role);
  const meta = ROLE_META[role] || ROLE_META.guest;
  return Object.assign({ role }, meta, { displayName: displayName(role) });
}

function setActive(role) {
  try { wx.setStorageSync(ACTIVE_KEY, role); } catch (e) {}
}

function displayName(role) {
  switch (role) {
    case ROLE.ELDER:     return (get('userInfo') || {}).name || '长辈';
    case ROLE.STAFF:     return (get('staffInfo') || {}).name || ((get('staffInfo') || {}).username) || '员工';
    case ROLE.FAMILY:    return (get('guardian_info') || {}).name || (get('careInfo') || {}).name || '家属';
    case ROLE.GUARDIAN:  return (get('guardian_info') || {}).name || '守望者';
    case ROLE.VOLUNTEER:
    case ROLE.COMMUNITY: return (get('careInfo') || {}).name || '志愿者';
    default: return '';
  }
}

// 是否门店管理员（员工端再分一级：店长比普通员工多客户/审批/台账/合同）
function isStaffAdmin() {
  const s = get('staffInfo') || {};
  return !!(s.accountRole === 'admin' || s.role === 'admin' || s.is_admin || s.account_level === 'admin');
}

// ===== 「我的」页功能矩阵 =====
// 每项：{ id, title, desc, icon, type, url|action, badgeKey?, adminOnly? }
// type: tab=switchTab / page=navigateTo / action=调用 profile.js 同名方法
// 所有 url 均为 app.json 已注册页面，禁止写不存在的路径（评估报告 P0 第 3 条）。
function menuGroups(role, ctx) {
  const admin = isStaffAdmin();
  const G = (title, items) => ({ title, items: items.filter(Boolean) });
  const I = (id, title, desc, icon, type, target, extra) =>
    Object.assign({ id, title, desc, icon, type, [type === 'action' ? 'action' : 'url']: target }, extra || {});

  const commonTail = [
    I('agreement', '用户协议与隐私', '查看服务协议、隐私政策', '/images/icons/m_help.png', 'action', 'goAgreement'),
    I('help', '帮助中心', '常见问题与客服电话', '/images/icons/m_help.png', 'page', '/pages/help-center/help-center'),
  ];

  switch (role) {
    // ---------------- 长者 ----------------
    case ROLE.ELDER:
      return [
        G('我的服务', [
          I('lcp', '我的长护险', '长护护理计划与服务记录、评价', '/images/icons/m_contract.png', 'page', '/pkg-lcp/lcp-my/lcp-my'),
          I('timebank', '时间存折', '时间积分明细与兑换记录', '/images/icons/m_timebank.png', 'page', '/pages/time-passbook/time-passbook'),
          I('orders', '我的订单', '服务订单、套餐订单', '/images/icons/m_orderlist.png', 'page', '/pages/my-orders/my-orders'),
          I('escort', '我的陪诊订单', '陪诊、代办、上门陪伴', '/images/icons/m_escort.png', 'page', '/pages/guardian-my-orders/guardian-my-orders'),
          I('codes', '我的兑换码', '服务券与兑换码核销', '/images/icons/m_coupon.png', 'action', 'goCodes'),
        ]),
        G('安全与家人', [
          I('peace', '报平安', '每日一键报平安', '/images/icons/m_peace.png', 'page', '/pages/peace-signin/peace-signin'),
          I('sos', '紧急求助', '一键呼叫与紧急联系人', '/images/icons/m_sos.png', 'page', '/pages/emergency/sos/sos'),
          I('device', '设备管理', '绑定的健康与守护设备', '/images/icons/m_device.png', 'action', 'goHealthDevice'),
          I('familybind', '邀请家人', '生成家属邀请二维码', '/images/icons/m_family.png', 'page', '/pages/family/invite/invite'),
        ]),
        G('我的店铺与合作', [
          I('store', '我的店铺', '查看与切换绑定门店', '/images/icons/m_store.png', 'page', '/pages/stores/stores'),
          I('neighbor', '邀请街坊', '喊街坊来同一家门店，各得积分', '/images/icons/m_partner.png', 'page', '/pages/referral/neighbor'),
          I('charity', '邻里互助', '把积分帮给需要帮助的人', '/images/icons/m_care.png', 'page', '/pages/charity/charity'),
          I('mood', '我的心情记录', '看看这些天聊完后的心情', '/images/icons/m_care.png', 'page', '/pages/whisper-mood/mood'),
        ]),
        G('账号', [
          I('profile', '个人资料', '修改姓名与手机号', '/images/icons/m_profile.png', 'action', 'startEdit'),
          I('password', '修改密码', '设置或更新登录密码', '/images/icons/m_password.png', 'action', 'goPassword'),
        ].concat(commonTail)),
      ];

    // ---------------- 家属 ----------------
    case ROLE.FAMILY:
      return [
        G('家属专属 · 合同与订单', [
          I('contracts', '我的合同', '机构发来的服务合同，查看并手写签名', '/images/icons/m_contract.png', 'page', '/pages/contracts/contracts', { badgeKey: 'contractPendingCount' }),
          I('orders', '我的订单', '替父母下的单和自己的订单', '/images/icons/m_orders.png', 'page', '/pages/my-orders/my-orders'),
          I('guide', '帮长者下单指引', '怎么替父母选服务、填信息、完成支付', '/images/icons/m_shop.png', 'action', 'showOrderGuide'),
          I('shop', '去乐龄商城下单', '上门服务、套餐与适老商品', '/images/icons/ic_shop.png', 'tab', '/pages/market/market'),
        ]),
        G('父母安全', [
          I('carehome', '我的父母 · 报平安', '绑定长辈、查看今日活动状态', '/images/icons/m_peace.png', 'page', '/pages/care-home/care-home'),
          I('alarms', '父母预警记录', '查看 SOS 求助与长时间无活动提醒（进入后切到预警区）', '/images/icons/m_alarm.png', 'page', '/pages/care-home/care-home', { badgeKey: 'familyAlarmCount' }),
          I('bind', '绑定父母', '按手机号关联长辈', '/images/icons/m_family.png', 'page', '/pages/family-bind/family-bind'),
          I('invite', '邀请家人', '把家属入口分享给兄弟姐妹', '/images/icons/m_partner.png', 'page', '/pages/family/invite/invite'),
        ]),
        G('家属服务', [
          I('lcp', '父母的长护险', '长护护理计划、服务记录与评价', '/images/icons/m_contract.png', 'page', '/pkg-lcp/lcp-my/lcp-my'),
          I('escort', '陪诊 / 代办订单', '陪同就医、代买代办', '/images/icons/m_escort.png', 'page', '/pages/guardian-my-orders/guardian-my-orders'),
          I('healtharchive', '父母健康档案', '查看绑定长辈的一人一档（只读）', '/images/icons/m_device.png', 'page', '/pages/health-archive/health-archive'),
        ]),
        G('账号', commonTail),
      ];

    // ---------------- 员工 / 店长 ----------------
    // 2026-11-27 打卡统一：打卡类集中在「打卡」组（上门服务 / 日间照料 / 打卡管理），
    // 原「服务打卡」「我的派单」重复指向 staff-tasks，合并为「上门服务打卡」
    case ROLE.STAFF:
      return [
        G('打卡', [
          I('dispatch', '上门服务打卡', '今日工单签到、签退与服务时长', '/images/icons/m_timebank.png', 'page', '/pages/staff-tasks/staff-tasks'),
          I('lcpstaff', '长护险服务打卡', '长护上门任务：签到/签退、服务记录单、服务录音', '/images/icons/m_contract.png', 'page', '/pkg-lcp/lcp-staff/lcp-staff'),
          I('daycare', '日托打卡管理', '独立模块：签到 · 三段巡查 · 签退 · 封账', '/images/icons/m_timebank.png', 'page', '/pages/daycare-checkin/daycare-checkin'),
          I('checkinextra', '打卡管理', '任意人员打卡 · 接送记时 · 巡查上报', '/images/icons/m_orderlist.png', 'page', '/pages/checkin-extra/checkin-extra'),
        ]),
        G('门店事务', [
          I('scan', '扫码核销', '核销服务券与兑换码', '/images/icons/m_coupon.png', 'page', '/pages/staff-scan/staff-scan'),
          I('orders', '门店订单', '本店服务订单', '/images/icons/m_orders.png', 'page', '/pages/staff-orders/staff-orders'),
          I('emergency', '紧急事件', 'SOS 与设备报警处置', '/images/icons/m_sos.png', 'page', '/pages/staff-emergency/staff-emergency'),
        ]),
        G('合同与台账', [
          I('staffcontracts', '本店合同', '查看待签合同并微信转发给家属', '/images/icons/m_contract.png', 'page', '/pages/staff-contracts/staff-contracts'),
          I('ledger', '服务台账', '服务记录与按月台账', '/images/icons/m_timebank.png', 'page', '/pages/ledger/ledger'),
          I('healtharchive', '健康档案', '本店老人一人一档：查看与手机建档', '/images/icons/m_device.png', 'page', '/pages/health-archive/health-archive'),
          I('nfcwrite', '平安卡写入', '把平安卡烧录为碰一碰报平安（安卓机）', '/images/icons/m_device.png', 'page', '/pages/nfc-write/nfc-write'),
        ]),
        G('管理功能（店长）', [
          admin ? I('customers', '客户管理', '本店长者与客户档案', '/images/icons/m_store.png', 'page', '/pages/staff-customers/staff-customers') : null,
          admin ? I('points', '积分审批', '积分发放申请审核', '/images/icons/m_points.png', 'page', '/pages/points-dynamic/points-dynamic') : null,
          admin ? I('ledgerstats', '台账统计', '门店服务数据统计', '/images/icons/m_partner.png', 'page', '/pages/ledger-stats/ledger-stats') : null,
          admin ? null : I('noadmin', '当前为普通员工', '客户管理、积分审批等仅店长可见', '/images/icons/m_profile.png', 'action', 'noop'),
        ]),
        G('账号', [
          I('staffinfo', '我的门店信息', '查看 / 修改姓名手机号、门店岗位', '/images/icons/m_profile.png', 'page', '/pages/staff-profile/staff-profile'),
          I('password', '修改密码', '自助修改登录密码，无需管理员', '/images/icons/m_password.png', 'page', '/pages/password/password?from=staff'),
        ].concat(commonTail)),
      ];

    // ---------------- 守望者 ----------------
    case ROLE.GUARDIAN:
      return [
        G('接单与工单', [
          I('gorders', '我的工单', '待接、进行中、已完成工单', '/images/icons/m_orderlist.png', 'page', '/pages/guardian-orders/guardian-orders'),
          I('carehome', '待命接单', '开启后就近接收长者求助', '/images/icons/m_sos.png', 'page', '/pages/care-home/care-home'),
          I('gmyorders', '我的陪诊订单', '陪诊、代办服务订单', '/images/icons/m_escort.png', 'page', '/pages/guardian-my-orders/guardian-my-orders'),
        ]),
        G('服务与积分', [
          I('timebank', '服务积分', '服务时长与积分明细', '/images/icons/m_timebank.png', 'page', '/pages/time-passbook/time-passbook'),
          I('register', '我的服务资料', '查看 / 补充守望者登记信息', '/images/icons/m_register.png', 'page', '/pages/guardian/register/register'),
        ]),
        G('账号', commonTail),
      ];

    // ---------------- 志愿者 ----------------
    case ROLE.VOLUNTEER:
      return [
        G('志愿服务', [
          I('carehome', '待命接单', '开启后接收 5 公里内长者求助', '/images/icons/m_sos.png', 'page', '/pages/care-home/care-home'),
          I('nearby', '附近求助', '查看周边需要帮助的长者', '/images/icons/m_alarm.png', 'page', '/pages/nearby/nearby'),
          I('tasks', '服务任务', '可参与的服务与颐养到家', '/images/icons/m_orderlist.png', 'tab', '/pages/tasks/tasks'),
        ]),
        G('我的记录', [
          I('timebank', '时间存折', '志愿服务时长与积分', '/images/icons/m_timebank.png', 'page', '/pages/time-passbook/time-passbook'),
          I('points', '积分动态', '积分获得与兑换明细', '/images/icons/m_points.png', 'page', '/pages/points-dynamic/points-dynamic'),
        ]),
        G('账号', commonTail),
      ];

    // ---------------- 社区工作者 ----------------
    case ROLE.COMMUNITY:
      return [
        G('片区工作', [
          I('carehome', '待命接单', '接收本片区求助与关怀任务', '/images/icons/m_sos.png', 'page', '/pages/care-home/care-home'),
          I('nearby', '片区求助', '周边长者紧急求助', '/images/icons/m_alarm.png', 'page', '/pages/nearby/nearby'),
          I('elderlist', '片区长者分布', '服务范围内长者与求助分布', '/images/icons/m_family.png', 'page', '/pages/nearby/nearby'),
        ]),
        G('台账与记录', [
          I('ledger', '服务台账', '本片区服务记录', '/images/icons/m_timebank.png', 'page', '/pages/ledger/ledger'),
          I('ledgerstats', '服务统计', '片区服务数据统计', '/images/icons/m_partner.png', 'page', '/pages/ledger-stats/ledger-stats'),
          I('healtharchive', '健康档案', '片区老人一人一档：查看与手机建档', '/images/icons/m_device.png', 'page', '/pages/health-archive/health-archive'),
          I('nfcwrite', '平安卡写入', '把平安卡烧录为碰一碰报平安（安卓机）', '/images/icons/m_device.png', 'page', '/pages/nfc-write/nfc-write'),
          I('points', '积分动态', '积分发放与兑换明细', '/images/icons/m_points.png', 'page', '/pages/points-dynamic/points-dynamic'),
        ]),
        G('账号', commonTail),
      ];

    // ---------------- 未登录 ----------------
    default:
      return [
        G('选择身份登录', [
          I('login_elder', '长者·免费登录', '微信快捷登录 / 手机号登录，永久免费', '/images/icons/ic_guardian.png', 'action', 'goLogin', { tag: '免费' }),
          I('login_family', '家属登录', '家属注册与合同签署', '/images/icons/ic_family.png', 'action', 'goFamilyLogin'),
          I('login_staff', '员工登录', '门店员工 / 店长账号', '/images/icons/m_staff.png', 'action', 'goStaffLogin'),
          I('login_guardian', '守望者登录', '接单与服务工单', '/images/icons/m_guardian.png', 'action', 'goGuardianLogin'),
          I('login_volunteer', '志愿者登录', '就近响应求助', '/images/icons/ic_volunteer.png', 'action', 'goVolunteerLogin'),
          I('login_community', '社区工作者登录', '片区关怀任务', '/images/icons/ic_community.png', 'action', 'goCommunityLogin'),
        ]),
        G('了解我们', commonTail),
      ];
  }
}

// 当前身份对应的「落地 tab」：长者回首页，其他身份回「我的」（绝不把非长者丢到长者首页）
function homeTabForRole() {
  try {
    const role = resolve().role;
    return role === ROLE.ELDER ? '/pages/home/home' : '/pages/profile/profile';
  } catch (e) {
    return '/pages/home/home';
  }
}

// ===== 2026-11-15 修复「返回被强制丢到固定板块」（老吴反馈）=====
// 三个业务板块 tab（首页/颐养到家/乐龄商城）每次 onShow 时上报，
// safeBack / 登录后落点优先回到用户最后停留的板块，而不是写死的「我的」/家属中心。
const BOARD_KEY = 'yl_last_board';
const BOARD_FRESH_MS = 10 * 60 * 1000; // 10 分钟内才算「刚在这个板块」
const BOARD_TABS = ['/pages/home/home', '/pages/tasks/tasks', '/pages/market/market'];

function noteBoardVisit(url) {
  if (BOARD_TABS.indexOf(url) < 0) return;
  try {
    wx.setStorageSync(BOARD_KEY, { url: url, ts: Date.now() });
  } catch (e) {}
}

// maxAge 传 0 表示不限时效；默认 10 分钟内才算数
function getLastBoard(maxAgeMs) {
  try {
    const rec = wx.getStorageSync(BOARD_KEY);
    if (!rec || !rec.url || BOARD_TABS.indexOf(rec.url) < 0) return '';
    const fresh = (maxAgeMs === 0) || (Date.now() - (rec.ts || 0) <= (maxAgeMs || BOARD_FRESH_MS));
    return fresh ? rec.url : '';
  } catch (e) {
    return '';
  }
}

// 返回上一页；若页面栈已空（冷启动/重开后直达），优先回落到用户最后停留的板块 tab，
// 没有记录再按身份落地（长者首页 / 其他人「我的」）
function safeBack(delta) {
  // 2026-11-27 终审修复：栈底时若「最后板块」就是当前页，switchTab 到自己会无反应
  let current = '';
  try {
    const stack = getCurrentPages();
    if (stack && stack.length) current = '/' + stack[stack.length - 1].route;
  } catch (e) {}
  wx.navigateBack({
    delta: delta || 1,
    fail: () => {
      const last = getLastBoard();
      const target = (last && last !== current) ? last : homeTabForRole();
      wx.switchTab({
        url: target,
        fail: () => { if (target !== homeTabForRole()) wx.switchTab({ url: homeTabForRole() }); }
      });
    }
  });
}

module.exports = {
  ROLE, ROLE_META,
  resolve, setActive, isAlive, isStaffAdmin, displayName, menuGroups,
  homeTabForRole, safeBack, noteBoardVisit, getLastBoard,
};
