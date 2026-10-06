// pages/health-test/health-test.js
// 健康自测 - 传统养生参考 v2.0（支持舌象/面色拍照）
const api = require('../../utils/api');

console.log('[养生参考] JS 加载完成, timestamp:', Date.now());

Page({
  data: {
    statusBarHeight: 20,

    // ===== 观察方式 =====
    observeType: 'tongue',  // 'text' | 'tongue' | 'face' 默认舌象

    // ===== 配额 =====
    freeRemaining: 2,
    freeTotal: 2,

    // ===== 输入 =====
    capturedImagePath: '',   // 拍照/相册选中的图片本地路径
    symptoms: '',
    model: 'flash',          // 'flash' | 'pro'
    canSubmit: false,
    loading: false,

    // ===== 结果 =====
    result: null,
    resultTime: '',
    parsedResult: {},
    showRaw: false,

    // ===== 隐私弹窗 =====
    showPrivacyModal: false,
    privacyName: '银龄时光',
  },

  onLoad() {
    const sysInfo = wx.getSystemInfoSync();
    this.setData({ statusBarHeight: sysInfo.statusBarHeight || 20 });
    this.loadQuota();
  },

  onShow() {
    this.loadQuota();
  },

  // ===== 加载今日剩余次数 =====
  async loadQuota() {
    try {
      const res = await api.request({
        url: '/api/health-test/remaining',
        method: 'GET',
      });
      if (res) {
        this.setData({
          freeRemaining: res.freeRemaining,
          freeTotal: res.freeTotal,
        });
      }
    } catch (e) {
      console.log('[养生参考] 获取配额失败', e);
    }
  },

  // ===== 选择观察方式 =====
  selectObserveType(e) {
    const type = e.currentTarget.dataset.type;
    this.setData({ observeType: type });
    this.updateCanSubmit();
  },

  // ===== 拍照/选相册 =====
  // 2026-07-16: 改用新版 chooseMedia 模式（不预检查权限，让系统自己弹窗）
  // 老版用 wx.authorize({scope: 'scope.album'}) 在新版 WeChat 已废除

  // 临时调试：验证按钮点击是否生效
  testTap() {
    console.log('[调试] testTap 被触发! JS 运行正常!');
    wx.showModal({
      title: '✅ 点击有效！',
      content: '按钮点击正常工作，问题在 takePhoto 函数内',
      showCancel: false,
    });
  },

  // 显示隐私授权弹窗
  showPrivacyModal() {
    this.setData({ showPrivacyModal: true });
  },

  // 关闭隐私授权弹窗
  hidePrivacyModal() {
    this.setData({ showPrivacyModal: false });
  },

  // 用户点"同意授权"按钮后触发（微信自动回调 bindagreeprivacyauthorization）
  onPrivacyAgree(e) {
    console.log('[隐私] 用户同意授权', e);
    this.setData({ showPrivacyModal: false });
    const source = this.data._pendingSource || 'camera';
    const that = this;
    setTimeout(() => { that._doChooseMedia(source); }, 100);
  },

  takePhoto(e) {
    console.log('[拍照] takePhoto 被触发', e.currentTarget.dataset);
    const source = e.currentTarget.dataset.source; // 'camera' | 'album'
    console.log('[拍照] source=', source);
    wx.showModal({
      title: '✅ takePhoto 触发',
      content: 'source=' + source,
      showCancel: false,
    });
    this._doChooseMedia(source);
  },

  // 实际调用选择（直接调 wx.chooseImage，绕过权限封装层）
  _doChooseMedia(source) {
    const that = this;
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: [source],  // 'camera' 或 'album'
      success: function(res) {
        console.log('[拍照] 成功', res);
        const tempFilePath = (res.tempFilePaths && res.tempFilePaths[0]) || '';
        if (!tempFilePath) {
          wx.showToast({ title: '选择图片失败，请重试', icon: 'none' });
          return;
        }
        that.setData({ capturedImagePath: tempFilePath });
        that.updateCanSubmit();
      },
      fail: function(err) {
        console.log('[拍照] 失败', err);
        const msg = (err && err.errMsg) || '';
        if (msg.indexOf('cancel') !== -1 || msg.indexOf('取消') !== -1) {
          console.log('[拍照] 用户取消');
          return;
        }
        // 隐私权限被拒：弹出隐私授权弹窗
        if (msg.indexOf('privacy') !== -1 || (err && err.errno === 104)) {
          console.log('[拍照] 隐私权限被拒，显示授权弹窗');
          that.setData({ _pendingSource: source, showPrivacyModal: true });
          return;
        }
        wx.showToast({
          title: source === 'camera' ? '拍照失败，请重试' : '选择失败，请重试',
          icon: 'none',
          duration: 2500,
        });
      }
    });
  },

  // 权限被拒，引导开启设置
  _showAuthTip(source) {
    const isCamera = source === 'camera'
    wx.showModal({
      title: isCamera ? '需要相机权限' : '需要相册权限',
      content: isCamera
        ? '请在"设置"中开启相机访问权限，以便拍摄舌象/面色照片进行分析'
        : '请在"设置"中开启相册访问权限，以便从相册选择照片进行分析',
      confirmText: '去设置',
      success: (res) => {
        if (res.confirm) {
          wx.openSetting({})
        }
      },
    })
  },

  // ===== 预览已拍照片 =====
  previewImage() {
    if (this.data.capturedImagePath) {
      wx.previewImage({
        urls: [this.data.capturedImagePath],
        current: this.data.capturedImagePath,
      });
    }
  },

  // ===== 症状文字输入 =====
  onSymptomsInput(e) {
    const val = e.detail.value || '';
    this.setData({ symptoms: val });
    this.updateCanSubmit();
  },

  // ===== 判断是否可以提交 =====
  updateCanSubmit() {
    const { observeType, capturedImagePath, symptoms } = this.data;
    let ok = false;
    if (observeType === 'text') {
      ok = symptoms.trim().length >= 5;
    } else {
      // 有图片时，文字可选填（允许空）；无图片时文字必填
      ok = capturedImagePath.length > 0 || symptoms.trim().length >= 5;
    }
    this.setData({ canSubmit: ok });
  },

  // ===== 切换模型 =====
  switchModel(e) {
    this.setData({ model: e.currentTarget.dataset.model });
  },

  // ===== 提交分析 =====
  async submitAnalyze() {
    if (!this.data.canSubmit || this.data.loading) return;

    const { observeType, capturedImagePath, symptoms, model } = this.data;

    this.setData({ loading: true, result: null, parsedResult: {}, showRaw: false });

    try {
      let res;

      if (observeType === 'text') {
        // ===== 纯文字分析（走 health-test 文字接口）=====
        const text = symptoms.trim();
        if (text.length < 5) {
          wx.showToast({ title: '请详细描述症状（至少5个字）', icon: 'none' });
          this.setData({ loading: false });
          return;
        }

        res = await api.request({
          url: '/api/health-test/analyze',
          method: 'POST',
          data: { symptoms: text, model },
        });

        if (res && (res.analysis || res.rawContent)) {
          const parsed = this.parseTextAnalysis(res.analysis || res.rawContent);
          this.setData({
            result: { ...res, modelLevel: model, observeType: 'text' },
            resultTime: this.formatTime(new Date()),
            parsedResult: parsed,
            loading: false,
            freeRemaining: res.remainingFree || this.data.freeRemaining - 1,
          });
          wx.showToast({ title: '分析完成', icon: 'success' });
        } else {
          throw new Error('返回数据异常');
        }

      } else {
        // ===== 舌象/面色分析（走 tcm 图片接口）=====
        if (!capturedImagePath) {
          wx.showToast({ title: '请先拍摄照片', icon: 'none' });
          this.setData({ loading: false });
          return;
        }

        // 显示分析中
        wx.showLoading({ title: 'AI 分析中...' });

        // 调用 tcm 图片分析接口
        res = await this.uploadAndAnalyze(capturedImagePath, observeType, model, symptoms.trim());

        wx.hideLoading();

        if (res && res.code === 0) {
          const parsed = this.parseTcmResult(res.data);
          this.setData({
            result: { ...res.data, modelLevel: model, observeType, imageIncluded: true },
            resultTime: this.formatTime(new Date()),
            parsedResult: parsed,
            loading: false,
          });
          wx.showToast({ title: '分析完成', icon: 'success' });
        } else {
          throw new Error(res && res.message ? res.message : '分析返回异常');
        }
      }
    } catch (e) {
      wx.hideLoading();
      console.error('[养生参考] 分析失败', e);
      let msg = e.message || e.errMsg || '分析失败，请稍后重试';
      // 处理常见错误
      if (msg.includes('401')) msg = '请先登录后重试';
      if (msg.includes('timeout')) msg = '网络超时，请重试';
      wx.showToast({ title: msg, icon: 'none', duration: 3000 });
      this.setData({ loading: false });
    }
  },

  // ===== 上传图片并分析（改用 base64 + /api/ai/tongue）=====
  uploadAndAnalyze(imagePath, type, model, symptoms) {
    return new Promise((resolve, reject) => {
      wx.getFileSystemManager().readFile({
        filePath: imagePath,
        encoding: 'base64',
        success: (fileRes) => {
          const base64 = fileRes.data;
          const token = wx.getStorageSync(api.TOKEN_KEY) || '';
          wx.request({
            url: 'https://api.ysjbj.cn/api/ai/tongue',
            method: 'POST',
            data: {
              imageBase64: 'data:image/jpeg;base64,' + base64,
              type: type,
              symptoms: symptoms || '',
            },
            header: {
              'Content-Type': 'application/json',
              'Authorization': token ? `Bearer ${token}` : '',
            },
            timeout: 60000,
            success: (res) => {
              if (res.statusCode === 200 && res.data) {
                resolve(res.data);
              } else {
                reject(new Error((res.data && res.data.message) || 'request failed'));
              }
            },
            fail: (err) => {
              reject(new Error(err.errMsg || 'network error'));
            },
          });
        },
        fail: (err) => {
          reject(new Error('read image failed: ' + (err.errMsg || 'unknown')));
        },
      });
    });
  },

  // ===== 解析纯文字分析结果（兼容 health-test 接口）=====
  parseTextAnalysis(text) {
    const result = {};

    // 体质判定
    const constMatch = text.match(/体质[类型判定：:]\s*[:：]?\s*([^\n]+)/);
    if (constMatch) {
      result.constitution = constMatch[1].trim();
    } else {
      const blockMatch = text.match(/【体质判定】([\s\S]*?)【/);
      if (blockMatch) {
        const lines = blockMatch[1].trim().split('\n');
        lines.forEach(line => {
          if (line.includes('体质') && !result.constitution) {
            result.constitution = line.replace(/.*[：:]\s*/, '').trim();
          }
          if (line.includes('辨证') && !result.constitutionDesc) {
            result.constitutionDesc = line.replace(/.*[：:]\s*/, '').trim();
          }
        });
      }
    }
    if (!result.constitution) {
      const firstLine = text.split('\n').find(l => l.trim().length > 4);
      result.constitution = firstLine ? firstLine.trim().substring(0, 50) : '详见完整分析';
    }

    // 核心建议
    const adviceMap = { '饮食': 'diet', '茶饮': 'tea', '穴位': 'acupoint', '运动': 'exercise', '起居': 'rest' };
    const advice = {};
    const adviceBlock = text.match(/【核心建议】([\s\S]*?)【/);
    if (adviceBlock) {
      Object.keys(adviceMap).forEach(key => {
        const re = new RegExp(`${key}[：:]\\s*([^\\n]+)`, 'i');
        const m = adviceBlock[1].match(re);
        if (m) advice[adviceMap[key]] = m[1].trim();
      });
    }
    if (Object.keys(advice).length > 0) result.diet = advice;

    // 预警
    const warningMatch = text.match(/【预警信号】([\s\S]*?)【/);
    if (warningMatch) result.warning = warningMatch[1].trim();
    if (!result.warning) {
      const warnLine = text.match(/(剧烈胸痛|咯血|晕厥|持续高热|立即外出陪同)/);
      if (warnLine) result.warning = '如出现：' + warnLine[0] + '等症状，请立即外出陪同。';
    }

    // 免责
    const discMatch = text.match(/【免责[^】]*】([\s\S]*?)$/);
    if (discMatch) result.disclaimer = discMatch[1].trim();

    return result;
  },

  // ===== 解析舌象/面色分析结果（兼容 /api/ai/tongue 返回格式）=====
  parseTcmResult(data) {
    // /api/ai/tongue 返回: { analysis: "long text string", model: "glm-4.6v-flash" }
    if (typeof data === 'string') {
      return {
        constitution: '详见下方分析',
        analysis: data.substring(0, 500),
        disclaimer: '本分析基于 AI 图像推断，仅供养生参考。如有需要，请联系专业机构。',
      };
    }
    const analysisText = data.analysis || '';
    return {
      constitution: '详见下方分析',
      analysis: analysisText,
      diet: data.diet || {},
      exercise: data.exercise || [],
      herbs: data.herbs || [],
      summary: data.summary || '',
      disclaimer: '本分析基于 AI 图像推断，仅供养生参考。如有需要，请联系专业机构。',
    };
  },

  // ===== 重新测试 =====
  resetAnalyze() {
    this.setData({
      observeType: 'text',
      capturedImagePath: '',
      symptoms: '',
      result: null,
      resultTime: '',
      parsedResult: {},
      showRaw: false,
      canSubmit: false,
    });
  },

  // ===== 切换完整分析显示 =====
  toggleRaw() {
    this.setData({ showRaw: !this.data.showRaw });
  },

  // ===== 付费增次 =====
  goPay() {
    wx.showToast({ title: '付费功能开发中，敬请期待', icon: 'none' });
  },

  // ===== 查看历史 =====
  goHistory() {
    wx.showToast({ title: '历史报告功能开发中', icon: 'none' });
  },

  // ===== 返回 =====
  goBack() {
    wx.navigateBack();
  },

  // ===== 分享 =====
  onShareAppMessage() {
    return {
      title: '银龄时光 - 传统养生参考，关爱父母健康',
      path: '/pages/health-test/health-test',
    };
  },

  // ===== 时间格式化 =====
  formatTime(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  },
});
