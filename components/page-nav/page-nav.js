// components/page-nav/page-nav.js
const identity = require('../../utils/identity');

Component({
  properties: {
    // 页面标题
    title: {
      type: String,
      value: ''
    }
  },

  data: {
    statusBarHeight: 20,
    // 2026-11-25 华为机修复：安卓/鸿蒙上 env(safe-area-inset-top) 常返回 0，
    // 导航条贴到状态栏底下，返回按钮被状态栏图标/挖孔盖住点不到。
    // 改用 getWindowInfo/getSystemInfo 的真实 statusBarHeight 作主值。
    navTop: 20
  },

  lifetimes: {
    attached() {
      let top = 20;
      try {
        const info = (wx.getWindowInfo && wx.getWindowInfo()) || wx.getSystemInfoSync();
        top = Number(info.statusBarHeight) || 20;
      } catch (e) {}
      // 底线：低于 20px 一律按 20px，避免某些机型返回 0
      if (top < 20) top = 20;
      this.setData({ statusBarHeight: top, navTop: top });
    }
  },

  methods: {
    // 返回：长者回首页，其他身份回「我的」，避免非长者被丢到长者首页
    goBack() {
      identity.safeBack(1);
    },
    goHome() { wx.switchTab({ url: '/pages/home/home' }); },
    goProfile() { wx.switchTab({ url: '/pages/profile/profile' }); },
    // 2026-11-15：切换身份统一入口。按钮下移到胶囊避让工具行，
    // 不再放在右上角被微信原生菜单遮挡；按当前身份带对应登录 Tab。
    goSwitchRole() {
      const id = identity.resolve();
      wx.navigateTo({
        url: '/pages/login/login?from=nav&tab=' + (id.loginTab || 0)
      });
    }
  }
});
