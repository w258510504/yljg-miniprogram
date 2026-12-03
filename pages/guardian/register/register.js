// pages/guardian/register/register.js
const identity = require('../../../utils/identity');
const api = require('../../../utils/api');
const permission = require('../../../utils/permission');

// 协议版本号（总部调整协议后同步修改此处）
const CONSENT_VERSION = '2026-07-16';

Page({
  data: {
    mode: 'register',           // 'register' | 'login'
    loginForm: { phone: '', password: '' },
    loginSubmitting: false,
    form: {
      name: '',
      phone: '',
      password: '',
      id_card: '',
      intro: ''
    },
    storeList: [],
    selectedStoreName: '',
    storeLoading: false,
    idCardFront: '',   // 身份证正面照（本地路径，上传后变为URL）
    idCardBack: '',    // 身份证反面照
    qualificationImg: '', // 资质证明
    applyStatus: '',   // 申请状态：pending/approved/rejected/空
    rejectReason: '',  // 拒绝原因
    submitting: false,
    // 六项勾选：3个协议 + 3个承诺
    agreements: {
      service: false,   // 《服务协议》
      info_auth: false, // 《个人信息授权书》
      privacy: false,   // 《隐私政策》
      truth: false,     // 信息真实承诺
      rule: false,      // 遵守服务规范
      adult: false      // 年满18岁
    },
    // 协议弹窗
    protocolModal: { show: false, title: '', sections: [] },
    // 协议全文（弹窗展示）
    protocols: {
      service: {
        title: '银龄时光增辉服务协议',
        sections: [
          { subtitle: '一、协议主体', content: '本协议由您（以下简称"服务者"）与鹿邑县银龄港湾养老运营管理有限公司（运营"银龄时光增辉"平台，以下简称"平台"）共同缔结。您申请成为平台守望者（上门服务人员），即表示同意接受本协议全部条款。' },
          { subtitle: '二、服务内容', content: '1. 服务者通过平台接单，为长者用户提供陪同外出陪同、陪护、家政、代购等合同约定的服务。\n2. 服务者应按照订单约定的时间、地点、标准完成服务，并对服务质量负责。\n3. 服务者不得私自线下交易、加价或诱导用户脱离平台交易。' },
          { subtitle: '三、服务酬劳与结算', content: '1. 服务酬劳按平台公示的计算规则核定，订单完成并验收通过后进入可结算状态。\n2. 平台有权依法代扣代缴个人所得税及相关费用。\n3. 具体结算规则以平台最新公告为准。' },
          { subtitle: '四、服务者义务', content: '1. 保证提供的身份、资质信息真实有效。\n2. 遵守平台服务规范，爱护服务对象，不得有任何损害长者权益的行为。\n3. 接受平台组织的培训与考核，考核不合格平台有权暂停或终止合作。' },
          { subtitle: '五、违约责任', content: '1. 服务者提供虚假信息、爽约、服务态度恶劣或造成用户损失的，平台有权扣减信誉分、冻结或清退账号，并追究相应责任。\n2. 因服务者故意或重大过失造成用户人身、财产损害的，由服务者依法承担相应责任。' },
          { subtitle: '六、协议变更', content: '平台有权根据运营需要修订本协议，修订后将通过平台公示。您继续使用服务视为同意修订后的协议。' }
        ]
      },
      info_auth: {
        title: '个人信息授权书',
        sections: [
          { subtitle: '一、授权目的', content: '为完成守望者入驻审核、身份核验、服务派单、酬劳结算及售后维权，您授权平台在必要范围内收集、使用、存储以下个人信息。' },
          { subtitle: '二、授权信息范围', content: '1. 身份信息：真实姓名、身份证号码、身份证正反面照片。\n2. 联系方式：手机号码。\n3. 服务相关：资质证书、个人简介、服务记录、评价信息。\n4. 结算相关：收款账户信息（银行卡号、开户行、持卡人姓名）。' },
          { subtitle: '三、信息使用与保护', content: '1. 平台仅在实现上述目的范围内使用上述信息，并采取加密传输与安全存储措施。\n2. 平台不会向无关第三方提供您的个人信息，法律法规要求或您另行授权除外。\n3. 身份证照片等敏感信息仅用于身份核验，审核通过后作脱敏处理。' },
          { subtitle: '四、您的权利', content: '1. 您有权查询、更正您的个人信息。\n2. 您有权在账号注销后要求删除您的个人信息（法律法规另有规定除外）。\n3. 撤回授权可能影响您作为守望者的入驻与服务功能。' },
          { subtitle: '五、授权期限', content: '本授权自您勾选同意之日起生效，至您注销账号或撤回授权之日终止。' }
        ]
      },
      privacy: {
        title: '银龄时光增辉隐私政策',
        sections: [
          { subtitle: '一、我们收集的信息', content: '1. 注册信息：微信昵称、手机号码、姓名。\n2. 身份核验信息：身份证号码、身份证照片（仅用于守望者入驻审核）。\n3. 服务记录：您参与的服务项目、签到签退时间。\n4. 结算信息：收款账户信息。' },
          { subtitle: '二、信息使用目的', content: '1. 提供、维护和改善我们的服务。\n2. 完成身份核验与入驻审核。\n3. 服务派单、酬劳结算与售后维权。\n4. 管理您的账号与交易记录。' },
          { subtitle: '三、信息存储与保护', content: '1. 您的信息存储在中华人民共和国境内的服务器上。\n2. 我们采用加密传输（HTTPS）和安全存储措施保护您的信息。\n3. 数据保留期限：在您使用服务期间持续保留，注销账号后删除。' },
          { subtitle: '四、信息共享', content: '1. 未经您的同意，我们不会向第三方共享您的个人信息。\n2. 以下情况除外：法律法规要求、紧急求助时通知相关人员、与关联门店共享必要的服务记录。' },
          { subtitle: '五、您的权利', content: '1. 查询和更正您的个人信息。\n2. 删除您的账号和相关数据。\n3. 撤回授权同意。' },
          { subtitle: '六、联系我们', content: '如对本隐私政策有任何疑问，请通过小程序内"联系客服"功能与我们联系。' }
        ]
      }
    }
  },

  onLoad(query) {
    // 支持 URL 传参：?mode=login 直接显示登录页
    if (query && query.mode === 'login') {
      this.setData({ mode: 'login' });
    }
    this.loadStores();
    this.checkApplyStatus();
  },

  onShow() {
    this.checkApplyStatus();
  },

  // 返回上一页
  goBack() {
    wx.navigateBack();
  },

  // 加载可绑定门店列表
  loadStores() {
    this.setData({ storeLoading: true });
    api.request({
      url: '/api/guardian/public/bindable-stores',
      noToken: true,
    }).then(data => {
      // bindable-stores 返回 { list: [...] } 或直接数组
      // 2026-11-15 修复：原三元优先级写错，storeList 被 setData 成整个对象，picker 选不中门店。
      const list = Array.isArray(data) ? data : ((data && data.list) || []);
      this.setData({ storeList: list, storeLoading: false });
    }).catch(() => {
      this.setData({ storeLoading: false });
    });
  },

  // 门店选择
  onStoreChange(e) {
    const idx = parseInt(e.detail.value);
    const store = this.data.storeList[idx];
    this.setData({
      'form.store_id': store ? store.id : '',
      selectedStoreName: store ? store.name : '',
    });
  },

  // 检查申请状态（通过登录接口间接判断）
  async checkApplyStatus() {
    const token = wx.getStorageSync('guardian_token');
    const info = wx.getStorageSync('guardian_info');
    if (token && info) {
      if (this.data.mode === 'login') {
        wx.switchTab({ url: '/pages/profile/profile' });
      }
    }
  },

  // 切换登录/注册模式
  switchMode(e) {
    const mode = e.currentTarget.dataset.mode;
    this.setData({ mode });
  },

  // 登录表单输入
  onLoginInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`loginForm.${field}`]: e.detail.value });
  },

  // 登录
  async doLogin() {
    const { loginForm, loginSubmitting } = this.data;
    if (loginSubmitting) return;
    if (!/^1\d{10}$/.test(loginForm.phone)) {
      wx.showToast({ title: '请输入正确的手机号', icon: 'none' }); return;
    }
    if (!loginForm.password) {
      wx.showToast({ title: '请输入密码', icon: 'none' }); return;
    }

    this.setData({ loginSubmitting: true });
    wx.showLoading({ title: '登录中...' });

    try {
      const res = await api.request({
        url: '/api/guardian/public/login',
        method: 'POST',
        data: {
          phone: loginForm.phone,
          password: loginForm.password,
        },
        noToken: true,
      });
      wx.hideLoading();
      this.setData({ loginSubmitting: false });

      wx.setStorageSync('guardian_token', res.token);
      identity.setActive('guardian');
      if (res.guardian) {
        wx.setStorageSync('guardian_info', res.guardian);
      }

      wx.showToast({ title: '登录成功', icon: 'success' });
      setTimeout(() => {
        wx.switchTab({ url: '/pages/profile/profile' });
      }, 800);
    } catch (err) {
      wx.hideLoading();
      this.setData({ loginSubmitting: false });
      wx.showToast({ title: err.message || '登录失败', icon: 'none' });
    }
  },

  // 表单输入
  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },

  // 勾选/取消勾选某一项
  toggleAgree(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ [`agreements.${key}`]: !this.data.agreements[key] });
  },

  // 打开协议弹窗
  openProtocol(e) {
    const type = e.currentTarget.dataset.type;
    const proto = this.data.protocols[type];
    if (!proto) return;
    this.setData({
      protocolModal: {
        show: true,
        title: proto.title,
        sections: proto.sections
      }
    });
  },

  // 关闭协议弹窗
  closeProtocol() {
    this.setData({ 'protocolModal.show': false });
  },

  // 阻止冒泡（点击弹窗内容不关闭）
  stopPropagation() {},

  // 上传身份证正面
  uploadIdCardFront() {
    this.chooseAndUploadImage('idCardFront');
  },

  // 上传身份证反面
  uploadIdCardBack() {
    this.chooseAndUploadImage('idCardBack');
  },

  // 上传资质证明
  uploadQualification() {
    this.chooseAndUploadImage('qualificationImg');
  },

  // 选择并上传图片（带权限检测）
  chooseAndUploadImage(field) {
    const that = this;
    permission.chooseImageWithPermission({
      count: 1,
      sourceType: ['album', 'camera'],
      success(res) {
        // chooseImage 返回 tempFilePaths，chooseMedia 返回 tempFiles
        const tempFilePath = (res.tempFilePaths && res.tempFilePaths[0]) ||
          (res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath) || '';
        if (!tempFilePath) { wx.showToast({ title: '选择图片失败', icon: 'none' }); return; }
        that.setData({ [field]: tempFilePath });
        that.uploadImage(tempFilePath, field);
      },
    });
  },

  // 上传图片到服务器
  async uploadImage(filePath, field) {
    const that = this;
    wx.showLoading({ title: '上传中...' });
    try {
      const token = wx.getStorageSync('token') || '';
      wx.uploadFile({
        url: 'https://api.ysjbj.cn/api/upload/image',
        filePath,
        name: 'file',
        header: { Authorization: `Bearer ${token}` },
        success(uploadRes) {
          wx.hideLoading();
          try {
            const data = JSON.parse(uploadRes.data);
            if (data.code === 0 && data.url) {
              const fullUrl = data.url.startsWith('http') ? data.url : 'https://api.ysjbj.cn' + data.url;
              that.setData({ [field]: fullUrl });
              wx.showToast({ title: '上传成功', icon: 'success' });
            } else if (data.code === 0 && data.data && data.data.url) {
              const fullUrl = data.data.url.startsWith('http') ? data.data.url : 'https://api.ysjbj.cn' + data.data.url;
              that.setData({ [field]: fullUrl });
              wx.showToast({ title: '上传成功', icon: 'success' });
            } else {
              wx.showToast({ title: data.message || '上传失败', icon: 'none' });
            }
          } catch (e) {
            wx.showToast({ title: '上传失败', icon: 'none' });
          }
        },
        fail() {
          wx.hideLoading();
          wx.showToast({ title: '上传失败，请重试', icon: 'none' });
        },
      });
    } catch (err) {
      wx.hideLoading();
      wx.showToast({ title: '上传失败', icon: 'none' });
    }
  },

  // 提交申请
  async submitApply() {
    const { form, idCardFront, idCardBack, qualificationImg, submitting, storeList, agreements } = this.data;
    if (submitting) return;

    // 协议与承诺校验（6项全勾）
    const unChecked = [];
    if (!agreements.service) unChecked.push('《服务协议》');
    if (!agreements.info_auth) unChecked.push('《个人信息授权书》');
    if (!agreements.privacy) unChecked.push('《隐私政策》');
    if (!agreements.truth) unChecked.push('信息真实承诺');
    if (!agreements.rule) unChecked.push('服务规范承诺');
    if (!agreements.adult) unChecked.push('年龄承诺');
    if (unChecked.length > 0) {
      wx.showToast({ title: '请先勾选：' + unChecked[0], icon: 'none' });
      return;
    }

    // 表单校验
    if (!form.name.trim()) {
      wx.showToast({ title: '请输入真实姓名', icon: 'none' }); return;
    }
    if (!/^1\d{10}$/.test(form.phone)) {
      wx.showToast({ title: '请输入正确的手机号', icon: 'none' }); return;
    }
    if (!form.password || form.password.length < 6) {
      wx.showToast({ title: '密码至少6位', icon: 'none' }); return;
    }
    if (!/^\d{17}[\dXx]$/.test(form.id_card)) {
      wx.showToast({ title: '请输入正确的身份证号', icon: 'none' }); return;
    }
    if (!idCardFront || idCardFront.startsWith('wxfile://') || idCardFront.startsWith('http://tmp')) {
      wx.showToast({ title: '请上传身份证正面照', icon: 'none' }); return;
    }
    if (!idCardBack || idCardBack.startsWith('wxfile://') || idCardBack.startsWith('http://tmp')) {
      wx.showToast({ title: '请上传身份证反面照', icon: 'none' }); return;
    }

    const frontUrl = idCardFront.startsWith('http') ? idCardFront : '';
    const backUrl = idCardBack.startsWith('http') ? idCardBack : '';
    const qualUrl = qualificationImg && qualificationImg.startsWith('http') ? qualificationImg : '';

    this.setData({ submitting: true });
    wx.showLoading({ title: '提交中...' });

    try {
      const res = await api.request({
        url: '/api/guardian/public/register',
        method: 'POST',
        data: {
          name: form.name.trim(),
          phone: form.phone,
          password: form.password,
          id_card: form.id_card,
          store_id: form.store_id || 0,
          avatar: '',
          qualification: qualUrl,
          intro: form.intro || '',
          id_card_front: frontUrl,
          id_card_back: backUrl,
          // 协议同意与版本号
          agree_service: true,
          agree_info_auth: true,
          agree_privacy: true,
          consent_version: CONSENT_VERSION
        },
        noToken: true,
      });

      wx.hideLoading();
      this.setData({ submitting: false, applyStatus: 'pending' });
      wx.showToast({ title: '申请已提交，请等待审核', icon: 'none', duration: 2500 });
    } catch (err) {
      wx.hideLoading();
      this.setData({ submitting: false });
      wx.showToast({ title: err.message || '提交失败', icon: 'none' });
    }
  },
});
