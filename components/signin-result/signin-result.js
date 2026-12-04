// components/signin-result/signin-result.js
// 统一签到结果弹窗（2026-12-04 签到裂变第 2 步）
//
// 为什么有这个组件：老吴指出「签到成功只弹 toast /『知道了』，按钮变灰，是死胡同」。
// 三个签到入口（赚积分 / 时间存折 / 平安签到）共用这一套结果弹窗：
//   +5 到账 → 连续天数 + 总分 → 距目标差 X 分 → 邀 N 位好友即可 → 两个出口
// 分值口径全部来自 utils/reward-config（后端 /api/points/reward-config 下发），前端不写死。
const rewardConfig = require('../../utils/reward-config');
const analytics = require('../../utils/analytics');

Component({
  properties: {
    // 是否显示弹窗
    visible: { type: Boolean, value: false },
    // 本次签到到账积分
    got: { type: Number, value: 5 },
    // 签到后当前总分
    total: { type: Number, value: 0 },
    // 连续签到天数
    days: { type: Number, value: 0 },
    // 今天已签过的引导态（再点签到按钮时展示，不带 +5）
    alreadySigned: { type: Boolean, value: false },
    // 主按钮文案覆盖（不传用默认）
    inviteText: { type: String, value: '' },
    redeemText: { type: String, value: '' },
  },

  data: {
    lineBalance: '',   // 已连续签到 3 天 · 现在共 85 分
    lineGap: '',       // 距「泡脚一次」还差 15 分
    lineInvite: '',    // 邀 1 位新用户 +60 分即可够
    registerPoints: 60, // 邀 1 位 = 60 分（口径下发）
    footbathPoints: 50,
    inviteBtn: '邀请好友，拿60分',
    redeemBtn: '看积分能换什么',
    targetName: '',    // 已签态文案里的目标名（想快点换泡脚？）
  },

  observers: {
    'visible, total, got, days, alreadySigned': function () {
      if (!this.data.visible) return;
      if (!this._shown) {
        this._shown = true;
        analytics.track('sign_result_show', { already: this.data.alreadySigned });
      }
      this.refresh();
    },
  },

  lifetimes: {
    attached() {
      const fb = rewardConfig.getFallback();
      this.setData({
        registerPoints: Number(fb.new_user && fb.new_user.register) || 60,
        footbathPoints: Number(fb.redeem && fb.redeem.footbath) || 50,
      });
    },
  },

  methods: {
    refresh() {
      const total = Number(this.data.total) || 0;
      const days = Number(this.data.days) || 0;
      const lines = {
        lineBalance: days > 0
          ? '已连续签到 ' + days + ' 天 · 现在共 ' + total + ' 分'
          : '现在共 ' + total + ' 分',
      };
      this.setData(lines);
      // 距目标 / 邀几人：按当前积分就近取目标，接口异常时留空不挡主流程
      rewardConfig.pickTarget(total).then((target) => {
        if (!target) {
          this.setData({ lineGap: '', lineInvite: '', targetName: '' });
          return;
        }
        this.setData({ lineGap: '距「' + target.name + '」还差 ' + target.gap + ' 分', targetName: target.name });
        rewardConfig.inviteNeeded(target.gap).then((n) => {
          this.setData({ lineInvite: '邀 ' + n + ' 位新用户即可够' });
        });
      });
      rewardConfig.getConfig().then((c) => {
        const per = Number(c.new_user && c.new_user.register) || 60;
        this.setData({
          registerPoints: per,
          inviteBtn: this.data.inviteText || ('邀请好友，拿' + per + '分'),
          redeemBtn: this.data.redeemText || '看积分能换什么',
        });
      });
    },

    noop() {}, // 面板内点击不冒泡到遮罩

    // 主按钮：去邀请（页面侧 navigateTo /pages/referral/neighbor）
    onInvite() {
      analytics.track('sign_result_invite_click', { already: this.data.alreadySigned });
      this.triggerEvent('invite', { from: 'sign_result' });
    },

    // 次按钮：看积分能换什么（页面侧 switchTab 到商城）
    onRedeem() {
      analytics.track('sign_result_redeem_click', {});
      this.triggerEvent('redeem', { from: 'sign_result' });
    },

    // 知道了 / 点遮罩关闭：关闭后原页面功能照常可用
    onClose() {
      this.triggerEvent('close');
    },
  },
});
