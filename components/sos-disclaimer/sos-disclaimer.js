// 紧急呼叫免责声明弹层组件（2026-11-11：只保留可滚动文字，语音说明已删除）
// shown = 弹过一次（全局只弹一次，之后任何页面都不再自动弹）
// ack   = 用户明确同意（保留给业务侧判断是否已阅读）
const { SOS_DISCLAIMER, SOS_DISCLAIMER_TITLE } = require('../../utils/constants');

Component({
  data: {
    visible: false,
    title: SOS_DISCLAIMER_TITLE,
    paragraphs: SOS_DISCLAIMER,
  },

  methods: {
    // onConfirm：确认后的回调（如直接发呼叫）；onCancel：取消/关闭回调（如复位长按状态）
    open(onConfirm, onCancel) {
      this._onConfirm = (typeof onConfirm === 'function') ? onConfirm : null;
      this._onCancel = (typeof onCancel === 'function') ? onCancel : null;
      wx.setStorageSync('sosDisclaimerShown', 1);
      // 注册后待展示标记：弹出即消费，避免下次进首页又弹一次
      wx.removeStorageSync('sosDisclaimerPendingRegister');
      this.setData({ visible: true });
    },

    close() {
      this.setData({ visible: false });
    },

    onConfirm() {
      wx.setStorageSync('sosDisclaimerAck', 1);
      wx.setStorageSync('sosDisclaimerShown', 1);
      this.setData({ visible: false });
      const cb = this._onConfirm;
      this._onConfirm = null;
      this._onCancel = null;
      if (cb) cb();
    },

    onCancel() {
      wx.setStorageSync('sosDisclaimerShown', 1);
      this.setData({ visible: false });
      const cb = this._onCancel;
      this._onConfirm = null;
      this._onCancel = null;
      if (cb) cb();
    },

    // 点击内容区不关闭弹层
    noop() {},
  }
});
