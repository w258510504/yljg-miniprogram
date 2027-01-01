// 原子接口：提交服务台账登记（员工端）
// 场景：服务人员扫描服务凭证（或确认服务对象与服务项）后，提交本次上门服务台账登记，
// 形成可追溯的服务记录。数据写入 service_checkins（服务留痕主表）。
// 动作：POST /api/service-checkin/check-in（员工 token）
const { apiStaffPost, getLocation, err, notice } = require('./_request.js');

async function submitServiceLedger({ elderName, serviceItems, serviceType, note, address, latitude, longitude } = {}) {
  const name = String(elderName || '').trim();
  if (!name) {
    return err('缺少服务对象（老人姓名）。请先用 scanServiceQrCode 扫码识别服务对象与服务项，或向用户确认老人姓名后再提交，禁止编造。');
  }
  const items = Array.isArray(serviceItems) ? serviceItems.map(String).filter(Boolean) : (serviceItems ? [String(serviceItems)] : []);
  if (!items.length) {
    return err('缺少服务项目。请先扫码识别服务项或向用户确认本次服务项目（如 个人清洁、助餐、保洁）后再提交。');
  }
  let lat = (latitude !== undefined && latitude !== null && latitude !== '') ? Number(latitude) : null;
  let lng = (longitude !== undefined && longitude !== null && longitude !== '') ? Number(longitude) : null;
  if (!(isFinite(lat) && isFinite(lng))) {
    const loc = await getLocation(6000);
    if (loc) { lat = loc.latitude; lng = loc.longitude; }
  }
  const body = {
    elder_name: name.slice(0, 64),
    service_items: items.slice(0, 20),
    service_type: String(serviceType || items[0] || '上门服务').slice(0, 32),
    note: String(note || '').slice(0, 300)
  };
  if (isFinite(lat) && isFinite(lng)) { body.gps_lat = lat; body.gps_lng = lng; }
  if (address) body.gps_addr = String(address).slice(0, 200);

  try {
    const data = (await apiStaffPost('/api/service-checkin/check-in', body)) || {};
    const result = {
      recordId: Number(data.record_id || data.recordId || data.id || 0),
      status: String(data.status || 'in_progress'),
      statusText: '已登记（服务进行中，完成后请签退）',
      elderName: name,
      serviceItems: items
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `已为 ${name} 登记本次服务台账（服务项目：${items.join('、')}），台账编号 ${result.recordId || '已生成'}。如服务已结束，请在下方页面办理签退，形成完整服务记录。`
      }],
      structuredContent: result,
      handoff: () => ({ query: '', payload: result })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(notice('未能提交服务台账：提交服务台账需要员工身份登录（本次未登记，也未保存任何数据）。请如实告知用户需先用员工账号登录，并引导点击下方卡片进入打卡台账页登录后办理；禁止声称已登记。'), {
        handoff: () => ({ query: '', payload: {} })
      });
    }
    return Object.assign(err('提交服务台账失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入打卡台账页办理。禁止声称已登记。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
}

module.exports = submitServiceLedger;
