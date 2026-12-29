// 原子接口：扫描服务凭证二维码，识别服务对象与服务项（员工端）
// 场景：服务人员上门为老人提供服务后，扫描服务凭证二维码（核销/服务凭证码）登记服务台账。
// 用法：传 code 直接解析；不传时接口会调起微信扫码（wx.scanCode）拿到码再解析。
// 数据源：GET /api/redemption/preview/:code（员工 token，按门店校验）
const { apiStaffGet, scanQr, err, notice } = require('./_request.js');

async function scanServiceQrCode({ code } = {}) {
  let c = String(code || '').trim();
  if (!c) {
    c = await scanQr(60000);
    if (!c) {
      return Object.assign(notice('没能扫码：当前环境无法调起摄像头或扫码被取消（未识别到任何凭证）。请如实告知用户，并引导点击下方卡片进入扫码页手动输入6位核销码或在页面内扫码。'), {
        handoff: () => ({ query: '', payload: {} })
      });
    }
  }
  try {
    const data = (await apiStaffGet('/api/redemption/preview/' + encodeURIComponent(c))) || {};
    const result = {
      code: String(data.code || c),
      elderName: String(data.user_name || data.userName || ''),
      serviceItem: String(data.product_name || data.productName || data.goods_name || ''),
      statusText: String(data.status_text || data.statusText || ''),
      valid: Number(data.status) === 0 ? true : false,
      storeId: Number(data.store_id || data.storeId || 0) || undefined
    };
    return {
      isError: false,
      content: [{
        type: 'text',
        text: `扫码识别成功：服务对象是 ${result.elderName || '（未登记）'}，服务项目是「${result.serviceItem || '服务凭证'}」，凭证状态：${result.statusText || '待核销'}。请先向用户复述服务对象与服务项，确认无误后调用 submitServiceLedger 提交本次服务台账登记；或点击下方卡片进入扫码页完成核销。`
      }],
      structuredContent: result,
      handoff: () => ({ query: '', payload: result })
    };
  } catch (e) {
    if (e && e.code === 401) {
      return Object.assign(notice('未能识别服务凭证：识别服务凭证需要员工身份登录（本次未识别到任何信息）。请如实告知用户需先用员工账号登录，并引导点击下方卡片进入扫码页登录后再扫码。'), {
        handoff: () => ({ query: '', payload: {} })
      });
    }
    return Object.assign(err('识别服务凭证失败：' + (e && e.message || '核销码不存在或不属于本门店') + '。请确认二维码是否正确，或点击下方卡片进入扫码页手动输入核销码。'), {
      handoff: () => ({ query: '', payload: {} })
    });
  }
}

module.exports = scanServiceQrCode;
