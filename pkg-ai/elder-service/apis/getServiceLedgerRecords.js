// 原子接口：查看历次服务台账记录（员工端）
// 场景：用户查看历次服务台账记录，追溯养老服务的开展情况与登记明细。
// 数据源：GET /api/service-checkin/wb/search（员工 token，按门店隔离）
const { apiStaffGet, err, notice } = require('./_request.js');

async function getServiceLedgerRecords({ keyword, dateFrom, dateTo, pageSize } = {}) {
  try {
    const qs = ['page=1', 'page_size=' + Math.min(100, Math.max(1, Number(pageSize) || 30))];
    if (keyword) qs.push('keyword=' + encodeURIComponent(keyword));
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(dateFrom || ''))) qs.push('date_from=' + dateFrom);
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(dateTo || ''))) qs.push('date_to=' + dateTo);
    const data = await apiStaffGet('/api/service-checkin/wb/search?' + qs.join('&'));
    const raw = (data && (data.list || data.items)) || [];
    const records = (Array.isArray(raw) ? raw : []).slice(0, 40).map(function (r) {
      return {
        recordId: Number(r.id),
        elderName: String(r.elder_name || ''),
        staffName: String(r.staff_name || ''),
        serviceType: String(r.service_type || ''),
        itemName: String(r.item_name || ''),
        checkInAt: String(r.check_in_at || ''),
        checkOutAt: String(r.check_out_at || ''),
        status: String(r.status || ''),
        address: String(r.gps_addr || '')
      };
    });
    const total = Number(data && (data.total || data.count)) || records.length;
    if (!records.length) {
      return {
        isError: false,
        content: [{ type: 'text', text: '没有查到服务台账记录。请如实告知用户，可点击下方卡片进入打卡台账页调整日期后再查看。' }],
        structuredContent: { records: [], total: 0 },
        handoff: () => ({ query: '', payload: { records: [] } })
      };
    }
    const brief = records.slice(0, 8).map(function (x) { return `${x.checkInAt.slice(0, 16)} ${x.elderName} ${x.itemName || x.serviceType}`; }).join('；');
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `共查到 ${total} 条服务台账记录，最近的：${brief}${records.length > 8 ? ' 等' : ''}。请先直接告诉用户共几条、最近的几条服务记录（时间、老人、服务项目），再引导点击下方卡片查看完整台账。`
      }],
      structuredContent: { records: records, total: total },
      handoff: () => ({ query: '', payload: { records: records } })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(notice('未能查看服务台账：查看服务台账记录需要员工身份登录（本次未查询到任何记录）。请如实告知用户需先用员工账号登录，并引导点击下方卡片进入打卡台账页登录后查看；禁止编造记录。'), {
        handoff: () => ({ query: '', payload: {} })
      });
    }
    return Object.assign(err('查询服务台账记录失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入打卡台账页查看。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
}

module.exports = getServiceLedgerRecords;
