// 原子接口：提交附加打卡任务完成（员工/志愿者打卡管理）
// 场景：志愿者或老人在签到工作台选择附加打卡任务并提交完成，获得对应服务时长奖励。
// 动作：POST /api/service-checkin/wb/manual-checkin（员工 token）
const { apiStaffPost, err, notice } = require('./_request.js');

function pad(n) { return n < 10 ? '0' + n : String(n); }
function nowStr() {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

async function submitExtraCheckinTask({ personName, elderName, serviceType, remark, checkAt } = {}) {
  let si = {}; try { si = wx.getStorageSync('staffInfo') || {}; } catch (e) {}
  const name = String(personName || si.name || '').trim();
  if (!name) {
    return err('缺少打卡人员姓名（personName）。请向用户确认是谁完成的打卡任务，或引导用员工账号登录后再提交；禁止编造人员。');
  }
  const type = String(serviceType || '').trim() || '其他';
  const body = {
    person_name: name.slice(0, 64),
    elder_name: String(elderName || '').slice(0, 64),
    service_type: type.slice(0, 32),
    check_at: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(String(checkAt || '')) ? String(checkAt) : nowStr(),
    remark: String(remark || '').slice(0, 300),
    problem: '',
    channel: 'miniprogram'
  };
  try {
    const data = (await apiStaffPost('/api/service-checkin/wb/manual-checkin', body)) || {};
    const result = {
      submitted: true,
      personName: name,
      serviceType: type,
      checkAt: body.check_at,
      recordId: Number(data.id || data.record_id || data.recordId || 0) || undefined,
      message: String(data.message || '打卡已记录')
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `附加打卡任务已提交：${name} 的「${type}」打卡已记录到服务台账（时间 ${body.check_at}），对应服务时长与积分将按平台规则累计入账（每日签到积分可在获取积分页查看）。请引导用户点击下方卡片进入打卡管理页查看记录。`
      }],
      structuredContent: result,
      handoff: () => ({ query: '', payload: result })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(notice('未能提交附加打卡：提交附加打卡任务需要员工/志愿者账号登录（本次未提交，也未记录任何数据）。请如实告知用户需先用员工账号登录，并引导点击下方卡片进入打卡管理页登录后再提交；禁止声称已打卡。'), {
        handoff: () => ({ query: '', payload: {} })
      });
    }
    return Object.assign(err('提交附加打卡任务失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入打卡管理页办理。禁止声称已打卡。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
}

module.exports = submitExtraCheckinTask;
