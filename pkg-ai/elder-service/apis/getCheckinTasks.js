// 原子接口：查看签到工作台每日任务列表（每日打卡任务与进度）
// 场景：志愿者或老人在签到工作台查看平台每日发布的打卡与任务，完成附加打卡任务后累积服务时长与积分。
// 数据源：GET /api/points/rules + /api/points/reward-config + GET /api/time-bank/info（私有，取今日签到状态）
const { apiGet, apiGetPrivate, err } = require('./_request.js');

async function getCheckinTasks() {
  try {
    const [rulesRes, cfgRes, infoRes] = await Promise.all([
      apiGet('/api/points/rules', { noToken: true }).catch(function () { return null; }),
      apiGet('/api/points/reward-config', { noToken: true }).catch(function () { return null; }),
      apiGetPrivate('/api/time-bank/info').catch(function () { return null; })
    ]);
    const raw = Array.isArray(rulesRes) ? rulesRes : ((rulesRes && (rulesRes.list || rulesRes.rules)) || []);
    const enabled = raw.filter(function (r) { return r.status == null || r.status === 1; });
    const tasks = enabled.filter(function (r) { return !/兑换|核销|redeem/i.test((r.rule_name || '') + (r.rule_code || '')); }).slice(0, 12).map(function (r) {
      return {
        taskName: String(r.rule_name || r.rule_code || ''),
        points: Number(r.points || 0),
        unit: String(r.unit || (/order/.test(String(r.rule_type || '')) ? '分/元' : '分')),
        description: String(r.description || '')
      };
    });
    const info = infoRes || {};
    const signedToday = !!info.checked;
    const result = {
      tasks: tasks,
      total: tasks.length,
      signedToday: signedToday,
      consecutiveDays: Number(info.consecutive_days || 0),
      points: Number(info.points || 0),
      dailySignPoints: 5,
      pointsPerYuan: Number(cfgRes && cfgRes.point_per_yuan) || 10
    };
    const brief = tasks.slice(0, 6).map(function (t) { return `${t.taskName}+${t.points}${t.unit}`; }).join('、');
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `今日签到状态：${signedToday ? '已签到（连续 ' + result.consecutiveDays + ' 天）' : '未签到（每日签到 +5 积分）'}。当前可参与的打卡任务：${brief} 等 ${tasks.length} 项。要完成附加打卡任务可调用 submitExtraCheckinTask；每日签到领积分可调用 claimCheckinPoints。点击下方卡片进入获取积分页查看全部任务。`
      }],
      structuredContent: result,
      handoff: () => ({ query: '', payload: result }) // 2026-12-29：不切「积分怎么用」，落获取积分页看签到与任务
    };
  } catch (e) {
    return Object.assign(err('查看签到任务失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入获取积分页查看任务列表。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
}

module.exports = getCheckinTasks;
