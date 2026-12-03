// pages/contracts/guide/guide - 合同签署指引（示例标注页，不改正式条款）
// 老吴需求：给家属一份「去哪些地方签字、章盖在哪」的图文指引，降低签署门槛。
Page({
  data: {},
  goBack() {
    const pages = getCurrentPages();
    if (pages && pages.length > 1) wx.navigateBack({ delta: 1 });
    // 2026-11-15 修复：contracts 不是 tabBar 页，switchTab 必失败导致按钮无反应。
    // 栈底时用 redirectTo 打开合同列表（等价于"返回"，且不新增栈帧）。
    else wx.redirectTo({ url: '/pages/contracts/contracts' });
  }
});
