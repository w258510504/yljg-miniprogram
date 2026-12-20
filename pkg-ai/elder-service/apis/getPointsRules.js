// 原子接口：查询积分规则（怎么赚积分、怎么用积分）
// /api/points/rules 为公开接口，无需登录。规则是唯一事实源，禁止编造分值。
const { apiGet, err } = require('./_request.js');

function unitOf(r) {
  if (r.unit) return r.unit;
  if (r.rule_type === 'order') return '分/元';
  return '分';
}

async function getPointsRules({ topic } = {}) {
  try {
    const data = await apiGet('/api/points/rules', { noToken: true });
    const list = Array.isArray(data) ? data : ((data && (data.list || data.rules)) || []);
    const enabled = list.filter(function (r) { return r.status == null || r.status === 1; });

    if (!enabled.length) {
      return err('暂时没有可展示的积分规则。请引导用户点击小程序卡片进入积分页面查看。禁止编造积分规则。');
    }

    // 按 topic 粗筛：赚取 / 使用
    let picked = enabled;
    const t = (topic || '').toString();
    if (/用|兑换|消费|花|抵|使用/.test(t)) {
      const use = enabled.filter(function (r) { return /兑换|消费|使用|抵扣|核销|order|redeem/i.test((r.rule_name || '') + (r.rule_code || '') + (r.rule_type || '')); });
      if (use.length) picked = use;
    } else if (/赚|得|获取|挣|获得|赚分/.test(t)) {
      const earn = enabled.filter(function (r) { return !/兑换|消费|使用|抵扣|核销|redeem/i.test((r.rule_name || '') + (r.rule_code || '')); });
      if (earn.length) picked = earn;
    }

    const rules = picked.slice(0, 20).map(function (r) {
      return {
        name: r.rule_name || r.rule_code || '',
        points: r.points != null ? r.points : 0,
        unit: unitOf(r),
        description: r.description || ''
      };
    });

    return {
      isError: false,
      content: [{
        type: 'text',
        text: `已查到积分规则。请基于下面的规则用简短的话回答用户，并引导其点击小程序卡片进入积分页查看最新规则。禁止自行编造规则以外的分值或活动。`
      }],
      structuredContent: { rules: rules, total: rules.length },
      handoff: () => ({ query: '', payload: { rules: rules } })
    };
  } catch (e) {
    return err('查询积分规则失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试或点击小程序卡片进入积分页。禁止反复调用本接口。');
  }
}

module.exports = getPointsRules;
