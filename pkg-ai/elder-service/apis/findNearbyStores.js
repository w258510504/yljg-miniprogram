// 原子接口：查找附近的养老门店
// 有经纬度则查真实附近门店；无坐标则引导进小程序门店地图页自行定位，绝不编造"附近"。
// 注意：接口返回的电话已由后端按门店"公开电话"开关过滤，未公开的不会出现。
const { apiGet, err } = require('./_request.js');

function validCoord(v, min, max) {
  const n = Number(v);
  return isFinite(n) && n >= min && n <= max;
}

async function findNearbyStores({ latitude, longitude } = {}) {
  const hasCoord = validCoord(latitude, -90, 90) && validCoord(longitude, -180, 180);

  if (!hasCoord) {
    // 无坐标：不要假装"附近"，引导进小程序门店页，由小程序定位
    return {
      isError: false,
      content: [{
        type: 'text',
        text: '当前没有拿到您的位置，无法确定"附近"。请点击下方小程序卡片进入门店地图，开启定位后即可查看离您最近的门店。禁止编造门店名称、地址或距离。'
      }],
      structuredContent: { stores: [], needLocation: true },
      handoff: () => ({ query: '', payload: { needLocation: true } })
    };
  }

  try {
    const data = await apiGet('/api/store/nearby?lat=' + latitude + '&lng=' + longitude, { noToken: true });
    const list = Array.isArray(data) ? data : ((data && (data.list || data.stores)) || []);

    if (!list.length) {
      return err('该位置附近暂时没有已登记的门店。请引导用户点击小程序卡片进入门店地图查看，或换个位置查询。禁止编造门店信息。');
    }

    const stores = list.slice(0, 10).map(function (s) {
      return {
        storeId: s.id,
        name: s.name || '',
        address: s.address || '',
        distance: s.distance != null ? s.distance : null,
        phone: s.phone || '',
        businessHours: s.business_hours || ''
      };
    });

    return {
      isError: false,
      content: [{
        type: 'text',
        text: `已查到您附近 ${list.length} 家门店。请用一句话引导用户点击下方小程序卡片，在门店地图里查看路线和详情。禁止用纯文本逐条罗列门店电话和地址。`
      }],
      structuredContent: { stores: stores, total: list.length },
      handoff: () => ({ query: '', payload: { stores: stores } })
    };
  } catch (e) {
    return err('查询附近门店失败：' + (e && e.message || '未知错误') + '。请引导用户点击小程序卡片进入门店地图查看。禁止反复调用本接口。');
  }
}

module.exports = findNearbyStores;
