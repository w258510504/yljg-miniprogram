// 原子接口：查看门店详情（养老服务站点/服务门店详情与位置）
// 场景：用户查看周边养老站点后，查看服务门店详情与位置（地址、电话、营业时间、可提供服务、导航）。
// 数据源：GET /api/store/detail/:id（公开只读）
const { apiGet, err } = require('./_request.js');

async function getStoreDetail({ storeId } = {}) {
  const id = Number(storeId);
  if (!storeId || !isFinite(id) || id <= 0) {
    return err('缺少门店编号 storeId。请先调用 findNearbyStores 查门店并拿到 stores[].storeId，禁止编造。');
  }
  try {
    const s = (await apiGet('/api/store/detail/' + encodeURIComponent(String(id)), { noToken: true })) || {};
    if (!s || (!s.name && !s.store_name)) {
      return Object.assign(err(`没有查到编号为 ${id} 的门店。请先调用 findNearbyStores 重新查询附近/按地名门店，拿到真实 storeId 后再看详情。`), {
        handoff: () => ({ query: '', payload: {} })
      });
    }
    const detail = {
      storeId: id,
      name: String(s.name || s.store_name || ''),
      address: String(s.address || ''),
      phone: (s.phone_public === 0 || s.phonePublic === 0) ? '' : String(s.phone || s.contact_phone || ''),
      businessHours: String(s.business_hours || s.businessHours || ''),
      province: String(s.province || ''),
      city: String(s.city || ''),
      district: String(s.district || '')
    };
    if (s.latitude != null && isFinite(Number(s.latitude))) detail.latitude = Number(s.latitude);
    if (s.longitude != null && isFinite(Number(s.longitude))) detail.longitude = Number(s.longitude);
    if (Array.isArray(s.services)) detail.services = s.services.map(function (x) { return typeof x === 'string' ? x : String((x && (x.name || x.service_name || x.title)) || ''); }).filter(Boolean).slice(0, 20);
    const svcLine = detail.services && detail.services.length ? `，可提供：${detail.services.slice(0, 6).join('、')}` : '';
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `门店详情：${detail.name}，地址：${detail.address}${detail.phone ? '，电话：' + detail.phone : ''}${detail.businessHours ? '，营业时间：' + detail.businessHours : ''}${svcLine}。请直接用 1～2 句话把用户问到的地址/电话/营业时间/服务说清楚，并引导点击下方卡片进入门店详情页查看地图、导航路线与完整服务列表。`
      }],
      structuredContent: detail,
      handoff: () => ({ query: 'storeId=' + id, payload: detail })
    };
  } catch (e) {
    return Object.assign(err('查询门店详情失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入门店列表查看。'), {
      handoff: () => ({ query: 'storeId=' + id, payload: {} })
    });
  }
}

module.exports = getStoreDetail;
