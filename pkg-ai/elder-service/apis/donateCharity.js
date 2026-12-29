// 原子接口：查看公益项目并提交公益捐赠（时间/积分爱心捐赠）
// 场景：用户进入公益专区浏览公益项目，选定项目后捐赠个人服务时长/爱心积分，形成公益捐赠记录。
// 动作：POST /api/charity/donate（私有，需登录）；未指定项目时返回可参与的项目列表供选择。
const { apiGet, apiPostPrivate, err, notice } = require('./_request.js');

function genReqId() { return 'ai' + Date.now() + Math.floor(Math.random() * 9000 + 1000); }

async function donateCharity({ projectId, projectName, points, remark } = {}) {
  let pid = Number(projectId) || 0;
  let projects = [];
  try {
    let names = String(projectName || '').trim();
    if (!pid) {
      try {
        const pj = await apiGet('/api/charity/projects', { noToken: true });
        projects = (Array.isArray(pj) ? pj : ((pj && (pj.list || pj.projects)) || [])).slice(0, 20).map(function (p) {
          return { projectId: Number(p.id), name: String(p.name || ''), subtitle: String(p.subtitle || ''), minPoints: Number(p.minPoints != null ? p.minPoints : (p.min_points || 0)), maxPoints: Number(p.maxPoints != null ? p.maxPoints : (p.max_points || 0)), suggestPoints: Number(p.suggestPoints != null ? p.suggestPoints : (p.suggest_points || 0)) };
        });
        if (names) {
          const hit = projects.find(function (p) { return p.name.indexOf(names) >= 0 || names.indexOf(p.name) >= 0 || (p.subtitle && p.subtitle.indexOf(names) >= 0); });
          if (hit) { pid = hit.projectId; projects = [hit]; }
        }
      } catch (e) { /* 项目列表取不到时按缺少项目处理 */ }
    }
    if (!pid) {
      const brief = projects.slice(0, 6).map(function (p) { return `${p.name}（${p.minPoints}~${p.maxPoints}积分）`; }).join('、');
      return Object.assign(notice(`请先选定要捐赠的公益项目：${brief || '当前暂无可参与项目'}。告诉我项目名和你愿意捐赠的积分数（如 10 积分），我再帮你提交；禁止编造项目。`), {
        handoff: () => ({ query: '', payload: { projects: projects } })
      });
    }
    const pts = Math.floor(Number(points) || 0);
    if (!(pts > 0)) {
      return Object.assign(notice('缺少捐赠积分数量（points）。请向用户确认愿意捐赠多少积分（公益捐赠使用积分/爱心值），禁止编造数量。'), {
        handoff: () => ({ query: '', payload: { projectId: pid } })
      });
    }
    const data = (await apiPostPrivate('/api/charity/donate', { projectId: pid, points: pts, remark: String(remark || '').slice(0, 200), reqId: genReqId() })) || {};
    const result = {
      donated: true,
      projectId: pid,
      points: Number(data.points || pts),
      balance: data.balance != null ? Number(data.balance) : undefined,
      recordId: Number(data.id || data.recordId || 0) || undefined,
      message: String(data.message || '爱心捐赠成功')
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `爱心捐赠已提交成功：为公益项目捐赠 ${result.points} 积分${result.balance != null ? '，当前剩余积分 ' + result.balance + ' 分' : ''}。感谢您的爱心！点击下方卡片可查看公益项目进展与捐赠记录。`
      }],
      structuredContent: result,
      handoff: () => ({ query: '', payload: result })
    };
  } catch (e) {
    if (e && e.authText) return err(e.authText);
    if (e && e.code === 401) return err('公益捐赠需要先登录。请引导用户点击下方卡片进入公益专区登录后捐赠。禁止声称已捐赠。');
    return Object.assign(notice('公益捐赠未能完成：' + (e && e.message || '未知错误') + '（本次未捐赠，积分未扣）。请如实告知用户并引导点击下方卡片进入公益专区核对后重试；禁止声称已捐赠。'), {
      handoff: () => ({ query: '', payload: { projectId: pid || undefined } })
    });
  }
}

module.exports = donateCharity;
