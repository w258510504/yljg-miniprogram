const ledgerDB = require('../../utils/ledger-db');

const CURRENT_SUB_STORE_KEY = 'ledgerCurrentSubStore';

Page({
  // 空函数：弹窗面板阻止点击冒泡到遮罩层（2026-11-28 修复弹窗误触关闭）
  noop() {},

  data: {
    statusBarHeight: 20,
    stores: [],
    currentStore: null,
    showAdd: false,
    newStoreName: '',
    newStoreAddress: '',
    loading: true,
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({ statusBarHeight: systemInfo.statusBarHeight || 20 });
    this.loadSubStores();
  },

  onShow() {
    this.loadSubStores();
  },

  loadSubStores() {
    var that = this;
    var currentStore = wx.getStorageSync(CURRENT_SUB_STORE_KEY) || null;
    that.setData({ loading: true });
    ledgerDB.getStores().then(function(stores) {
      that.setData({
        stores: stores || [],
        currentStore: currentStore,
        loading: false,
      });
    }).catch(function() {
      that.setData({
        stores: [],
        currentStore: currentStore,
        loading: false,
      });
    });
  },

  // 切换当前子门店
  switchStore(e) {
    var id = String(e.currentTarget.dataset.id);
    var store = null;
    for (var i = 0; i < this.data.stores.length; i++) {
      if (String(this.data.stores[i].id) === id) {
        store = this.data.stores[i];
        break;
      }
    }
    if (!store) return;
    wx.setStorageSync(CURRENT_SUB_STORE_KEY, store);
    this.setData({ currentStore: store });
    wx.showToast({ title: '已切换到 ' + store.name, icon: 'none' });
  },

  // 删除子门店
  deleteStore(e) {
    var that = this;
    var id = String(e.currentTarget.dataset.id);
    var name = e.currentTarget.dataset.name;
    wx.showModal({
      title: '删除门店',
      content: '确定删除「' + name + '」吗？历史账单不受影响。',
      confirmColor: '#ff3b30',
      success: function(res) {
        if (!res.confirm) return;
        ledgerDB.deleteStore(name).then(function() {
          wx.showToast({ title: '已删除', icon: 'success' });
          if (that.data.currentStore && String(that.data.currentStore.id) === id) {
            wx.removeStorageSync(CURRENT_SUB_STORE_KEY);
            that.setData({ currentStore: null });
          }
          that.loadSubStores();
        }).catch(function() {
          wx.showToast({ title: '删除失败', icon: 'none' });
        });
      }
    });
  },

  // 显示添加弹窗
  showAddForm() {
    this.setData({ showAdd: true, newStoreName: '', newStoreAddress: '' });
  },

  // 隐藏添加弹窗
  hideAddForm() {
    this.setData({ showAdd: false });
  },

  onNameInput(e) {
    this.setData({ newStoreName: e.detail.value });
  },

  onAddressInput(e) {
    this.setData({ newStoreAddress: e.detail.value });
  },

  // 确认添加
  confirmAdd() {
    var that = this;
    var name = (this.data.newStoreName || '').trim();
    if (!name) {
      wx.showToast({ title: '请输入门店名称', icon: 'none' });
      return;
    }
    ledgerDB.addStore(name, this.data.newStoreAddress).then(function() {
      that.setData({ showAdd: false });
      wx.showToast({ title: '添加成功', icon: 'success' });
      that.loadSubStores();
    }).catch(function() {
      wx.showToast({ title: '添加失败', icon: 'none' });
    });
  },

  // 查看某个子门店的账单
  viewStore(e) {
    var name = encodeURIComponent(e.currentTarget.dataset.name);
    wx.navigateTo({
      url: '/pages/ledger-stats/ledger-stats?subStore=' + name,
    });
  },
});
