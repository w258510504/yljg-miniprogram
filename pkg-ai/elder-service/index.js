// 银龄守望者 · 生活服务 SKILL
// 注册所有原子接口。path 必须与 app.json 中 agent.skills[].path 一致。
const searchServices = require('./apis/searchServices.js');
const getServiceDetail = require('./apis/getServiceDetail.js');
const findNearbyStores = require('./apis/findNearbyStores.js');
const getPointsBalance = require('./apis/getPointsBalance.js');
const getPointsRules = require('./apis/getPointsRules.js');
const getMyAppointments = require('./apis/getMyAppointments.js');
const getServiceAvailability = require('./apis/getServiceAvailability.js');

const skill = wx.modelContext.createSkill('pkg-ai/elder-service');

skill.registerAPI('searchServices', searchServices);
skill.registerAPI('getServiceDetail', getServiceDetail);
skill.registerAPI('findNearbyStores', findNearbyStores);
skill.registerAPI('getPointsBalance', getPointsBalance);
skill.registerAPI('getPointsRules', getPointsRules);
skill.registerAPI('getMyAppointments', getMyAppointments);
skill.registerAPI('getServiceAvailability', getServiceAvailability);

console.log('[elder-service] 7 个原子接口已注册');
