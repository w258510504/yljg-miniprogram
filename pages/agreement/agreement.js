// pages/agreement/agreement.js
const { SOS_DISCLAIMER, SOS_DISCLAIMER_TITLE } = require('../../utils/constants');
const identity = require('../../utils/identity');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "用户协议",
    type: 'user', // user=用户协议 privacy=隐私政策 sos=紧急呼叫免责声明
    title: '用户协议',
    sosParagraphs: [],
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    const type = options.type || 'user';
    let title = '用户协议';
    if (type === 'privacy') title = '隐私政策';
    else if (type === 'sos') title = SOS_DISCLAIMER_TITLE;
    const data = { type, title, pageTitle: title };
    if (type === 'sos') data.sosParagraphs = SOS_DISCLAIMER;
    this.setData(data);
    wx.setNavigationBarTitle({ title });
  },

  goBack() {
    // 返回：长者回首页，其他身份回「我的」，避免非长者被丢到长者首页
    identity.safeBack(1);
  }

});
