// 原子接口：查看适老服务套餐（套餐选购）
// 场景：用户查看适老服务套餐并选定服务套餐，再填写信息提交购买。
// 数据源：套餐为平台价格公示的 5 档模板（与小程序套餐页同源：365/599/1399/1999/4680），
// 价格/名称以结构化返回为准；支持按关键词或“便宜/划算”给出推荐。
const { err } = require('./_request.js');

const PACKAGES = [
  { packageId: 'p365', name: '365 会员卡', price: 365, priceUnit: '元/年', tier: '入门会员', tagline: '每天只要 1 块钱', summary: '一键呼叫器、服务档案、免费适老化评估、每季度探访、每月社区活动，助餐助洁个人清洁享会员价。' },
  { packageId: 'p599', name: '599 全能照护卡', price: 599, priceUnit: '元/月', tier: '日常照护', tagline: '日常照护更省心', summary: '适合半自理老人：助餐、助洁、上门探访、健康监测、一键呼叫与日常照护服务。' },
  { packageId: 'p1399', name: '1399 上门两餐套餐', price: 1399, priceUnit: '元/月', tier: '助餐照护', tagline: '两餐上门不用做饭', summary: '每天两餐配送/上门，适合行动不便、做饭困难的老人。' },
  { packageId: 'p1999', name: '1999 日托套餐', price: 1999, priceUnit: '元/月', tier: '日间照料', tagline: '白天有人照护', summary: '日间托养看护、康复训练、午餐、午休、接送，适合白天家中无人照看的老人。' },
  { packageId: 'p4680', name: '4680 全失能照护包', price: 4680, priceUnit: '元/月', tier: '全失能照护', tagline: '全失能专业照护', summary: '失能老人全天候专业照护：上门护理、翻身拍背、个人清洁、监测与照护指导。' }
];

async function listServicePackages({ keyword } = {}) {
  const kw = String(keyword || '').trim();
  let list = PACKAGES.slice();
  if (kw) {
    const hit = list.filter(function (p) {
      return (p.name + p.tier + p.tagline + p.summary).indexOf(kw) >= 0;
    });
    if (hit.length) list = hit;
  }
  const brief = list.slice(0, 5).map(function (p) { return `${p.name} ${p.price}${p.priceUnit}`; }).join('、');
  // 命中具体套餐（关键词命中且唯一）时落到套餐详情页，直接展示服务内容/菜单与门店服务时间
  const single = kw && list.length === 1 ? list[0] : null;
  return {
    isError: false,
    content: [{
      type: 'text',
      text: `养老服务套餐共 ${list.length} 档：${brief}。请直接报出套餐名称、价格与适合人群，帮助用户选定；选定后可调用 createPackageOrder 提交套餐购买订单（需要联系人、手机号、期望上门日期时间）。点击下方卡片进入套餐页查看详细服务明细。${kw && !list.some(function (p) { return (p.name + p.tier + p.tagline).indexOf(kw) >= 0; }) ? ' 没有完全同名套餐，请如实说明，并从以上套餐里推荐相近的一档。' : ''}`
    }],
    structuredContent: { packages: list, total: list.length, keyword: kw },
    handoff: () => single
      ? { path: '/pages/package-detail/package-detail', query: 'id=' + encodeURIComponent(single.packageId), payload: { packages: list, focus: single.packageId } }
      : { query: kw ? ('keyword=' + encodeURIComponent(kw)) : '', payload: { packages: list } }
  };
}

module.exports = listServicePackages;
