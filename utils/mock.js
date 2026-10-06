// miniprogram/utils/mock.js
const mockData = {
  // 服务项目 - 4大分类，每类若干子服务
  categories: [
    {
      key: 'housekeeping',
      name: '家政服务',
      icon: '🧹',
      desc: '保洁/做饭/收纳整理',
      color: '#e8891a',
      bgColor: '#fff7e6',
      borderColor: '#ffd591',
    },
    {
      key: 'eldercare',
      name: '养老服务',
      icon: '👴',
      desc: '照料/陪护/舒缓舒缓护理',
      color: '#d4380d',
      bgColor: '#fff2e8',
      borderColor: '#ffbb96',
    },
    {
      key: 'errands',
      name: '跑腿服务',
      icon: '🏃',
      desc: '代买/代送/代办事',
      color: '#08979c',
      bgColor: '#e6fffb',
      borderColor: '#87e8de',
    },
    {
      key: 'repair',
      name: '维修服务',
      icon: '🔧',
      desc: '水电/家电/家具维修',
      color: '#5467c8',
      bgColor: '#f0f5ff',
      borderColor: '#adc6ff',
    },
  ],
  // 子服务列表（按分类）
  subServices: [
    // 家政服务
    { id: 101, category: 'housekeeping', name: '日常保洁', desc: '客厅/卧室/厨房清洁', icon: '🧹', points: 10, unit: '小时' },
    { id: 102, category: 'housekeeping', name: '深度清洁', desc: '全屋彻底打扫消毒', icon: '✨', points: 15, unit: '小时' },
    { id: 103, category: 'housekeeping', name: '做饭烧菜', desc: '家常菜/营养餐', icon: '🍳', points: 12, unit: '小时' },
    { id: 104, category: 'housekeeping', name: '衣物洗涤', desc: '洗衣/晾晒/收纳整理', icon: '👕', points: 8, unit: '小时' },
    { id: 105, category: 'housekeeping', name: '玻璃清洁', desc: '窗户/玻璃门清洁', icon: '🪟', points: 10, unit: '次' },
    { id: 106, category: 'housekeeping', name: '收纳整理', desc: '衣柜/书柜/杂物整理', icon: '📦', points: 12, unit: '小时' },
    // 养老服务
    { id: 201, category: 'eldercare', name: '日间照料', desc: '白天专业托管服务', icon: '☀️', points: 10, unit: '小时' },
    { id: 202, category: 'eldercare', name: '生活照料', desc: '起居/饮食/行走辅助', icon: '🛏️', points: 12, unit: '小时' },
    { id: 203, category: 'eldercare', name: '兴趣陪伴', desc: '下棋/书法/读报陪伴', icon: '💬', points: 15, unit: '小时' },
    { id: 204, category: 'eldercare', name: '出行陪同', desc: '陪同外出办事/购物', icon: '🚗', points: 15, unit: '小时' },
    { id: 205, category: 'eldercare', name: '智能设备巡检', desc: '智能设备使用协助', icon: '📱', points: 5, unit: '次' },
    { id: 206, category: 'eldercare', name: '心理陪伴', desc: '聊天读书/情绪疏导', icon: '💬', points: 8, unit: '小时' },
    // 跑腿服务
    { id: 301, category: 'errands', name: '代购生活品', desc: '超市/菜市场代购配送', icon: '🛒', points: 8, unit: '次' },
    { id: 302, category: 'errands', name: '代取快递', desc: '驿站/快递柜代取', icon: '📦', points: 5, unit: '件' },
    { id: 303, category: 'errands', name: '代送物品', desc: '同城送件/文件/礼物', icon: '🚚', points: 10, unit: '次' },
    { id: 304, category: 'errands', name: '物品采买', desc: '生活用品代采代购', icon: '🛍️', points: 5, unit: '项' },
    { id: 305, category: 'errands', name: '窗口代办', desc: '柜台/窗口事务代办', icon: '🏛️', points: 12, unit: '小时' },
    // 维修服务
    { id: 401, category: 'repair', name: '水电维修', desc: '水龙头/管道/电路检修', icon: '💧', points: 15, unit: '次' },
    { id: 402, category: 'repair', name: '家电维修', desc: '空调/洗衣机/电视机', icon: '📺', points: 20, unit: '次' },
    { id: 403, category: 'repair', name: '门锁维修', desc: '门锁更换/钥匙配置', icon: '🔑', points: 15, unit: '次' },
    { id: 404, category: 'repair', name: '家具维修', desc: '桌椅/柜体/门窗维修', icon: '🪑', points: 12, unit: '次' },
    { id: 405, category: 'repair', name: '管道疏通', desc: '厨房/卫生间管道疏通', icon: '🚰', points: 15, unit: '次' },
    { id: 406, category: 'repair', name: '灯具安装', desc: '灯具/开关安装更换', icon: '💡', points: 10, unit: '次' },
  ],
  records: [
    { id: 1, serviceName: '日常保洁', categoryName: '家政服务', signInTime: '09:00:00', signOutTime: '11:30:00', duration: '2时30分0秒', points: 20, status: '已通过', statusClass: 'approved' },
    { id: 2, serviceName: '舒缓舒缓护理', categoryName: '养老服务', signInTime: '14:00:00', signOutTime: '15:30:00', duration: '1时30分0秒', points: 22, status: '待审核', statusClass: 'reviewing' },
  ],
}

module.exports = { mockData }