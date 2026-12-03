// pages/task/track/track.js
const api = require('../../../utils/api');

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "任务跟踪",
    taskId: null,
    trackData: null,
    polyline: [],
    markers: [],
    loading: true,
    loadFailed: false, // 2026-11-15：轨迹失败时渲染空态，不回退北京默认坐标
    hasMapCenter: false, // 2026-11-15 补充收口：接口成功但无有效坐标时也不能显示默认北京地图
  },

  onLoad(options) {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({ statusBarHeight: systemInfo.statusBarHeight || 20 });
    this.setData({ taskId: options.taskId || options.id });
    this.loadTrackData(options.taskId || options.id);
  },

  async loadTrackData(taskId) {
    this.setData({ loading: true, loadFailed: false });

    try {
      const data = await api.getTaskTrack(taskId);
      const track = data.track || [];

      // 构建地图轨迹 + 格式化坐标供WXML展示（WXML不支持toFixed()）
      const points = track.map((p) => ({
        latitude: p.lat,
        longitude: p.lng,
      }));
      const formattedTrack = track.map(p => ({
        ...p,
        latStr: (p.lat != null ? p.lat : 0).toFixed(4),
        lngStr: (p.lng != null ? p.lng : 0).toFixed(4),
      }));

      // 添加起点
      if (data.arrival && data.arrival.lat) {
        points.unshift({
          latitude: data.arrival.lat,
          longitude: data.arrival.lng,
        });
      }

      // 标记起点、终点
      const markers = [];
      if (points.length > 0) {
        markers.push({
          id: 1,
          latitude: points[0].latitude,
          longitude: points[0].longitude,
          title: '出发点',
          iconPath: '/images/marker-start.png',
          width: 30,
          height: 30,
        });
        if (points.length > 1) {
          markers.push({
            id: 2,
            latitude: points[points.length - 1].latitude,
            longitude: points[points.length - 1].longitude,
            title: '当前位置',
            iconPath: '/images/marker-end.png',
            width: 30,
            height: 30,
          });
        }
      }

      // 2026-11-15 补充收口：接口返回成功但缺定位坐标时同样走空态。
      // 只判断接口有没有抛异常是不够的——原来 map 上仍挂着 || 39.9042 兜底，
      // 无坐标时会把地图中心落在北京，看似有轨迹实则误导。
      const center = data.arrival || {};
      const hasMapCenter = !!(Number(center.lat) && Number(center.lng));

      this.setData({
        trackData: { ...data, track: formattedTrack },
        hasMapCenter,
        polyline:
          points.length > 1
            ? [
                {
                  points: points,
                  color: '#1890FF',
                  width: 4,
                  arrowLine: true,
                },
              ]
            : [],
        markers,
        loading: false,
      });
    } catch (err) {
      console.error('获取轨迹失败:', err);
      // 2026-11-15：失败时标记 loadFailed，WXML 走空态，不再展示中心点为北京的默认地图误导人。
      this.setData({ loading: false, loadFailed: true });
    }
  },

  retryLoad() {
    this.loadTrackData(this.data.taskId);
  },

  // 格式化时间
  formatTime(dateStr) {
    if (!dateStr) return '--';
    const d = new Date(dateStr);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  },

  goBack() {
    wx.navigateBack();
  }

});
