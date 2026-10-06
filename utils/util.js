// utils/util.js
// 通用工具函数库

/**
 * 格式化日期
 * @param {Date|string|number} date
 * @param {string} fmt - 默认 'YYYY-MM-DD'
 */
function formatDate(date, fmt = 'YYYY-MM-DD') {
  if (!date) return '';
  const d = (date instanceof Date) ? date : new Date(date);
  if (isNaN(d.getTime())) return '';

  const o = {
    'M+': d.getMonth() + 1,
    'D+': d.getDate(),
    'H+': d.getHours(),
    'm+': d.getMinutes(),
    's+': d.getSeconds(),
  };
  let result = fmt;
  if (/(Y+)/.test(result)) {
    result = result.replace(RegExp.$1, (d.getFullYear() + '').substr(4 - RegExp.$1.length));
  }
  for (const k in o) {
    if (new RegExp('(' + k + ')').test(result)) {
      result = result.replace(RegExp.$1, (RegExp.$1.length === 1) ? o[k] : (('00' + o[k]).substr(('' + o[k]).length)));
    }
  }
  return result;
}

/**
 * 格式化时间（相对时间：刚刚/几分钟前/几小时前/几天前）
 */
function formatRelativeTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const now = new Date();
  const diff = Math.floor((now - d) / 1000);

  if (diff < 60) return '刚刚';
  if (diff < 3600) return Math.floor(diff / 60) + '分钟前';
  if (diff < 86400) return Math.floor(diff / 3600) + '小时前';
  if (diff < 604800) return Math.floor(diff / 86400) + '天前';
  return formatDate(dateStr, 'YYYY-MM-DD');
}

/**
 * 计算两点距离（米）
 * @param lat1 起点纬度
 * @param lng1 起点经度
 * @param lat2 终点纬度
 * @param lng2 终点经度
 */
function getDistance(lat1, lng1, lat2, lng2) {
  if (!lat1 || !lng1 || !lat2 || !lng2) return 0;
  const rad = (d) => d * Math.PI / 180;
  const R = 6371000; // 地球半径（米）
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * 防抖
 */
function debounce(fn, delay = 300) {
  let timer = null;
  return function (...args) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

/**
 * 节流
 */
function throttle(fn, threshold = 200) {
  let last = 0;
  return function (...args) {
    const now = Date.now();
    if (now - last >= threshold) {
      last = now;
      fn.apply(this, args);
    }
  };
}

/**
 * 格式化价格（分→元）
 */
function formatPrice(cents) {
  if (cents == null) return '0.00';
  const n = parseFloat(cents);
  if (isNaN(n)) return '0.00';
  return (n / 100).toFixed(2);
}

/**
 * 格式化积分
 */
function formatPoints(points) {
  if (points == null) return '0';
  const n = parseInt(points);
  return isNaN(n) ? '0' : n.toString();
}

/**
 * 隐藏手机号中间四位
 */
function maskPhone(phone) {
  if (!phone) return '';
  return phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2');
}

/**
 * 隐藏姓名（保留首字）
 */
function maskName(name) {
  if (!name) return '';
  if (name.length <= 1) return name;
  return name[0] + '*'.repeat(name.length - 1);
}

/**
 * 生成6位随机核销码
 */
function genCode(len = 6) {
  const chars = '0123456789';
  let code = '';
  for (let i = 0; i < len; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

/**
 * 深拷贝
 */
function deepClone(obj) {
  if (obj == null || typeof obj !== 'object') return obj;
  if (obj instanceof Date) return new Date(obj.getTime());
  if (obj instanceof Array) return obj.map(deepClone);
  if (obj instanceof Object) {
    const cloned = {};
    for (const k in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) {
        cloned[k] = deepClone(obj[k]);
      }
    }
    return cloned;
  }
  return obj;
}

/**
 * 显示 loading
 */
function showLoading(title = '加载中...') {
  wx.showLoading({ title, mask: true });
}

/**
 * 隐藏 loading
 */
function hideLoading() {
  wx.hideLoading();
}

/**
 * Toast 提示
 */
function toast(title, icon = 'none', duration = 1500) {
  wx.showToast({ title, icon, duration, mask: true });
}

/**
 * 计算服务时长（小时）
 */
function calcDuration(startTime, endTime) {
  if (!startTime || !endTime) return 0;
  const s = new Date(startTime).getTime();
  const e = new Date(endTime).getTime();
  if (isNaN(s) || isNaN(e) || e < s) return 0;
  return Math.round((e - s) / 3600000 * 10) / 10;
}

/**
 * 空值兜底
 */
function safeStr(val, def = '') {
  if (val == null) return def;
  return String(val);
}

module.exports = {
  formatDate,
  formatRelativeTime,
  getDistance,
  debounce,
  throttle,
  formatPrice,
  formatPoints,
  maskPhone,
  maskName,
  genCode,
  deepClone,
  showLoading,
  hideLoading,
  toast,
  calcDuration,
  safeStr,
};
