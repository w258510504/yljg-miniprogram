// 原子接口：查看时间存折（服务时长余额 + 收支明细）
// 场景：用户查看时间存折中存储服务时长的余额与收支明细，了解时长累积与使用情况。
// 数据源：GET /api/time-bank/info（余额/今日积分/连续签到）+ GET /api/time-bank/records（积分/时长收支明细）
const { apiGetPrivate, err } = require('./_request.js');

function pickBalance(info) {
  const keys = ['time_balance', 'service_hours', 'hours', 'total_hours', 'balance_hours', 'volunteer_hours'];
  for (let i = 0; i < keys.length; i++) {
    const v = info[keys[i]];
    if (v != null && isFinite(Number(v))) return Number(v);
  }
  return null;
}

async function getTimePassbook() {
  try {
    const [infoRes, recRes] = await Promise.all([
      apiGetPrivate('/api/time-bank/info').catch(function () { return null; }),
      apiGetPrivate('/api/time-bank/records?page=1&pageSize=20').catch(function () { return null; })
    ]);
    if (!infoRes && !recRes) {
      return err('读取时间存折失败。请引导用户点击下方卡片进入时间存折页查看。禁止编造时长或明细。');
    }
    const info = infoRes || {};
    const raw = (recRes && (recRes.list || recRes.records || recRes.items)) || (Array.isArray(recRes) ? recRes : []);
    const records = (Array.isArray(raw) ? raw : []).slice(0, 30).map(function (r) {
      return {
        recordId: Number(r.id),
        type: String(r.type || ''),
        amount: Number(r.amount || 0),
        balance: Number(r.balance || 0),
        source: String(r.source || r.remark || ''),
        remark: String(r.remark || ''),
        createdAt: String(r.created_at || r.createdAt || '')
      };
    });
    const hours = pickBalance(info);
    const result = {
      hoursBalance: hours != null ? Number(hours) : undefined,
      points: Number(info.points || 0),
      todayPoints: Number(info.today_points || info.todayPoints || 0),
      consecutiveDays: Number(info.consecutive_days || info.consecutiveDays || 0),
      signedToday: !!info.checked,
      records: records,
      total: Number(recRes && (recRes.total || recRes.count)) || records.length
    };
    const brief = records.slice(0, 6).map(function (r) { return `${String(r.createdAt).slice(0, 10)} ${r.type === 'income' || r.amount > 0 ? '+' : ''}${r.amount}（${r.source || r.remark || '服务时长'}）`; }).join('；');
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `时间存折：${hours != null ? '存储服务时长余额 ' + hours + ' 小时，' : ''}积分 ${result.points} 分${result.consecutiveDays ? '，已连续签到 ' + result.consecutiveDays + ' 天' : ''}。${records.length ? '最近收支明细：' + brief + '。' : '暂无收支明细。'}请直接用 1～2 句话回答用户问到的余额或明细；点击下方卡片进入时间存折页查看完整记录。`
      }],
      structuredContent: result,
      handoff: () => ({ query: 'anchor=records', payload: result }) // 2026-12-29：进页面直接定位到积分/时长明细
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) return err('查看时间存折需要先登录。请引导用户点击下方卡片进入时间存折页登录后查看。禁止编造时长或明细。');
    return err('查询时间存折失败：' + (e && e.message || '未知错误') + '。请引导用户点击下方卡片进入时间存折页查看。');
  }
}

module.exports = getTimePassbook;
