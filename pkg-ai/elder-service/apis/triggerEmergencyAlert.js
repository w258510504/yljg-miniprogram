// 原子接口：一键紧急求助（SOS 呼救）
// 场景：老人或家属遇到突发状况时，在小程序内一键发起 SOS 呼救，平台即时受理并联动救助。
// 动作：POST /api/emergency/alert（私有接口，需长者登录；未登录自动走官方授权卡片）。
// 位置缺失不阻断求助（后端降级为"位置未知"），但接口会先尝试取一次定位。
const { apiPostPrivate, getLocation, err } = require('./_request.js');

const TYPE_TEXT = { manual: '手动求助', fall: '摔倒求助', medical: '身体不适求助', other: '其他求助' };

async function triggerEmergencyAlert({ type = 'manual', description = '', address = '', latitude, longitude } = {}) {
  let lat = (latitude !== undefined && latitude !== null && latitude !== '') ? Number(latitude) : null;
  let lng = (longitude !== undefined && longitude !== null && longitude !== '') ? Number(longitude) : null;
  if (!(isFinite(lat) && isFinite(lng))) {
    const loc = await getLocation(5000);
    if (loc) { lat = loc.latitude; lng = loc.longitude; }
  }
  const body = {
    type: TYPE_TEXT[type] ? type : 'manual',
    description: String(description || '').slice(0, 200),
    address: String(address || '').slice(0, 200)
  };
  if (lat != null && lng != null && isFinite(lat) && isFinite(lng)) { body.lat = lat; body.lng = lng; }

  try {
    const data = (await apiPostPrivate('/api/emergency/alert', body)) || {};
    const alertId = Number(data.alert_id || data.alertId || data.id || 0);
    const result = {
      alertId: alertId,
      status: 'sent',
      message: String(data.message || '求助已发送，正在通知家属和门店'),
      contactsNotified: Number(data.contacts_notified || data.contactsNotified || 0),
      hasLocation: !!data.has_location,
      duplicate: !!data.duplicate
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `求助已发出（求助编号 ${alertId || '已生成'}），平台已同步通知${result.contactsNotified ? ' ' + result.contactsNotified + ' 位紧急联系人' : '家属和门店'}，请保持手机畅通。同时提醒用户：如果情况危急，请立即拨打 120 或 110。已为你在下方打开紧急求助进度页，可随时查看受理情况。`
      }],
      structuredContent: result,
      handoff: () => ({ query: alertId ? ('alertId=' + alertId) : '', payload: result })
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) {
      return err('发起紧急求助需要先登录。请立即提醒用户：情况紧急请直接拨打 120 或 110，同时点击下方小程序卡片进入 SOS 页面发起求助。禁止反复调用本接口。');
    }
    return err('求助发送失败：' + (e && e.message || '未知错误') + '。请立即提醒用户：情况紧急请直接拨打 120 或 110，或点击小程序卡片进 SOS 页面重试。禁止编造「已发出求助」。');
  }
}

module.exports = triggerEmergencyAlert;
