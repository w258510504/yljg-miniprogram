// 原子接口：查询某项服务在指定日期/时间能不能约、最快什么时候能上门（只读，不创建预约）
// 2026-12-25 新增：AI 评测里大量用例问「本周四能约吗 / 最快什么时候能上门 / 明天早上九点能安排助餐吗」，
// 旧能力只能回一句「去小程序自己选日期」。本接口按平台预约规则给出明确的可预约结论，
// 并把 serviceId/date/time 接力给预约页预填（落地页与回复一致）。
// 规则来源（与 /api/appointments POST 校验一致）：
//   - 服务存在且上架（status=1）；
//   - 预约日期不早于今天；预约页可选今天及之后的任意日期；
//   - 服务时间格式 HH:MM（00:00–23:59），任意整点/半点均可提交，门店确认后生效。
const { apiGet, err } = require('./_request.js');

function pad2(n) { return n < 10 ? ('0' + n) : String(n); }
function fmtDate(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

async function getServiceAvailability({ serviceId, date, time, serviceName } = {}) {
  const todayStr = fmtDate(new Date());
  const dateStr = String(date || '').trim();
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(dateStr);
  const timeStr = String(time || '').trim();
  const timeOk = /^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr);

  let svc = null;
  let sid = (serviceId != null && serviceId !== '' && isFinite(Number(serviceId))) ? Number(serviceId) : null;
  if (sid == null && !serviceName) {
    return err('缺少要咨询的服务。请先调用 searchServices 找到具体服务，再查询能不能预约（serviceId 必须来自 searchServices 返回）。');
  }
  if (sid != null) {
    try {
      svc = await apiGet('/api/service/detail/' + encodeURIComponent(String(sid)), { noToken: true });
    } catch (e) { svc = null; }
    if (!svc || (!svc.name && !svc.title)) {
      return Object.assign(err(`没有查到编号为 ${sid} 的服务，无法确认能否预约。请先用 searchServices 重新检索拿到真实 serviceId。禁止编造可预约时间。`), {
        handoff: () => ({ query: 'serviceId=' + encodeURIComponent(String(sid)), payload: {} })
      });
    }
  }

  const name = String((svc && (svc.name || svc.title)) || serviceName || '');
  const active = svc ? (svc.status == null || Number(svc.status) === 1) : true;
  // 日期判断：早于今天 = 不可约；今天及以后 = 可约
  let bookable = active;
  let note = '';
  if (!active) {
    bookable = false;
    note = '该服务当前未上架，暂时不能预约';
  } else if (dateOk && dateStr < todayStr) {
    bookable = false;
    note = `您问的 ${dateStr} 已经过去了，最早只能约今天（${todayStr}）及以后的日期`;
  } else if (dateOk) {
    note = `${dateStr}${timeOk ? ' ' + timeStr : ''} 可以预约，门店接单后会与您确认上门时间`;
  } else {
    note = `最早今天（${todayStr}）就能预约，之后的日期都可以选`;
  }

  const dateOut = dateOk ? dateStr : '';
  const timeOut = timeOk ? timeStr : '';
  const durationOut = svc && svc.duration ? String(svc.duration) : '';
  const handoffQuery = ['serviceId=' + (sid != null ? sid : '')];
  if (dateOut) handoffQuery.push('date=' + encodeURIComponent(dateOut));
  if (timeOut) handoffQuery.push('time=' + timeOut); // 2026-12-29：冒号不转义，避免页面预填解析失败回落 09:00

  return {
    isError: false,
    content: [{
      type: 'text',
      text: `「${name}」${dateOk ? dateStr + (timeOk ? ' ' + timeStr : '') + ' ' : ''}${bookable ? '可以预约' : '不能预约'}（${note}）。${durationOut ? `该服务预计时长约 ${durationOut}。` : ''}请直接用一句话明确回答「${bookable ? '可以约' : '不可以'}」与最早可约时间（${todayStr} 起）${durationOut ? '，用户问做多久时要一起说时长' : ''}，再引导用户点击下方小程序卡片进入预约页（已预填${dateOut ? '日期 ' + dateOut : '服务'}${timeOut ? ' 和时间 ' + timeOut : ''}）提交确认。禁止编造其他可约时段或承诺上门成功。`
    }],
    structuredContent: {
      serviceId: sid != null ? sid : 0,
      serviceName: name,
      date: dateOut,
      time: timeOut,
      bookable: bookable,
      earliestDate: todayStr,
      duration: durationOut,
      note: note
    },
    handoff: () => ({ query: handoffQuery.join('&'), payload: { serviceId: sid, name: name, date: dateOut, time: timeOut, bookable: bookable } })
  };
}

module.exports = getServiceAvailability;
