// 原子接口：完成日托入托打卡登记（日间照料站点到离站打卡）
// 场景：老人到日托站点完成入托打卡登记（或离站打卡）。
// 动作：先定位当日日托记录（传 recordId 或 elderName+date），再 POST /api/daycare/arrive-leave（员工 token）
const { apiStaffGet, apiStaffPost, err, notice } = require('./_request.js');

function pad(n) { return n < 10 ? '0' + n : String(n); }
function today() { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

async function submitDaycareCheckIn({ recordId, elderName, date, kind = 'arrive', temperature, pickupName } = {}) {
  const k = String(kind || 'arrive').toLowerCase() === 'leave' ? 'leave' : 'arrive';
  let id = Number(recordId) || 0;
  let name = String(elderName || '').trim();
  try {
    if (!id) {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? String(date) : today();
      const data = await apiStaffGet('/api/daycare/list?service_date=' + day);
      const raw = (data && (data.list || data.rows || data.items)) || (Array.isArray(data) ? data : []);
      const list = Array.isArray(raw) ? raw : [];
      const hit = name ? list.find(function (r) { return String(r.elder_name || r.elderName || r.name || '').indexOf(name) >= 0; }) : (list.length === 1 ? list[0] : null);
      if (!hit) {
        return Object.assign(err(name ? `今天（${day}）的日托名单里没有找到 ${name}，无法办理入托打卡。请核对姓名或让站点先建当日日托记录。` : `今天（${day}）有多位日托老人，请告诉我老人姓名（elderName）或记录编号，我再帮你办理打卡。`), {
          handoff: () => ({ query: '', payload: { date: day } })
        });
      }
      id = Number(hit.id) || 0;
      name = String(hit.elder_name || hit.elderName || hit.name || name);
      if (!id) return err('没有拿到日托记录编号，无法打卡。请引导用户点击下方卡片进入日间照料打卡页办理。');
    }
    const body = { id: id, kind: k };
    if (temperature != null && temperature !== '') body.temperature = String(temperature).slice(0, 16);
    if (pickupName) body.pickup_name = String(pickupName).slice(0, 64);
    await apiStaffPost('/api/daycare/arrive-leave', body);
    const result = {
      recordId: id,
      elderName: name,
      kind: k,
      kindText: k === 'arrive' ? '入托打卡（已到站）' : '离站打卡（已离站）',
      submitted: true,
      message: k === 'arrive' ? '入托打卡登记成功' : '离站打卡登记成功'
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `${name || '老人'} 已${k === 'arrive' ? '完成日托入托打卡登记（已到站）' : '完成离站打卡登记（已离站）'}。点击下方卡片可查看今日日托打卡与巡查记录。`
      }],
      structuredContent: result,
      handoff: () => ({ query: '', payload: result })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(notice('未能办理日托打卡：日托入托打卡需要员工/站点账号登录（本次未打卡，也未记录任何数据）。请如实告知用户需先用员工/站点账号登录，并引导点击下方卡片进入日间照料打卡页登录后再办理；禁止声称已打卡。'), {
        handoff: () => ({ query: '', payload: {} })
      });
    }
    return Object.assign(err('日托入托打卡失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入日间照料打卡页办理。禁止声称已打卡。'), {
      handoff: () => ({ query: '', payload: { recordId: id || undefined } })
    });
  }
}

module.exports = submitDaycareCheckIn;
