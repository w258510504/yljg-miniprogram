// 场景#20261204-01 · 授权流程改造定向回归
// 守的是四件事：
//   ① 缓存有完整生命周期（读写/更新/TTL/版本/失效）
//   ② 老人端未报警不监测定位、不获取位置
//   ③ 一次性设置卡片完成后不再提示
//   ④ 权限配置一项未减
// 只跑本次需求相关用例，不做全盘回归。
const { loadPage } = require('./page-harness.js')
const Module = require('module')
const fs = require('fs')
const path = require('path')
const wait = ms => new Promise(r => setTimeout(r, ms))
const ROOT = path.resolve(__dirname, '..')
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')

let fail = 0
function ok(cond, label) {
  console.log((cond ? '[PASS] ' : '[FAIL] ') + label)
  if (!cond) fail++
}

// 老人端定位监测：用 require.cache 预置桩，观测 start/stop 调用
const locPath = require.resolve('../utils/location-report.js')
function stubLoc(calls) {
  require.cache[locPath] = {
    id: locPath, filename: locPath, loaded: true,
    exports: {
      start: (...a) => { calls.push(['start', ...a]) },
      stop: () => { calls.push(['stop']) },
      isRunning: () => false, getType: () => '', getLocation: () => {},
    },
  }
}

// 组件测试：捕获 Component 定义后手工驱动生命周期
function loadCard() {
  let def = null
  const orig = global.Component
  global.Component = d => { def = d }
  const p = require.resolve('../components/setup-card/setup-card.js')
  delete require.cache[p]
  require(p)
  global.Component = orig
  const inst = Object.assign({}, def, def.methods || {}, { data: JSON.parse(JSON.stringify(def.data)), properties: {} })
  inst.setData = function (o) { Object.keys(o).forEach(k => { this.data[k] = o[k] }) }
  return inst
}

// 替换 api 模块：订阅拒绝分支不能靠真网络，桩必须可控
function stubApi(exportsObj) {
  const p = require.resolve('../utils/api.js')
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj }
  return () => { delete require.cache[p] }
}

// 用坏源码造一个独立 cache 模块实例（Module._compile，不污染真文件）
function useBrokenCache(badSrc) {
  const p = require.resolve('../utils/cache.js')
  const m = new Module(p, null)
  m.filename = p
  m.paths = Module._nodeModulePaths(path.dirname(p))
  m._compile(badSrc, p)
  require.cache[p] = m
  return m.exports
}

async function main() {
  // 建立 global.wx（harness 自带 storage 桩）
  loadPage('home', { authSetting: {} })
  const cache = require('../utils/cache')

  console.log('\n===== A. 缓存机制完整 =====')
  cache.invalidate()
  cache.set('k1', { a: 1 }, { version: 1 })
  ok(cache.get('k1', { default: null }).a === 1, 'A1 缓存读写一致')
  ok(cache.has('k1') === true, 'A2 has 能识别有效缓存')

  cache.invalidate()
  cache.set('ttl_key', 'v', { ttl: 20 })
  await wait(40)
  ok(cache.get('ttl_key', { default: 'gone' }) === 'gone', 'A3 TTL 到期自动失效')

  cache.invalidate()
  cache.set('ver_key', 'old', { version: 1 })
  ok(cache.get('ver_key', { version: 2, default: 'gone' }) === 'gone', 'A4 版本变更旧缓存失效')

  cache.invalidate()
  cache.set('up_key', 1)
  cache.update('up_key', v => v + 1)
  ok(cache.get('up_key') === 2, 'A5 update 读-改-写正确')

  cache.invalidate()
  cache.set('a', 1); cache.set('b', 2)
  cache.invalidate(['a'])
  ok(cache.get('a', { default: 0 }) === 0 && cache.get('b') === 2, 'A6 批量失效只删指定 key')

  console.log('\n===== B. 老人端定位：未报警不监测 =====')
  {
    cache.invalidate()
    const calls = []
    stubLoc(calls)
    const h = loadPage('home', { authSetting: {} })
    h.page.data.isFamily = false
    h.page.startActivityGuard()
    ok(calls.length === 1 && calls[0][0] === 'stop', 'B1 未报警时只停止监测，不启动')
    ok(h.permCalls.getLocation.length === 0, 'B2 未报警时未获取定位')
  }
  {
    cache.invalidate()
    cache.set('sos_monitor_enabled', true, { ttl: 24 * 3600 * 1000, version: 1 })
    const calls = []
    stubLoc(calls)
    const h = loadPage('home', { authSetting: {} })
    h.page.data.isFamily = false
    h.page.startActivityGuard()
    ok(calls.length === 1 && calls[0][0] === 'start' && calls[0][1] === 'elder', 'B3 报警后进入可监测状态')
  }
  {
    cache.invalidate()
    cache.set('sos_monitor_enabled', true, { ttl: 20, version: 1 })
    await wait(40)
    const calls = []
    stubLoc(calls)
    const h = loadPage('home', { authSetting: {} })
    h.page.data.isFamily = false
    h.page.startActivityGuard()
    ok(calls[0] && calls[0][0] === 'stop', 'B4 监测标记到期后自动停止')
  }
  {
    cache.invalidate()
    const calls = []
    stubLoc(calls)
    const h = loadPage('home', { authSetting: {} })
    h.page.data.isFamily = true
    h.page.startActivityGuard()
    ok(calls.length === 0, 'B5 家属身份完全不触发定位监测')
  }

  console.log('\n===== C. 一次性设置卡片 =====')
  {
    cache.invalidate()
    const c = loadCard()
    c.properties.isElder = true
    c.lifetimes.attached.call(c)
    ok(c.data.visible === true, 'C1 首次进入显示卡片')
  }
  {
    cache.invalidate()
    const c = loadCard()
    c.lifetimes.attached.call(c)
    c.onSkip()
    ok(c.data.visible === false, 'C2 点「以后再说」卡片关闭')
    ok(cache.get('setup_card_done_v2', { version: 2 }) === true, 'C3 关闭时写入完成标记')
    const c2 = loadCard()
    c2.lifetimes.attached.call(c2)
    ok(c2.data.visible === false, 'C4 下次进入不再提示')
  }

  {
    // 用户拒绝订阅：卡片不能卡住、不能反复弹、不能上报未接受的模板
    cache.invalidate()
    const reported = []
    const unApi = stubApi({
      getWxTemplates: () => Promise.resolve({ list: [{ templateId: 'tpl1' }] }),
      subscribeMessage: () => Promise.resolve({ tpl1: 'reject' }),
      reportSubscribe: ids => reported.push(ids),
    })
    try {
      const c = loadCard()
      c.lifetimes.attached.call(c)
      await c.onSetup()
      ok(c.data.visible === false && c.data.setting === false, 'C5 订阅被拒绝时卡片照常结束、不卡住')
      ok(reported.length === 0, 'C6 拒绝的模板不上报')
      ok(cache.get('setup_card_done_v2', { version: 2 }) === true, 'C7 拒绝后也不再重复提示')
    } finally {
      unApi()
    }
  }

  console.log('\n===== D. 权限配置不减少 =====')
  function permOk(s) {
    const need = ['scope.userLocation', 'scope.record', 'scope.camera']
    const info = ['getLocation', 'chooseLocation', 'startLocationUpdate', 'onLocationChange']
    return need.every(k => s.permission && s.permission[k])
      && info.every(k => (s.requiredPrivateInfos || []).indexOf(k) >= 0)
  }
  const appJson = JSON.parse(read('app.json'))
  ok(permOk(appJson), 'D1 app.json 全部权限声明保留')

  console.log('\n===== E. 反向验证（真跑坏代码，断言必须变红）=====')
  {
    const src = read('utils/cache.js')
    const bad = src.replace(
      'if (entry.ttl > 0 && Date.now() - entry.t > entry.ttl) return false;',
      'if (entry.ttl > 0 && Date.now() - entry.t > entry.ttl) { /* 病灶：不失效 */ }'
    )
    ok(bad !== src, 'E1 缓存 TTL 病灶锚点可定位')
    const badCache = useBrokenCache(bad)
    badCache.invalidate()
    badCache.set('ttl_bad', 'v', { ttl: 20 })
    await wait(40)
    ok(badCache.get('ttl_bad', { default: 'gone' }) !== 'gone', 'E2 反向验证：去掉 TTL 判断后过期缓存仍可读')
    // 恢复真模块
    delete require.cache[require.resolve('../utils/cache.js')]
  }
  {
    const src = read('pages/home/home.js')
    // home.js 是 CRLF，锚点必须兼容 \r\n，否则反向验证会假失败
    const normalRe = /    const monitored = cache\.get\('sos_monitor_enabled', \{ default: false \}\);\r?\n    if \(monitored === true\) \{\r?\n      locReporter\.start\('elder', \{ foregroundOnly: true, silent: true \}\);\r?\n    \} else \{\r?\n      locReporter\.stop\(\);\r?\n    \}/
    const bad = src.replace(normalRe, "    locReporter.start('elder', { foregroundOnly: true, silent: true });")
    ok(bad !== src, 'E3 老人端定位病灶锚点可定位')
    const tmp = path.join(__dirname, '__tmp_broken_home.js')
    // 临时文件在 tests/ 下，相对 require 路径要退一级
    fs.writeFileSync(tmp, bad.replace(/require\('\.\.\/\.\.\/utils\//g, "require('../utils/"))
    try {
      const calls = []
      stubLoc(calls)
      const h = loadPage('home', { pageFile: tmp, authSetting: {} })
      h.page.data.isFamily = false
      h.page.startActivityGuard()
      ok(!(calls.length === 1 && calls[0][0] === 'stop'), 'E4 反向验证：病灶下未报警也启动监测，B1 断言确实会红')
    } finally {
      fs.unlinkSync(tmp)
    }
  }
  {
    const broken = JSON.parse(JSON.stringify(appJson))
    delete broken.permission['scope.camera']
    ok(permOk(broken) === false, 'E5 反向验证：删掉一项权限后 D1 断言确实变红')
  }

  console.log(fail ? ('\nFAIL=' + fail) : '\nALL PASS')
  process.exit(fail ? 1 : 0)
}

main().catch(e => { console.error('[FATAL]', e); process.exit(1) })
