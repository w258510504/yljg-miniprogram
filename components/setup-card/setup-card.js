// components/setup-card/setup-card.js
// 一次性设置卡片（2026-12-04）
// 只在首次进入时显示一次。点「一键开启」或「以后再说」都写缓存标记，之后永不再提示。
// 只承接订阅消息授权，不申请定位——老人端未报警前不获取位置。
// 权限配置一项未减，定位/相机等权限仍由对应功能页按需申请。
const cache = require('../../utils/cache');
const api = require('../../utils/api');

Component({
  properties: {
    isElder: { type: Boolean, value: true },
  },

  data: {
    visible: false,
    setting: false,
  },

  lifetimes: {
    attached() {
      const done = cache.get('setup_card_done_v2', { default: false, version: 2 });
      this.setData({ visible: done !== true });
    },
  },

  methods: {
    async onSetup() {
      if (this.data.setting) return;
      this.setData({ setting: true });
      try {
        const res = await api.getWxTemplates();
        const ids = ((res && res.list) || []).map(t => t.templateId).filter(Boolean);
        if (ids.length) {
          const r = await api.subscribeMessage(ids);
          const accepted = ids.filter(id => r[id] === 'accept');
          if (accepted.length) await api.reportSubscribe(accepted);
        }
        cache.set('subscribe_asked_once', true, { version: 1 });
      } catch (e) {
        // 授权失败不拦住用户，照常结束卡片，不反复打扰
      }
      this._finish();
    },

    onSkip() {
      this._finish();
    },

    _finish() {
      cache.set('setup_card_done_v2', true, { version: 2 });
      this.setData({ visible: false, setting: false });
    },
  },
});
