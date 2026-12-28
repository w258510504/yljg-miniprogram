// 长护险客户端回归 · #16 设备/定位环境采集 + #19 离线打卡队列
// 覆盖：device-env（mock/模拟器/root/多开识别、采集容错）· offline-queue（入队/上限/补传/断网保留/401保留/业务拒绝移出）
//      · lcp-staff 接入（_withEnv 注入 location_meta/device_info、断网转离线队列、进入页面自动补传提示）
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('[PASS] ' + label); }
  else { fail++; console.log('[FAIL] ' + label + (extra ? ' :: ' + String(extra).slice(0, 200) : '')); }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms || 20));

const deviceEnv = require(path.join(ROOT, 'pkg-lcp/utils/device-env.js'));
const offlineQueue = require(path.join(ROOT, 'utils/offline-queue.js'));

function makeStorageWx(extra) {
  const store = {};
  return Object.assign({
    _store: store,
    getStorageSync: (k) => store[k],
    setStorageSync: (k, v) => { store[k] = v; },
    removeStorageSync: (k) => { delete store[k]; },
  }, extra || {});
}

async function main() {
  console.log('\n===== A. #16 设备/定位环境识别（纯函数 detectFlags）=====');
  ok(deviceEnv.detectFlags({ model: 'ALN-AL00', system: 'Android 14' }, { accuracy: 12 }).length === 0, 'A1 正常真机+正常精度 → 不误报');
  ok(deviceEnv.detectFlags({}, { accuracy: 0 }).includes('mock_location'), 'A2 精度为 0 → mock_location');
  ok(deviceEnv.detectFlags({}, { provider: 'mock' }).includes('mock_location'), 'A3 provider=mock → mock_location');
  ok(deviceEnv.detectFlags({}, { isMock: true }).includes('mock_location'), 'A4 isMock → mock_location');
  ok(deviceEnv.detectFlags({ model: 'sdk_gphone_x86', brand: 'google' }, { accuracy: 10 }).includes('virtual_env'), 'A5 模拟器机型 → virtual_env');
  ok(deviceEnv.detectFlags({ deviceAbi: 'x86_64', model: 'Tab' }, { accuracy: 10 }).includes('virtual_env'), 'A6 x86 架构 → virtual_env');
  ok(deviceEnv.detectFlags({ system: 'Android 12 test-keys' }, {}).includes('rooted'), 'A7 test-keys ROM → rooted');
  ok(deviceEnv.detectFlags({ jailbroken: true }, {}).includes('rooted'), 'A8 jailbroken → rooted');
  ok(deviceEnv.detectFlags({ multiOpen: true }, {}).includes('multi_open'), 'A9 multiOpen → multi_open');
  ok(deviceEnv.detectFlags({ model: 'Pixel', system: 'Android 14', deviceAbi: 'arm64-v8a' }, { accuracy: 5 }).length === 0, 'A10 正常安卓机不误报任何标记');

  console.log('\n===== B. #16 collect 采集与容错 =====');
  global.wx = makeStorageWx({
    getDeviceInfo: () => { throw new Error('base lib too old'); },
    getSystemInfoSync: () => ({ brand: 'HUAWEI', model: 'ALN-AL00', system: 'Android 14', platform: 'android', SDKVersion: '3.5.0' }),
  });
  let env = await deviceEnv.collect({ latitude: 33.86, longitude: 115.78, accuracy: 8, horizontalAccuracy: 5, type: 'gcj02', isHighAccuracy: true });
  ok(!!env && env.location_meta.accuracy === 8 && env.location_meta.is_high_accuracy === true, 'B1 location_meta 带精度/高精度标记/采集时间', JSON.stringify(env && env.location_meta));
  ok(!!env && env.device_info.model === 'ALN-AL00' && env.device_info.brand === 'HUAWEI' && env.device_info.platform === 'android', 'B2 getDeviceInfo 抛错时回退 getSystemInfoSync 拿到机型', JSON.stringify(env && env.device_info));
  ok(!!env && env.location_meta.mock_location === undefined && env.location_meta.flags.length === 0, 'B3 正常机不写标记');
  env = await deviceEnv.collect({ latitude: 33.86, longitude: 115.78, accuracy: 0 });
  ok(!!env && env.location_meta.mock_location === true && env.location_meta.flags.includes('mock_location'), 'B4 精度 0 采集结果带 mock_location 顶字段（后端 detectMockFlags 直接读）');
  global.wx = undefined;
  env = await deviceEnv.collect({});
  ok(env === null || typeof env === 'object', 'B5 wx 不可用时 collect 不抛错（resolve null 或对象）');

  console.log('\n===== C. #19 离线队列 · 基础 =====');
  let wxStub = makeStorageWx();
  global.wx = wxStub;
  ok(offlineQueue.isNetworkError({ message: '网络错误，请稍后重试' }) === true, 'C1 网络错误文案识别为断网');
  ok(offlineQueue.isNetworkError({ errMsg: 'request:fail timeout' }) === true, 'C2 超时识别为断网');
  ok(offlineQueue.isNetworkError({ code: 400, message: '越界' }) === false, 'C3 业务错误不算断网');
  ok(offlineQueue.isNetworkError({ code: 401, message: '登录已过期' }) === false, 'C4 401 不算断网');
  ok(offlineQueue.isNetworkError(null) === false, 'C5 null 不算断网');
  ok(offlineQueue.count() === 0, 'C6 初始为空');

  const q1 = offlineQueue.enqueue({ scene: 'checkin', task_id: 9, payload: { gps_lat: 1, gps_lng: 2, location_meta: { mock_location: true } }, device_time: '2026-12-27T10:00:00.000Z' });
  ok(!!q1 && offlineQueue.count() === 1 && offlineQueue.list()[0].scene === 'checkin' && offlineQueue.list()[0].task_id === 9, 'C7 签到入队并落 storage');
  ok(offlineQueue.list()[0].payload.location_meta.mock_location === true, 'C8 入队 payload 字段完整（含 location_meta）');
  offlineQueue.enqueue({ scene: 'checkout', task_id: 9, payload: {}, device_time: '2026-12-27T11:00:00.000Z' });
  ok(offlineQueue.count() === 2, 'C9 签退入队');
  for (let i = 0; i < 12; i++) offlineQueue.enqueue({ scene: 'checkin', task_id: 100 + i, payload: {} });
  ok(offlineQueue.count() === offlineQueue.MAX_ITEMS, 'C10 超过上限截断到 MAX_ITEMS', offlineQueue.count());
  ok(offlineQueue.list().every((x) => x.task_id >= 100), 'C11 超限时丢最旧的记录');
  offlineQueue.clear();

  console.log('\n===== D. #19 离线队列 · 补传 =====');
  // 仍断网：保留队列
  offlineQueue.enqueue({ scene: 'checkin', task_id: 1, payload: { a: 1 }, device_time: '2026-12-27T10:00:00.000Z' });
  offlineQueue.enqueue({ scene: 'checkout', task_id: 1, payload: { b: 2 }, device_time: '2026-12-27T11:00:00.000Z' });
  let r = await offlineQueue.flush({ replay: () => Promise.reject({ message: '网络错误，请稍后重试' }) });
  ok(r.synced.length === 0 && r.failed.length === 1 && r.failed[0].network === true && r.pending === 2, 'D1 仍断网：不丢记录，停止补传', JSON.stringify(r));
  ok(offlineQueue.count() === 2, 'D2 断网后队列保留 2 条');

  // 恢复网络：顺序补传，带 offline_sync 与设备时间
  const calls = [];
  r = await offlineQueue.flush({
    replay: (rec, payload) => { calls.push({ rec, payload }); return Promise.resolve({ ok: true, id: rec.task_id }); },
  });
  ok(r.synced.length === 2 && r.pending === 0 && offlineQueue.count() === 0, 'D3 网络恢复后两条全部补传并清空队列', JSON.stringify(r));
  ok(calls.length === 2 && calls[0].rec.scene === 'checkin' && calls[1].rec.scene === 'checkout', 'D4 按入队顺序补传（先签到后签退）');
  ok(calls[0].payload.offline_sync === 1 && calls[0].payload.device_start_time === '2026-12-27T10:00:00.000Z' && calls[0].payload.device_end_time === undefined, 'D5 签到补传带 offline_sync=1 + device_start_time', JSON.stringify(calls[0].payload));
  ok(calls[1].payload.offline_sync === 1 && calls[1].payload.device_end_time === '2026-12-27T11:00:00.000Z' && calls[1].payload.device_start_time === undefined, 'D6 签退补传带 offline_sync=1 + device_end_time', JSON.stringify(calls[1].payload));
  ok(calls[0].payload.a === 1 && calls[1].payload.b === 2, 'D7 补传保留原 payload 字段');

  // 业务拒绝：移出队列并回报
  offlineQueue.enqueue({ scene: 'checkin', task_id: 2, payload: {}, device_time: '2026-12-27T12:00:00.000Z' });
  r = await offlineQueue.flush({ replay: () => Promise.reject({ code: 400, message: '签到点距服务围栏超出范围' }) });
  ok(r.failed.length === 1 && r.failed[0].message === '签到点距服务围栏超出范围' && r.pending === 0, 'D8 业务拒绝（400）移出队列并回传原因', JSON.stringify(r));
  ok(offlineQueue.count() === 0, 'D9 业务拒绝后队列不残留，避免死循环');

  // 登录过期：保留队列等重新登录
  offlineQueue.enqueue({ scene: 'checkin', task_id: 3, payload: {}, device_time: '2026-12-27T13:00:00.000Z' });
  r = await offlineQueue.flush({ replay: () => Promise.reject({ code: 401, message: '登录已过期' }) });
  ok(r.failed.length === 1 && r.failed[0].keep === true && r.pending === 1 && offlineQueue.count() === 1, 'D10 401 登录过期：保留队列等重新登录后补传', JSON.stringify(r));
  offlineQueue.clear();

  // 中途断网：第一条成功、第二条失败
  offlineQueue.enqueue({ scene: 'checkin', task_id: 4, payload: {}, device_time: '2026-12-27T14:00:00.000Z' });
  offlineQueue.enqueue({ scene: 'checkin', task_id: 5, payload: {}, device_time: '2026-12-27T14:10:00.000Z' });
  offlineQueue.enqueue({ scene: 'checkin', task_id: 6, payload: {}, device_time: '2026-12-27T14:20:00.000Z' });
  let n = 0;
  r = await offlineQueue.flush({
    replay: () => { n++; return n === 1 ? Promise.resolve({ ok: true }) : Promise.reject({ errMsg: 'request:fail timeout' }); },
  });
  ok(r.synced.length === 1 && r.failed.length === 1 && r.pending === 2 && n === 2, 'D11 补传中途断网：已完成的不重复、剩余留队列', JSON.stringify({ synced: r.synced.length, failed: r.failed.length, pending: r.pending, n }));
  offlineQueue.clear();

  // 并发保护
  offlineQueue.enqueue({ scene: 'checkin', task_id: 7, payload: {}, device_time: '2026-12-27T15:00:00.000Z' });
  let release = null;
  const p1 = offlineQueue.flush({ replay: () => new Promise((res) => { release = res; }) });
  await wait(5);
  const r2 = await offlineQueue.flush({ replay: () => Promise.resolve({}) });
  ok(r2.busy === true && r2.synced.length === 0, 'D12 同一时刻只跑一个补传任务');
  release({ ok: true });
  r = await p1;
  ok(r.synced.length === 1 && offlineQueue.count() === 0, 'D13 前一个补传完成后队列清空');
  r = await offlineQueue.flush();
  ok(r.synced.length === 0 && r.pending === 0, 'D14 空队列 flush 直接返回');

  console.log('\n===== E. lcp-staff 页面接入 =====');
  const { loadPage } = require('./page-harness.js');
  let apiMode = 'offline';
  const apiCalls = [];
  const apiStub = {
    checkStaffLogin: () => true,
    lcpMyTasks: () => Promise.resolve({ list: [], caregiver: null }),
    lcpTaskCheckIn: (id, payload) => {
      apiCalls.push({ api: 'checkin', id, payload });
      if (apiMode === 'offline') return Promise.reject({ message: '网络错误，请稍后重试' });
      if (apiMode === 'reject') return Promise.reject({ code: 400, message: '定位超出围栏' });
      return Promise.resolve({ ok: true, id });
    },
    lcpTaskCheckOut: (id, payload) => {
      apiCalls.push({ api: 'checkout', id, payload });
      if (apiMode === 'offline') return Promise.reject({ message: '网络错误，请稍后重试' });
      return Promise.resolve({ ok: true, duration_min: 30 });
    },
  };
  const apiPath = require.resolve(path.join(ROOT, 'utils/api.js'));
  require.cache[apiPath] = { id: apiPath, filename: apiPath, loaded: true, exports: apiStub };
  if (require.cache[path.join(ROOT, 'utils/offline-queue.js')]) {
    // 不重置模块，保持与页面同一个队列实例
  }
  const h = loadPage('lcp-staff', { pageFile: path.join(ROOT, 'pkg-lcp/lcp-staff/lcp-staff.js') });
  ok(typeof h.page._withEnv === 'function' && typeof h.page._submitTask === 'function' && typeof h.page._flushOfflineNotice === 'function', 'E1 页面已挂载 _withEnv/_submitTask/_flushOfflineNotice');

  // _withEnv：正常定位带上环境元信息
  const payload = { gps_lat: 33.86, gps_lng: 115.78 };
  const out = await h.page._withEnv(payload, { latitude: 33.86, longitude: 115.78, accuracy: 6, type: 'gcj02' });
  ok(out.location_meta && out.location_meta.accuracy === 6 && out.device_info && out.device_info.model, 'E2 打卡 payload 注入 location_meta/device_info', JSON.stringify(out.device_info));
  ok(out.location_meta.mock_location === undefined, 'E3 正常定位不误标 mock_location');
  const out2 = await h.page._withEnv({ gps_lat: 1 }, { latitude: 1, longitude: 1, accuracy: 0 });
  ok(out2.location_meta.mock_location === true && out2.location_meta.flags.includes('mock_location'), 'E4 精度 0 的定位会被标注 mock_location 上报后端');

  // 断网：_submitTask 入离线队列并抛 offline_queued
  offlineQueue.clear();
  apiMode = 'offline';
  let caught = null;
  try { await h.page._submitTask('checkin', 9, { gps_lat: 33.86, gps_lng: 115.78 }); } catch (e) { caught = e; }
  ok(caught && caught.offline_queued === true && caught.queued === true, 'E5 断网签到时转离线暂存', JSON.stringify(caught));
  ok(offlineQueue.count() === 1 && offlineQueue.list()[0].scene === 'checkin' && offlineQueue.list()[0].task_id === 9, 'E6 离线队列落库一条签到记录');
  h.page._onOfflineQueued(caught, '签到', 9);
  ok(h.modals.length >= 1 && /离线暂存/.test(h.modals[h.modals.length - 1].title || ''), 'E7 弹出离线暂存提示（含恢复网络自动补传说明）', JSON.stringify(h.modals[h.modals.length - 1]));
  ok(h.page.data.acting === false, 'E8 离线暂存后解除 acting 防重复锁');

  apiMode = 'reject';
  caught = null;
  try { await h.page._submitTask('checkin', 9, { gps_lat: 33.86, gps_lng: 115.78 }); } catch (e) { caught = e; }
  ok(caught && caught.code === 400 && !caught.offline_queued && offlineQueue.count() === 1, 'E9 业务错误（400）不进入离线队列，原样抛出给页面弹窗', JSON.stringify(caught));

  // 网络恢复：进入页面触发补传，提示已补传并刷新
  apiMode = 'online';
  apiCalls.length = 0;
  const before = h.modals.length;
  h.page._flushOfflineNotice();
  await wait(40);
  ok(offlineQueue.count() === 0 && apiCalls.length === 1 && apiCalls[0].api === 'checkin' && apiCalls[0].payload.offline_sync === 1, 'E10 网络恢复后自动补传（带 offline_sync=1）并清空队列', JSON.stringify(apiCalls));
  ok(h.modals.length > before && /已补传 1 条/.test(h.modals[h.modals.length - 1].content || ''), 'E11 补传成功弹窗提示条数');

  console.log('\n===== F. #19 配置下发本地缓存 =====');
  const lcpConfigCache = require(path.join(ROOT, 'pkg-lcp/utils/lcp-config-cache.js'));
  lcpConfigCache.clearCache();
  const cfgReqs = [];
  let cfgResp = { version: 'v1', unchanged: false, config: { thresholds: { max_speed_kmh: 300 }, ttl_sec: 300 } };
  apiStub.request = (o) => { cfgReqs.push(o); return Promise.resolve(typeof cfgResp === 'function' ? cfgResp(o) : cfgResp); };
  let cfg = await lcpConfigCache.refresh(7);
  ok(cfg && cfg.version === 'v1' && cfg.unchanged === false && lcpConfigCache.getCached().version === 'v1', 'F1 首次下发写入本地缓存', JSON.stringify(cfg));
  ok(cfgReqs[0].url === '/api/lcp-b3/config/delivery?store_id=7' && cfgReqs[0].staffToken === true, 'F2 首次不带 since，按门店+员工令牌拉取', cfgReqs[0].url);

  cfgResp = { version: 'v1', unchanged: true };
  cfg = await lcpConfigCache.refresh(7);
  ok(cfg && cfg.unchanged === true && cfg.version === 'v1' && /since=v1/.test(cfgReqs[1].url), 'F3 再次进入带 since=版本号，服务端未变化沿用缓存', cfgReqs[1].url);
  ok(lcpConfigCache.getCached().config.thresholds.max_speed_kmh === 300, 'F4 未变化时缓存内容不丢');

  cfgResp = { version: 'v2', unchanged: false, config: { thresholds: { max_speed_kmh: 120 } } };
  cfg = await lcpConfigCache.refresh(7);
  ok(cfg.version === 'v2' && lcpConfigCache.getCached().config.thresholds.max_speed_kmh === 120, 'F5 服务端发布新版本后覆盖本地缓存');

  const prevReq = apiStub.request;
  apiStub.request = () => Promise.reject({ message: '网络错误，请稍后重试' });
  cfg = await lcpConfigCache.refresh(7);
  ok(cfg && cfg.offline === true && cfg.from_cache === true && cfg.version === 'v2', 'F6 断网时回退本地缓存（离线也能拿到最近一次规则版本）', JSON.stringify(cfg));
  apiStub.request = prevReq;

  // 页面 onShow 联动：进入长护任务页时触发一次配置拉取（静默，不弹窗）
  cfgReqs.length = 0;
  cfgResp = { version: 'v2', unchanged: true };
  h.page._refreshConfig(7);
  await wait(20);
  ok(cfgReqs.length === 1 && /config\/delivery/.test(cfgReqs[0].url), 'F7 长护任务页进入时静默拉取配置');

  delete require.cache[apiPath];
  console.log('\n===== 汇总 =====');
  console.log('通过 ' + pass + ' / 失败 ' + fail);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('测试异常:', e && e.stack || e); process.exit(1); });
