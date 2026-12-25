// 原子接口：查看紧急求助处理进度（发起 SOS 后，查看该次求助的受理与处理进度）
// 数据源：GET /api/emergency/list 或 GET /api/emergency/:id + /api/emergency/:id/tracking
const { apiGetPrivate, err } = require('./_request.js');

const STATUS_TEXT = { 0: '待处理（已发出，等待门店/家属响应）', 1: '已受理，正在处理', 2: '已处理/险情已解除', 3: '已关闭' };

function norm(a) {
  const st = Number(a.status);
  return {
    alertId: Number(a.id || a.alertId || 0),
    status: Number.isFinite(st) ? st : 0,
    statusText: STATUS_TEXT[st] || String(a.status_text || a.statusText || '处理中'),
    type: String(a.type || ''),
    address: String(a.address || ''),
    description: String(a.description || ''),
    createdAt: String(a.created_at || a.createdAt || ''),
    storeName: String(a.store_name || a.storeName || ''),
    handlerName: String(a.handler_name || a.handlerName || ''),
    handledAt: String(a.handled_at || '')
  };
}

async function getEmergencyProgress({ alertId } = {}) {
  try {
    let alert = null;
    const id = Number(alertId);
    if (alertId && isFinite(id) && id > 0) {
      try {
        alert = await apiGetPrivate('/api/emergency/' + id);
      } catch (e) {
        if (e && (e.code === 401)) throw e;
        alert = null; // 查不到就让用户决定是否查看最新一条
      }
    }
    if (!alert) {
      const data = await apiGetPrivate('/api/emergency/list?page=1&pageSize=5');
      const list = (data && (data.list || data.items || data)) || [];
      if (!Array.isArray(list) || !list.length) {
        return {
          isError: false,
          content: [{ type: 'text', text: '没有查到紧急求助记录，说明你目前没有发起过 SOS 求助。如果现在遇到紧急情况，请直接拨打 120 或 110，或点击下方卡片进入 SOS 页面发起求助。' }],
          structuredContent: { alerts: [], total: 0, tracks: [] },
          handoff: () => ({ query: '', payload: { alerts: [] } })
        };
      }
      alert = list[0];
    }
    const cur = norm(alert);
    // 附带位置轨迹（可选）
    let tracks = [];
    try {
      const t = await apiGetPrivate('/api/emergency/' + cur.alertId + '/tracking');
      tracks = (t && (t.tracks || t.list || t)) || [];
      if (!Array.isArray(tracks)) tracks = [];
      tracks = tracks.slice(-5).map(function (x) { return { address: String(x.address || x.gps_addr || ''), time: String(x.created_at || x.createdAt || '') }; });
    } catch (e) { /* 轨迹失败不影响进度 */ }

    const out = { alert: cur, tracks: tracks };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `你最近一次求助（编号 ${cur.alertId}）当前状态：${cur.statusText}。${cur.handlerName ? '处理人：' + cur.handlerName + '。' : ''}${cur.storeName ? '对接门店：' + cur.storeName + '。' : ''}请如实把状态告诉用户；已结案就说明已解除，仍在处理中则提醒保持电话畅通，情况危急请直接拨打 120 或 110。点击下方卡片可查看求助进度详情。`
      }],
      structuredContent: { alerts: [cur], total: 1, latest: cur, tracks: tracks },
      handoff: () => ({ query: cur.alertId ? ('alertId=' + cur.alertId) : '', payload: { alertId: cur.alertId, status: cur.status } })
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) return err('查看紧急求助进度需要先登录。请引导用户点击小程序卡片进入求助进度页查看。情况危急请先拨打 120/110。');
    return err('查询求助进度失败：' + (e && e.message || '未知错误') + '。请引导用户点击小程序卡片进入求助进度页查看，或稍后重试。');
  }
}

module.exports = getEmergencyProgress;
