/**
 * 餐饮台账 - 后端 API 数据层
 * 数据存储在服务器 MySQL 数据库，通过 api.ysjbj.cn 交互
 * 按门店隔离数据，多员工可在不同设备同时记账
 */
const api = require('./api.js');
// 2026-11-17 修复 B：台账被员工与社区共用。原写死 staffToken，社区账号无 staffToken
// → Authorization 空 → 401 → 静默重登长者污染。改为按 activeRole 选当前持有的 token。

// ===== 工具方法 =====

// ===== 分类颜色 class 映射（中文分类 -> 英文 class，避免 WXSS 中文选择器编译问题）=====
const CAT_CLASS_MAP = {
  '蔬菜': 'vegetable',
  '肉类': 'meat',
  '水产': 'seafood',
  '粮油': 'grain',
  '调味品': 'seasoning',
  '冻品': 'frozen',
  '酒水': 'beverage',
  '干货': 'dried',
  '水果': 'fruit',
  '餐具': 'tableware',
  '清洁': 'cleaning',
  '其他': 'other',
};

function toCatClass(category) {
  return CAT_CLASS_MAP[category] || 'other';
}

function pad2(n) { return n < 10 ? '0' + n : '' + n; }

// 2026-12-20 修复：后端 /api/ledger/expenses 返回蛇形字段（photo_path/expense_date/created_at），
// 页面按驼峰取值（photoPath/date/createTime）→ 原来照片、时间、点按日期全为空。
// 在这里统一补齐，并把 /uploads 相对路径补成完整 URL。
function normalizeExpense(item) {
  if (!item || typeof item !== 'object') return item;
  item.catClass = toCatClass(item.category);
  if (item.photoPath === undefined) {
    item.photoPath = item.photo_path ? (/^wxfile:/.test(String(item.photo_path)) ? '' : toFullPhotoUrl(item.photo_path)) : '';
  }
  const ed = item.expense_date || item.date || '';
  if (!item.date) {
    if (ed instanceof Date) item.date = ed.getFullYear() + '-' + pad2(ed.getMonth() + 1) + '-' + pad2(ed.getDate());
    else item.date = String(ed).slice(0, 10);
  }
  if (!item.createTime && item.created_at) {
    const d = new Date(item.created_at);
    if (!isNaN(d.getTime())) item.createTime = pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    else item.createTime = String(item.created_at).slice(11, 16);
  }
  return item;
}

function withCatClass(list) {
  if (!Array.isArray(list)) return list || [];
  return list.map(normalizeExpense);
}

function getToday() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// 读取当前选中的子门店名（ledger-stores 页切换时写入 'ledgerCurrentSubStore'）
// 各门店台账数据隔离：记账带上了这个名字，查询/统计/导出也只返回这个门店的数据
function getCurrentSubStoreName() {
  try {
    const s = wx.getStorageSync('ledgerCurrentSubStore');
    if (s && s.name) return s.name;
  } catch (e) {}
  return '';
}

function getNow() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) return parts[1] + '月' + parts[2] + '日';
  return dateStr;
}

// ===== 门店管理（复用后端 scope，子门店存为文本） =====

function getStores() {
  // 从后端获取子门店列表（去重）
  return new Promise((resolve) => {
    api.request({ url: '/api/ledger/sub-stores', ...api.pickToken() })
      .then(data => resolve(data || []))
      .catch(() => resolve([]));
  });
}

function getCurrentStore() {
  // 获取当前登录员工的门店信息
  const staffInfo = api.getStaffInfo();
  return (staffInfo && staffInfo.store) || null;
}

// ===== 子门店管理（ledger_sub_stores 表） =====

function addStore(name, address) {
  return api.request({
    url: '/api/ledger/sub-stores',
    method: 'POST',
    data: { name: name || '', address: address || '' },
    ...api.pickToken(),
  });
}

function deleteStore(name) {
  return api.request({
    url: '/api/ledger/sub-stores/' + encodeURIComponent(name || ''),
    method: 'DELETE',
    ...api.pickToken(),
  });
}

// ===== 照片上传（2026-12-20 新增）=====
// 原来记账把拍照得到的 wxfile:// 临时路径直接写进 photo_path：
// 只在本机当次有效，换设备/清缓存/后台导出全是死路径。现在先传服务器，存可访问的完整 URL。
function toFullPhotoUrl(u) {
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  return (api.baseUrl || 'https://api.ysjbj.cn') + u;
}

function uploadPhoto(localPath) {
  if (!localPath) return Promise.resolve('');
  // 已经是服务器地址 / 历史完整 URL：直接规整后返回，不重复上传
  if (/^https?:\/\//i.test(localPath) || localPath.indexOf('/uploads/') === 0) {
    return Promise.resolve(toFullPhotoUrl(localPath));
  }
  return api.uploadFile({
    url: '/api/upload/image',
    filePath: localPath,
    name: 'file',
    forceImage: true,
    ...api.pickToken(),
  }).then(function (d) {
    const u = (d && (d.url || (d.data && d.data.url))) || '';
    if (!u) throw { message: '照片上传失败' };
    return toFullPhotoUrl(u);
  });
}

// ===== 流水 CRUD =====

function addExpense(data) {
  return api.request({
    url: '/api/ledger/expense',
    method: 'POST',
    data: {
      category: data.category || '其他',
      amount: parseFloat(data.amount) || 0,
      items: data.items || '',
      expenseDate: data.date || getToday(),
      subStore: data.storeName || getCurrentSubStoreName() || '',
      photoPath: data.photoPath || '',
      note: data.note || '',
    },
    ...api.pickToken(),
  });
}

function getExpensesByDate(date) {
  const sub = getCurrentSubStoreName();
  return api.request({
    url: '/api/ledger/expenses?date=' + (date || getToday()) + '&pageSize=200' + (sub ? '&subStore=' + encodeURIComponent(sub) : ''),
    ...api.pickToken(),
  }).then(data => withCatClass(data.list || []));
}

function getExpensesByMonth(yearMonth) {
  const sub = getCurrentSubStoreName();
  return api.request({
    url: '/api/ledger/expenses?yearMonth=' + yearMonth + '&pageSize=500' + (sub ? '&subStore=' + encodeURIComponent(sub) : ''),
    ...api.pickToken(),
  }).then(data => withCatClass(data.list || []));
}

function getTodayStats() {
  const sub = getCurrentSubStoreName();
  return api.request({
    url: '/api/ledger/stats/today' + (sub ? '?subStore=' + encodeURIComponent(sub) : ''),
    ...api.pickToken(),
  }).catch(() => ({ todayTotal: '0.00', todayCount: 0 }));
}

function getMonthStats(yearMonth) {
  const sub = getCurrentSubStoreName();
  const q = sub ? '&subStore=' + encodeURIComponent(sub) : '';
  // 后端返回 stats 结构，再获取 list 用于明细
  return new Promise((resolve, reject) => {
    Promise.all([
      api.request({ url: '/api/ledger/stats/month?yearMonth=' + yearMonth + q, ...api.pickToken() })
        .catch(() => ({ totalAmount: '0.00', totalCount: 0, categories: [], days: [] })),
      api.request({ url: '/api/ledger/expenses?yearMonth=' + yearMonth + '&pageSize=500' + q, ...api.pickToken() })
        .then(data => data.list || [])
        .catch(() => []),
    ]).then(([stats, list]) => {
      resolve({
        ...stats,
        list: withCatClass(list),
        categories: (stats.categories || []).map(function(c) {
          if (c && typeof c === 'object') {
            c.catClass = toCatClass(c.category);
          }
          return c;
        }),
      });
    }).catch(reject);
  });
}

function deleteExpense(id) {
  return api.request({
    url: '/api/ledger/expense/' + id,
    method: 'DELETE',
    ...api.pickToken(),
  });
}

function getExpenseById(id) {
  return api.request({
    url: '/api/ledger/expenses?pageSize=1',
    ...api.pickToken(),
  }).then(data => {
    // 后端没有单独详情接口，从列表中查找
    // 但我们用 getExpensesByMonth 已经能获取到
    return null;
  }).catch(() => null);
}

function getAllExpenses() {
  const sub = getCurrentSubStoreName();
  return api.request({
    url: '/api/ledger/expenses?pageSize=500' + (sub ? '&subStore=' + encodeURIComponent(sub) : ''),
    ...api.pickToken(),
  }).then(data => withCatClass(data.list || []));
}

// 2026-12-21 人性化：取最近几笔（记账页「照上一笔再记」用）；失败静默返回空数组，不打扰记账
function getRecentExpenses(limit) {
  const sub = getCurrentSubStoreName();
  return api.request({
    url: '/api/ledger/expenses?pageSize=' + (limit || 3) + (sub ? '&subStore=' + encodeURIComponent(sub) : ''),
    ...api.pickToken(),
  }).then(data => withCatClass(data.list || [])).catch(() => []);
}

// ===== 数据导出 =====

function exportMonthLedger(yearMonth) {
  const sub = getCurrentSubStoreName();
  return api.request({
    url: '/api/ledger/export?yearMonth=' + yearMonth + (sub ? '&subStore=' + encodeURIComponent(sub) : ''),
    ...api.pickToken(),
  }).then(data => data.text);
}

// ===== 预设分类 =====
const CATEGORIES = ['蔬菜', '肉类', '水产', '粮油', '调味品', '冻品', '酒水', '干货', '水果', '餐具', '清洁', '其他'];

function getCategories() {
  return CATEGORIES;
}

// ===== 小票 OCR 识别 =====

function recognizeReceipt(filePath) {
  return new Promise((resolve, reject) => {
    // 先把图片转成 base64
    wx.getFileSystemManager().readFile({
      filePath: filePath,
      encoding: 'base64',
      success: function(res) {
        var base64 = 'data:image/jpeg;base64,' + res.data;
        api.request({
          url: '/api/ledger/ocr',
          method: 'POST',
          data: { imageBase64: base64 },
          ...api.pickToken(),
        }).then(resolve).catch(reject);
      },
      fail: function(err) {
        reject(err);
      }
    });
  });
}

module.exports = {
  getToday: getToday,
  getNow: getNow,
  formatDate: formatDate,
  getStores: getStores,
  getCurrentStore: getCurrentStore,
  addStore: addStore,
  deleteStore: deleteStore,
  addExpense: addExpense,
  uploadPhoto: uploadPhoto,
  toFullPhotoUrl: toFullPhotoUrl,
  getExpensesByDate: getExpensesByDate,
  getExpensesByMonth: getExpensesByMonth,
  getTodayStats: getTodayStats,
  getMonthStats: getMonthStats,
  deleteExpense: deleteExpense,
  getExpenseById: getExpenseById,
  getAllExpenses: getAllExpenses,
  getRecentExpenses: getRecentExpenses,
  exportMonthLedger: exportMonthLedger,
  getCategories: getCategories,
  recognizeReceipt: recognizeReceipt,
};
