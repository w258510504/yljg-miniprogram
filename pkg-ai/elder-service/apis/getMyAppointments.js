// 原子接口：查询我的预约（私有数据，需登录）
// 只做查询，取消/改约请在小程序页面内完成。
// 未登录时由 apiGetPrivate 走官方隐私授权卡片 + 手机号确认卡片完成登录后重试。
const { apiGetPrivate, err } = require('./_request.js');

async function getMyAppointments({ status } = {}) {
  try {
    let url = '/api/appointments?page=1&pageSize=10';
    if (status) url += '&status=' + encodeURIComponent(status);
    const data = await apiGetPrivate(url);

    const list = Array.isArray(data)
      ? data
      : (data && (data.list || data.appointments || data.items)) || [];

    if (!list.length) {
      return {
        isError: false,
        content: [{
          type: 'text',
          text: '当前没有查询到预约记录。请如实告知用户暂无预约，并引导其点击小程序卡片进入预约页，挑选服务后预约。禁止编造预约信息。'
        }],
        structuredContent: { appointments: [], total: 0 },
        handoff: () => ({ query: '', payload: {} })
      };
    }

    const appts = list.slice(0, 10).map(function (a) {
      return {
        appointmentId: a.id,
        serviceName: a.serviceName || a.service_name || (a.service && a.service.name) || '',
        date: a.serviceDate || a.service_date || a.date || '',
        time: a.serviceTime || a.service_time || a.time || '',
        status: a.statusText || a.status_text || a.status || ''
      };
    });

    return {
      isError: false,
      content: [{
        type: 'text',
        text: `已查到 ${list.length} 条预约记录。请用简短的话概括，并引导用户点击下方小程序卡片进入预约页查看完整信息或管理预约。禁止用纯文本逐条罗列预约详情，禁止在本接口里执行取消或改约。`
      }],
      structuredContent: { appointments: appts, total: list.length },
      handoff: () => ({ query: '', payload: { appointments: appts } })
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
