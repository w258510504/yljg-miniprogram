// utils/privacy-authorize.js
// 2026-12-14 统一隐私授权协调器
// 背景：app.js 原用 wx.showModal 弹隐私提示，文案里的《用户协议》《隐私政策》
//       是纯文本、点击无响应 → 微信审核以「隐私政策功能点击无响应」驳回。
// 方案：改为自定义弹窗组件（components/privacy-popup），协议入口可点、同意按钮
//       用官方 open-type="agreePrivacyAuthorization"。本模块负责：
//       1) 全局只注册一次 wx.onNeedPrivacyAuthorization
//       2) 触发授权时锁定当前页面组件负责展示（点协议跳走再返回仍是它）
//       3) 统一保存 resolve，供同意/拒绝回调

let resolveAuth = null;      // 当前待处理的授权 resolve
let ownerComp = null;        // 本次授权锁定的展示组件（触发时的当前页）
let currentComp = null;      // 最后 attached 的组件（近似当前页）
const comps = [];            // 所有已挂载且未卸载的组件实例
let registered = false;

function register(comp) {
  if (!comp) return;
  if (comps.indexOf(comp) < 0) comps.push(comp);
  currentComp = comp; // 最后挂载的即当前页面
  if (!registered) {
    registered = true;
    if (wx.onNeedPrivacyAuthorization) {
      wx.onNeedPrivacyAuthorization((resolve) => {
        resolveAuth = resolve;
        ownerComp = currentComp || comps[comps.length - 1] || null;
        showOnOwner();
      });
    }
  }
}

function unregister(comp) {
  const i = comps.indexOf(comp);
  if (i >= 0) comps.splice(i, 1);
  if (currentComp === comp) currentComp = comps.length ? comps[comps.length - 1] : null;
  // 若卸载的正是本次授权 owner，且授权未完成：把弹窗转交给仍存活的组件，
  // 避免 resolve 悬空导致隐私接口一直挂起。
  if (ownerComp === comp && resolveAuth) {
    ownerComp = currentComp || null;
    if (ownerComp) showOnOwner();
    else { try { resolveAuth({ event: 'agree' }); } catch (e) {} resolveAuth = null; }
  }
}

function showOnOwner() {
  // 先隐藏所有实例，再只显示 owner
  comps.forEach(c => { if (c.setData) c.setData({ show: false }); });
  if (ownerComp && ownerComp.setData) {
    ownerComp.setData({ show: true });
  } else if (resolveAuth) {
    // 兜底：无可用组件时直接同意，避免卡住隐私接口
    try { resolveAuth({ event: 'agree' }); } catch (e) {}
    resolveAuth = null;
  }
}

// 点《用户协议》《隐私政策》跳走时不 resolve、不隐藏——弹窗留在 owner 页，
// 返回后用户继续点同意/拒绝完成授权。navigateTo 覆盖期间弹窗被页面挡住属正常。

function agree() {
  if (resolveAuth) {
    try { resolveAuth({ buttonId: 'pp-agree-btn', event: 'agree' }); } catch (e) {}
    resolveAuth = null;
    ownerComp = null;
  }
}

function disagree() {
  if (resolveAuth) {
    try { resolveAuth({ event: 'disagree' }); } catch (e) {}
    resolveAuth = null;
    ownerComp = null;
  }
}

module.exports = { register, unregister, agree, disagree };
