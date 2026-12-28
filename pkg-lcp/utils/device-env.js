// utils/device-env.js
// 长护险打卡 · 设备/定位环境采集（#16 模拟定位识别 · 客户端侧）
// 后端 POST /api/lcp-ops/tasks/:id/checkin|checkout 读取 body.location_meta / body.device_info，
// 由 services/lcp-location-guard.js 的 detectMockFlags 识别 mock_location / rooted / multi_open / virtual_env：
//   warn（默认）→ 记高风险定位记录 + 转人工审核（护理员可申诉）；enforce → 直接拒签；off（默认不拦）。
// 说明：小程序无系统级 root/多开读取接口，只做「能拿到的信号 + 显式标记」保守识别；采集失败绝不影响打卡。

const EMULATOR_RE = /sdk_gphone|generic_x86|android sdk built for|vbox86|genymotion|mumu|nox|夜神|雷电|ldplayer|bluestacks|emulator|模拟器/i;
const ROOT_ROM_RE = /test-keys|lineageos|lineage-|magisk|custom rom|resurrection/i;

function str(v) { return v === undefined || v === null ? '' : String(v); }
function truthy(v) { return v === true || v === 1 || v === '1' || v === 'true'; }
function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }

// 读设备基础信息：优先新基础库 getDeviceInfo / getAppBaseInfo，老版本回退 getSystemInfoSync
function readDevice() {
  const out = {};
  try {
    if (typeof wx !== 'undefined' && typeof wx.getDeviceInfo === 'function') {
      const d = wx.getDeviceInfo() || {};
      Object.assign(out, {
        brand: d.brand, model: d.model, system: d.system, platform: d.platform,
        deviceAbi: d.deviceAbi, benchmarkLevel: d.benchmarkLevel, memorySize: d.memorySize,
      });
    }
  } catch (e) {}
  try {
    if (typeof wx !== 'undefined' && typeof wx.getAppBaseInfo === 'function') {
      const a = wx.getAppBaseInfo() || {};
      Object.assign(out, { SDKVersion: a.SDKVersion, version: a.version, language: a.language, host: a.host });
    }
  } catch (e) {}
  try {
    if (typeof wx !== 'undefined' && typeof wx.getSystemInfoSync === 'function') {
      const s = wx.getSystemInfoSync() || {};
      ['brand', 'model', 'system', 'platform', 'version', 'SDKVersion'].forEach((k) => {
        if (out[k] === undefined && s[k] !== undefined) out[k] = s[k];
      });
    }
  } catch (e) {}
  return out;
}

/**
 * 纯函数：按设备信息 + wx.getLocation 返回值判定高风险标记
 * @param {Object} dev 设备信息
 * @param {Object} loc wx.getLocation success 返回对象
 * @returns {string[]} mock_location / rooted / multi_open / virtual_env
 */
function detectFlags(dev, loc) {
  const d = dev || {};
  const l = loc || {};
  const flags = [];
  const model = str(d.model);
  const brand = str(d.brand);
  const system = str(d.system);
  const abi = str(d.deviceAbi || d.abi || d.cpuType);

  // 1) 模拟定位：定位结果自带 mock 标记，或精度恰为 0（真实 GNSS 不会回 0 米精度，常见于注入）
  const provider = str(l.provider || l.type).toLowerCase();
  if (truthy(l.isMock) || truthy(l.mock) || truthy(l.mock_location) || provider === 'mock') flags.push('mock_location');
  else if (num(l.accuracy) !== null && l.accuracy <= 0) flags.push('mock_location');

  // 2) 虚拟环境：模拟器常见机型 / x86 架构 / 显式标记
  if (EMULATOR_RE.test(model + ' ' + brand + ' ' + system) || /x86/i.test(abi)
    || truthy(d.emulator) || truthy(d.isEmulator) || truthy(d.virtual_env) || truthy(d.isVirtual) || truthy(d.xposed)) {
    flags.push('virtual_env');
  }

  // 3) root / 越狱：测试签名自定义 ROM 或显式标记
  if (ROOT_ROM_RE.test(system + ' ' + str(d.version)) || truthy(d.rooted) || truthy(d.isRoot) || truthy(d.root) || truthy(d.jailbroken)) {
    flags.push('rooted');
  }

  // 4) 多开 / 分身：小程序拿不到系统级信号，仅在设备信息显式带出字段时识别
  if (truthy(d.app_clone) || truthy(d.appClone) || truthy(d.multi_open) || truthy(d.multiOpen) || truthy(d.cloned) || truthy(d.dual_app)) {
    flags.push('multi_open');
  }
  return flags;
}

/**
 * 采集一次打卡的环境元信息（永不 reject；异常时 resolve(null)）
 * @param {Object} loc wx.getLocation success 返回对象
 * @returns {Promise<{location_meta: Object, device_info: Object}|null>}
 */
function collect(loc) {
  return new Promise((resolve) => {
    try {
      const l = loc || {};
      const dev = readDevice();
      const flags = detectFlags(dev, l);
      const meta = {
        source: 'wx.getLocation',
        loc_type: str(l.type || ''),
        accuracy: num(l.accuracy),
        horizontalAccuracy: num(l.horizontalAccuracy),
        verticalAccuracy: num(l.verticalAccuracy),
        altitude: num(l.altitude),
        speed: num(l.speed),
        provider: str(l.provider || ''),
        is_high_accuracy: l.isHighAccuracy === true || undefined,
        at: Date.now(),
        flags: flags.slice(),
      };
      // 后端 detectMockFlags 直接读顶层布尔字段：命中的标记置 true
      flags.forEach((f) => { meta[f] = true; });
      const info = Object.assign({}, dev, {
        platform: dev.platform || str(dev.system).split(' ')[0],
        collected_at: Date.now(),
      });
      if (flags.length) info.flags = flags.slice();
      resolve({ location_meta: meta, device_info: info });
    } catch (e) {
      resolve(null);
    }
  });
}

module.exports = { collect, detectFlags, readDevice };
