// pages/care-home/care-home.js
// 关爱端首页：志愿者 / 社区工作者 / 家属 三合一（按 user_type 区分）
const app = getApp();
const api = require('../../utils/api');
const locReporter = require('../../utils/location-report');

const ROLE_CFG = {
  volunteer: { title: '志愿者中心', icon: '🤝', type: 'volunteer', desc: '就近响应老人求助，服务赚积分' },
  community: { title: '社区工作者', icon: '🏘️', type: 'community', desc: '服务本片区老人，接收求助与关怀任务' },
  child: { title: '家属中心', icon: '👨‍👩‍👧', type: 'child', desc: '关注父母安全，及时收到紧急求助提醒' },
};

Page({
  data: {
    roleTitle: '关爱中心',
    roleIcon: '❤️',
    userType: '',
    onDuty: false,       // 待命接单开关（志愿者/社区）
    isRescuer: false,    // 是否为救援人员（志愿者/社区）
    elderList: [],       // 家属绑定的父母
    loadingElders: false,
  },

  onLoad() {
    this.initRole();
  },

  onShow() {
    this.initRole();
  },

  onUnload() {
    locReporter.stop();
  },

  initRole() {
    const info = api.getCareInfo() || {};
    const utype = info.user_type || 'volunteer';
    const cfg = ROLE_CFG[utype] || ROLE_CFG.volunteer;
    const isRescuer = utype === 'volunteer' || utype === 'community';
    // 待命开关持久化，onShow 时恢复
    const onDuty = isRescuer ? (wx.getStorageSync('rescue_on_duty') === true) : false;
    this.setData({
      roleTitle: cfg.title,
      roleIcon: cfg.icon,
      userType: utype,
      isRescuer,
      onDuty,
    });
    // 若开关曾开启，静默恢复位置上报（不弹授权窗）
    if (isRescuer && onDuty) {
      locReporter.start(cfg.type, { silent: true });
    }
    if (utype === 'child') {
      this.loadElders();
    }
  },

  // ===== 待命接单（志愿者/社区）=====
  async toggleDuty() {
    const onDuty = !this.data.onDuty;
    this.setData({ onDuty });
    wx.setStorageSync('rescue_on_duty', onDuty);
    if (onDuty) {
      // 开启待命：先引导授权 SOS 订阅（否则 5 公里内也收不到求助推送），再启动位置上报
      await this.ensureSosSubscribe();
      locReporter.start(this.data.userType);
      wx.showToast({ title: '已开启待命，就近接单中', icon: 'success' });
    } else {
      locReporter.stop();
      wx.showToast({ title: '已关闭待命', icon: 'none' });
    }
  },

  // 引导授权 SOS 紧急求助订阅（一次性订阅，攒发送次数；关爱端用 careToken 上报）
  async ensureSosSubscribe() {
    try {
      const res = await api.getWxTemplates();
      const list = (res && res.list) || [];
      const tmplIds = list.map((t) => t.templateId).filter(Boolean);
      if (!tmplIds.length) return;
      const authRes = await api.subscribeMessage(tmplIds);
      const accepted = tmplIds.filter((tid) => authRes[tid] === 'accept');
      if (accepted.length) await api.reportSubscribe(accepted, { careToken: true });
    } catch (e) {
      console.error('志愿者/社区 SOS 订阅授权失败:', e);
    }
  },

  // ===== 家属：父母 =====
  loadElders() {
    this.setData({ loadingElders: true });
    api.getMyElders().then(data => {
      this.setData({ elderList: (data && data.list) || [], loadingElders: false });
    }).catch(() => {
      this.setData({ loadingElders: false });
    });
  },

  bindElder() {
    wx.showModal({
      title: '绑定父母',
      editable: true,
      placeholderText: '请输入父母（长者）的手机号',
      success: (res) => {
        if (res.confirm && res.content) {
          const phone = res.content.trim();
          if (!/^1[3-9]\d{9}$/.test(phone)) {
            wx.showToast({ title: '手机号格式不正确', icon: 'none' });
            return;
          }
          wx.showLoading({ title: '绑定中...' });
          api.bindElderToFamily({ elderPhone: phone }).then(() => {
            wx.hideLoading();
            wx.showToast({ title: '绑定成功', icon: 'success' });
            this.loadElders();
          }).catch(err => {
            wx.hideLoading();
            wx.showToast({ title: err.message || '绑定失败', icon: 'none' });
          });
        }
      }
    });
  },

  viewElder(e) {
    const id = e.currentTarget.dataset.id;
    // 家属查看父母详情/状态（后续接 IoT 监测时展示，先简单提示）
    wx.showToast({ title: '父母详情开发中', icon: 'none' });
  },

  // ===== 通用 =====
  goElderHome() {
    wx.switchTab({ url: '/pages/home/home' });
  },

  onLogout() {
    wx.showModal({
      title: '确认退出',
      content: '确定要退出当前登录吗？',
      success: (res) => {
        if (res.confirm) {
          locReporter.stop();
          wx.removeStorageSync('rescue_on_duty');
          api.careLogout();
          wx.reLaunch({ url: '/pages/login/login' });
        }
      }
    });
  },
});
