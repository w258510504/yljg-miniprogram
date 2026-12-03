// pages/whisper-mood/mood - 我的心情记录（情绪周报 · 长者本人视角）
// 口径（2026-11-18 老吴拍板）：
//   只显示情绪标签与强度，不显示聊天原文与场景摘要；
//   老人若选了"不留聊天细节"，这里就没有记录，页面明确告知，不做任何补写。
const api = require('../../utils/api');

const MOOD_STYLE = {
  happy:  { text: '开心', color: '#e8a33d', bg: '#fdf2e0' },
  calm:   { text: '平静', color: '#5d9c86', bg: '#e9f3ee' },
  sad:    { text: '难过', color: '#6f92b5', bg: '#eaf0f6' },
  lonely: { text: '孤单', color: '#8e7fb0', bg: '#f0ecf6' },
  anxious:{ text: '不安', color: '#cf7f5c', bg: '#fbeee5' },
  angry:  { text: '生气', color: '#bb5645', bg: '#f9e9e6' },
};

function fmtDate(d) {
  const p = n => (n < 10 ? '0' + n : '' + n);
  return p(d.getMonth() + 1) + '-' + p(d.getDate());
}

Page({
  data: {
    days: 7,
    loading: true,
    keepRecord: true,
    list: [],
    stats: [],
    total: 0,
    activeDays: 0,
    streak: 0,
    avgIntensity: 0,
    trend: 'flat',
    trendText: '',
    summary: '',
    moodLegend: [],
  },

  onLoad() {
    this.loadMood(7);
  },

  onPullDownRefresh() {
    this.loadMood(this.data.days).then(() => wx.stopPullDownRefresh());
  },

  switchDays(e) {
    const days = Number(e.currentTarget.dataset.days) || 7;
    if (days === this.data.days) return;
    this.setData({ days, loading: true });
    this.loadMood(days);
  },

  async loadMood(days) {
    try {
      const d = await api.whisperMoodTrend(days);
      const list = (d && d.list ? d.list : []).map(x => {
        // 取当天出现次数最多的情绪作为主色
        let main = 'calm', max = 0;
        Object.keys(x.moods || {}).forEach(k => {
          if ((x.moods[k] || 0) > max) { max = x.moods[k]; main = k; }
        });
        const st = MOOD_STYLE[main] || MOOD_STYLE.calm;
        return {
          date: x.date,
          label: fmtDate(/T/.test(x.date) ? new Date(x.date) : new Date(x.date.replace(/-/g, '/'))),
          count: x.count,
          intensity: x.avgIntensity || 0,
          mainMood: main,
          mainText: st.text,
          color: st.color,
          bg: st.bg,
        };
      });

      // 分布图例
      const dist = (d && d.distribution) || {};
      const legend = Object.keys(dist).map(k => ({
        key: k,
        text: (MOOD_STYLE[k] || MOOD_STYLE.calm).text,
        color: (MOOD_STYLE[k] || MOOD_STYLE.calm).color,
        bg: (MOOD_STYLE[k] || MOOD_STYLE.calm).bg,
        n: dist[k] || 0,
      })).sort((a, b) => b.n - a.n);

      const trend = (d && d.trend) || 'flat';
      const trendText = trend === 'up' ? '最近心情在慢慢变好'
        : trend === 'down' ? '最近有点低落，想找人聊聊就来找我'
        : '心情比较平稳';

      const activeDays = (d && d.activeDays) || 0;
      const streak = (d && d.streak) || 0;
      const summary = activeDays === 0
        ? (d && d.keepRecord === false
          ? '您之前选了「不留聊天细节」，所以这里没有记录。想记下来随时可以到悄悄话里改。'
          : '这几天还没有聊过。心里有事，随时找小暖说说。')
        : `${days} 天里聊了 ${activeDays} 天${streak > 1 ? `，连着记了 ${streak} 天` : ''}。${trendText}。`;

      this.setData({
        loading: false,
        keepRecord: (d && d.keepRecord) !== false,
        list,
        stats: legend,
        total: (d && d.total) || 0,
        activeDays,
        streak,
        avgIntensity: (d && d.avgIntensity) || 0,
        trend,
        trendText,
        summary,
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: (e && e.message) || '加载失败', icon: 'none' });
    }
  },

  goWhisper() {
    wx.navigateTo({ url: '/pages/whisper/whisper' });
  },
});
