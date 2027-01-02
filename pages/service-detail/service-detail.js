// pages/service-detail/service-detail.js
// 服务详情页 v2.0 2026-07-16 服务详情完整内容版
const { getServiceDetail } = require('../../utils/api');
const PKG = require('../../utils/package-data');
const STORE = require('../../utils/package-store');

// 8个分类ID → 中文名称映射（审核友好显示名）
const CAT_NAMES = {
  1: '日常照料',
  2: '家政保洁',
  3: '代购服务',
  4: '健康指导',
  5: '陪诊外出',
  6: '代办事项',
  7: '助餐服务',
  8: '陪伴服务',
  1745: '家政服务',
};

// 解析 notes 为数组（按换行拆分，每行一条）
function parseNotesArray(notes) {
  if (!notes) return [];
  // 支持 \n 和 \r\n 分隔
  const lines = notes.split(/\r?\n/).filter(l => l.trim().length > 0);
  // 去掉每行开头的 • 或 - 或 数字
  return lines.map(l => l.replace(/^[•\-\d\.\s]+/, '').trim()).filter(l => l.length > 0);
}

// 解析 flow（可能是 JSON 字符串或数组）
function parseFlow(flow) {
  if (!flow) return [];
  if (Array.isArray(flow)) return flow;
  try {
    return JSON.parse(flow);
  } catch {
    return [];
  }
}

Page({
  data: {
    statusBarHeight: 20,
    service: {},
    categoryName: '',
    relatedPackages: [],
    pointsCalc: null,
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });

    // AI 积分抵扣测算：handoff query 带 balance/need，页面直接展示「我的积分余额 + 够不够」
    var pointsCalc = null;
    if (options && options.balance != null && options.need != null) {
      var bal = Number(options.balance), need = Number(options.need);
      if (isFinite(bal) && isFinite(need)) {
        pointsCalc = { balance: bal, need: need, enough: bal >= need, gap: Math.max(0, Math.ceil(need - bal)) };
      }
    }
    this.setData({ pointsCalc: pointsCalc });

    if (options.id) {
      this.loadService(options.id);
    } else {
      wx.showToast({ title: '服务信息不存在', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 1500);
    }
  },

  async loadService(id) {
    wx.showLoading({ title: '加载中...' });
    try {
      const res = await getServiceDetail(id);
      if (res.code === 0 && res.data) {
        const svc = res.data;

        // 解析 flow 和 notes
        const flow = parseFlow(svc.flow);
        const notesArray = parseNotesArray(svc.notes);

        // 按 category_id 取中文分类名（优先新字段，兜底旧 category 字符串）
        let catName = CAT_NAMES[parseInt(svc.category_id)] || '';
        if (!catName && svc.category) {
          const legacyNames = {
            nursing: '日常照料',
            housekeeping: '家政保洁',
            errand: '代购服务',
            maintenance: '健康指导',
            device: '设备租赁',
            member: '陪伴服务',
            health: '智能设备',
          };
          catName = legacyNames[svc.category] || svc.category || '';
        }

        this.setData({
          service: {
            ...svc,
            flow,
            notesArray,
          },
          categoryName: catName,
          relatedPackages: PKG.matchByServiceName(svc.name || ''),
        });

        // SaaS：门店自定义套餐价格/关键词合并后再刷新「相关套餐」卡片
        const self = this;
        STORE.ensure().then(function () {
          self.setData({ relatedPackages: PKG.matchByServiceName(svc.name || '') });
        });

        console.log('[service-detail] 加载成功:', svc.name, '| 分类:', catName);
      } else {
        wx.showToast({ title: '服务不存在或已下架', icon: 'none' });
        setTimeout(() => wx.navigateBack(), 1500);
      }
    } catch (err) {
      console.error('加载服务详情失败:', err);
      wx.showToast({ title: '加载失败，请重试', icon: 'none' });
    } finally {
      wx.hideLoading();
    }
  },

  // 跳转到预约表单（带上服务ID + 所属门店ID，避免预约页提交按钮因缺 storeId 永久禁用）
  goAppointment() {
    const svc = this.data.service;
    if (!svc || !svc.id) {
      wx.showToast({ title: '服务信息有误', icon: 'none' });
      return;
    }
    const storeId = svc.store_id || svc.storeId || '';
    wx.navigateTo({
      url: `/pages/appointment/appointment?serviceId=${svc.id}&storeId=${storeId}&from=detail`,
    });
  },

  // 相关套餐：按次点单 → 长期照护套餐的向上引导
  goPackageDetail(e) {
    wx.navigateTo({ url: '/pages/package-detail/package-detail?id=' + e.currentTarget.dataset.id });
  },

  goPackages() {
    wx.navigateTo({ url: '/pages/packages/packages' });
  },

  goBack() {
    wx.navigateBack();
  }
});
