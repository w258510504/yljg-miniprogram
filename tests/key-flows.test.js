// 场景#20261204-04 · 关键交互流程测试
// 守的是四件事：
//   ① 报平安：点击/长按都直接签到，+5，不跳二级页，已签不重复发
//   ② SOS：轻点只提示；长按成功发求助并只在成功后开启监测；失败给重试/120
//   ③ 免输码邀请：链接进入注册后自动绑定，注册双方各 60 的口径不丢
//   ④ 反向验证：把关键代码改坏，断言必须真红
const fs = require('fs')
const path = require('path')
const { loadPage } = require('./page-harness.js')
const ROOT = path.resolve(__dirname, '..')
const wait = ms => new Promise(r => setTimeout(r, ms))

let fail = 0
function ok(cond, label) {
  console.log((cond ? '[PASS] ' : '[FAIL] ') + label)
  if (!cond) fail++
}
function stub(rel, exportsObj) {
  const p = require.resolve(rel)
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj }
  return () => { delete require.cache[p] }
}
function baseApi(extra) {
  const noop = () => Promise.resolve({})
  return Object.assign({
    request: noop, get: noop, post: noop, put: noop,
    requestSubscribeMessage: noop, reportWeRun: noop,
    getPoints: noop, getPointsRules: noop, getRewardConfig: noop,
    trackEvent: noop, feedList: noop, getPeaceSigninStatus: () => Promise.resolve({ signedToday: false, continuousDays: 1 }),
    getTodayStatus: () => Promise.resolve({ signed: false }),
  }, extra || {})
}

async function main() {
  console.log('\n===== A. 报平安：一键签到 +5、不跳页 =====')
  {
    const calls = { sign: 0 }
    const unApi = stub('../utils/api.js', baseApi({
      peaceSignin: () => { calls.sign++; return Promise.resolve({ points: 5, balance: 105 }) },
    }))
    const unDay = stub('../utils/daily-checkin.js', { getTodayStatus: () => Promise.resolve({ signed: false }) })
    const unLoc = stub('../utils/location-report.js', { start() {}, stop() {}, isRunning: () => false })
    const h = loadPage('home', { authSetting: {} })
    h.page.loadData = () => {}
    h.page.data.points = 100
    h.page.data.todayPoints = 0
    h.page.onPeaceTap()
    await wait(30)
    ok(calls.sign === 1, 'A1 点击报平安立即提交签到')
    ok(h.page.data.srGot === 5 && h.page.data.points === 105, 'A2 签到 +5 并更新总分')
    ok(h.page.data.showSignResult === true, 'A3 弹出统一签到结果，不停在死胡同')
    ok(h.navs.length === 0, 'A4 不跳二级页面')
    h.page.data.peaceSignedToday = true
    h.page.onPeaceLongPress()
    await wait(20)
    ok(calls.sign === 1 && h.page.data.srAlready === true, 'A5 已签到时长按也不重复发分')
    unApi(); unDay(); unLoc()
  }

  console.log('\n===== B. SOS：轻点提示 / 长按成功 / 失败反馈 =====')
  {
    const unApi = stub('../utils/api.js', baseApi({
      sendEmergencyAlert: () => Promise.resolve({ alert_id: 901, message: '求助已发出' }),
    }))
    const locCalls = []
    const unLoc = stub('../utils/location-report.js', {
      start: (...a) => locCalls.push(['start', ...a]), stop: () => locCalls.push(['stop']), isRunning: () => false,
    })
    const h = loadPage('home', { authSetting: {} })
    h.page.loadData = () => {}
    h.page.onSosTap()
    ok(h.toasts.some(t => /长按 3 秒/.test(t)), 'B1 轻点只提示长按，不误发求助')
    h.page.getEmergencyLocation = () => Promise.resolve(null)
    await h.page.sendEmergencyAlertDirect()
    await wait(900) // 状态页跳转在成功提示后 800ms 触发
    ok(h.toasts.some(t => /求助已发出/.test(t)), 'B2 长按成功后明确提示')
    ok(h.loading.shows >= 1 && h.loading.hides >= 1, 'B3 发送中 loading 成对关闭')
    ok(locCalls.some(c => c[0] === 'start'), 'B4 报警成功后才启动老人端定位监测')
    ok(h.navs.some(u => /status\?alertId=901/.test(u)), 'B5 成功后进入求助状态页')
    unApi(); unLoc()
  }
  {
    const unApi = stub('../utils/api.js', baseApi({
      sendEmergencyAlert: () => Promise.reject(new Error('服务端异常')),
    }))
    const unLoc = stub('../utils/location-report.js', { start() {}, stop() {}, isRunning: () => false })
    const h = loadPage('home', { authSetting: {} })
    h.page.loadData = () => {}
    h.page.getEmergencyLocation = () => Promise.resolve(null)
    h.page.onSosLongPress && h.page.onSosLongPress() // 只验证不会抛，真正的断言看失败分支
    if (h.page._sosHoldTimer) { clearInterval(h.page._sosHoldTimer); h.page._sosHoldTimer = null }
    await h.page.sendEmergencyAlertDirect()
    ok(h.modals.length > 0 && /重试发送/.test(h.modals[h.modals.length - 1].confirmText || ''),
      'B6 发送失败给「重试发送」弹窗')
    ok(h.modals[h.modals.length - 1].cancelText === '拨打120', 'B7 失败弹窗保留拨打120兜底')
    unApi(); unLoc()
  }

  console.log('\n===== C. 免输码：链接注册后自动绑定 =====')
  {
    const binds = []
    const unApi = stub('../utils/api.js', baseApi({
      viralInviteBind: (uid, ch) => { binds.push([uid, ch]); return Promise.resolve({ registerPoints: 60 }) },
    }))
    const h = loadPage('login', { authSetting: {} })
    h.page.setData({ viralPendingInvite: null })
    global.wx.setStorageSync('viralPendingInvite', { uid: 'YL4T3QL5', ch: 'group' })
    h.page._goHomeAfterLogin(10)
    await wait(60)
    ok(binds.length === 1 && binds[0][0] === 'YL4T3QL5' && binds[0][1] === 'group', 'C1 分享链接进入后自动绑定邀请关系')
    ok(h.toasts.some(t => /60积分已冻结/.test(t)), 'C2 展示注册各 60 的统一口径')
    ok(global.wx.getStorageSync('viralPendingInvite') === undefined, 'C3 绑定成功后清理待绑定凭证')
    ok(h.navs.some(u => /landing\?uid=YL4T3QL5/.test(u)), 'C4 回到落地页而非让用户手输码')
    unApi()
  }

  console.log('\n===== D. 反向验证（改坏代码断言必须红）=====')
  {
    const src = fs.readFileSync(path.join(ROOT, 'pages/home/home.js'), 'utf8')
    const bad = src.replace('const got = Number((res && res.points) || 5);', 'const got = Number((res && res.points) || 50);')
    ok(bad !== src, 'D1 报平安分值病灶锚点可定位')
    const tmp = path.join(__dirname, '__tmp_broken_flow.js')
    fs.writeFileSync(tmp, bad.replace(/require\('\.\.\/\.\.\/utils\//g, "require('../utils/"))
    try {
      const unApi = stub('../utils/api.js', baseApi({
        peaceSignin: () => Promise.resolve({}),
      }))
      const unDay = stub('../utils/daily-checkin.js', { getTodayStatus: () => Promise.resolve({ signed: false }) })
      const unLoc = stub('../utils/location-report.js', { start() {}, stop() {} })
      const h = loadPage('__broken__', { pageFile: tmp, authSetting: {} })
      h.page.loadData = () => {}
      h.page.data.points = 100
      h.page.onPeaceTap()
      await wait(30)
      ok(h.page.data.srGot !== 5, 'D2 病灶下 A2 断言确实会红（错误分值被抓住）')
      unApi(); unDay(); unLoc()
    } finally {
      fs.unlinkSync(tmp)
    }
  }

  console.log(fail ? ('\nFAIL=' + fail) : '\nALL PASS')
  process.exit(fail ? 1 : 0)
}

main().catch(e => { console.error('[FATAL]', e); process.exit(1) })
