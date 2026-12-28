// 场景#20261204-03 · WXML/WXSS 契约 + 按钮样式/感官可程序化扫描
// 这里只做"静态契约"，不冒充真机渲染：
//   ① WXML 标签配对、禁用 HTML 标签
//   ② WXML 事件绑定的方法在页面 JS 里真存在（防"按了没反应"）
//   ③ WXML 引用的本地图片文件真存在（防破图）
//   ④ 事件元素上的 class 有 WXSS 定义（防按钮样式丢失）
//   ⑤ 极小字号 / 过小点击目标 / 通配符选择器等感官风险扫描
// 真机像素对比、系统授权弹窗、触摸手感只能人眼确认，本文件不覆盖。
const fs = require('fs')
const path = require('path')
const ROOT = path.resolve(__dirname, '..')
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const appJson = JSON.parse(read('app.json'))
const routes = appJson.pages.concat((appJson.subpackages || appJson.subPackages || []).reduce((a, s) => a.concat((s.pages || []).map(p => s.root.replace(/\/$/, '') + '/' + p)), []))

let fail = 0
function ok(cond, label) {
  console.log((cond ? '[PASS] ' : '[FAIL] ') + label)
  if (!cond) fail++
}
function warn(label) { console.log('[WARN] ' + label) }
function list(arr, n) {
  const lim = n || 12
  return arr.length ? '：\n    ' + arr.slice(0, lim).join('\n    ') + (arr.length > lim ? '\n    …共 ' + arr.length + ' 处' : '') : ''
}
function stripWxml(src) {
  return src.replace(/<!--[\s\S]*?-->/g, '').replace(/\{\{[\s\S]*?\}\}/g, '')
}
const VOID_TAGS = new Set(['image', 'input', 'import', 'include', 'wxs', 'slot', 'br', 'hr', 'icon'])

function tagErrors(wxml, label) {
  const errs = [], stack = []
  const re = /<\s*(\/?)\s*([a-zA-Z][\w-]*)([^>]*)>/g
  let m
  while ((m = re.exec(wxml))) {
    const close = m[1] === '/', tag = m[2].toLowerCase(), attrs = m[3] || ''
    if (VOID_TAGS.has(tag) || /\/$/.test(attrs.trim())) continue
    if (!close) stack.push(tag)
    else {
      const top = stack.pop()
      if (top !== tag) errs.push(label + ' 标签错配 </' + tag + '> 对应 <' + top + '>')
    }
  }
  if (stack.length) errs.push(label + ' 未闭合标签 <' + stack.join('>, <') + '>')
  return errs
}

// 可独立调用的检查函数：反向验证直接用坏输入调用，证明断言真会红
function missingHandlers(wxml, js) {
  const out = [], seen = new Set()
  const re = /\b(bind|catch):?([a-zA-Z][\w-]*)\s*=\s*"([^"]+)"/g
  let m
  while ((m = re.exec(wxml))) {
    const h = m[3].trim()
    if (!h || /[\s'"]/.test(h) || seen.has(h)) continue
    seen.add(h)
    const esc = h.replace(/[$]/g, '\\$')
    const exists = new RegExp('(^|[\\s,{])' + esc + '\\s*\\(').test(js)
      || new RegExp('(^|[\\s,{])' + esc + '\\s*:').test(js)
    if (!exists) out.push(h)
  }
  return out
}
function tinyFonts(css) {
  const out = []
  const re = /font-size\s*:\s*(\d+(?:\.\d+)?)rpx/g
  let m
  while ((m = re.exec(css))) if (Number(m[1]) < 20) out.push(m[0])
  return out
}
// 只有"可点元素"才检查点击目标；纯图标（*-img / *-icon）不是点击目标
// 静态 class 没写样式 = 样式丢失风险；动态前缀（status-/theme- 等）由具体后缀规则覆盖，不算
function missingStaticClasses(wxml, defined) {
  const out = []
  const s = stripWxml(wxml)
  // 前置 (?<![-\w]) 排除 hover-class：hover-class="none" 里的 class="none" 不是静态样式类
  const re = /(?<![-\w])class\s*=\s*"([^"]*)"/g
  let m
  while ((m = re.exec(s))) {
    m[1].split(/\s+/).forEach(c => {
      if (!c || defined.has(c) || /[^a-zA-Z0-9_-]/.test(c) || /-$/.test(c)) return
      out.push(c)
    })
  }
  return out
}
// hover-class 写在 WXML 上但 WXSS 没定义 = 按下去没反馈（适老化硬缺陷）
function missingHoverClasses(wxml, css) {
  const out = [], seen = new Set()
  const re = /hover-class\s*=\s*"([^"]*)"/g
  let m
  while ((m = re.exec(wxml))) {
    m[1].split(/\s+/).forEach(c => {
      if (!c || c === 'none' || seen.has(c) || new RegExp('\\.' + c + '\\b').test(css)) return
      seen.add(c)
      out.push(c)
    })
  }
  return out
}
function tappedClasses(wxml) {
  const out = new Set()
  const re = /<[a-zA-Z][\w-]*([^>]*)>/g
  let m
  while ((m = re.exec(wxml))) {
    const a = m[1] || ''
    if (!/\b(?:bind|catch):?tap\s*=/.test(a)) continue
    const c = (a.match(/\bclass\s*=\s*"([^"]*)"/) || [])[1]
    if (!c) continue
    c.split(/\s+/).forEach(x => { if (x && /^[a-zA-Z][\w-]*$/.test(x)) out.add(x) })
  }
  return out
}

function main() {
  console.log('\n===== A. WXML 结构（' + routes.length + ' 页）=====')
  const structErrs = [], htmlErrs = []
  routes.forEach(r => {
    const wxml = stripWxml(read(r + '.wxml'))
    tagErrors(wxml, r).forEach(e => structErrs.push(e))
    const html = wxml.match(/<\s*\/?\s*(?:div|span|p|h[1-6]|ul|li|table|tr|td|a|button)(?=[\s/>])/gi) || []
    html.filter(t => !/button/i.test(t)).forEach(t => htmlErrs.push(r + ' 使用 HTML 标签 ' + t))
  })
  ok(structErrs.length === 0, 'A1 WXML 标签配对正确' + list(structErrs))
  ok(htmlErrs.length === 0, 'A2 WXML 未使用 HTML 标签' + list(htmlErrs))

  console.log('\n===== B. 事件绑定 → 页面方法（防"按了没反应"）=====')
  const bindErrs = []
  routes.forEach(r => {
    missingHandlers(stripWxml(read(r + '.wxml')), read(r + '.js')).forEach(h => bindErrs.push(r + ' → ' + h))
  })
  ok(bindErrs.length === 0, 'B1 所有 WXML 事件在页面 JS 有对应方法' + list(bindErrs))

  console.log('\n===== C. 本地图片资源（防破图）=====')
  const imgErrs = []
  routes.forEach(r => {
    const wxml = read(r + '.wxml'), dir = path.dirname(r)
    const re = /\bsrc\s*=\s*"([^"]+)"/g
    let m
    while ((m = re.exec(wxml))) {
      const src = m[1].trim()
      if (!src || /^(\{\{|https?:|data:|cloud:|\/api\/|\/res\/)/.test(src)) continue
      if (!/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(src)) continue
      const base = src.charAt(0) === '/' ? path.join(ROOT, src) : path.resolve(ROOT, dir, src)
      if (!fs.existsSync(base)) imgErrs.push(r + ' → ' + src)
    }
  })
  ok(imgErrs.length === 0, 'C1 WXML 引用的本地图片都存在' + list(imgErrs))

  console.log('\n===== D. class 样式覆盖（防样式丢失）=====')
  const allWxss = []
  function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(e => {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.wxss$/.test(e.name)) allWxss.push({ file: path.relative(ROOT, p), css: fs.readFileSync(p, 'utf8') })
    })
  }
  walk(ROOT)
  const cssText = allWxss.map(x => x.css).join('\n')
  const defined = new Set()
  const classRe = /\.([a-zA-Z][\w-]*)/g
  let cm
  while ((cm = classRe.exec(cssText))) defined.add(cm[1])
  const classErrs = [], actionErrs = []
  routes.forEach(r => {
    const raw = read(r + '.wxml')
    const wxml = stripWxml(raw)
    missingStaticClasses(raw, defined).forEach(c => classErrs.push(r + ' → .' + c))
    const tapped = tappedClasses(wxml)
    const re = /\bclass\s*=\s*"([^"]*)"/g
    let m
    while ((m = re.exec(wxml))) {
      const classes = m[1].split(/\s+/).filter(Boolean)
      const tagStart = wxml.lastIndexOf('<', m.index)
      const tagAttrs = (wxml.slice(tagStart).match(/^<[^>]*>/) || [''])[0]
      const hasInlineStyle = /\bstyle\s*=/.test(tagAttrs)
      const hasSiblingStyle = classes.some(c => defined.has(c))
      classes.forEach(c => {
        if (!c || defined.has(c) || /[^a-zA-Z0-9_-]/.test(c) || /-$/.test(c)) return
        // 只有「可点元素 + 无内联样式 + 没有同元素其他已定义类兜底」才算样式丢失
        if (tapped.has(c) && !hasInlineStyle && !hasSiblingStyle) actionErrs.push(r + ' → .' + c)
      })
    }
  })
  ok(classErrs.length === 0, 'D1 全部静态 class 都有 WXSS 定义' + list(classErrs, 100))
  ok(actionErrs.length === 0, 'D2 可点元素/按钮 class 均有 WXSS 定义' + list(actionErrs))
  const hoverErrs = []
  routes.forEach(r => missingHoverClasses(read(r + '.wxml'), cssText).forEach(c => hoverErrs.push(r + ' → hover-class="' + c + '"')))
  ok(hoverErrs.length === 0, 'D3 所有 hover-class 都有按压反馈样式' + list(hoverErrs))

  console.log('\n===== E. 按钮/字号感官风险扫描 =====')
  const tinyFont = [], tinyTap = [], wildcards = []
  allWxss.forEach(x => {
    tinyFonts(x.css).forEach(s => tinyFont.push(x.file + ' → ' + s))
    let m
    const tre = /\.([a-zA-Z][\w-]*)\s*\{([^}]*)\}/g
    while ((m = tre.exec(x.css))) {
      const cls = m[1]
      if (!/(btn|button|tap|action)/.test(cls) || /icon|img/.test(cls)) continue
      const h = (m[2].match(/height\s*:\s*(\d+(?:\.\d+)?)rpx/) || [])[1]
      if (h && Number(h) < 56) tinyTap.push(x.file + ' → .' + cls + ' height:' + h + 'rpx')
    }
    if (/(^|\})\s*\*\s*\{/.test(x.css)) wildcards.push(x.file)
  })
  ok(tinyFont.length === 0, 'E1 无小于 20rpx 的极小字号' + list(tinyFont))
  ok(tinyTap.length === 0, 'E2 按钮点击目标高度不低于 56rpx' + list(tinyTap))
  ok(wildcards.length === 0, 'E3 WXSS 未使用通配选择器 *' + list(wildcards))

  console.log('\n===== F. 反向验证（坏契约必须变红）=====')
  ok(missingHandlers('<view bindtap="notDefined">x</view>', 'Page({ data: {} })').indexOf('notDefined') >= 0,
    'F1 反向验证：WXML 绑定未定义方法时 B1 会红')
  ok(tinyFonts('.x{ font-size: 18rpx; }').length === 1, 'F2 反向验证：18rpx 极小字号时 E1 会红')
  ok(tinyFonts('.x{ font-size: 22rpx; }').length === 0, 'F3 修复后字号断言恢复绿')
  ok(missingHoverClasses('<view hover-class="ghost-feedback">x</view>', '.real{}').indexOf('ghost-feedback') >= 0,
    'F4 反向验证：hover-class 缺样式时 D3 会红')
  ok(missingStaticClasses('<view class="ghost-class">x</view>', new Set(['real'])).indexOf('ghost-class') >= 0,
    'F5 反向验证：静态 class 缺样式时 D1 会红')

  console.log(fail ? ('\nFAIL=' + fail) : '\nALL PASS')
  process.exit(fail ? 1 : 0)
}

main().catch(e => { console.error('[FATAL]', e); process.exit(1) })
