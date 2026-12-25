// 原子接口：查询我的预约（私有数据，需登录）
// 只做查询，取消/改约请在小程序页面内完成。
// 未登录时由 apiGetPrivate 走官方隐私授权卡片 + 手机号确认卡片完成登录后重试。
//
// 2026-12-26 AI 评测修复（第二轮）：
//   1) dateRange 增加 next_month（下个月整月）与 this_month，支持多值逗号连接；
//   2) 新增 dateFrom / dateTo（YYYY-MM-DD）自定义任意区间，解决「下个月」「1月1日到1月31日」查不了的问题；
//   3) status 支持 unfinished（=待确认+已确认，即还没做完的预约）与逗号多值；
//   4) 筛选条件同步写进 handoff query，落地页 my-orders 按同一条件过滤；
//   5) 出参带 filter（筛选说明），模型回复必须复述条件，禁止说「接口不支持」。
const { apiGetPrivate, err } = require('./_request.js');

function pad2(n) { return n < 10 ? ('0' + n) : String(n); }
function fmtDate(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
function addDays(d, n) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
function shortDate(s) { return s ? s.slice(5) : ''; }

// 计算单个 dateRange 对应的 [dateFrom, dateTo]（本地时区，周一到周日）
function resolveRange(name, today) {
  const t = today;
  const dow = (t.getDay() + 6) % 7; // 0=周一
  const monday = addDays(t, -dow);
  switch (name) {
    case 'today': return [fmtDate(t), fmtDate(t), '今天'];
    case 'tomorrow': return [fmtDate(addDays(t, 1)), fmtDate(addDays(t, 1)), '明天'];
    case 'day_after_tomorrow': return [fmtDate(addDays(t, 2)), fmtDate(addDays(t, 2)), '后天'];
    case 'this_week': return [fmtDate(monday), fmtDate(addDays(monday, 6)), '本周'];
    case 'weekend': return [fmtDate(addDays(monday, 5)), fmtDate(addDays(monday, 6)), '本周末'];
    case 'next_week': return [fmtDate(addDays(monday, 7)), fmtDate(addDays(monday, 13)), '下周'];
    case 'this_month': {
      const first = new Date(t.getFullYear(), t.getMonth(), 1);
      const last = new Date(t.getFullYear(), t.getMonth() + 1, 0);
      return [fmtDate(first), fmtDate(last), '本月'];
    }
    case 'next_month': {
      const first = new Date(t.getFullYear(), t.getMonth() + 1, 1);
      const last = new Date(t.getFullYear(), t.getMonth() + 2, 0);
      return [fmtDate(first), fmtDate(last), '下月'];
    }
    default: return null;
  }
}

const STATUS_TEXT = { pending: '待确认', confirmed: '已确认', completed: '已完成', cancelled: '已取消' };

// 把用户口中的 status 归一化为后端接受的数组：unfinished → pending,confirmed
function normalizeStatus(raw) {
  const out = [];
  String(raw || '').split(/[,，\s]+/).filter(Boolean).forEach(function (s) {
    const k = String(s).toLowerCase();
    if (k === 'unfinished' || k === 'undone' || k === '未完成') {
      ['pending', 'confirmed'].forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
    } else if (STATUS_TEXT[k] || STATUS_TEXT[s]) {
      const v = STATUS_TEXT[s] ? s : k;
      if (out.indexOf(v) < 0) out.push(v);
    }
  });
  return out;
}

function parseDay(v) {
  const s = String(v || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

async function getMyAppointments({ status, dateRange, date, time, dateFrom, dateTo } = {}) {
  try {
    const today = new Date();
    const ranges = []; // [{from, to, label}]
    const rangeNames = String(dateRange || '').split(/[,，\s]+/).filter(Boolean);
    rangeNames.forEach(function (n) {
      const r = resolveRange(n, today);
      if (r) ranges.push({ from: r[0], to: r[1], label: r[2] });
    });
    const dateStr = parseDay(date);
    if (dateStr) {
      ranges.push({ from: dateStr, to: dateStr, label: dateStr });
    }
    // 自定义区间（dateFrom / dateTo 任一或两者都有）
    const fromStr = parseDay(dateFrom);
    const toStr = parseDay(dateTo);
    if (fromStr || toStr) {
      const f = fromStr || toStr;
      const t = toStr || fromStr;
      ranges.push({ from: f, to: t, label: (f === t ? f : (shortDate(f) + ' 至 ' + shortDate(t))) });
    }

    const timeStr = String(time || '').trim();
    const timeOk = /^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr);
    const statusList = normalizeStatus(status);
    const statusParam = statusList.join(',');

    // 未给任何时间条件：查全部预约（保持原行为）
    const queryRanges = ranges.length ? ranges : [null];

    const all = [];
    const seen = new Set();
    for (let i = 0; i < queryRanges.length; i++) {
      const r = queryRanges[i];
      let url = '/api/appointments?page=1&pageSize=50';
      if (r) url += '&date_from=' + r.from + '&date_to=' + r.to;
      if (timeOk) url += '&time_from=' + timeStr + '&time_to=' + timeStr;
      if (statusParam) url += '&status=' + encodeURIComponent(statusParam);
      const data = await apiGetPrivate(url);
      const list = Array.isArray(data) ? data : (data && (data.list || data.appointments || data.items)) || [];
      list.forEach(function (a) {
        const key = String(a.id != null ? a.id : JSON.stringify(a));
        if (seen.has(key)) return;
        seen.add(key);
        all.push(a);
      });
    }

    const appts = all.slice(0, 60).map(function (a) {
      const st = a.statusText || a.status_text || a.status || '';
      return {
        appointmentId: Number(a.id),
        serviceName: String(a.serviceName || a.service_name || (a.service && a.service.name) || ''),
        date: String(a.serviceDate || a.service_date || a.date || '').slice(0, 10),
        time: String(a.serviceTime || a.service_time || a.time || '').slice(0, 5),
        status: String(a.status || ''),
        statusText: String(st),
        storeName: String(a.storeName || a.store_name || '')
      };
    });

    let label = '全部预约';
    if (ranges.length) {
      label = ranges.map(function (r) {
        if (r.from === r.to) return /^\d/.test(r.label) ? r.from : (r.label + '（' + shortDate(r.from) + '）');
        return r.label + '（' + r.from + ' 至 ' + r.to + '）';
      }).join('、');
    }
    if (timeOk) label += ' ' + timeStr;
    if (statusList.length) {
      const stLabel = statusList.map(function (s) { return STATUS_TEXT[s] || s; }).join('/');
      if (statusList.length === 2 && statusList.indexOf('pending') >= 0 && statusList.indexOf('confirmed') >= 0) label += '（未完成：待确认+已确认）';
      else label += '（' + stLabel + '）';
    }

    const filter = { dateRange: rangeNames.join(','), date: dateStr, dateFrom: fromStr, dateTo: toStr, time: timeOk ? timeStr : '', status: statusList.join(','), label: label };
    // 落地页 handoff：把同样的筛选条件带过去（ranges 形如 2026-12-22:2026-12-28）
    const rangeParam = ranges.map(function (r) { return r.from + ':' + r.to; }).join(',');
    const qsParts = ['source=appointment'];
    if (rangeParam) qsParts.push('ranges=' + encodeURIComponent(rangeParam));
    if (timeOk) qsParts.push('time=' + encodeURIComponent(timeStr));
    if (statusParam) qsParts.push('status=' + encodeURIComponent(statusParam));
    qsParts.push('label=' + encodeURIComponent(label));
    const handoff = () => ({ query: qsParts.join('&'), payload: { appointments: appts, total: appts.length, filter: filter } });

    if (!appts.length) {
      return {
        isError: false,
        content: [{
          type: 'text',
          text: `已按条件「${label}」查询完毕，没有查到预约记录。请如实告诉用户：${label}没有找到相关预约（不要编造预约记录，也不要说「接口不支持」）；可引导用户点击下方小程序卡片进入预约列表查看全部预约，或换个时间范围再问。`
        }],
        structuredContent: { appointments: [], total: 0, filter: filter },
        handoff: handoff()
      };
    }

    const brief = appts.slice(0, 10).map(function (x) {
      return `${x.date} ${x.time} ${x.serviceName}${x.statusText ? '（' + x.statusText + '）' : ''}`;
    }).join('；');
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `已按条件「${label}」查到 ${appts.length} 条预约：${brief}${appts.length > 10 ? ' 等' : ''}。请先用 1～2 句话把条数与关键预约（日期、时间、服务名、状态）直接告诉用户，再引导点击下方小程序卡片查看（落地页已按同样的「${label}」条件筛选）。禁止编造未返回的预约，禁止说「接口不支持按此条件查询」，禁止在本接口里执行取消或改约。`
      }],
      structuredContent: { appointments: appts, total: appts.length, filter: filter },
      handoff: handoff()
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) {
      return err('查询预约需要先登录。请引导用户点击小程序卡片进入小程序，登录后即可查看预约。禁止反复调用本接口。');
    }
    return err('查询预约失败：' + (e && e.message || '未知错误') + '。请引导用户稍后重试或点击小程序卡片进入预约页。禁止反复调用本接口。');
  }
}

module.exports = getMyAppointments;
