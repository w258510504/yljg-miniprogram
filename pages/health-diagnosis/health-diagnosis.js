// pages/health-diagnosis/health-diagnosis.js
const api = require('../../utils/api');
const app = getApp();
const permission = require('../../utils/permission');

Page({
  data: {
    diagnosisType: 'tongue',  // tongue=舌象, face=面色
    imageUrl: '',
    analyzing: false,
    report: null,
    reportTime: '',
  },

  // 切换舌象/面色
  switchType(e) {
    const type = e.currentTarget.dataset.type;
    this.setData({
      diagnosisType: type,
      imageUrl: '',
      report: null,
      reportTime: '',
    });
  },

  // 拍照或选图（直接调 wx.chooseImage，绕过 permission 封装层）
  chooseImage() {
    const that = this;
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['camera', 'album'],
      success: function(res) {
        const path = (res.tempFilePaths && res.tempFilePaths[0]) || '';
        if (!path) { wx.showToast({ title: '选择图片失败', icon: 'none' }); return; }
        that.setData({
          imageUrl: path,
          report: null,
        });
      },
      fail: function(err) {
        const msg = (err && err.errMsg) || '';
        if (msg.indexOf('cancel') !== -1) return;
        wx.showToast({ title: '选择失败，请重试', icon: 'none' });
      }
    });
  },

  // 上传图片并调用后端AI分析
  startDiagnosis() {
    if (!this.data.imageUrl || this.data.analyzing) return;
    this.setData({ analyzing: true, report: null });

    const token = wx.getStorageSync(api.TOKEN_KEY) || '';

    wx.uploadFile({
      url: api.baseUrl + '/api/tcm/diagnose',
      filePath: this.data.imageUrl,
      name: 'image',
      formData: { type: this.data.diagnosisType },
      header: { 'Authorization': 'Bearer ' + token },
      success: (res) => {
        try {
          const result = JSON.parse(res.data);
          if (result.code === 0 && result.data) {
            this.setData({
              report: result.data,
              reportTime: this.formatTime(new Date()),
              analyzing: false,
            });
            wx.showToast({ title: '分析完成', icon: 'success' });
          } else {
            throw new Error(result.message || '分析失败');
          }
        } catch (e) {
          console.error('[养生自测] 解析失败:', e);
          wx.showToast({ title: e.message || '分析失败，请重试', icon: 'none' });
          this.setData({ analyzing: false });
        }
      },
      fail: (err) => {
        console.error('[养生自测] 请求失败:', err);
        wx.showToast({ title: '网络错误，请稍后重试', icon: 'none' });
        this.setData({ analyzing: false });
      },
    });
  },

  // 重新测试
  resetDiagnosis() {
    this.setData({ imageUrl: '', report: null, reportTime: '' });
  },

  formatTime(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const h = String(date.getHours()).padStart(2, '0');
    const min = String(date.getMinutes()).padStart(2, '0');
    return `${y}-${m}-${d} ${h}:${min}`;
  },

  // 返回上一页
  goBack() {
    wx.navigateBack();
  },
});
