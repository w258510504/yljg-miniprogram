// config.js - 小程序环境配置
// 自动识别小程序环境，无需手动切换

const env = wx.getAccountInfoSync().miniProgram.envVersion;

const config = {
  // API 基础地址（三个环境均指向线上）
  baseUrl: 'https://api.ysjbj.cn',

  // 当前环境
  env: env,

  // 是否使用 Mock 数据
  isMock: false,

  // 环境说明
  envDesc: {
    develop: '开发环境',
    trial: '体验版',
    release: '正式版',
  }[env] || '未知环境',
};

module.exports = config;