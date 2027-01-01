/**
 * 养老服务套餐数据（SaaS 平台默认模板）
 * 来源：鹿邑县银龄港湾养老运营管理有限公司《养老服务价格公示（对外报价单）》
 *
 * 设计说明（2026-11-06 SaaS 改造）：
 * 1. 这里只保留「平台默认套餐模板」，不含任何门店名称、地址、电话、微信号、二维码；
 * 2. 门店名称 / 地址 / 营业时间 / 套餐价格 / 服务明细，一律由
 *    GET /api/saas/public/config?storeId=xxx 下发，经 applyStoreConfig() 覆盖；
 * 3. 接口不可用（旧后端 / 断网）时自动回落到平台默认模板，页面仍可正常浏览；
 * 4. 公共频道不展示门店联系方式，统一引导到平台在线下单页；
 * 5. 本页不做在线支付，订单由 /api/saas/orders 统一落库，供平台后续分账结算。
 * 6. 这 5 个套餐均为「门店专属」：每个套餐带 scopeStoreId（东关日间照料中心=2），
 *    getPackages()/getPackageById()/matchByServiceName() 经 visibleByScope() 按当前门店过滤，
 *    只在该门店展示，不向其他门店同步（其他门店如需套餐，由各自后端 config 下发）。
 */

// 5 个主套餐，按「照护强度」从轻到重分层；每个套餐可带 1 个升级档
const PACKAGES = [
  {
    id: 'p365',
    tier: '入门会员',
    tierShort: '入门',
    level: 1,
    // 门店专属：仅东关日间照料中心（store_id=2）展示，不向其他门店同步
    scopeStoreId: 2,
    icon: '🌱',
    theme: 'green',
    name: '365 会员卡',
    tagline: '每天只要 1 块钱',
    badge: '低门槛',
    price: 365,
    priceUnit: '元/年',
    originalPrice: '',
    priceTag: '平均每天 1 元',
    subsidyText: '',
    audience: '身体硬朗、刚退休、平时能自理的叔叔阿姨',
    summary: '先建个档案、留个联系，有事一按就有人来。',
    items: [
      '一键呼叫器，有事一按就有人来',
      '服务档案 + 生活事项提醒',
      '免费适老化评估 1 次',
      '每季度上门/电话探访',
      '生日祝福 + 小礼品',
      '每月 1 次社区活动',
      '助餐、助洁、个人清洁享会员价',
      '时间银行积分，越攒越值钱'
    ],
    upgrade: null,
    tip: '',
    keywords: ['呼叫器', '服务档案', '生活事项提醒', '适老化评估', '探访', '生日', '社区活动', '积分']
  },
  {
    id: 'p599',
    tier: '日常照护',
    tierShort: '日常',
    level: 2,
    // 门店专属：仅东关日间照料中心（store_id=2）展示，不向其他门店同步
    scopeStoreId: 2,
    icon: '🏠',
    theme: 'orange',
    name: '599 全能照护卡',
    tagline: '六助全包 · 40+ 项服务全管',
    badge: '人气款',
    price: 599,
    priceUnit: '元/月',
    originalPrice: '',
    priceTag: '平均每天不到 20 元',
    subsidyText: '',
    audience: '独居、子女不在身边、日常需要搭把手的老人',
    summary: '主动服务 27 项 + 被动响应 15 项，日常有人管、急时有人应。',
    items: [
      '助餐：每月 4 次改善伙食 / 送餐',
      '助洁：每月 2 次上门保洁',
      '洗衣：每月 2 次洗衣换床品',
      '个人清洁：每月 1 次上门个人清洁',
      '陪同：每月 1 次外出陪同办事',
      '助行：每月 1 次出行陪同',
      '助急：24 小时一键呼叫',
      '每周 1 次电话 + 每月上门探访',
      '生日会 + 礼品',
      '小家电维修每年 2 次（免上门费）'
    ],
    // 服务矩阵：把"六助全包"讲清楚——主动送到的 + 随叫随到的，共 42 项
    serviceGroups: [
      {
        type: 'active',
        label: '主动服务',
        desc: '按月主动排期、上门送达的服务',
        items: [
          '助餐：每月 4 次营养改善餐 / 送餐上门',
          '助洁：每月 2 次居室保洁',
          '个人清洁：每月 1 次上门个人清洁',
          '洗衣：每月 2 次衣物 / 床品清洗',
          '居室整理：每月 2 次收纳整理',
          '陪同就医：每月 1 次陪诊、取药',
          '外出陪同：每月 1 次办事 / 散步',
          '助行陪护：出行陪同、代购代取',
          '电话问候：每周 1 次主动问安',
          '上门探访：每月 1 次入户探访',
          '生日关怀：生日会 + 暖心礼品',
          '节气问候：端午 / 中秋等节日关怀',
          '用药提醒：按时服药提醒',
          '复诊提醒：预约与到点提醒',
          '体检协助：预约与陪同',
          '适老化评估：免费居家安全评估',
          '服务档案：建立并动态更新',
          '小家电维修：每年 2 次免上门费',
          '代缴费：水电燃气 / 话费代缴',
          '理发修甲：每月 1 次上门理发 / 指甲护理',
          '康复陪伴：每月 1 次简单康复指导',
          '社区活动：每月 1 次活动邀约',
          '营养咨询：季度饮食建议',
          '心理慰藉：定期陪伴聊天',
          '血压 / 血糖监测：每月 2 次',
          '防诈科普：定期安全提醒',
          '便民代办：证件 / 材料代送'
        ]
      },
      {
        type: 'passive',
        label: '被动响应',
        desc: '您一呼叫，我们 24 小时即时响应',
        items: [
          '一键呼叫：24 小时随身呼叫器',
          '紧急响应：呼叫后快速响应',
          '紧急救援：联动家属 / 120',
          '跌倒预警：异常自动告警',
          '走失防护：定位异常提醒',
          '夜间值守：夜间异常响应',
          '突发疾病协助：第一时间到场协助',
          '燃气泄漏应急：快速处置',
          '水管爆裂应急：快速处置',
          '停电 / 断水协助',
          '临时代购：应急物品代买',
          '临时陪护：突发需人陪伴',
          '紧急联络家属：一键转接',
          '异常未活动提醒：久无动静告警',
          '临时送药上门'
        ]
      }
    ],
    upgrade: {
      name: '699 升级版',
      price: 699,
      priceUnit: '元/月',
      desc: '助洁 3 次、改善伙食 6 次、个人清洁 2 次、维修 3 次，另送每年 1 次深度保洁。'
    },
    tip: '',
    keywords: ['助餐', '助洁', '洗衣', '个人清洁', '陪同', '外出', '助行', '一键呼叫', '探访', '维修']
  },
  {
    id: 'p1399',
    tier: '上门照护',
    tierShort: '上门',
    level: 3,
    // 门店专属：仅东关日间照料中心（store_id=2）展示，不向其他门店同步
    scopeStoreId: 2,
    icon: '🍲',
    theme: 'blue',
    name: '1399 上门两餐套餐',
    tagline: '吃饭不用愁',
    badge: '',
    price: 1399,
    priceUnit: '元/月',
    originalPrice: '原价 1499 元/月',
    priceTag: '一天两顿热乎饭送上门',
    subsidyTag: '国补最高 50% 抵扣',
    subsidyText: '最高可抵扣 800 元',
    audience: '行动不便、做饭困难，需要人送饭照看的半失能老人',
    summary: '每天两餐送上门，顺带保洁、探访、生活提醒。',
    items: [
      '每日两餐送上门（热乎饭）',
      '每月 2 次上门助洁',
      '每月 1 次上门探访',
      '生日关怀',
      '一键呼叫 + 生活事项提醒'
    ],
    upgrade: {
      name: '1499 加厚版',
      price: 1499,
      priceUnit: '元/月',
      desc: '另加每月 2 次改善伙食、1 次洗衣、1 次陪诊。'
    },
    tip: '',
    keywords: ['助餐', '送餐', '两餐', '助洁', '探访', '生日', '一键呼叫', '生活事项提醒', '洗衣', '陪同']
  },
  {
    id: 'p1999',
    tier: '日间托养',
    tierShort: '日托',
    level: 4,
    // 门店专属：仅东关日间照料中心（store_id=2）展示，不向其他门店同步
    scopeStoreId: 2,
    icon: '☀️',
    theme: 'blue',
    name: '1999 日托套餐',
    tagline: '白天有人看护',
    badge: '',
    price: 1999,
    priceUnit: '元/月',
    originalPrice: '原价 1800 元/月（仅三餐）',
    priceTag: '白天托管，晚上接回家',
    subsidyTag: '国补最高 50% 抵扣',
    subsidyText: '最高可抵扣 800 元',
    audience: '中度失能，白天家里没人照看，晚上接回家的老人',
    summary: '三餐 + 白天托管 + 活动午休，家里白天不用留人。',
    items: [
      '每日三餐（含改善伙食）',
      '白天托管：活动 + 午休 + 日常照看',
      '每月 2 次助洁',
      '每月 1 次个人清洁',
      '生日会 + 每月探访',
      '一键呼叫'
    ],
    upgrade: null,
    tip: '',
    keywords: ['三餐', '助餐', '日托', '托管', '助洁', '个人清洁', '探访', '一键呼叫']
  },
  {
    id: 'p4680',
    tier: '全失能照护',
    tierShort: '特护',
    level: 5,
    // 门店专属：仅东关日间照料中心（store_id=2）展示，不向其他门店同步
    scopeStoreId: 2,
    icon: '🛡️',
    theme: 'red',
    name: '4680 全失能照护包',
    tagline: '卧床老人，不用再请护工',
    badge: '最划算',
    price: 4680,
    priceUnit: '元/月',
    originalPrice: '',
    priceTag: '比请护工每月省 1600–2100 元',
    subsidyTag: '国补最高 50% 抵扣',
    subsidyText: '最高可抵扣 800 元',
    audience: '完全卧床、无法自理、需要长期照护的老人',
    summary: '护理床 + 专业服务 + 全天照看，家属手机随时看状态。',
    items: [
      '全自动护理床（免费安装）',
      '定时翻身，帮助保持舒适体位',
      '定时清洁护理，干净省心',
      '护理耗材全包',
      '每日软食 / 特制餐送上门',
      '喂食协助',
      '一键呼叫 / 智能设备看护',
      '家属手机随时看状态'
    ],
    upgrade: null,
    tip: '床具定时翻身、自动清洁，减少人工照护投入——这就是我们能比护工便宜的原因。',
    keywords: ['护理床', '翻身', '体位', '耗材', '软食', '特制餐', '喂食', '一键呼叫', '智能设备', '照看']
  }
];

// 频道页顶部分层筛选
const TIERS = [
  { key: 'all', label: '全部' },
  { key: '入门', label: '入门' },
  { key: '日常', label: '日常' },
  { key: '上门', label: '上门' },
  { key: '日托', label: '日托' },
  { key: '特护', label: '特护' }
];

// 算笔明白账
const COMPARE = {
  title: '算笔明白账',
  subtitle: '照顾一位全失能老人',
  columns: ['项目', '请护工', '全失能照护包'],
  rows: [
    { label: '每月花费', left: '5500 – 6000 元', right: '4680 元' },
    { label: '专项补助后', left: '—', right: '3880 元' },
    { label: '每月省下', left: '—', right: '1600 – 2100 元' },
    { label: '照护方式', left: '1 对 1 人工', right: '自动护理床 + 专业服务 + 全天照看' }
  ]
};

// 平台默认公示文案：不含任何门店专属信息，门店数据由接口覆盖
const NOTES = {
  lead: '为什么找我们？因为我们把价格做到了实处——请一位护工 5500～6000 元/月，我们的全失能照护包只要 4680 元，符合条件办理专项补助后只要 3880 元。省钱，还不减服务。',
  subsidyTitle: '关于专项服务补助',
  subsidy: '符合条件的老人，服务费可按 50% 抵扣，每月最高抵 800 元。具体能不能用、能抵多少，以当地政策为准，我们帮您办手续、跑流程，不让您多跑一趟。',
  brand: '银龄守望者 · 社区养老服务',
  slogan: '专业照护 · 实在价格 · 就在您身边',
  addr: '',
  hours: '',
  storeName: '',
  storeId: 0,
  disclaimer: '以上为服务价格公示，具体服务内容与最终价格以入户评估、签订服务协议为准；价格如有调整，以最新公示为准。平台不收取任何未公示费用。',
  noOnlinePay: '套餐统一在平台在线预约下单，由您选择的门店接单服务；本页不公开展示门店联系电话。',
  orderTip: '所有套餐都在平台统一下单，服务由您选择的门店承接'
};

// 运行态：接口下发的门店配置覆盖平台默认模板
let ACTIVE_PACKAGES = PACKAGES.map(function (p) { return Object.assign({}, p); });
let STORE_INFO = null;
let ORDER_ENABLED = true;

/**
 * 合并门店配置（接口 /api/saas/public/config 的 data）
 * - packages：门店自定义项，按 id 覆盖；status=false 视为已下架，不展示
 * - notes / store：门店名称、地址、营业时间，绝不返回电话与二维码
 */
function applyStoreConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return;
  const list = Array.isArray(cfg.packages) ? cfg.packages : [];
  ACTIVE_PACKAGES = PACKAGES.map(function (base) {
    const o = list.filter(function (x) { return x && x.id === base.id; })[0];
    if (!o) return Object.assign({}, base);
    const merged = Object.assign({}, base);
    Object.keys(o).forEach(function (k) {
      if (k === 'id' || k === 'custom' || k === 'status') return;
      if (o[k] !== undefined && o[k] !== null && o[k] !== '') merged[k] = o[k];
    });
    if (o.status === false) merged._off = true;
    return merged;
  }).filter(function (p) { return !p._off; });

  STORE_INFO = cfg.store || null;
  ORDER_ENABLED = cfg.orderEnabled !== false;
  const n = cfg.notes || {};
  Object.keys(n).forEach(function (k) { if (n[k] !== undefined && n[k] !== null) NOTES[k] = n[k]; });
  if (STORE_INFO) {
    NOTES.brand = STORE_INFO.name || NOTES.brand;
    NOTES.storeName = STORE_INFO.name || '';
    NOTES.storeId = STORE_INFO.id || 0;
  }
}

/** 恢复平台默认模板（切换门店 / 接口失败时调用） */
function resetStoreConfig() {
  ACTIVE_PACKAGES = PACKAGES.map(function (p) { return Object.assign({}, p); });
  STORE_INFO = null;
  ORDER_ENABLED = true;
  NOTES.brand = '银龄守望者 · 社区养老服务';
  NOTES.addr = '';
  NOTES.hours = '';
  NOTES.storeName = '';
  NOTES.storeId = 0;
}

/**
 * 当前门店 id：与 utils/package-store.js 的 currentStoreId() 同源（长者绑定门店 / 台账子门店选择），
 * 此处直接读本地缓存，避免循环依赖。用于「门店专属套餐」过滤。
 * 2026-12-11 补：位置服务链接带的浏览门店（内存态 visitStoreId）优先，
 * 否则从「在线选购」链接进来的门店专属套餐会被过滤掉看不见。
 */
function localStoreId() {
  try {
    const app = getApp();
    const visitId = app && app.globalData && app.globalData.visitStoreId;
    if (visitId) return Number(visitId) || 0;
    const u = wx.getStorageSync('userInfo') || {};
    if (u.storeId) return Number(u.storeId) || 0;
    if (u.store_id) return Number(u.store_id) || 0;
    const s = wx.getStorageSync('ledgerCurrentSubStore') || {};
    if (s && s.id) return Number(s.id) || 0;
  } catch (e) {}
  return 0;
}

// 门店专属套餐：带 scopeStoreId 的套餐只在该门店展示，不向其他门店同步
function visibleByScope(p) {
  if (!p.scopeStoreId) return true;
  return localStoreId() === p.scopeStoreId;
}

function getPackages() { return ACTIVE_PACKAGES.filter(visibleByScope); }

/**
 * 家属门户黄金位展示用：返回全部平台套餐（忽略门店 scope 过滤），
 * 仅取卡片展示所需字段。家属在门户里看的是「套餐目录」，真正下单时再选门店。
 */
function getShowcasePackages() {
  return PACKAGES.map(function (p) {
    return {
      id: p.id,
      name: p.name,
      tagline: p.tagline || '',
      badge: p.badge || '',
      icon: p.icon || '🎁',
      theme: p.theme || 'orange',
      price: p.price,
      priceUnit: p.priceUnit
    };
  });
}
function getPackageById(id) {
  const p = ACTIVE_PACKAGES.find(function (x) { return x.id === id; });
  return (p && visibleByScope(p)) ? p : null;
}
function getTiers() { return TIERS; }
function getCompare() { return COMPARE; }
function getStoreInfo() { return STORE_INFO; }
function isOrderEnabled() { return ORDER_ENABLED; }
function hasStore() { return !!(STORE_INFO && STORE_INFO.id); }

// 供单项服务详情页做「相关套餐」匹配：按关键词命中，返回前 2 个套餐的精简卡片
function matchByServiceName(name) {
  var text = String(name || '');
  var visible = ACTIVE_PACKAGES.filter(visibleByScope);
  var scored = visible.map(function (p) {
    var hit = (p.keywords || []).filter(function (k) { return text.indexOf(k) >= 0; }).length;
    return { pkg: p, hit: hit };
  }).filter(function (x) { return x.hit > 0; });
  // 服务名没命中关键词时，兜底给前两个可见方案，保证详情页始终有向上引导
  if (!scored.length) {
    scored = visible.slice(0, 2).map(function (p) { return { pkg: p, hit: 0 }; });
  }
  scored.sort(function (a, b) { return b.hit - a.hit || a.pkg.level - b.pkg.level; });
  return scored.slice(0, 2).map(function (x) {
    return { id: x.pkg.id, name: x.pkg.name, price: x.pkg.price, priceUnit: x.pkg.priceUnit, tagline: x.pkg.tagline, icon: x.pkg.icon, badge: x.pkg.badge };
  });
}

module.exports = {
  getPackages: getPackages,
  getShowcasePackages: getShowcasePackages,
  getPackageById: getPackageById,
  getTiers: getTiers,
  getCompare: getCompare,
  matchByServiceName: matchByServiceName,
  applyStoreConfig: applyStoreConfig,
  resetStoreConfig: resetStoreConfig,
  getStoreInfo: getStoreInfo,
  isOrderEnabled: isOrderEnabled,
  hasStore: hasStore,
  NOTES: NOTES
};
