// components/page-nav/page-nav.js
Component({
  properties: {
    // 页面标题
    title: {
      type: String,
      value: ''
    }
  },

  data: {
    statusBarHeight: 20
  },

  lifetimes: {
    attached() {
      const info = wx.getSystemInfoSync();
      this.setData({ statusBarHeight: info.statusBarHeight || 20 });
    }
  },

  methods: {
    // 修复版 goBack：先判断页面栈，栈空则返回首页
    goBack() {
      const pages = getCurrentPages();
      if (pages.length > 1) {
        wx.navigateBack({ delta: 1 });
      } else {
        wx.switchTab({ url: '/pages/home/home' });
      }
    }
  }
});
