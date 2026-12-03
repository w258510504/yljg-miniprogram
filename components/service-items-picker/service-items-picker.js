// 服务项目勾选弹层（2026-11-27）
// 用法：<service-items-picker show="{{show}}" bind:confirm="onItemsConfirm" bind:cancel="onItemsCancel" />
// confirm 事件 detail = { items: ['助餐(上门送餐)', ...] }（按勾选顺序、去重）
const CATALOG = require('../../utils/service-items');

Component({
  properties: {
    show: { type: Boolean, value: false, observer(nw) {
      // 每次打开重置：面板状态归零，避免上次勾选残留
      if (nw) this.reset();
    } },
    // 2026-11-27：守望者做单项服务可留空，传 optional=true 时不强制至少1项；员工端默认仍强制
    optional: { type: Boolean, value: false },
  },

  data: {
    groups: CATALOG,
    selMap: {},      // 项目名 -> true
    groupSel: {},    // 大类名 -> 已选数（角标）
    openMap: {},     // 大类名 -> 是否展开
    count: 0,
  },

  methods: {
    noop() {},
    reset() {
      this.setData({ selMap: {}, groupSel: {}, openMap: {}, count: 0 });
    },

    toggleGroup(e) {
      const name = e.currentTarget.dataset.name;
      this.setData({ ['openMap.' + name]: !this.data.openMap[name] });
    },

    toggleItem(e) {
      const { item, group } = e.currentTarget.dataset;
      const selMap = Object.assign({}, this.data.selMap);
      const groupSel = Object.assign({}, this.data.groupSel);
      if (selMap[item]) {
        delete selMap[item];
        groupSel[group] = (groupSel[group] || 1) - 1;
        if (!groupSel[group]) delete groupSel[group];
      } else {
        selMap[item] = true;
        groupSel[group] = (groupSel[group] || 0) + 1;
      }
      this.setData({ selMap, groupSel, count: Object.keys(selMap).length });
    },

    onClear() { this.reset(); },

    onCancel() { this.triggerEvent('cancel'); },

    onConfirm() {
      // 员工端国标要求至少勾 1 项；守望者 optional=true 时允许留空
      const items = Object.keys(this.data.selMap);
      if (!items.length && !this.data.optional) {
        wx.showToast({ title: '请至少勾选一项服务项目', icon: 'none' });
        return;
      }
      this.triggerEvent('confirm', { items });
    },
  },
});
