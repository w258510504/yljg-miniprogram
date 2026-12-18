// 场景#20261204-02 · 小程序全量页面加载冒烟
// 守的是三件事：
//   ① app.json 里每个页面四件套齐全（JS/WXML/JSON/WXSS 允许 WXSS 缺省）
//   ② 每个页面能被 require，onLoad/onShow 不抛同步异常
//   ③ 加载过程中的异步 rejected promise 不逃逸（真机会白屏/卡死）
// 注意：Node 沙箱只能验"逻辑不炸"，不能验真机像素渲染；真机视觉另由人眼确认。
const fs = require('fs')
const path = require('path')
const { loadPage } = require('./page-harness.js')
const ROOT = path.resolve(__dirname, '..')
const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'))
const routes = appJson.pages.concat((appJson.subpackages || appJson.subPackages || []).reduce((a, s) => a.concat((s.pages || []).map(p => s.root.replace(/\/$/, '') + '/' + p)), []))
const wait = ms => new Promise(r => setTimeout(r, ms))

let fail = 0
function ok(cond, label) {
  console.log((cond ? '[PASS] ' : '[FAIL] ') + label)
  if (!cond) fail++
}

async function main() {
  console.log('\n===== A. 页面文件完整性（' + routes.length + ' 页）=====')
  const missing = []
  routes.forEach(r => {
    ['js', 'wxml', 'json'].forEach(ext => {
      if (!fs.existsSync(path.join(ROOT, r + '.' + ext))) missing.push(r + '.' + ext)
    })
  })
  ok(missing.length === 0, 'A1 全部注册页 JS/WXML/JSON 齐全' + (missing.length ? '：缺 ' + missing.join(', ') : ''))
  const tabMissing = (appJson.tabBar && appJson.tabBar.list || []).filter(t => routes.indexOf(t.pagePath) < 0)
  ok(tabMissing.length === 0, 'A2 tabBar 四个页面都在 pages 注册表中')

  console.log('\n===== B. 逐页加载 + onLoad/onShow（' + routes.length + ' 页）=====')
  const loadErrors = []
  const asyncErrors = []
  const onUnhandled = r => { asyncErrors.push((r && r.message) || String(r)) }
  process.on('unhandledRejection', onUnhandled)
  const savedLog = console.log
  for (const r of routes) {
    try {
      // 静音 onLoad 里故意打的"加载失败"日志：桩数据本就不是真业务数据，
      // 但异常不能被吞 —— 同步异常和 unhandledRejection 仍会进失败清单。
      console.log = () => {}
      const h = loadPage('__smoke__', { pageFile: path.join(ROOT, r + '.js'), authSetting: {} })
      const p = h.page
      if (typeof p.onLoad === 'function') await Promise.resolve(p.onLoad({}))
      if (typeof p.onShow === 'function') await Promise.resolve(p.onShow())
    } catch (e) {
      loadErrors.push(r + ' :: ' + ((e && e.message) || e))
    }
  }
  await wait(900) // 等异步链落地，捕获逃逸的 rejection
  console.log = savedLog
  process.removeListener('unhandledRejection', onUnhandled)
  ok(loadErrors.length === 0, 'B1 所有页面加载与 onLoad/onShow 无同步异常' + (loadErrors.length ? '：\n    ' + loadErrors.join('\n    ') : ''))
  ok(asyncErrors.length === 0, 'B2 页面加载无未捕获的异步异常' + (asyncErrors.length ? '：\n    ' + asyncErrors.slice(0, 8).join('\n    ') : ''))

  console.log('\n===== C. 反向验证（坏页面必须被冒烟抓住）=====')
  {
    const tmp = path.join(__dirname, '__tmp_broken_page.js')
    fs.writeFileSync(tmp, "require('./__not_exist_module__')\nPage({ data: {} })\n")
    let caught = false
    try {
      loadPage('__smoke__', { pageFile: tmp, authSetting: {} })
    } catch (e) {
      caught = /Cannot find module/.test(e.message)
    } finally {
      fs.unlinkSync(tmp)
    }
    ok(caught, 'C1 反向验证：坏页面 require 失败时 B1 断言确实会红')
  }

  console.log(fail ? ('\nFAIL=' + fail) : '\nALL PASS')
  process.exit(fail ? 1 : 0)
}

main().catch(e => { console.error('[FATAL]', e); process.exit(1) })
