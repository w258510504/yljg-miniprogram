// 服务合作 v1.0
const API_BASE = 'https://api.ysjbj.cn';

Page({
  data: {
    statusBarHeight: 20,
    pageTitle: "服务合作",
    distributorStatus: 'none', // none | pending | approved | rejected
    statusIcon: '📝',
    statusText: '申请加入服务合作',
    distributorInfo: null,
    levels: [],
    inviteCode: '',
    inviteValid: false,
    inviteChecked: false,
    inviterName: '',
    form: {
      name: '',
      phone: '',
      id_card: '',
      bank_name: '',
      bank_account: '',
      account_name: ''
    },
    nextLevel: null,
    submitting: false
  },

  onLoad() {
    var systemInfo = wx.getSystemInfoSync();
    this.setData({
      statusBarHeight: systemInfo.statusBarHeight || 20
    });
    this.checkDistributorStatus();
    this.loadLevels();
  },

  onShow() {
    // 每次显示时刷新状态
    this.checkDistributorStatus();
  },

  // 检查合作状态
  async checkDistributorStatus() {
    const token = wx.getStorageSync('token');
    if (!token) {
      this.setData({
        distributorStatus: 'none',
        statusIcon: '📝',
        statusText: '登录后申请加入服务合作'
      });
      return;
    }

    try {
      const res = await this.request('/api/distributor/my', 'GET');
      if (res.code === 0 && res.data) {
        const info = res.data;
        let status = 'none';
        let icon = '📝';
        let text = '';

        if (info.status === 0) {
          status = 'pending';
          icon = '⏳';
          text = '申请审核中，请耐心等待';
        } else if (info.status === 1) {
          status = 'approved';
          icon = '✓';
          text = '服务合作：' + (info.level_name || '普通合作人员');
        } else if (info.status === 2) {
          status = 'rejected';
          icon = '✗';
          text = '申请被拒绝';
        }

        // 计算下一等级
        const nextLevel = this.calculateNextLevel(info);

        this.setData({
          distributorStatus: status,
          statusIcon: icon,
          statusText: text,
          distributorInfo: info,
          nextLevel
        });
      }
    } catch (err) {
      // 未申请或请求失败
      this.setData({
        distributorStatus: 'none',
        statusIcon: '📝',
        statusText: '申请加入服务合作'
      });
    }
  },

  // 加载合作等级
  async loadLevels() {
    try {
      const res = await this.request('/api/distributor/levels', 'GET');
      if (res.code === 0) {
        this.setData({ levels: res.data || [] });
      }
    } catch (err) {
      console.error('加载等级失败', err);
    }
  },

  // 计算下一等级
  calculateNextLevel(info) {
    const levels = this.data.levels;
    const currentLevelId = info.level_id || 1;

    if (currentLevelId >= levels.length) return null;

    const next = levels.find(l => l.id === currentLevelId + 1);
    if (!next) return null;

    return {
      level_name: next.level_name,
      needSales: Math.max(0, parseFloat(next.min_sales || 0) - parseFloat(info.total_sales || 0)).toFixed(2),
      needRecruit: Math.max(0, (next.min_recruit || 0) - (info.recruited_count || 0))
    };
  },

  // 合作编号输入
  onInviteInput(e) {
    this.setData({
      inviteCode: e.detail.value.toUpperCase(),
      inviteChecked: false,
      inviteValid: false
    });
  },

  // 验证合作编号
  async checkInviteCode() {
    const { inviteCode } = this.data;
    if (!inviteCode) return;

    try {
      const res = await this.request(`/api/distributor/check-invite?code=${inviteCode}`, 'GET');
      if (res.code === 0 && res.data.valid) {
        this.setData({
          inviteValid: true,
          inviteChecked: true,
          inviterName: res.data.inviter || '服务人员'
        });
      } else {
        this.setData({
          inviteValid: false,
          inviteChecked: true
        });
      }
    } catch (err) {
      this.setData({
        inviteValid: false,
        inviteChecked: true
      });
    }
  },

  // 表单输入
  onFormInput(e) {
    const { field } = e.currentTarget.dataset;
    this.setData({
      [`form.${field}`]: e.detail.value
    });
  },

  // 提交申请
  async submitApply() {
    const { form, inviteCode, distributorStatus } = this.data;

    if (distributorStatus === 'pending') {
      wx.showToast({ title: '审核中，请耐心等待', icon: 'none' });
      return;
    }

    // 验证表单
    if (!form.name || !form.phone || !form.id_card) {
      wx.showToast({ title: '请填写完整个人信息', icon: 'none' });
      return;
    }

    if (!/^1[3-9]\d{9}$/.test(form.phone)) {
      wx.showToast({ title: '手机号格式不正确', icon: 'none' });
      return;
    }

    if (!/^\d{17}[\dXx]$/.test(form.id_card)) {
      wx.showToast({ title: '身份证号格式不正确', icon: 'none' });
      return;
    }

    if (!form.bank_name || !form.bank_account || !form.account_name) {
      wx.showToast({ title: '请填写完整收款账户', icon: 'none' });
      return;
    }

    this.setData({ submitting: true });

    try {
      const res = await this.request('/api/distributor/apply', 'POST', {
        ...form,
        parent_invite_code: inviteCode || ''
      });

      if (res.code === 0) {
        wx.showToast({ title: '申请已提交', icon: 'success' });
        setTimeout(() => {
          this.checkDistributorStatus();
        }, 1500);
      } else {
        wx.showToast({ title: res.message || '申请失败', icon: 'none' });
      }
    } catch (err) {
      wx.showToast({ title: err.message || '申请失败', icon: 'none' });
    } finally {
      this.setData({ submitting: false });
    }
  },

  // 复制合作编号
  copyInviteCode() {
    const { distributorInfo } = this.data;
    if (!distributorInfo || !distributorInfo.invite_code) return;

    wx.setClipboardData({
      data: distributorInfo.invite_code,
      success: () => {
        wx.showToast({ title: '已复制', icon: 'success' });
      }
    });
  },

  // 跳转酬劳记录
  goCommissionList() {
    wx.navigateTo({ url: '/pages/distributor-commission/distributor-commission' });
  },

  // 跳转我的团队
  goTeamList() {
    wx.navigateTo({ url: '/pages/distributor-team/distributor-team' });
  },

  // 跳转结算申请
  goWithdraw() {
    wx.navigateTo({ url: '/pages/distributor-withdraw/distributor-withdraw' });
  },

  // 跳转结算记录
  goWithdrawList() {
    wx.navigateTo({ url: '/pages/distributor-withdraw-list/distributor-withdraw-list' });
  },

  // 封装请求
  request(url, method = 'GET', data = {}) {
    return new Promise((resolve, reject) => {
      const token = wx.getStorageSync('token');
      wx.request({
        url: API_BASE + url,
        method,
        data,
        header: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : ''
        },
        success: (res) => {
          if (res.statusCode === 401) {
            wx.removeStorageSync('token');
            wx.removeStorageSync('userInfo');
            reject(new Error('请先登录'));
            return;
          }
          resolve(res.data);
        },
        fail: (err) => {
          reject(err);
        }
      });
    });
  },

  // 返回上一页
  goBack() {
    wx.navigateBack({ delta: 1 });
  }
});
