// 原子接口：查看老人历次服务记录（档案内的服务记录）
// 场景：用户在个人中心查看历次服务记录（服务时间、时长、获得积分、服务门店）。
// 数据源：GET /api/user/time-records（私有，需登录；表 time_records）
const { apiGetPrivate, err } = require('./_request.js');

const ST_TEXT = { 0: '待确认', 1: '已确认', 2: '已完成', 3: '已取消', completed: '已完成', pending: '待确认', confirmed: '已确认' };

async function getElderServiceRecords({ pageSize } = {}) {
  try {
    const ps = Math.min(50, Math.max(1, Number(pageSize) || 20));
    const data = (await apiGetPrivate('/api/user/time-records?page=1&pageSize=' + ps)) || {};
    const raw = (data && (data.list || data.records || data.items)) || (Array.isArray(data) ? data : []);
    const list = (Array.isArray(raw) ? raw : []).slice(0, 30).map(function (r) {
      const st = r.status;
      return {
        recordId: Number(r.id),
        storeName: String(r.store_name || r.storeName || ''),
        checkInAt: String(r.check_in_at || r.checkInAt || ''),
        checkOutAt: String(r.check_out_at || r.checkOutAt || ''),
        durationMinutes: Number(r.duration || 0) || undefined,
        points: Number(r.points || 0),
        status: String(st == null ? '' : st),
        statusText: ST_TEXT[st] || String(r.status_text || ''),
        remark: String(r.remark || '')
      };
    });
    const total = Number(data && (data.total || data.count)) || list.length;
    if (!list.length) {
      return {
        isError: false,
        content: [{ type: 'text', text: '目前没有查到历次服务记录。请如实告知用户；点击下方卡片进入个人中心可查看档案与更多记录。' }],
        structuredContent: { records: [], total: 0 },
        handoff: () => ({ query: '', payload: { records: [] } })
      };
    }
    const brief = list.slice(0, 8).map(function (x) { return `${String(x.checkInAt).slice(0, 16)} ${x.storeName || '养老服务'}${x.durationMinutes ? ' ' + x.durationMinutes + '分钟' : ''}`; }).join('；');
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `共查到 ${total} 条服务记录，最近的：${brief}${list.length > 8 ? ' 等' : ''}。请先直接告诉用户共几次服务、最近的时间和门店，再引导点击下方卡片进入个人中心查看完整服务记录。`
      }],
      structuredContent: { records: list, total: total },
      handoff: () => ({ query: '', payload: { records: list } })
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) return err('查看服务记录需要先登录。请引导用户点击下方卡片进入个人中心登录后查看。禁止编造服务记录。');
    return err('查询服务记录失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入个人中心查看。');
  }
}

module.exports = getElderServiceRecords;
