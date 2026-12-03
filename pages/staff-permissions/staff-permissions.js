// 员工权限配置（高级员工/店长可用）：授予高级员工 + 服务类型多选
const api = require('../../utils/api');

Page({
  data: {
    list: [],
    canManage: false,
    selfId: null,
    validTypes: ['日间照料', '居家上门', '助餐送餐', '康复护理', '托养照护', '其他'],
    loading: true,
    // 服务类型多选弹层
    showTypeModal: false,
    typeTargetId: null,
    typeTargetName: '',
    typePick: [],
    typeChecked: {},   // 供 wxml 直接取值，避免 wxml 里调 indexOf
  },

  noop() {},

  onShow() {
    if (!api.checkStaffLogin || !api.checkStaffLogin()) {
      wx.showToast({ title: '请先以员工身份登录', icon: 'none' });
      setTimeout(() => wx.navigateTo({ url: '/pages/staff-login/staff-login?from=staff-permissions' }), 800);
      return;
    }
    this.load();
  },

  onPullDownRefresh() { this.load().then(() => wx.stopPullDownRefresh()); },

  load() {
    this.setData({ loading: true });
    return api.staffPermConfig()
      .then((d) => {
        const list = ((d && d.list) || []).map((x) => Object.assign({}, x, {
          levelText: x.isAdmin ? '店长' : (x.isSenior ? '高级员工' : '普通员工'),
          typeText: x.allTypes ? '不限（全部类型）' : ((x.serviceTypes || []).join('、') || '未开通'),
        }));
        this.setData({
          list,
          canManage: !!(d && d.canManage),
          selfId: d && d.selfId,
          validTypes: (d && d.validTypes) || this.data.validTypes,
          loading: false,
        });
      })
      .catch((e) => {
        this.setData({ loading: false });
        wx.showModal({
          title: '没有权限', content: (e && e.message) || '只有店长或高级员工能配置权限', showCancel: false,
          success: () => wx.navigateBack(),
        });
      });
  },

  // 授予/取消高级员工
  toggleSenior(e) {
    const id = Number(e.currentTarget.dataset.id);
    const row = this.data.list.find((x) => x.id === id);
    if (!row) return;
    const want = !row.isSenior;
    wx.showModal({
      title: want ? '设为高级员工' : '取消高级员工',
      content: want
        ? '高级员工可查看本店员工与打卡记录、配置服务类型，并可授予其他普通员工高级身份。需重新登录生效。'
        : '取消后该员工恢复普通员工权限，需重新登录生效。',
      success: (r) => {
        if (!r.confirm) return;
        api.staffPermSetSenior(id, want)
          .then(() => { wx.showToast({ title: '已保存', icon: 'success' }); this.load(); })
          .catch((err) => wx.showModal({ title: '没成功', content: (err && err.message) || '请重试', showCancel: false }));
      },
    });
  },

  // 打开服务类型多选弹层
  editTypes(e) {
    const id = Number(e.currentTarget.dataset.id);
    const row = this.data.list.find((x) => x.id === id);
    if (!row || row.isAdmin) return;
    const current = row.allTypes ? [] : (row.serviceTypes || []);
    const checked = {};
    current.forEach((t) => { checked[t] = true; });
    this.setData({
      showTypeModal: true,
      typeTargetId: id,
      typeTargetName: row.name || '员工',
      typePick: current.slice(),
      typeChecked: checked,
    });
  },

  onTypeCheck(e) {
    const t = e.currentTarget.dataset.type;
    const pick = this.data.typePick.slice();
    const checked = Object.assign({}, this.data.typeChecked);
    const i = pick.indexOf(t);
    if (i >= 0) { pick.splice(i, 1); checked[t] = false; } else { pick.push(t); checked[t] = true; }
    this.setData({ typePick: pick, typeChecked: checked });
  },

  closeTypeModal() { this.setData({ showTypeModal: false }); },

  saveTypes() {
    const id = this.data.typeTargetId;
    const pick = this.data.typePick.slice();
    api.staffPermSetTypes(id, pick)
      .then(() => {
        this.setData({ showTypeModal: false });
        wx.showToast({ title: '已保存', icon: 'success' });
        this.load();
      })
      .catch((err) => wx.showModal({ title: '没成功', content: (err && err.message) || '请重试', showCancel: false }));
  },
});
