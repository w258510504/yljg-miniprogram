// 页面逻辑沙箱：劫持模块加载 + 自建查询桩，用于自检交互逻辑
const Module = require('module')
const path = require('path')
const fs = require('fs')
const ROOT = path.resolve(__dirname, '..')   // D:/银龄管家小程序_新设计

// utils/config.js 是纯字面量对象（module.exports = { endpoint, publishableKey, loginMode }），
// 但它不能走 require 加载：见 loadPage 里 utils/config 拦截分支的说明（会递归爆栈）。
// 这里用 Module._compile 在独立缓存条目下求值一次，全局复用。
let REAL_CONFIG = null
function loadRealConfig() {
  if (REAL_CONFIG) return REAL_CONFIG
  const p = path.join(ROOT, 'utils/config.js')
  const m = new Module(p, null)
  m.filename = p
  m.paths = Module._nodeModulePaths(path.dirname(p))
  m._compile(fs.readFileSync(p, 'utf8'), p)
  REAL_CONFIG = m.exports
  return REAL_CONFIG
}

// 小程序沙盒文件模型（M5 用）。挂在 opts 上跨 getFileSystemManager 调用保持同一份状态，
// 让「写文件 → 列目录 → 删文件」形成真实闭环：
// 桩若只记录调用而不管状态，「旧文件到底删没删掉」永远测不出来。
function fsSandbox(opts) {
  const S = opts.__fs || (opts.__fs = { files: {} })
  return {
    list() { return Object.keys(S.files) },
    write(filePath) { S.files[String(filePath).split('/').pop()] = true },
    remove(filePath) {
      const name = String(filePath).split('/').pop()
      delete S.files[name]
    }
  }
}

function makeCloud(tables, log, opts) {
  const T = tables || {}
  const OPT = opts || {}
  // 链式查询对象：所有条件方法与 then 挂在同一个对象上，
  // 模拟 SDK 的 builder（每个条件方法返回自身，最后 .then() 落地）
  function q(t) {
    const o = {
      _w: {},
      _t: t,
      select(cols) {
        // 写操作（insert/update/upsert/delete）后面接 select() 才带
        // Prefer: return=representation，PostgREST 才会把行回给客户端；
        // 不接就回 201/204 空 body。这是 insert 拿不到新行 id 的根因，
        // 桩必须忠实模拟，否则会掩盖「以为修了其实没修」的 bug。
        if (o._w.INSERT || o._w.UPDATE || o._w.UPSERT || o._w.DELETE) o._w.__returning = true
        if (typeof cols === 'string' && cols && cols !== '*') {
          o._w.__cols = cols.split(',').map(s => s.trim()).filter(Boolean)
          // strictCols：表 schema 白名单。开了之后，select 点名表中不存在的列
          // 一律回 error —— 真实 PostgREST 遇未知列就是 400（整条查询失败），
          // 不是"裁成 undefined"。2026-10-13 场景#46 的坑：index.js 投影写了
          // projects 表没有的 customer_name，真机 400 全列表空白，而默认桩只会把
          // 字段裁成 undefined，页面照常渲染 —— 桩比真后端宽松 = 假绿。
          // 默认关：既有用例的种子行字段不全，开了会误伤。
          if (OPT.strictCols && OPT.strictCols[t]) {
            const bad = o._w.__cols.filter(c => OPT.strictCols[t].indexOf(c) < 0)
            if (bad.length) o._w.__badCols = bad
          }
        }
        return o
      },
      eq(k, v) { o._w[k] = v; return o },
      in(k, arr) { o._w['IN:' + k] = arr; return o },
      gte(k, v) { o._w['>=' + k] = v; return o },
      lte(k, v) { o._w['<=' + k] = v; return o },
      is(k, v) { o._w['ISNULL:' + k] = v; return o },
      not(k, op, v) { o._w['NOT:' + k] = v; return o },
      order(k, o2) { o._w['ORDER:' + k] = o2 && o2.ascending; return o },
      limit(n) { o._w.LIMIT = n; return o },
      // range(from, to)：from/to 均 0-based 且**含端点**（SDK 语义，
      // 见 node_modules/@tencent-ai/workbuddy-cloud-sdk/lib/miniprogram.js 的
      // range：offset=from、limit=to-from+1）。
      //
      // 必须忠实实现：M4 修的就是「分页拉全量」，桩若忽略 offset，
      // 每页都回同一批数据 —— 既测不出真分页，也测不出「忘加分页导致静默截断」
      // 这个原始 bug（旧代码用的是 .limit()，所以 limit 也一并做成忠实的）。
      range(from, to) { o._w.RANGE = { from: from, to: to }; return o },
      maybeSingle() { o._w.SINGLE = true; return o },
      insert(v) { o._w.INSERT = v; if (log) log.push({ op: 'insert', table: t, v }); return o },
      update(v) { o._w.UPDATE = v; if (log) log.push({ op: 'update', table: t, v, where: { ...o._w }, wRef: o._w }); return o },
      upsert(v) { o._w.UPSERT = v; if (log) log.push({ op: 'upsert', table: t, v }); return o },
      delete() { o._w.DELETE = true; if (log) log.push({ op: 'delete', table: t, where: {} , wRef: o._w }); return o },
      then(res, rej) { return resolve(o).then(res, rej) }
    }
    return o
  }
  function resolve(o) {
    // strictCols 命中：select 点名了表中不存在的列，模拟 PostgREST 400。
    // 必须在任何过滤/写分支之前返回，且**不带 data** —— 真实 400 时页面
    // 拿到的是 { data: null, error }，代码只判 res.error 就足够拦下。
    if (o._w.__badCols) {
      return Promise.resolve({ data: null, error: { message: 'column "' + o._w.__badCols[0] + '" does not exist' } })
    }
    if (log && !o._w.__logged) { log.push({ op: 'select', table: o._t, where: { ...o._w } }); o._w.__logged = true }
    let rows = (T[o._t] || []).slice()
    const w = o._w
    // 回填写操作的 where 快照。delete()/update() 被调用时 .eq() 还没链上
    // （链式写法是 .delete().eq(k,val) / .update(v).eq(k,val)），
    // 那一刻抓的 where 是空的，用例断言「更新/删除是否带了条件」会永远读到
    // undefined。resolve 时条件已齐，这里补一次。
    // UPDATE 与 DELETE 同款坑：漏了它，用例断言「写操作带 key 条件」
    // 会恒失败，看着像被测代码的 bug，其实是桩没回填。
    if (log && (w.DELETE || w.UPDATE)) {
      const rec = log.filter(x => (x.op === 'delete' || x.op === 'update') && x.table === o._t && x.wRef === w).pop()
      if (rec) {
        const snap = {}
        for (const k of Object.keys(w)) { if (!['INSERT', 'UPDATE', 'DELETE', 'UPSERT'].includes(k)) snap[k] = w[k] }
        rec.where = snap
      }
    }
    // 写操作先按 where 过滤，再施加变更。
    // 顺序不能反：链式写法是 .update(v).eq(k,val)，调用 update() 时 eq 条件
    // 还没进 _w，若在遇到 UPDATE 键时就break，match() 拿到的是「只有变更、
    // 没有条件」的 w，等于全表匹配 —— 所有「RLS 过滤掉 0 行」的场景都会假绿。
    const writeOp = ['UPDATE', 'DELETE', 'INSERT', 'UPSERT'].find(k => w[k])
    if (writeOp && writeOp !== 'INSERT' && writeOp !== 'UPSERT') {
      rows = rows.filter(r => match(r, w))
    }
    for (const k of Object.keys(w)) {
      // PostgREST 的 INSERT/UPSERT 永远回数组（配合 .select() 才有列），
      // 早期这里回对象，页面加 .select('id') 后 rows.map 直接炸
      // persistInserts：把插入的行真正写回 T。默认关——大量既有用例断言的是
      // 「有没有发起这次写」，不关心库里的状态；开了会让同一张表越写越多，
      // 改变后续 select 的命中数。需要验证「写完之后再查得到」的流程
      // （如 onboard 先建店再回查 id）才打开。
      if (k === 'INSERT') {
        const row = Object.assign({}, w.INSERT, { id: w.INSERT.id || 999 })
        if (OPT.persistInserts) { T[o._t] = (T[o._t] || []).concat([row]) }
        rows = [row]
        break
      }
      if (k === 'UPSERT') { rows = [Object.assign({}, w.UPSERT)]; break }
      if (k === 'UPDATE') {
        // updateMiss：指定表名的 UPDATE 一律命中 0 行。
        // 用来模拟「RLS 把行滤掉了」—— 这是本项目的经典事故形状：
        // PostgREST 回 200 + 空数组且**不带 error**，只判 if (r.error) 的代码
        // 会把「压根没写进去」当成功报给用户。
        // 为什么不在用例里用 Proxy 改 builder：链式写法是 .update(v).eq(k,v)，
        // 用例预置的条件会被页面自己链上的 eq 覆盖掉，模拟不到「滤成 0 行」，
        // 断言于是恒绿（假绿）。这里在 resolve 层拦，语义明确且盖得住。
        if (OPT.updateMiss && (OPT.updateMiss === true || OPT.updateMiss.indexOf(o._t) >= 0)) {
          rows = []
          break
        }
        rows = rows.map(r => Object.assign({}, r, w.UPDATE))
        // persistUpdates：把改动真正写回 T。默认关。
        // 没有它，「写完之后库里到底变没变」永远测不出来 —— update 只在局部
        // rows 上生效，T 原封不动，任何 assert(T.customers[0].x === ...) 都是假绿。
        // 需要验证「分配负责人后 owner_id 真的落库」的流程才打开。
        if (OPT.persistUpdates && T[o._t]) {
          T[o._t] = T[o._t].map(r => (match(r, w) ? Object.assign({}, r, w.UPDATE) : r))
        }
        break
      }
      if (k === 'DELETE') {
        // deleteMiss：指定表名的 DELETE 一律命中 0 行。
        // 与 updateMiss 同语义，用来模拟「RLS 把行滤掉了」—— PostgREST 对 RLS 过滤后
        // 匹配 0 行的 DELETE 同样回 200 + 空数组且不带 error，只判 if (r.error) 会假成功。
        // recycle.purge 的「首段 0 行即失败」反向验证就靠它。
        if (OPT.deleteMiss && (OPT.deleteMiss === true || OPT.deleteMiss.indexOf(o._t) >= 0)) rows = []
        break
      }
      if (k.startsWith('>=')) rows = rows.filter(r => String(r[k.slice(2)] || '') >= String(w[k]))
      else if (k.startsWith('<=')) rows = rows.filter(r => String(r[k.slice(3)] || '') <= String(w[k]))
      else if (k.startsWith('ISNULL:')) rows = rows.filter(r => r[k.slice(7)] == null)
      else if (k.startsWith('NOT:')) rows = rows.filter(r => r[k.slice(4)] != null)
      else if (k.startsWith('IN:')) rows = rows.filter(r => (w[k] || []).indexOf(r[k.slice(3)]) !== -1)
      else if (k.startsWith('ORDER:')) { /* 顺序交给调用方 */ }
      else if (k === 'LIMIT' || k === 'RANGE' || k === 'SINGLE' || k.startsWith('__')) continue
      else if (writeOp) continue // 写操作的等值条件已在上面一次性过滤过
      else rows = rows.filter(r => r[k] === w[k])
    }
    // RANGE / LIMIT 必须在**过滤之后**切片 —— 语义是「先按条件筛，再取窗口」。
    // 放在过滤前会让 offset 落在未筛的行上，测出来的分页是假的。
    //
    // 为什么现在才补：原来桩直接 continue 掉 LIMIT，于是任何「加了 limit 就少数据」
    // 的断言都恒绿 —— 写没写 limit、分页写对写错，测出来一模一样。
    // 这正是「桩比被测代码宽松 = 假绿」：桩不截断，被测代码的截断就测不出来。
    //
    // 注意 ORDER 仍是 no-op（顺序交给调用方），所以用例要把种子数据按 id 升序摆好，
    // 切片结果才等价于真实分页。改动 order 的排序语义会波及全部既有测试，不在本次范围。
    if (w.RANGE) {
      const from = w.RANGE.from || 0
      const to = (w.RANGE.to === undefined || w.RANGE.to === null) ? from : w.RANGE.to
      rows = rows.slice(from, to + 1)   // to 是含端点的
    } else if (w.LIMIT && !(w.INSERT || w.UPDATE || w.UPSERT || w.DELETE)) {
      rows = rows.slice(0, w.LIMIT)
    }
    // persistDeletes：把 DELETE 命中的行真正从 T 里剔掉。默认关。
    // 需要验证「删完之后再查得到吗」的流程（如 onboard 撤销申请后
    // 重新 checkStatus 不该再显示等待审核）才打开。
    // 不开的话 rows 只是过滤结果、T 原封不动，后续 select 照样命中，
    // 测出来的「真的删掉了」是假的。
    // 放在 keys 循环外：DELETE 键在 _w 里的位置不固定，放循环内
    // 会依赖键序，且后面的条件键仍会被当普通条件再过滤一遍。
    if (w.DELETE) {
      // .delete().select() 的真实行为是「回被删掉的行」
      // （Prefer: return=representation），rows 此刻已是命中集，原样保留。
      if (OPT.persistDeletes) {
        T[o._t] = (T[o._t] || []).filter(r => !match(r, w))
      }
    }
    // 写操作没接 .select() -> 真实 SDK 回空 body，data 为 null。
    // 不模拟这一条的话，页面漏写 .select('id') 也会「测试通过」，把 bug 藏起来。
    const isWrite = !!(w.INSERT || w.UPSERT || w.UPDATE || w.DELETE)
    if (isWrite && !w.__returning && !w.SINGLE) return Promise.resolve({ data: null, error: null })
    if (w.SINGLE) {
      if (!rows.length) return Promise.resolve({ data: null, error: null })
      let one = rows[0]
      if (w.__cols) { const p = {}; w.__cols.forEach(c => { p[c] = one[c] }); one = p }
      return Promise.resolve({ data: one, error: null })
    }
    if (w.__cols) rows = rows.map(r => { const p = {}; w.__cols.forEach(c => { p[c] = r[c] }); return p })
    return Promise.resolve({ data: rows, error: null })
  }
  function match(r, w) {
    for (const k of Object.keys(w)) {
      if (['INSERT', 'UPDATE', 'DELETE', 'UPSERT', 'LIMIT', 'RANGE', 'SINGLE'].includes(k)) continue
      if (k.startsWith('ORDER:') || k.startsWith('__')) continue
      if (k.startsWith('ISNULL:')) { if (r[k.slice(7)] != null) return false; continue }
      if (k.startsWith('NOT:')) { if (r[k.slice(4)] == null) return false; continue }
      if (k.startsWith('IN:')) { if ((w[k] || []).indexOf(r[k.slice(3)]) === -1) return false; continue }
      if (k.startsWith('>=')) { if (!(String(r[k.slice(2)] || '') >= String(w[k]))) return false; continue }
      if (k.startsWith('<=')) { if (!(String(r[k.slice(3)] || '') <= String(w[k]))) return false; continue }
      if (r[k] !== w[k]) return false
    }
    return true
  }
  return {
    database: { from: q },
    auth: {
      // accessToken 必须有：util.uploadImage 直传 storage 时要拼 Authorization 头，
      // 缺了会被判「请先登录」，让上传相关用例假失败。
      getSession: () => Promise.resolve({ data: { accessToken: 'tok_test', user: { id: 'u1', phone: '13800138000' } } }),
      sendOtp: () => Promise.resolve({ data: { verificationId: 'v1', isExistingUser: true } }),
      verifyOtp: () => Promise.resolve({ data: {} }),
      signInWithWechat: () => Promise.resolve({ data: {} }),
      signOut: () => Promise.resolve({}),
      refreshSession: () => Promise.resolve({ data: { user: { id: 'u1' } } })
    },
    storage: {
      sharedPath: (o, rel) => 'shared/' + o + '/' + rel,
      upload: () => Promise.resolve({}),
      // 必须忠实模拟 SDK 的真实返回形状。SDK 的 fileApi.createSignedUrl 返回
      // { signedUrl }（miniprogram.js:6897-6909），没有 url 字段；
      // createSignedUrls 返回 [{ path, signedUrl }]。
      // 早先这里桩成 { data: { url } }，比真 SDK 宽松，把「取错字段名导致落库失败」
      // 这个真 bug 藏了好几个版本。桩比被测代码宽松 = 假绿。
      createSignedUrl: p => Promise.resolve({ data: { signedUrl: 'http://x/sign/' + p }, error: null }),
      createSignedUrls: paths => Promise.resolve({
        data: (paths || []).map(p => ({ path: p, signedUrl: 'http://x/sign/' + p, error: null })),
        error: null
      })
    }
  }
}

function loadPage(name, opts) {
  opts = opts || {}
  const toasts = [], modals = [], navs = [], logs = opts.log || []
  const sheets = []
  // 最近一次弹出的 actionSheet：只记不自动选，
  // 用例要自己调 lastSheet.success({tapIndex}) 才能走到分支。
  // 原来这里直接 success({tapIndex:0})，分支覆盖不到 —— 已改为记录。
  let lastSheet = null
  const tabBar = { hidden: false, hideCalls: 0, showCalls: 0 }
  // loading 遮罩可观测：F2（upload 页假死）要断言 showLoading 与 hideLoading 成对。
  // 用闭包计数器，返回引用给用例实时读取（异步完成后 reads 才准确）。
  const loading = { shows: 0, hides: 0 }
  // 权限调用可观测（2026-12-04 授权流程改造用）。
  // authSetting 带状态：authorize 后写入，拒绝过(scope:false)再申请直接 fail —— 不比被测代码宽松。
  const permCalls = {
    getSetting: [], authorize: [], openSetting: [], getLocation: [],
    requestSubscribeMessage: [], startLocationUpdate: [], stopLocationUpdate: [],
    onLocationChange: [], getWeRunData: [],
  }
  const authSetting = Object.assign({}, opts.authSetting || {})
  const cloud = opts.cloud || makeCloud(opts.tables, logs)
  const me = opts.me === null ? null : (opts.me || {
    id: 'u1', role: 'owner', store_id: 1, display_name: '我', status: 'active', phone: '13800138000'
  })
  const app = {
    globalData: {
      me: me,
      store: opts.store === null ? null : (opts.store || { id: 1, name: '门店', status: 'active', address: '路1号', phone: '0571-123' }),
      config: {}
    },
    whenReady: () => Promise.resolve(),
    // 全量页面冒烟用：真实 app.js 都有这些方法，桩只补「存在 + 合理返回」，
    // 不替页面做登录态判定（判定由 globalData.me 控制）。
    login: () => Promise.resolve(me || { id: 'u1' }),
    ensureLogin: () => Promise.resolve(me || { id: 'u1' }),
    _safeLogin: () => Promise.resolve(me || { id: 'u1' }),
    refreshUserInfo: () => Promise.resolve(me || { id: 'u1' }),
    refreshMe: () => Promise.resolve(),
    getUserInfo: () => Promise.resolve(me || { id: 'u1' }),
    getLocation: () => Promise.resolve({ latitude: 34.5, longitude: 115.6 }),
    phoneLogin: () => Promise.resolve(me || { id: 'u1' }),
    register: () => Promise.resolve(me || { id: 'u1' }),
    bindPhone: () => Promise.resolve(me || { id: 'u1' }),
    logout: () => {},
    staffWxLogin: () => Promise.resolve(me || { id: 'u1' }),
    staffLogin: () => Promise.resolve(me || { id: 'u1' }),
    staffLogout: () => {},
    // 与 app.js 的 redirectIfSealed 同口径：门店 sealed 且当前身份是普通成员时跳受限页。
    // 桩必须复刻真实判据（含超管不拦、档案非 active 不拦），
    // 否则「超管进台账解封」这条路径会被桩拦掉，测出来的绿是假的。
    redirectIfSealed: () => {
      const m = app.globalData.me
      if (!m || !m.role || m.role === 'superadmin') return false
      if (m.status !== 'active') return false
      const s = app.globalData.store
      if (!s || s.status !== 'sealed') return false
      navs.push('LAUNCH:/pages/sealed/sealed')
      return true
    }
  }
  global.getApp = () => app
  global.getCurrentPages = () => [{ route: 'pages/home/home' }]
  // 微信同声传译插件：真机未授权时页面要能降级，桩返回空插件让降级分支可跑。
  global.requirePlugin = () => ({})
  global.wx = {
    env: { USER_DATA_PATH: 'wxfile://usr' },
    // 真机基础库都有；很多页面在 onLoad 直接读它算安全区，缺桩会让冒烟全红。
    // 返回真机常见形状，字段齐全但不伪造"已授权"等状态。
    getSystemInfoSync: () => ({
      statusBarHeight: 20, pillHeight: 32, pixelRatio: 2, model: 'iPhone',
      windowWidth: 375, windowHeight: 812, screenWidth: 375, screenHeight: 812,
      safeArea: { top: 20, bottom: 780, left: 0, right: 375 },
    }),
    getWindowInfo: () => ({
      statusBarHeight: 20, pixelRatio: 2, windowWidth: 375, windowHeight: 812,
      safeArea: { top: 20, bottom: 780, left: 0, right: 375 },
    }),
    showToast: o => toasts.push(o.title),
    showModal: o => { modals.push(o); if (o.success && opts.autoConfirm) o.success({ confirm: true, content: o.content || '' }) },
    showLoading: () => { loading.shows++ }, hideLoading: () => { loading.hides++ },
    navigateTo: o => navs.push(o.url),
    redirectTo: o => navs.push('RE:' + o.url),
    switchTab: o => navs.push('TAB:' + o.url),
    reLaunch: o => navs.push('LAUNCH:' + o.url),
    navigateBack: () => navs.push('BACK'),
    // 登录/入驻页会隐藏左上角 Home 键；这是原生 wx API，沙箱里只需无副作用占位。
    hideHomeButton: () => {},
    hideTabBar: o => { tabBar.hidden = true; tabBar.hideCalls++; o && o.success && o.success() },
    showTabBar: o => { tabBar.hidden = false; tabBar.showCalls++; o && o.success && o.success() },
    setStorageSync: (k, v) => { app._st = app._st || {}; app._st[k] = v },
    getStorageSync: k => (app._st || {})[k],
    removeStorageSync: k => { if (app._st) delete app._st[k] },
    setClipboardData: o => { o.success && o.success() },
    makePhoneCall: o => { toasts.push('CALL:' + o.phoneNumber) },
    // 分享页 onLoad 会按角色改导航标题，缺这个桩会抛 TypeError 打断 onLoad 后续加载
    setNavigationBarTitle: o => { toasts.push('TITLE:' + o.title) },
    showActionSheet: o => {
      sheets.push(o)
      lastSheet = o
      if (opts.manualSheet) return          // 由用例自己挑 tapIndex
      o.success && o.success({ tapIndex: 0 })
    },
    login: o => { o.success && o.success({ code: 'wxcode' }) },
    getAccountInfoSync: () => ({ miniProgram: { appId: 'wxapp' } }),
    getFileSystemManager: () => (opts.fsStub || {
      readFile: o => o.success({ data: new ArrayBuffer(8) }),
      writeFile: o => {
        (opts.files || (opts.files = [])).push({ filePath: o.filePath, data: o.data, encoding: o.encoding })
        // 落盘进沙盒模型，readdir 才列得出来（writeFile 覆盖同名文件也算写）
        fsSandbox(opts).write(o.filePath)
        o.success && o.success({})
      },
      // M5（导出文件清理）要用。fsSandbox 是「真实」的沙盒模型：
      // writeFile 落盘、readdir 列出、unlink 真删。桩若只记录调用不改变状态，
      // 「清理有没有真的删掉旧文件」就测不出来 —— 又一次假绿。
      // readdirFail / unlinkFail 用于模拟「读不到目录」「文件删不掉（如被 openDocument 占用）」。
      readdir: o => {
        if (opts.readdirFail) { o.fail && o.fail({}); return }
        o.success && o.success({ files: fsSandbox(opts).list() })
      },
      unlink: o => {
        if (opts.unlinkFail) { o.fail && o.fail({}); return }
        fsSandbox(opts).remove(o.filePath)
        o.success && o.success({})
      }
    }),
    openDocument: o => { (opts.opened || (opts.opened = [])).push(o); opts.openDocFail ? o.fail && o.fail({}) : o.success && o.success({}) },
    // util.uploadImage 走 wx.request 直传 ArrayBuffer（SDK 的 storage.upload 在小程序端必抛，
    // 见 tests/image-upload-fix.test.js）。桩默认回 200，用例可覆写以模拟服务端错误。
    request: o => {
      const code = (opts.requestStatus || 200)
      setTimeout(() => o.success && o.success({
        statusCode: code,
        data: code >= 200 && code < 300 ? '{"Id":"i1","Key":"k1"}' : (opts.requestBody || '{"message":"boom"}'),
        header: {}
      }), 0)
      return { abort() {}, onHeadersReceived() {} }
    },
    // tempFiles[0].name 是用户相册里的原始文件名（wx.chooseMedia 真实返回里有）。
    // 不桩这个字段，「按上传文件名显示」那条需求测不出来 —— 页面会走 name='' 的分支。
    chooseMedia: o => { if (opts.chooseFail) { o.fail && o.fail({}) } else { o.success && o.success({ tempFiles: [{ tempFilePath: '/tmp/a.jpg', name: opts.chosenName || 'IMG_20261008.jpg' }] }) } },
    // 项目详情「资料预览」用。previews 收集调用参数，用例断言点了哪张。
    previewImage: o => { (opts.previews || (opts.previews = [])).push(o); o.success && o.success() },
    // picker / textarea 的 bindchange|bindinput 由用例直接调 page.xxx({detail:{value}}) 驱动，
    // 不需要 wx 侧桩；这里只留 stopPropagation 占位，防止用例误调报错。
    createSelectorQuery: () => ({ select: () => ({ boundingClientRect: () => ({ exec: () => {} }) }) }),
    // ===== 权限相关桩（2026-12-04 授权改造）=====
    // 严格按真实契约：拒绝过的 scope 再 authorize 一律 fail，逼被测代码走 openSetting 引导。
    getSetting: o => {
      permCalls.getSetting.push({})
      o && o.success && o.success({ authSetting: Object.assign({}, authSetting) })
    },
    authorize: o => {
      permCalls.authorize.push({ scope: o.scope })
      if (authSetting[o.scope] === false) {
        o.fail && o.fail({ errMsg: 'authorize:fail auth deny' })
      } else {
        authSetting[o.scope] = true
        o.success && o.success()
      }
    },
    openSetting: o => {
      permCalls.openSetting.push({})
      o && o.success && o.success({ authSetting: Object.assign({}, authSetting) })
    },
    getLocation: o => {
      permCalls.getLocation.push({})
      if (authSetting['scope.userLocation'] === false) {
        o.fail && o.fail({ errMsg: 'getLocation:fail auth deny' })
        return
      }
      o.success && o.success({ latitude: 34.5, longitude: 115.6 })
    },
    requestSubscribeMessage: o => {
      permCalls.requestSubscribeMessage.push({ tmplIds: o.tmplIds })
      const r = {}
      ;(o.tmplIds || []).forEach(id => { r[id] = opts.subscribeReject ? 'reject' : 'accept' })
      o.success && o.success(r)
    },
    startLocationUpdate: o => { permCalls.startLocationUpdate.push({}); o && o.success && o.success() },
    stopLocationUpdate: o => { permCalls.stopLocationUpdate.push({}); o && o.success && o.success() },
    onLocationChange: () => { permCalls.onLocationChange.push({}) },
    getWeRunData: o => { permCalls.getWeRunData.push({}); o.fail && o.fail({ errMsg: 'getWeRunData:fail' }) },
    vibrateShort: o => { o && o.success && o.success() },
  }
  let def = null
  global.Page = d => { def = d }
  const origLoad = Module._load
  Module._load = function (req) {
    // utils/app.js 里是 require('./cloud')，相对路径不含 'utils/cloud' 字样。
    // 只匹配 'utils/cloud' 的话 app.js 会加载真 cloud.js，util.uploadImage 拿到真 SDK，
    // getSession 无 session → 全部卡在「请先登录」。两种写法都要拦。
    if (req === './cloud' || req.includes('utils/cloud')) return { cloud: cloud, config: {} }
    // config 放行真的（uploadImage 要用真实 publishableKey 拼 apikey 头）。
    // 这里绝不能再 require utils/config —— 本分支正是被 utils/config.js 自身的
    // require 触发的（utils/app.js 与 pages/login/login.js 都 require 它），
    // 递归 require 会无限递归爆栈。config.js 是纯字面量，直接读文件求值。
    if (req.includes('utils/config')) return { config: loadRealConfig() }
    if (req.includes('workbuddy-cloud-sdk')) return { createMiniProgramWorkBuddyCloud: () => cloud }
    if (req.includes('utils/app')) return origLoad.call(this, path.join(ROOT, 'utils/app.js'))
    return origLoad.apply(this, arguments)
  }
  try {
    // opts.pageFile：允许用例指向别的物理文件。反向验证要用 —— 把被测页面的
    // 源码 patch 成病灶形态写到临时文件再跑，才能证明断言真的抓得住 bug，
    // 而不是靠 grep 源码自我确认。
    const target = opts.pageFile || path.join(ROOT, 'pages', name, name + '.js')
    delete require.cache[require.resolve(target)]
    // utils/app.js 在模块顶层 require('./cloud')，闭包锁死「第一次加载时」的那个 cloud 桩。
    // 传了自定义 cloud（opts.cloud）时必须重载它，否则本用例的 util.uploadImage
    // 会拿到上一个用例的 session，表现为与断言无关的假失败（例如莫名「请先登录」）。
    // 不传 cloud 时保持原有单例语义，避免影响依赖模块单例的既有用例。
    if (opts.cloud) delete require.cache[require.resolve(path.join(ROOT, 'utils/app.js'))]
    require(target)
  }
  finally { Module._load = origLoad }
  if (!def) throw new Error('页面未注册: ' + name)
  const inst = Object.assign({}, def)
  inst.data = JSON.parse(JSON.stringify(def.data))
  inst.selectComponent = function () { return null }   // 测试桩：页面内组件统一返回 null，组件行为由各自用例单独测
  inst.setData = function (p, cb) {
    if (typeof p === 'function') { cb = p; p = {} }
    Object.keys(p).forEach(k => { inst.data[k] = p[k] })
    // 原生 setData 的回调以页面实例为 this 同步调用（wx 文档：callback 在 this 上下文）
    if (cb) cb.call(inst)
  }
  return { page: inst, toasts, modals, navs, cloud, app, logs, tabBar, opts, sheets, loading,
    permCalls, authSetting,
    get lastSheet() { return lastSheet } }
}

module.exports = { loadPage, makeCloud }