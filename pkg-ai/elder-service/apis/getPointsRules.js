// 原子接口：查询积分规则（怎么赚积分、怎么用积分）
// /api/points/rules 与 /api/points/reward-config 均为公开接口，无需登录。
// 规则是唯一事实源，禁止编造分值；10 积分 = 1 元的口径来自 reward-config.point_per_yuan。
//
// 2026-12-26 AI 评测修复（第二轮）：
//   1) 新增 serviceName / serviceId：用户问「积分够不够换 XX / 能不能抵 XX」时，
//      接口定位该服务并算出「服务价、积分价、余额够不够、还差多少」，handoff 落到该服务详情页；
//   2) 「怎么赚积分」文本要求把 earn 规则逐条列全（名称+分值），不许只举例或编造；
//   3) 保留「赚取/使用」分流与 view=use 视图。
const { apiGet, err } = require('./_request.js');
const { lookupService } = require('./_serviceLookup.js');

function unitOf(r) {
  if (r.unit) return r.unit;
  if (r.rule_type === 'order') return '分/元';
  return '分';
}

function usageTopic(t) {
  return /用|换|兑换|抵|花|消费|redeem|use|usage/i.test(String(t || ''));
}
function earnTopic(t) {
  return /赚|得|获取|挣|获得|赚分|怎么加/i.test(String(t || ''));
}

async function getPointsRules({ topic, serviceName, serviceId } = {}) {
  try {
    const [rulesRes, cfgRes] = await Promise.all([
      apiGet('/api/points/rules', { noToken: true }).catch(() => null),
      apiGet('/api/points/reward-config', { noToken: true }).catch(() => null)
    ]);

    const list = Array.isArray(rulesRes) ? rulesRes : ((rulesRes && (rulesRes.list || rulesRes.rules)) || []);
    const enabled = list.filter(function (r) { return r.status == null || r.status === 1; });
    const perYuan = Number(cfgRes && cfgRes.point_per_yuan) || 10;
    const redeem = (cfgRes && cfgRes.redeem) || {};

    // 使用 / 兑换 口径（来自 reward-config，唯一事实源）
    const usage = [];
    usage.push({
      name: '积分抵现金',
      points: perYuan,
      unit: '积分=1元',
      description: perYuan + ' 积分抵 1 元，预约服务时可抵扣服务费（不够的部分到店/上门现场补差）'
    });
    if (Number(redeem.footbath) > 0) usage.push({ name: '泡脚', points: Number(redeem.footbath), unit: '积分', description: Number(redeem.footbath) + ' 积分兑换一次泡脚' });
    if (Number(redeem.moxa) > 0) usage.push({ name: '艾灸', points: Number(redeem.moxa), unit: '积分', description: Number(redeem.moxa) + ' 积分兑换一次艾灸' });
    if (Number(redeem.member_month) > 0) usage.push({ name: '会员月卡', points: Number(redeem.member_month), unit: '积分', description: Number(redeem.member_month) + ' 积分兑换一个月会员卡' });

    // 赚取规则
    const earn = enabled
      .filter(function (r) { return !/兑换|消费|使用|抵扣|核销|redeem/i.test((r.rule_name || '') + (r.rule_code || '')); })
      .slice(0, 20)
      .map(function (r) {
        return {
          name: String(r.rule_name || r.rule_code || ''),
          points: Number(r.points) || 0,
          unit: String(unitOf(r) || ''),
          description: String(r.description || '')
        };
      });
    // 「消费获积分」属于赚取规则（order 类型），被上面的过滤误排除了，补回来
    enabled.forEach(function (r) {
      if (String(r.rule_code) === 'EARN01' && !earn.some(function (x) { return x.name === (r.rule_name || ''); })) {
        earn.unshift({ name: String(r.rule_name || ''), points: Number(r.points) || 0, unit: String(unitOf(r) || ''), description: String(r.description || '') });
      }
    });

    // 用户问的是某项服务的积分抵扣：直接定位该服务并算出够不够
    let svcUsage = null;
    let targetSvc = null;
    if (serviceName || serviceId) {
      targetSvc = await lookupService({ serviceId, serviceName });
      if (targetSvc && targetSvc.price != null) {
        const needPoints = targetSvc.pricePoints != null ? targetSvc.pricePoints : Math.round(targetSvc.price * perYuan);
        svcUsage = {
          name: targetSvc.name,
          serviceId: targetSvc.serviceId,
          price: targetSvc.price,
          unit: targetSvc.unit || '',
          pricePoints: needPoints,
          description: `${targetSvc.name} 价格 ${targetSvc.price} 元${targetSvc.unit ? '/' + targetSvc.unit : ''}，可用 ${needPoints} 积分抵扣（10 积分=1 元）`
        };
        usage.push(svcUsage);
      }
    }

    const t = String(topic || '');
    const wantUse = usageTopic(t) || !!targetSvc;
    const wantEarn = earnTopic(t);
    // topic 未指定：赚取+使用都给；只问使用：只给使用；只问赚取：不给使用
    const rulesOut = (wantUse && !wantEarn && !targetSvc) ? [] : earn;
    const usageOut = (wantEarn && !wantUse) ? [] : usage;

    const earnLine = earn.slice(0, 15).map(function (x) { return `${x.name}+${x.points}${x.unit && x.unit !== '分' ? x.unit : '分'}`; }).join('、');
    const useLine = usage.map(function (x) { return `${x.name}${x.points}分`; }).join('、');
    let tip = '';
    if (usageOut.length) {
      tip += ` 积分使用口径：${perYuan} 积分 = 1 元，可直接抵扣服务费；可兑换：${useLine}。用户问「我有 X 积分能抵多少钱」时，按 X ÷ ${perYuan} 计算（如 35 积分 = 3.5 元），不得编造其他比例。`;
    }
    if (svcUsage) {
      tip += ` 用户问的是「${svcUsage.name}」能不能用积分抵扣：价格 ${svcUsage.price} 元，需 ${svcUsage.pricePoints} 积分；请如实回答可用旧余额抵扣、够不够要用 getPointsBalance(serviceName='${svcUsage.name}') 拿到的余额来算，不能编造余额。`;
    }
    if (rulesOut.length) {
      tip += ` 积分赚取口径（必须逐条告诉用户，至少列出前 6 条的名称和分值，不能只举一两个例子）：${earnLine}。`;
    }

    const structured = {
      rules: rulesOut,
      usage: usageOut,
      pointsPerYuan: perYuan,
      total: rulesOut.length + usageOut.length
    };
    if (svcUsage) structured.service = svcUsage;

    // 问的是具体服务的抵扣 → 通过 handoff.path 动态落到该服务详情页（页面有价格/积分价/10积分=1元抵扣说明），
    // 仅改 query 无效：mcp.json 静态 pagePath 仍是 earn-points，不认 id 参数（2026-12-28 评测关联性差根因）。
    // 否则落积分页（只问使用带 view=use）。
    const handoffQuery = targetSvc
      ? ('id=' + encodeURIComponent(String(targetSvc.serviceId)))
      : ((wantUse && !wantEarn) ? 'view=use' : '');

    return {
      isError: false,
      content: [{
        type: 'text',
        text: `已查到积分规则。${tip} 请先用简短的话直接回答用户问到的点（怎么赚 / 能换什么 / 能抵多少 / 够不够抵某项服务），再引导点击下方小程序卡片。禁止编造规则以外的分值、兑换物或抵扣比例；禁止说「接口不支持」。`
      }],
      structuredContent: structured,
      handoff: () => targetSvc
        ? { path: '/pages/service-detail/service-detail', query: handoffQuery, payload: structured }
        : { query: handoffQuery, payload: structured }
    };
  } catch (e) {
    return err('查询积分规则失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试或点击小程序卡片进入积分页。禁止反复调用本接口。');
  }
}

module.exports = getPointsRules;
