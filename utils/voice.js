// utils/voice.js · 悄悄话语音能力（录音 + 方言识别 + 音色合成）
// ============================================================
// 三级能力，逐级降级，任何一级失败都不让页面崩溃：
//   ① 云端：原生录音 → 后端 Fun-ASR（门店配了阿里云语音密钥，方言准确率最高）
//          后端 CosyVoice → 亲切音色 mp3 → 写临时文件播放
//   ② 插件：微信同声传译（免费零密钥，需 MP 后台授权；未授权时 requirePlugin 抛错被 catch）
//   ③ 文字：都不通时保留打字输入，用户仍可正常聊天
// 设计红线：插件不在 app.json 硬声明——MP 后台没授权会导致整个小程序打不开。

const { request } = require('./api');

let _cfgPromise = null;
let _plugin = null;
let _pluginTried = false;

/** 读取语音能力配置（结果缓存） */
function getConfig(force) {
  if (force) _cfgPromise = null;
  if (!_cfgPromise) {
    _cfgPromise = request({ url: '/api/whisper/voice-config', method: 'GET' })
      .catch(() => ({ asrCloud: false, ttsCloud: false, voices: [], dialects: [], defaultVoice: 'warm_sister' }));
  }
  return _cfgPromise;
}

/** 动态加载微信同声传译插件（未授权返回 null，不抛错） */
function getPlugin() {
  if (_pluginTried) return _plugin;
  _pluginTried = true;
  try {
    // eslint-disable-next-line
    _plugin = requirePlugin('WechatSI');
  } catch (e) {
    console.warn('[voice] 同声传译插件未授权，走云端/文字兜底:', e && e.message);
    _plugin = null;
  }
  return _plugin;
}

/**
 * 录音权限前置检查（2026-11-20）
 * 坑：微信的 scope.record 一旦用户点过"拒绝"，系统就再也不会弹授权框，
 * 必须引导用户去「设置-授权管理」手动打开。只靠 rm.start() 报错是补不回来的。
 * 返回值：'granted' 已授权 / 'need' 需弹授权 / 'denied' 曾拒绝需引导设置
 */
function checkRecordPermission() {
  return new Promise((resolve) => {
    wx.getSetting({
      success: (res) => {
        const auth = (res && res.authSetting) || {};
        if (auth['scope.record'] === true) return resolve('granted');
        if (auth['scope.record'] === false) return resolve('denied');
        // 未询问过：直接弹授权框
        wx.authorize({
          scope: 'scope.record',
          success: () => resolve('granted'),
          fail: () => {
            // 授权失败再查一次设置，区分"拒绝"与"其他失败"
            wx.getSetting({
              success: (r2) => {
                const a2 = (r2 && r2.authSetting) || {};
                resolve(a2['scope.record'] === false ? 'denied' : 'need');
              },
              fail: () => resolve('need'),
            });
          },
        });
      },
      fail: () => resolve('need'),
    });
  });
}

/**
 * 引导用户开启麦克风（2026-11-28 改走统一授权工具）
 * 四级递进：弹窗说人话 → 小程序设置页 → 手机系统设置一键跳（低版本给手动路径）
 * 老手机在微信设置页里找不到麦克风开关时，也能跳到系统设置里开
 */
function openRecordSetting() {
  const auth = require('./authorize');
  return auth.ensureRecord({ interactive: true });
}

/**
 * 录音并识别为文字（Promise<string>）
 * 优先云端（原生录音+后端ASR），失败降级插件，再失败 reject 让调用方提示打字
 */
function recordAndRecognize({ dialect = 'zh_CN', asrCloud = false, maxSeconds = 45 } = {}) {
  // 插件可用且云端未开 → 用插件一体化录音识别（零密钥）
  const plugin = getPlugin();
  const doRecord = () => {
    if (plugin && !asrCloud) {
      return pluginRecognize(plugin, dialect);
    }
    // 否则用原生录音 + 后端云端 ASR
    if (asrCloud) {
      return nativeRecord(maxSeconds).then(buf =>
        request({
          url: '/api/whisper/asr',
          method: 'POST',
          data: { audioBase64: buf.base64, format: buf.format, sampleRate: buf.sampleRate, dialect },
        })
      ).then(d => {
        if (d && !d.fallback && d.text) return d.text;
        // 云端失败但插件可用 → 再降级插件
        if (plugin) return pluginRecognize(plugin, dialect);
        throw new Error(d && d.reason ? d.reason : '未识别到语音');
      });
    }
    if (plugin) return pluginRecognize(plugin, dialect);
    return Promise.reject(new Error('本店未开通语音识别，请用文字输入'));
  };

  // 先过权限闸门：没有麦克风权限，后面全是白搭
  return checkRecordPermission().then((state) => {
    if (state === 'granted') return doRecord();
    if (state === 'denied') {
      const err = new Error('麦克风权限未开启');
      err.needSetting = true;
      throw err;
    }
    // state === 'need'：authorize 已失败，提示用户去设置里手动开
    const err = new Error('需要麦克风权限才能说话');
    err.needSetting = true;
    throw err;
  });
}

/** 插件一体化录音识别 */
function pluginRecognize(plugin, dialect) {
  return new Promise((resolve, reject) => {
    let manager;
    try { manager = plugin.getRecordRecognitionManager(); }
    catch (e) { return reject(e); }
    const langMap = { yue: 'zh_HK', zh_CN: 'zh_CN', henan: 'zh_CN', anchui: 'zh_CN', sichuan: 'zh_CN' };
    let done = false;
    const finish = (ok, val) => {
      if (done) return; done = true;
      try { manager.stop(); } catch (e) {}
      if (manager.onStop) manager.onStop = null;
      if (manager.onError) manager.onError = null;
      ok ? resolve(val) : reject(new Error(val));
    };
    manager.onStop = (res) => {
      const text = (res && res.result || '').trim();
      finish(!!text, text || '未听清，请再说一遍');
    };
    manager.onError = (res) => finish(false, (res && res.msg) || '录音失败');
    try {
      manager.start({ duration: 60000, lang: langMap[dialect] || 'zh_CN' });
    } catch (e) {
      reject(e);
    }
    // 暴露一个 stop 方法给页面做"松手结束"
    _activeRecognizer = { stop: () => { try { manager.stop(); } catch (e) {} } };
  });
}

let _activeRecognizer = null;
let _activeRecorder = null;

/** 原生录音 → base64（wx.getRecorderManager，无需插件） */
function nativeRecord(maxSeconds = 45) {
  return new Promise((resolve, reject) => {
    const rm = wx.getRecorderManager();
    _activeRecorder = rm;
    const format = 'mp3';
    // 超时兜底：录音器若因权限/系统异常一直不出 onStop，Promise 会永久挂起，
    // 上层 showLoading 遮罩就撤不掉，返回按钮会被遮罩吃掉（2026-11-20 实测症状）。
    let settled = false;
    const finish = (fn, arg) => { if (settled) return; settled = true; clearTimeout(timer); fn(arg); };
    const timer = setTimeout(() => {
      try { rm.stop(); } catch (e) {}
      finish(reject, new Error('录音超时，请再说一遍'));
    }, (maxSeconds + 8) * 1000);
    try {
      rm.start({
        format,
        sampleRate: 16000,
        encodeBitRate: 48000,
        duration: maxSeconds * 1000,
      });
    } catch (e) {
      finish(reject, new Error('无法启动录音，请检查麦克风权限'));
      return;
    }
    rm.onStop((res) => {
      const filePath = res.tempFilePath;
      if (!filePath) return finish(reject, new Error('录音文件为空'));
      const fsm = wx.getFileSystemManager();
      fsm.readFile({
        filePath, encoding: 'base64',
        success: (r) => finish(resolve, { base64: r.data, format, sampleRate: 16000 }),
        fail: () => finish(reject, new Error('读取录音失败')),
      });
    });
    rm.onError((err) => {
      const msg = (err && err.errMsg) || '';
      if (/auth|permission|deny/i.test(msg)) {
        finish(reject, new Error('麦克风权限未开启'));
      } else {
        finish(reject, new Error('录音失败，请检查麦克风权限'));
      }
    });
  });
}

/** 松手结束当前录音（页面 bindtouchend 调用） */
function stopRecording() {
  if (_activeRecognizer) { const r = _activeRecognizer; _activeRecognizer = null; r.stop(); return true; }
  if (_activeRecorder) { const r = _activeRecorder; _activeRecorder = null; r.stop(); return true; }
  return false;
}

/**
 * 把文字合成为亲切音色并播放（Promise<boolean>，false 表示降级为纯文字）
 */
let _audioCtx = null;
function speak(text, voice = 'warm_sister', ttsCloud = false) {
  if (!text) return Promise.resolve(false);
  if (ttsCloud) {
    return request({
      url: '/api/whisper/tts', method: 'POST',
      data: { text, voice },
    }).then(d => {
      if (d && !d.fallback && d.audioBase64) return playBase64(d.audioBase64);
      const plugin = getPlugin();
      if (plugin) return pluginSpeak(plugin, text);
      return false;
    }).catch(() => {
      const plugin = getPlugin();
      return plugin ? pluginSpeak(plugin, text) : false;
    });
  }
  const plugin = getPlugin();
  return plugin ? pluginSpeak(plugin, text) : Promise.resolve(false);
}

/** 写临时文件播放 base64 mp3 */
function playBase64(base64) {
  return new Promise((resolve) => {
    try {
      const filePath = `${wx.env.USER_DATA_PATH}/whisper_tts_${Date.now()}.mp3`;
      const fsm = wx.getFileSystemManager();
      fsm.writeFile({
        filePath, data: base64, encoding: 'base64',
        success: () => {
          if (!_audioCtx) _audioCtx = wx.createInnerAudioContext();
          _audioCtx.src = filePath;
          _audioCtx.play();
          _audioCtx.onEnded(() => resolve(true));
          _audioCtx.onError(() => resolve(false));
          // 兜底：3 秒后无论如何 resolve，避免长音频卡住 Promise
          setTimeout(() => resolve(true), 3000);
        },
        fail: () => resolve(false),
      });
    } catch (e) { resolve(false); }
  });
}

/** 插件 TTS 兜底 */
function pluginSpeak(plugin, text) {
  return new Promise((resolve) => {
    try {
      plugin.textToSpeech({
        lang: 'zh_CN', tts: true, content: String(text).slice(0, 200),
        success: (res) => {
          if (!res || !res.filename) return resolve(false);
          if (!_audioCtx) _audioCtx = wx.createInnerAudioContext();
          _audioCtx.src = res.filename;
          _audioCtx.play();
          _audioCtx.onEnded(() => resolve(true));
          setTimeout(() => resolve(true), 3000);
        },
        fail: () => resolve(false),
      });
    } catch (e) { resolve(false); }
  });
}

/** 停止播放 / 释放，页面 onUnload 调用 */
function destroy() {
  stopRecording();
  if (_audioCtx) { try { _audioCtx.destroy(); } catch (e) {} _audioCtx = null; }
}

/** 清配置缓存（设置变更后可强制刷新） */
function clearCache() { _cfgPromise = null; }

module.exports = {
  getConfig, getPlugin, recordAndRecognize, stopRecording, speak, destroy, clearCache,
  checkRecordPermission, openRecordSetting,
};
