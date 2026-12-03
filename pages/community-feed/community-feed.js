// pages/community-feed/community-feed - 邻居在干啥（本店动态）
const api = require('../../utils/api');

Page({
  data: { feeds: [], loading: true },
  onShow() { this.load(); },
  async load() {
    try {
      const r = await api.feedList();
      const list = (r && r.list) || [];
      this.setData({
        feeds: list.map(x => Object.assign({}, x, { timeText: this.fmt(x.createdAt) })),
        loading: false,
      });
    } catch (e) { this.setData({ loading: false }); }
  },
  fmt(s) {
    if (!s) return '';
    const raw = String(s);
    const d = new Date(raw.indexOf('T') > 0 ? raw : raw.replace(/-/g, '/'));
    if (isNaN(d.getTime())) return raw.slice(0, 10);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  },
  previewImg(e) {
    const url = e.currentTarget.dataset.url;
    wx.previewImage({ current: url, urls: [url] });
  },
});
