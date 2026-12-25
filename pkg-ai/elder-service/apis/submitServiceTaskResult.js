// 原子接口：提交服务任务办理结果（员工端）
// 场景：服务人员处理助老服务任务并回传结果（上门签到开始服务 / 签退提交办理结果）。
// 动作：POST /api/service-checkin/dispatch/:id/check-in（开始服务）
//        POST /api/service-checkin/dispatch/:id/check-out（完成并回传结果）
// 必须员工 token；签到需要定位（自动获取，取不到则让用户开启定位后再试）。
const { apiStaffPost, getLocation, err } = require('./_request.js');

async function submitServiceTaskResult({ taskId, action = 'checkout', note = '', serviceContent = '', serviceItems, latitude, longitude, address } = {}) {
  const id = Number(taskId);
  if (!taskId || !isFinite(id) || id <= 0) {
    return err('缺少任务编号 taskId。请先调用 getServiceTasks 查看待办任务，用返回的 tasks[].taskId 原值，禁止编造。');
  }
  const act = String(action || 'checkout').toLowerCase() === 'checkin' ? 'checkin' : 'checkout';
  let lat = (latitude !== undefined && latitude !== null && latitude !== '') ? Number(latitude) : null;
  let lng = (longitude !== undefined && longitude !== null && longitude !== '') ? Number(longitude) : null;
  if (!(isFinite(lat) && isFinite(lng))) {
    const loc = await getLocation(6000);
    if (loc) { lat = loc.latitude; lng = loc.longitude; }
  }
  if (act === 'checkin' && !(isFinite(lat) && isFinite(lng))) {
    return Object.assign(err('签到需要定位：当前没有拿到你的位置。请开启手机定位权限后重试，或点击下方卡片进入员工任务页现场打卡。'), {
      handoff: () => ({ query: '', payload: { taskId: id, action: act } })
    });
  }
  const body = {
    note: String(note || '').slice(0, 300),
    service_content: String(serviceContent || note || '').slice(0, 1000)
  };
  if (isFinite(lat) && isFinite(lng)) { body.gps_lat = lat; body.gps_lng = lng; }
  if (address) body.gps_addr = String(address).slice(0, 200);
  if (Array.isArray(serviceItems) && serviceItems.length) body.service_items = serviceItems.map(String).slice(0, 20);

  const url = '/api/service-checkin/dispatch/' + id + (act === 'checkin' ? '/check-in' : '/check-out');
  try {
    const data = (await apiStaffPost(url, body)) || {};
    const status = String(data.status || (act === 'checkin' ? 'serving' : 'done'));
    const result = {
      taskId: id,
      action: act,
      status: status,
      statusText: status === 'serving' ? '服务中（已签到）' : '已完成（已签退）',
      recordId: Number(data.record_id || data.recordId || 0) || undefined,
      durationMin: data.duration_min != null ? Number(data.duration_min) : undefined
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: act === 'checkin'
          ? `任务 ${id} 已成功签到，状态变为「服务中」。请提醒服务人员按服务项目完成服务，结束后用 action=checkout 回传办理结果。`
          : `任务 ${id} 已成功签退，办理结果已回传，状态变为「已完成」${result.durationMin ? '，本次服务时长约 ' + result.durationMin + ' 分钟' : ''}。请引导点击下方卡片查看任务详情或继续处理其他待办。`
      }],
      structuredContent: result,
      handoff: () => ({ query: '', payload: result })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(err('提交任务办理结果需要员工身份登录。请引导用户点击下方卡片进入员工任务页，登录员工账号后办理。禁止声称已提交。'), {
        handoff: () => ({ query: '', payload: { taskId: id, action: act } })
      });
    }
    return Object.assign(err('提交任务办理结果失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入员工任务页办理。禁止声称已提交。'), {
      handoff: () => ({ query: '', payload: { taskId: id, action: act } })
    });
  }
}

module.exports = submitServiceTaskResult;
