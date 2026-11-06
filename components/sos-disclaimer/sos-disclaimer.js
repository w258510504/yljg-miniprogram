// 紧急呼叫免责声明全屏弹层组件
// - 首次发起紧急呼叫前必须阅读并确认（ack 写入 storage，只弹一次）
// - 提供"听语音说明"按钮（播放本地预录 MP3，缺文件时提示读文字）
// - 老年人大字、可滚动，避免误触关闭
const { SOS_DISCLAIMER, SOS_DISCLAIMER_TITLE, SOS_VOICE_SRC } = require('../../utils/constants');

Component({
  data: {
    visible: false,
    title: SOS_DISCLAIMER_TITLE,
    paragraphs: SOS_DISCLAIMER,
  },

  methods: {
    // onConfirm：确认后的回调（如直接发呼叫）；onCancel：取消回调（如复位长按状态）
    open(onConfirm, onCancel) {
      this._onConfirm = (typeof onConfirm === 'function') ? onConfirm : null;
      this._onCancel = (typeof onCancel === 'function') ? onCancel : null;
      this.setData({ visible: true });
    },

    close() {
      this.setData({ visible: false });
    },

    onConfirm() {
      wx.setStorageSync('sosDisclaimerAck', 1);
      this.setData({ visible: false });
      if (this._onConfirm) this._onConfirm();
    },

    onCancel() {
      this.setData({ visible: false });
      if (this._onCancel) this._onCancel();
    },

    // 点击内容区不关闭弹层
    noop() {},

    playVoice() {
      try {
        if (!this._audio) {
          this._audio = wx.createInnerAudioContext();
          this._audio.src = SOS_VOICE_SRC;
          this._audio.onError(() => {
            wx.showToast({ title: '语音说明未配置，请阅读文字', icon: 'none' });
          });
        }
        this._audio.play();
      } catch (e) {
        wx.showToast({ title: '语音说明未配置，请阅读文字', icon: 'none' });
      }
    },
  }
});
