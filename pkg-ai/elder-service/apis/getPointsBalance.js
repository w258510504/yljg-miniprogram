// 原子接口：查询我的积分余额（私有数据，需登录）
// 未登录时由 apiGetPrivate 走官方隐私授权卡片 + 手机号确认卡片完成登录后重试。
//
// 2026-12-26 AI 评测修复（第二轮）：
//   1) 新增 serviceName / serviceId：用户问「积分够不够抵 XX / 够不够换 XX / 够不够约 XX」时，
//      接口自动定位该服务并计算「余额能抵多少元、该服务多少钱、需多少积分、够不够、还差多少」；
//   2) 带服务时 handoff 直接落到该服务的详情页（id=服务ID），页面展示服务价格与积分抵扣，
//      不再是只给积分总览页（上轮 7 个用例因此扣分）；
//   3) 没带服务时保持原行为：返回余额与可抵金额，落积分页。
const { apiGetPrivate, apiGet, err } = require('./_request.js');
const { lookupService, calcPointsForService } = require('./_serviceLookup.js');

function fmtSvc(c) {
  if (!c) return '';
  const unitTxt = c.unit ? '/' + c.unit : '';
  let s = `「${c.name}」价格 ${c.price} 元${unitTxt}，积分价 ${c.pricePoints} 分（需 ${c.needPoints} 积分）`;
  if (c.enough) {
    s += `。你当前 ${c.pointsBalance} 分已经够抵扣（可抵 ${c.worthYuan} 元，抵扣后现场补差 ${c.gapYuan} 元）`;
  } else {
    s += `。你当前积分余额 ${c.pointsBalance} 分，按 10 积分=1 元约可抵 ${c.worthYuan} 元，不够抵扣这项服务（还差 ${Math.max(0, Math.round((c.needPoints - c.pointsBalance) * 100) / 100)} 积分），抵扣后仍需现场补差约 ${c.gapYuan} 元`;
  }
  return s;
}

async function getPointsBalance({ serviceName, serviceId } = {}) {
  try {
    const data = await apiGetPrivate('/api/points/balance');

    // 兼容 {points:...} / {balance:...} / 数字 三种返回
    let points = null;
    if (typeof data === 'number') points = data;
    else if (data && typeof data === 'object') {
      points = data.points != null ? data.points : (data.balance != null ? data.balance : null);
    }
    if (points == null) {
      return err('暂时读不到积分余额。请引导用户点击小程序卡片进入积分页查看。禁止编造积分数。');
    }
    points = Number(points) || 0;

    let perYuan = 10;
    let worthYuan = Math.round((points / perYuan) * 100) / 100;
    try {
      const cfg = await apiGet('/api/points/reward-config', { noToken: true });
      if (cfg && Number(cfg.point_per_yuan) > 0) {
        perYuan = Number(cfg.point_per_yuan);
        worthYuan = Math.round((points / perYuan) * 100) / 100;
      }
    } catch (e) { /* 取不到口径时按默认 10 积分=1 元 */ }

    // 用户问的是「够不够抵/换某项服务」：定位服务并算清楚
    let svc = null;
    if (serviceName || serviceId) {
      const target = await lookupService({ serviceId, serviceName });
      if (target) svc = calcPointsForService(points, perYuan, target);
    }

    const structured = { points: points, pointsPerYuan: perYuan, worthYuan: worthYuan };
    if (svc) structured.service = svc;

    let text;
    if (svc) {
      text = `当前积分余额 ${points} 分，按 ${perYuan} 积分=1 元约可抵 ${worthYuan} 元。${fmtSvc(svc)}。请先用一句话直接回答用户「够不够」：够就说明可抵多少、还需现场补多少；不够就说明可抵多少、还差多少元。再引导点击下方小程序卡片查看该服务详情与积分抵扣说明。禁止编造未返回的价格或比例。`;
    } else {
      text = `当前积分余额为 ${points} 分，按 ${perYuan} 积分=1 元约可抵 ${worthYuan} 元。请如实告知用户余额（以及可抵金额），并引导其点击小程序卡片进入积分页查看明细和可用范围。若用户同时在问某项服务够不够抵，请把该服务的名称填入 serviceName 重新调用本接口，就能直接算出够不够。禁止编造积分数值或兑换比例。`;
    }

    return {
      isError: false,
      content: [{ type: 'text', text: text }],
      structuredContent: structured,
      // 带服务 → 通过 handoff.path 动态落到该服务详情页，并把「我的积分余额 / 本服务所需积分」带在 query 上，
      // 服务详情页据此渲染「我的积分余额 X 分 · 够/还差 Y 分」测算条，解决「页面只有价格规则、看不到余额」的关联性差。
      // 仅改 query 无效：mcp.json 静态 pagePath 仍是 earn-points，不认 id 参数（2026-12-28 评测关联性差根因）。
      // 不带服务 → 保持默认 earn-points 积分页。
      handoff: () => svc
        ? { path: '/pages/service-detail/service-detail', query: 'id=' + encodeURIComponent(String(svc.serviceId)) + '&balance=' + encodeURIComponent(String(points)) + '&need=' + encodeURIComponent(String(svc.needPoints)), payload: structured }
        : { query: '', payload: structured }
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) {
      return err('查询积分需要先登录。请引导用户点击小程序卡片进入小程序，登录后即可查看积分余额。禁止反复调用本接口。');
    }
    return err('查询积分失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试或点击小程序卡片进入积分页。禁止反复调用本接口。');
  }
}

module.exports = getPointsBalance;
