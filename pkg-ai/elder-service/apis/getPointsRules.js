// 原子接口：查询积分规则（怎么赚积分、怎么用积分）
// /api/points/rules 与 /api/points/reward-config 均为公开接口，无需登录。
// 规则是唯一事实源，禁止编造分值；10 积分 = 1 元的口径来自 reward-config.point_per_yuan。
//
// 2026-12-25 AI 评测修复：
//   原接口只有「赚积分」规则，用户问「积分能换什么/怎么用/能抵多少」时返回的全是赚分规则，
//   回答与页面都跑偏。现合并 reward-config 的兑换口径（泡脚 50 分 / 艾灸 50 分 / 会员月卡 450 分）
//   与 10 积分=1 元 的抵扣口径，按 topic 区分「赚取 / 使用」，并在文本里给出可直接复述的算法。
const { apiGet, err } = require('./_request.js');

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

async function getPointsRules({ topic } = {}) {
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
    if (Number(redeem.footbath) > 0) usage.push({ name: '泡脚（足浴）', points: Number(redeem.footbath), unit: '积分', description: Number(redeem.footbath) + ' 积分兑换一次泡脚' });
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

    const t = String(topic || '');
    const wantUse = usageTopic(t);
    const wantEarn = earnTopic(t);
    // topic 未指定：赚取+使用都给；只问使用：只给使用；只问赚取：只给赚取
    const rulesOut = (wantUse && !wantEarn) ? [] : earn;
    const usageOut = wantEarn && !wantUse ? [] : usage;

    const earnLine = earn.slice(0, 8).map(function (x) { return `${x.name}+${x.points}${x.unit && x.unit !== '分' ? x.unit : '分'}`; }).join('、');
    const useLine = usage.map(function (x) { return `${x.name}${x.points}分`; }).join('、');
    let tip = '';
    if (usageOut.length) {
      tip += ` 积分使用口径：${perYuan} 积分 = 1 元，可直接抵扣服务费；可兑换：${useLine}。用户问「我有 X 积分能抵多少钱」时，按 X ÷ ${perYuan} 计算（如 35 积分 = 3.5 元），不得编造其他比例。`;
    }
    if (rulesOut.length) {
      tip += ` 积分赚取口径：${earnLine} 等。`;
    }

    return {
      isError: false,
      content: [{
        type: 'text',
        text: `已查到积分规则。${tip} 请先用简短的话直接回答用户问到的点（怎么赚 / 能换什么 / 能抵多少），再引导点击下方小程序卡片进入积分页查看明细。禁止编造规则以外的分值、兑换物或抵扣比例。`
      }],
      structuredContent: {
        rules: rulesOut,
        usage: usageOut,
        pointsPerYuan: perYuan,
        total: rulesOut.length + usageOut.length
      },
      handoff: () => ({
        // 问「怎么用/能换什么」时落地页切到「积分使用」视图；问赚取或笼统问进默认视图
        query: (wantUse && !wantEarn) ? 'view=use' : '',
        payload: { rules: rulesOut, usage: usageOut, pointsPerYuan: perYuan }
      })
    };
  } catch (e) {
    return err('查询积分规则失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试或点击小程序卡片进入积分页。禁止反复调用本接口。');
  }
}

module.exports = getPointsRules;
