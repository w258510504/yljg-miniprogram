// 原子接口：查看待办助老服务任务（服务人员/员工端）
// 场景：服务人员查看平台派发的待办助老任务（上门服务工单）。
// 数据源：GET /api/service-checkin/dispatch/list?status=pending,accepted,serving（员工 token）
const { apiStaffGet, err, notice } = require('./_request.js');

const STATUS_TEXT = {
  pending: '待打卡', accepted: '已派单待打卡', serving: '服务中', done: '已完成',
  canceled: '已取消', rejected: '已退回', completed: '已完成'
};

async function getServiceTasks({ status } = {}) {
  const st = String(status || '').trim() || 'pending,accepted,serving';
  try {
    const data = await apiStaffGet('/api/service-checkin/dispatch/list?status=' + encodeURIComponent(st) + '&limit=100');
    const raw = (data && (data.list || data.items)) || [];
    const list = (Array.isArray(raw) ? raw : []).filter(function (r) { return String(r.department_id || '') !== '5'; });
    const tasks = list.slice(0, 30).map(function (r) {
      const s = String(r.status || '');
      return {
        taskId: Number(r.id),
        taskNo: String(r.task_no || ''),
        elderName: String(r.elder_name || ''),
        staffName: String(r.staff_name || ''),
        serviceType: String(r.service_type || ''),
        items: String(r.items || ''),
        address: String(r.elder_addr || ''),
        plannedAt: String(r.planned_at || r.created_at || ''),
        status: s,
        statusText: STATUS_TEXT[s] || s
      };
    });
    const summary = (data && data.summary) || {};
    if (!tasks.length) {
      return {
        isError: false,
        content: [{ type: 'text', text: '当前没有待办的助老服务任务（待打卡/服务中均为空）。请如实告知用户，并引导点击下方卡片进入员工任务页查看全部工单。' }],
        structuredContent: { tasks: [], total: 0, summary: { pending: Number(summary.pending) || 0, serving: Number(summary.serving) || 0 } },
        handoff: () => ({ query: '', payload: { tasks: [] } })
      };
    }
    const brief = tasks.slice(0, 8).map(function (t) { return `${t.elderName}·${t.items || t.serviceType}（${t.statusText}）`; }).join('；');
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `当前共有 ${tasks.length} 条待办服务任务：${brief}${tasks.length > 8 ? ' 等' : ''}。请先直接告诉用户有几条待办、分别是哪位老人、什么服务、什么状态；用户要办理某一条时，可调用 submitServiceTaskResult（taskId + action）。点击下方卡片进入员工任务页。`
      }],
      structuredContent: {
        tasks: tasks, total: tasks.length,
        summary: { pending: Number(summary.pending) || 0, accepted: Number(summary.accepted) || 0, serving: Number(summary.serving) || 0, doneToday: Number(summary.done_today) || 0 }
      },
      handoff: () => ({ query: '', payload: { tasks: tasks, total: tasks.length } })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(notice('未能查看待办任务：查看待办服务任务需要员工身份登录（本次未查询到任何任务）。请如实告知用户需先用员工账号登录，并引导点击下方卡片进入员工任务页登录后查看；禁止编造任务内容。'), {
        handoff: () => ({ query: '', payload: {} })
      });
    }
    return Object.assign(err('查询待办服务任务失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入员工任务页查看。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
}

module.exports = getServiceTasks;
