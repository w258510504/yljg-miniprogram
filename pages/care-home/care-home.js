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
      // 家属：引导订阅 SOS + 无活动提醒模板（一次性订阅，攒发送次数），并拉取父母活动状态
      this.ensureSubscribe();
      this.loadElderStatus();
    }
  },

  // ===== 待命接单（志愿者/社区）=====
  async toggleDuty() {
    const onDuty = !this.data.onDuty;
    this.setData({ onDuty });
    wx.setStorageSync('rescue_on_duty', onDuty);
    if (onDuty) {
      // 开启待命：先引导授权订阅（否则 5 公里内也收不到求助推送），再启动位置上报
      await this.ensureSubscribe();
      locReporter.start(this.data.userType);
      wx.showToast({ title: '已开启待命，就近接单中', icon: 'success' });
    } else {
      locReporter.stop();
      wx.showToast({ title: '已关闭待命', icon: 'none' });
    }
  },

  // 引导授权订阅（一次性订阅，攒发送次数；关爱端用 careToken 上报）
  // 覆盖：SOS 紧急求助、设备告警、移位、老人无活动提醒。家属/志愿者/社区均适用。
  async ensureSubscribe() {
    try {
      const res = await api.getWxTemplates();
      const list = (res && res.list) || [];
      const tmplIds = list.map((t) => t.templateId).filter(Boolean);
      if (!tmplIds.length) return;
      const authRes = await api.subscribeMessage(tmplIds);
      const accepted = tmplIds.filter((tid) => authRes[tid] === 'accept');
      if (accepted.length) await api.reportSubscribe(accepted, { careToken: true });
    } catch (e) {
      console.error('订阅授权失败:', e);
    }
  },

  // ===== 家属：父母 =====
  loadElders() {
    this.setData({ loadingElders: true });
    api.getMyElders().then(data => {
      this.setData({ elderList: (data && data.list) || [], loadingElders: false });
      this.loadElderStatus();
    }).catch(() => {
      this.setData({ loadingElders: false });
    });
  },

  // 拉取父母「今日活动状态」（无活动监测用）：是否纳入监测、今日是否活跃、最后活跃时间
  loadElderStatus() {
    api.request({ url: '/api/elder-monitor/elder-status', careToken: true }).then(data => {
      const list = (data && data.list) || [];
      const map = {};
      list.forEach(s => { map[s.elderId] = s; });
      const elderList = (this.data.elderList || []).map(e => {
        const st = map[e.id];
        if (!st) return e;
        return Object.assign({}, e, {
          monitored: st.monitored,
          todayActive: st.todayActive,
          lastActiveAt: st.lastActiveAt,
          lastNotifiedAt: st.lastNotifiedAt,
        });
      });
      this.setData({ elderList });
    }).catch(() => {});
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
    // 展示已绑定长辈的真实信息，并可一键拨打（不再弹「开发中」）
    const elder = (this.data.elderList || []).find(x => String(x.id) === String(id));
    if (!elder) {
      wx.showToast({ title: '未找到该长辈信息', icon: 'none' });
      return;
    }
    const phone = elder.phone ? String(elder.phone) : '';
    wx.showModal({
      title: elder.name || '长辈信息',
      content: phone ? `联系电话：${phone}` : '尚未留存联系电话，可到门店补充',
      confirmText: phone ? '拨打电话' : '知道了',
      cancelText: '关闭',
      success: (res) => {
        if (res.confirm && phone) {
          wx.makePhoneCall({ phoneNumber: phone, fail: () => {} });
        }
      }
    });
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
