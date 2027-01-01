// 原子接口：查找养老门店（附近 / 按地名 / 按服务）
// 2026-12-25 AI 评测修复：
//   1) 支持 keyword（地名/区域，如 亳州市谯城区、鹿邑县紫气大道）→ 按地名筛门店，
//      解决「问亳州网点、落地页列全国门店」；
//   2) 支持 service（如 个人清洁、开荒保洁、除甲醛）→ 只返回能提供该服务的门店，
//      解决「附近哪家能约 XX」答不上；
//   3) 支持 useCurrentLocation=true → 原子接口内调用 wx.getLocation 取当前定位再算距离，
//      解决「离我最近的门店有多远/怎么走」拿不到坐标的问题；
//   4) 返回门店经纬度 + services，落地页可显示距离、导航路线与可提供服务。
// 注意：接口返回的电话已由后端按门店"公开电话"开关过滤，未公开的不会出现。
const { apiGet, err } = require('./_request.js');

function validCoord(v, min, max) {
  const n = Number(v);
  return isFinite(n) && n >= min && n <= max;
}

function getLocation() {
  return new Promise(function (resolve) {
    if (typeof wx === 'undefined' || typeof wx.getLocation !== 'function') return resolve(null);
    let settled = false;
    const timer = setTimeout(function () { if (!settled) { settled = true; resolve(null); } }, 6000);
    try {
      wx.getLocation({
        type: 'gcj02',
        success: function (res) {
          if (settled) return;
          settled = true; clearTimeout(timer);
          if (res && validCoord(res.latitude, -90, 90) && validCoord(res.longitude, -180, 180)) {
            resolve({ latitude: Number(res.latitude), longitude: Number(res.longitude) });
          } else resolve(null);
        },
        fail: function () { if (!settled) { settled = true; clearTimeout(timer); resolve(null); } }
      });
    } catch (e) {
      if (!settled) { settled = true; clearTimeout(timer); resolve(null); }
    }
  });
}

async function findNearbyStores({ latitude, longitude, keyword, service, useCurrentLocation } = {}) {
  const kw = (keyword && typeof keyword === 'string') ? keyword.trim() : '';
  const svc = (service && typeof service === 'string') ? service.trim() : '';
  let lat = latitude;
  let lng = longitude;
  let hasCoord = validCoord(lat, -90, 90) && validCoord(lng, -180, 180);

  // 用户问「附近/离我最近/怎么走」但没给坐标：原子接口主动取一次当前定位（会触发系统授权，失败不阻塞）
  if (!hasCoord && useCurrentLocation) {
    const loc = await getLocation();
    if (loc) { lat = loc.latitude; lng = loc.longitude; hasCoord = true; }
  }

  const buildQuery = function () {
    const qs = [];
    if (kw) qs.push('keyword=' + encodeURIComponent(kw));
    if (svc) qs.push('service=' + encodeURIComponent(svc));
    if (hasCoord) qs.push('lat=' + encodeURIComponent(String(lat)) + '&lng=' + encodeURIComponent(String(lng)));
    return qs.join('&');
  };
  const buildHandoff = (stores) => () => ({
    query: buildQuery(),
    payload: { stores: stores, keyword: kw, service: svc }
  });

  // 既没有定位、也没有地名/服务条件：不假装“附近”，引导进门店页自行定位
  if (!buildQuery()) {
    return {
      isError: false,
      content: [{
        type: 'text',
        text: '当前没有拿到您的位置，也没有说具体地名或要找的服务，无法确定"附近"。请点击下方小程序卡片进入门店地图，开启定位后即可查看离您最近的门店；也可以告诉助手您所在的城市或区县（如亳州市谯城区）再查。禁止编造门店名称、地址或距离。'
      }],
      structuredContent: { stores: [], total: 0, needLocation: true, keyword: '', service: '' },
      handoff: () => ({ query: '', payload: { needLocation: true } })
    };
  }

  try {
    const data = await apiGet('/api/store/nearby?' + buildQuery(), { noToken: true });
    let list = Array.isArray(data) ? data : ((data && (data.list || data.stores)) || []);
    // 2026-12-29：用户点名了区/县/镇（如 周口市川汇区）时，返回门店必须命中该区县，不能拿同市其他县门店凑数
    if (kw && list.length) {
      const reqTokens = [];
      const re = /([\u4e00-\u9fa5]{2,6})(?:区|县|镇|旗)/g;
      // 先按「到/至/去/往/从/和/与」拆成多段地名，再逐段取区县名（涡阳县到蒙城县 → 涡阳、蒙城）
      String(kw).split(/到|至|去|往|从|和|与|、|,|，|\s+/).forEach(function (seg) {
        let mm;
        re.lastIndex = 0;
        while ((mm = re.exec(seg))) {
          const t = String(mm[1] || '').replace(/^.*(?:省|市|自治区|自治州|地区)/, '');
          if (t.length >= 2 && reqTokens.indexOf(t) < 0) reqTokens.push(t);
        }
      });
      if (reqTokens.length) {
        list = list.filter(function (s) {
          const hay = [s.name, s.address, s.district, s.city, s.region].filter(Boolean).join(' ');
          return reqTokens.some(function (t) { return hay.indexOf(t) >= 0; });
        });
      }
    }

    if (!list.length) {
      let who = '';
      if (kw && svc) who = `「${kw}」能提供「${svc}」的门店`;
      else if (kw) who = `「${kw}」附近的门店`;
      else if (svc) who = `能提供「${svc}」的门店`;
      else who = '您附近的门店';
      return {
        isError: false,
        content: [{
          type: 'text',
          text: `暂未查到${who}。请如实告知用户该区域/条件下没有符合条件的门店（禁止编造门店或距离，也不要拿其他区县的门店凑数或说成「附近有」）；可建议换个附近区县或服务名称再查，或点击下方小程序卡片进入门店列表查看。`
        }],
        structuredContent: { stores: [], total: 0, keyword: kw, service: svc },
        handoff: buildHandoff([])
      };
    }

    const stores = list.slice(0, 10).map(function (s) {
      const item = {
        storeId: Number(s.id),
        name: String(s.name || ''),
        address: String(s.address || ''),
        phone: String(s.phone || ''),
        city: String(s.city || ''),
        province: String(s.province || ''),
        services: Array.isArray(s.services) ? s.services.slice(0, 20) : []
      };
      if (s.distance != null && isFinite(Number(s.distance))) item.distance = Math.round(Number(s.distance));
      if (validCoord(s.latitude, -90, 90)) item.latitude = Number(s.latitude);
      if (validCoord(s.longitude, -180, 180)) item.longitude = Number(s.longitude);
      if (s.business_hours) item.businessHours = String(s.business_hours);
      return item;
    });

    const first = stores[0];
    let summary = '';
    if (stores.length === 1) {
      summary = `${first.name}（${first.address}）`;
      if (first.distance != null) summary += hasCoord ? `，距你约 ${first.distance} 米` : `，按默认站点测算约 ${first.distance} 米`;
    } else if (first.distance != null) {
      summary = `${stores.length} 家门店，${hasCoord ? '离你最近的' : '排在首位的是'} ${first.name}（约 ${first.distance} 米）`;
    } else {
      summary = `${stores.length} 家门店，其中 ${first.name}`;
    }
    const svcLine = svc ? `，均提供「${svc}」服务` : '';
    const basis = hasCoord ? '根据你的定位' : (kw ? `按地名「${kw}」` : '');
    if (basis && first.distance != null && !hasCoord && kw) {
      // 有地名但无坐标时，后端不会返回距离；这里不编造
    }

    return {
      isError: false,
      content: [{
        type: 'text',
        text: `${basis ? basis + '，' : ''}已查到 ${summary}${svcLine}。请先用 1～2 句话直接回答用户（有哪些门店、距离多远、能不能做该服务；回答「附近」时必须说明依据的是定位还是地名，没拿到定位就不要说「离你最近」，地址/电话以 structuredContent 为准），再引导用户点击下方小程序卡片在门店页查看地图、导航路线与可提供服务。禁止编造 distance 或门店未提供的服务。`
      }],
      structuredContent: { stores: stores, total: Number(data && data.total) || list.length, keyword: kw, service: svc },
      handoff: buildHandoff(stores)
    };
  } catch (e) {
    return Object.assign(err('查询门店失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试或点击小程序卡片进入门店页查看。禁止反复调用本接口。'), {
      handoff: buildHandoff([])
    });
  }
}

module.exports = findNearbyStores;
