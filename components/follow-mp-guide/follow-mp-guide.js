// components/follow-mp-guide/follow-mp-guide.js
// 引导关注「银龄守望者」服务号弹层
// 定位：关注公众号＝长期收通知（认证后免授权），与小程序订阅授权（一次性兜底）分开讲、不同时弹。
// 用法：页面在合适时机调用 this.selectComponent('#followMpGuide').guide('family'|'staff'|'rescuer'|'guardian')
const api = require('../../utils/api');

const ROLE_COPY = {
  family:   { title: '关注「银龄守望者」公众号', body: '关注后，爸妈一键求助、设备异常会第一时间推到微信；也能在公众号看订单、帮老人下单。' },
  staff:    { title: '关注「银龄守望者」公众号', body: '关注后，老人求助、待命派单会直接推到微信，接单不漏、响应更快。' },
  rescuer:  { title: '关注「银龄守望者」公众号', body: '关注后，附近老人求助、待命派单会直接推到微信，接单不漏、响应更快。' },
  guardian: { title: '关注「银龄守望者」公众号', body: '关注后，老人求助、待命派单会直接推到微信，接单不漏、响应更快。' },
};

const DISMISS_COOLDOWN = 7 * 24 * 60 * 60 * 1000; // 点「暂不」后 7 天内不再自动弹

Component({
  properties: {
    // 服务号关注二维码本地路径（公众号后台下载），可由页面覆盖
    qrSrc: { type: String, value: '/images/mp-follow-qr.jpg' },
  },
  data: {
    show: false,
    title: '',
    body: '',
    role: '',
    qrSrc: '/images/mp-follow-qr.jpg',
  },
  methods: {
    /**
     * 触发引导。自动做三层去重：
     *   1) 后端已绑定 wx_mp_bind（关注过/UnionID 已认人）→ 永不弹
     *   2) 该角色已自动弹过一次 → 不再自动弹
     *   3) 用户点「暂不」未满 7 天 → 不再自动弹
     * @param {string} role family/staff/rescuer/guardian
     * @param {boolean} force 强制弹（如用户主动点「关注公众号」入口），跳过 1/2/3 去重
     */
    async guide(role, force = false) {
      if (this.data.show) return; // 已在弹，避免多个触点叠加
      const r = ROLE_COPY[role] ? role : 'family';
      if (!force) {
        try {
          if (wx.getStorageSync('mpFollowed')) return; // 本地已标记关注
          if (wx.getStorageSync('mpFollowGuideShown_' + r)) return; // 已自动弹过一次
          const dismissAt = Number(wx.getStorageSync('mpFollowGuideDismissAt_' + r) || 0);
          if (dismissAt && Date.now() - dismissAt < DISMISS_COOLDOWN) return;
          // 后端已关注判定（接口就绪时生效；未就绪/异常时忽略，靠本地去重兜底）
          const bound = await this._checkBound();
          if (bound) {
            wx.setStorageSync('mpFollowed', true);
            return;
          }
        } catch (e) { /* 判定异常不阻断引导 */ }
      }
      wx.setStorageSync('mpFollowGuideShown_' + r, true);
      this.setData({
        show: true,
        role: r,
        title: ROLE_COPY[r].title,
        body: ROLE_COPY[r].body,
        qrSrc: this.properties.qrSrc || this.data.qrSrc || '/images/mp-follow-qr.jpg',
      });
    },

    /** 查后端是否已绑定服务号：优先按登录 token（没填手机号也能认），手机号兜底；异常返回 false 不报错 */
    async _checkBound() {
      const phone = ['userInfo', 'careInfo', 'staffInfo', 'guardian_info']
        .map((k) => { try { return (wx.getStorageSync(k) || {}).phone; } catch (e) { return ''; } })
        .find((p) => /^1[3-9]\d{9}$/.test(String(p || '')));
      const url = '/api/wechat/mp/follow-status' + (phone ? ('?phone=' + encodeURIComponent(phone)) : '');
      // 四类登录态依次试：长者/家属默认 token、关爱 token、员工 token、守望者 token
      const opts = [{}, { careToken: true }, { staffToken: true }, { guardianToken: true }];
      for (let i = 0; i < opts.length; i++) {
        try {
          const res = await api.request(Object.assign({ url, method: 'GET' }, opts[i]));
          if (res && res.bound) return true;
        } catch (e) { /* 某类 token 过期或未登录：换下一个 */ }
      }
      return false;
    },

    /** 点「去关注公众号」：标记已关注并关闭（二维码长按识别在同弹层内完成） */
    onGoFollow() {
      wx.setStorageSync('mpFollowed', true);
      this.setData({ show: false });
    },

    /** 点「暂不」：记录冷却时间并关闭 */
    onDismiss() {
      wx.setStorageSync('mpFollowGuideDismissAt_' + this.data.role, Date.now());
      this.setData({ show: false });
    },

    /** 保存二维码到相册：本地图直接存，网络图先下载 */
    onSaveQr() {
      const url = this.data.qrSrc;
      if (!url) {
        wx.showToast({ title: '二维码未配置', icon: 'none' });
        return;
      }
      if (!/^https?:\/\//.test(url)) {
        wx.saveImageToPhotosAlbum({ filePath: url, fail: () => wx.showToast({ title: '保存失败，请长按识别', icon: 'none' }) });
        return;
      }
      wx.downloadFile({
        url,
        success: (d) => {
          if (d.statusCode === 200) {
            wx.saveImageToPhotosAlbum({ filePath: d.tempFilePath });
          }
        },
        fail: () => wx.showToast({ title: '保存失败，请长按识别', icon: 'none' }),
      });
    },

    noop() {},
  },
});
