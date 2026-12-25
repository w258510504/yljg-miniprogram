// 银龄守望者 · 生活服务 SKILL
// 注册所有原子接口。path 必须与 app.json 中 agent.skills[].path 一致。
const searchServices = require('./apis/searchServices.js');
const getServiceDetail = require('./apis/getServiceDetail.js');
const findNearbyStores = require('./apis/findNearbyStores.js');
const getPointsBalance = require('./apis/getPointsBalance.js');
const getPointsRules = require('./apis/getPointsRules.js');
const getMyAppointments = require('./apis/getMyAppointments.js');
const getServiceAvailability = require('./apis/getServiceAvailability.js');
// 紧急求助
const triggerEmergencyAlert = require('./apis/triggerEmergencyAlert.js');
const getEmergencyProgress = require('./apis/getEmergencyProgress.js');
// 员工端：服务任务 / 合同 / 扫码台账
const getServiceTasks = require('./apis/getServiceTasks.js');
const submitServiceTaskResult = require('./apis/submitServiceTaskResult.js');
const getPendingContracts = require('./apis/getPendingContracts.js');
const startContractOnSiteSign = require('./apis/startContractOnSiteSign.js');
const scanServiceQrCode = require('./apis/scanServiceQrCode.js');
const submitServiceLedger = require('./apis/submitServiceLedger.js');
const getServiceLedgerRecords = require('./apis/getServiceLedgerRecords.js');
// 老人档案 / 服务记录
const getElderProfile = require('./apis/getElderProfile.js');
const getElderServiceRecords = require('./apis/getElderServiceRecords.js');
// 积分商城 / 签到打卡 / 时间存折
const browsePointsMall = require('./apis/browsePointsMall.js');
const redeemPointsProduct = require('./apis/redeemPointsProduct.js');
const getCheckinTasks = require('./apis/getCheckinTasks.js');
const submitExtraCheckinTask = require('./apis/submitExtraCheckinTask.js');
const claimCheckinPoints = require('./apis/claimCheckinPoints.js');
const getTimePassbook = require('./apis/getTimePassbook.js');
// 合约 / 套餐
const getMyContracts = require('./apis/getMyContracts.js');
const claimContract = require('./apis/claimContract.js');
const listServicePackages = require('./apis/listServicePackages.js');
const createPackageOrder = require('./apis/createPackageOrder.js');
// 日常签到 / 公益 / 门店详情 / 邻里邀请 / 悄悄话
const submitPeaceSignIn = require('./apis/submitPeaceSignIn.js');
const submitDaycareCheckIn = require('./apis/submitDaycareCheckIn.js');
const donateCharity = require('./apis/donateCharity.js');
const getStoreDetail = require('./apis/getStoreDetail.js');
const createNeighborInvite = require('./apis/createNeighborInvite.js');
const submitWhisperMessage = require('./apis/submitWhisperMessage.js');

const skill = wx.modelContext.createSkill('pkg-ai/elder-service');

const APIS = [
  ['searchServices', searchServices],
  ['getServiceDetail', getServiceDetail],
  ['findNearbyStores', findNearbyStores],
  ['getPointsBalance', getPointsBalance],
  ['getPointsRules', getPointsRules],
  ['getMyAppointments', getMyAppointments],
  ['getServiceAvailability', getServiceAvailability],
  ['triggerEmergencyAlert', triggerEmergencyAlert],
  ['getEmergencyProgress', getEmergencyProgress],
  ['getServiceTasks', getServiceTasks],
  ['submitServiceTaskResult', submitServiceTaskResult],
  ['getPendingContracts', getPendingContracts],
  ['startContractOnSiteSign', startContractOnSiteSign],
  ['scanServiceQrCode', scanServiceQrCode],
  ['submitServiceLedger', submitServiceLedger],
  ['getServiceLedgerRecords', getServiceLedgerRecords],
  ['getElderProfile', getElderProfile],
  ['getElderServiceRecords', getElderServiceRecords],
  ['browsePointsMall', browsePointsMall],
  ['redeemPointsProduct', redeemPointsProduct],
  ['getCheckinTasks', getCheckinTasks],
  ['submitExtraCheckinTask', submitExtraCheckinTask],
  ['claimCheckinPoints', claimCheckinPoints],
  ['getTimePassbook', getTimePassbook],
  ['getMyContracts', getMyContracts],
  ['claimContract', claimContract],
  ['listServicePackages', listServicePackages],
  ['createPackageOrder', createPackageOrder],
  ['submitPeaceSignIn', submitPeaceSignIn],
  ['submitDaycareCheckIn', submitDaycareCheckIn],
  ['donateCharity', donateCharity],
  ['getStoreDetail', getStoreDetail],
  ['createNeighborInvite', createNeighborInvite],
  ['submitWhisperMessage', submitWhisperMessage]
];

APIS.forEach(function (pair) { skill.registerAPI(pair[0], pair[1]); });

console.log('[elder-service] ' + APIS.length + ' 个原子接口已注册');
