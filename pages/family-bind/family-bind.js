// pages/family-bind/family-bind.js
// 家属绑定长者：子女微信登录绑定父母，绑定后授权订阅，接收长者 SOS/设备/失联提醒
const api = require('../../utils/api');
const identity = require('../../utils/identity');

Page({
  data: {
    elderId: null,
    elderName: '',
    binding: false,
    bound: false
  },

  onLoad(options) {
    this.setData({
      elderId: options.elderId ? Number(options.elderId) : null,
      elderName: options.elderName || ''
    });
  },

  // 确认绑定 + 授权订阅
  async doBind() {
    if (this.data.binding) return;
    if (!this.data.elderId) {
      wx.showToast({ title: '缺少长者信息', icon: 'none' });
      return;
    }
    this.setData({ binding: true });
    try {
      const code = await api.getWxCode();
      await api.bindFamily(code, this.data.elderId, '');
      this.setData({ bound: true });
      wx.showToast({ title: '绑定成功', icon: 'success' });
      this.trySubscribe(); // 绑定后引导授权，让家属手机能收到提醒
      // 绑定长辈成功后引导关注服务号（长期收提醒，与订阅授权分开，延迟避开原生弹窗）
      setTimeout(() => {
        const c = this.selectComponent('#followMpGuide');
        if (c && c.guide) c.guide('family');
      }, 1200);
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '绑定失败', icon: 'none' });
    } finally {
      this.setData({ binding: false });
    }
  },

  // 引导授权订阅（家属点允许，SOS/设备/失联消息发到家属微信）
  async trySubscribe() {
    try {
      const res = await api.getWxTemplates();
      const list = (res && res.list) || [];
      const tmplIds = list.map(t => t.templateId).filter(Boolean);
      if (!tmplIds.length) return;
      const authRes = await api.subscribeMessage(tmplIds);
      const accepted = tmplIds.filter(tid => authRes[tid] === 'accept');
      if (accepted.length) {
        await api.reportSubscribe(accepted);
      }
    } catch (e) {
      console.error('订阅引导失败:', e);
    }
  },

  goBack() {
    wx.navigateBack({ fail: () => identity.safeBack(1) });
  }
});
