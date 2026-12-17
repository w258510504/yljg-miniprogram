// utils/invite-poster.js
// 邀请海报统一绘制（家属邀请页 / 积分裂变中心共用）
// 文案口径：单页回答三件事——这是干嘛的小程序 / 积分能干嘛 / 怎么多拿分。
// 分值只从 utils/reward-config.js 取（后端 /api/points/reward-config 单一事实源），禁止写死第二套数字。
const rewardConfig = require('./reward-config');

const CREAM = '#FFF7ED';
const DEEP = '#7A341B';
const BRAND = '#C9462B';
const TEXT = '#4A3528';
const GRAY = '#8B7A6D';

function px(n, s) { return Math.round(n * s * 10) / 10; }

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function cover(ctx, img, x, y, w, h) {
  if (!img) return;
  const iw = img.width || w;
  const ih = img.height || h;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function loadImage(canvas, src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const setSrc = (path) => {
      if (!path) return resolve(null);
      let img;
      try { img = canvas.createImage(); } catch (e) { return resolve(null); }
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = path;
    };
    if (src.charAt(0) === '/') {
      wx.getImageInfo({ src, success: (r) => setSrc(r.path), fail: () => resolve(null) });
    } else {
      setSrc(src);
    }
  });
}

/** 邀请码二维码可能是 data URI，先落盘再给 2d canvas 用，避免 iOS 不认 base64 */
function normalizeQrcode(qrcode) {
  if (!qrcode) return Promise.resolve('');
  if (qrcode.indexOf('data:image') !== 0) return Promise.resolve(qrcode);
  try {
    const type = qrcode.indexOf('data:image/jpeg') === 0 ? 'jpeg' : 'png';
    const base64 = qrcode.split(',')[1] || '';
    const path = wx.env.USER_DATA_PATH + '/invite_qr_' + Date.now() + '.' + type;
    wx.getFileSystemManager().writeFileSync(path, base64, 'base64');
    return Promise.resolve(path);
  } catch (e) {
    return Promise.reject({ message: '二维码落盘失败' });
  }
}

function card(ctx, x, y, w, h, s) {
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(122,52,27,0.08)';
  ctx.shadowBlur = px(12, s);
  ctx.shadowOffsetY = px(3, s);
  roundRect(ctx, x, y, w, h, px(16, s));
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
}

function label(ctx, text, x, y, s, size, color, bold) {
  ctx.fillStyle = color || TEXT;
  ctx.font = (bold ? 'bold ' : '') + px(size, s) + 'px sans-serif';
  ctx.fillText(text, x, y);
}

/**
 * 画完整邀请海报，返回临时图片路径（可直接保存相册）
 * @param {object} o {canvas, qrcode, name, config}
 */
async function createPoster(o) {
  const canvas = o.canvas;
  const qrPath = await normalizeQrcode(o.qrcode);
  if (!qrPath) throw { message: '二维码未生成' };
  const cfg = o.config || rewardConfig.getFallback();
  const ctx = canvas.getContext('2d');
  // 2d canvas 的逻辑尺寸由调用方设置；这里按 canvas.width / dpr 还原 CSS 尺寸
  const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) || wx.getSystemInfoSync().pixelRatio || 2;
  const w = canvas.width / dpr;
  const h = canvas.height / dpr;
  const s = w / 350;

  const [sceneImg, logoImg, qrImg] = await Promise.all([
    loadImage(canvas, '/images/scenes/community.jpg'),
    loadImage(canvas, '/images/icons/xiaonuan_round.png'),
    loadImage(canvas, qrPath),
  ]);

  ctx.clearRect(0, 0, w, h);
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, CREAM);
  bg.addColorStop(1, '#FFF1E2');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 顶部实景照片带：避免整张海报只有文字
  const bandH = px(172, s);
  if (sceneImg) cover(ctx, sceneImg, 0, 0, w, bandH);
  const shade = ctx.createLinearGradient(0, 0, 0, bandH);
  shade.addColorStop(0, 'rgba(52,27,16,0.34)');
  shade.addColorStop(1, 'rgba(52,27,16,0.78)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, bandH);
  if (logoImg) ctx.drawImage(logoImg, px(16, s), px(14, s), px(40, s), px(40, s));
  label(ctx, '银龄守望者', px(64, s), px(35, s), s, 17, '#FFFFFF', true);
  label(ctx, '社区养老服务平台', px(64, s), px(57, s), s, 11, 'rgba(255,255,255,0.86)', false);
  const reg = Number(cfg.new_user && cfg.new_user.register) || 60;
  const act = Number(cfg.new_user && cfg.new_user.activate) || 20;
  label(ctx, '邀请亲友一起用', px(18, s), px(112, s), s, 21, '#FFFFFF', true);
  label(ctx, '注册双方各得 ' + reg + ' 分 · 好友首签你再得 ' + act + ' 分', px(18, s), px(142, s), s, 12, '#FFE6D2', false);

  // ① 这是干嘛的
  let y = px(190, s);
  let ch = px(100, s);
  card(ctx, px(14, s), y, w - px(28, s), ch, s);
  label(ctx, '① 这是干嘛的小程序', px(28, s), y + px(32, s), s, 15, DEEP, true);
  label(ctx, '爸妈签到我收到，遇事一键能求助', px(28, s), y + px(60, s), s, 12, TEXT, false);
  label(ctx, '日间照料 · 居家上门 · 积分换服务', px(28, s), y + px(82, s), s, 12, TEXT, false);

  // ② 积分能干嘛
  y += ch + px(12, s);
  ch = px(124, s);
  card(ctx, px(14, s), y, w - px(28, s), ch, s);
  const perYuan = Number(cfg.point_per_yuan) || 10;
  const foot = Number(cfg.redeem && cfg.redeem.footbath) || 50;
  const moxa = Number(cfg.redeem && cfg.redeem.moxa) || 50;
  const member = Number(cfg.redeem && cfg.redeem.member_month) || 450;
  label(ctx, '② 积分能干嘛 · ' + perYuan + '分=1元', px(28, s), y + px(32, s), s, 15, DEEP, true);
  label(ctx, '泡脚 ' + foot + ' 分 / 艾灸 ' + moxa + ' 分 / 会员月卡 ' + member + ' 分', px(28, s), y + px(61, s), s, 12, TEXT, false);
  label(ctx, '商城里还能换更多服务与礼品', px(28, s), y + px(85, s), s, 12, TEXT, false);
  label(ctx, '不可转让、不找零，每月核销上限 100 元', px(28, s), y + px(108, s), s, 11, GRAY, false);

  // ③ 怎么多拿分
  y += ch + px(12, s);
  ch = px(136, s);
  card(ctx, px(14, s), y, w - px(28, s), ch, s);
  const daily = Number(cfg.checkin && cfg.checkin.daily) || 5;
  label(ctx, '③ 怎么多拿分', px(28, s), y + px(32, s), s, 15, DEEP, true);
  label(ctx, '每天签到 +' + daily + ' 分', px(28, s), y + px(59, s), s, 12, TEXT, false);
  label(ctx, '邀好友注册，双方各 +' + reg + ' 分', px(28, s), y + px(84, s), s, 12, TEXT, false);
  label(ctx, '好友首次签到，你再 +' + act + ' 分', px(28, s), y + px(109, s), s, 12, TEXT, false);
  label(ctx, '转发到微信群 +5 分（每天最多 2 次）', px(28, s), y + px(131, s), s, 11, GRAY, false);

  // 专属二维码：必须写清是本人的，增强信任
  const qh = px(138, s);
  const qy = h - qh - px(24, s);
  card(ctx, px(14, s), qy, w - px(28, s), qh, s);
  const qsize = px(104, s);
  if (qrImg) ctx.drawImage(qrImg, px(26, s), qy + px(17, s), qsize, qsize);
  const tx = px(26, s) + qsize + px(16, s);
  label(ctx, '我的专属二维码', tx, qy + px(40, s), s, 15, DEEP, true);
  label(ctx, '扫码自动绑定邀请关系', tx, qy + px(68, s), s, 12, TEXT, false);
  label(ctx, '不用手输邀请码', tx, qy + px(92, s), s, 12, TEXT, false);
  label(ctx, (o.name ? '邀请人：' + o.name : '长按识别 · 保存后发给亲友'), tx, qy + px(116, s), s, 11, GRAY, false);
  label(ctx, '积分规则以小程序内页面为准', w - px(18, s), qy + qh - px(8, s), s, 10, GRAY, false);

  // 中部留白处的一句话，把「怎么开始」说透
  const gapY = y + ch + px(38, s);
  if (gapY < qy - px(12, s)) {
    ctx.textAlign = 'center';
    label(ctx, '保存海报发给亲友 → 对方扫码注册 → 双方自动得分', w / 2, gapY, s, 12, BRAND, true);
    ctx.textAlign = 'left';
  }

  return new Promise((resolve, reject) => {
    wx.canvasToTempFilePath({
      canvas,
      fileType: 'png',
      success: (res) => resolve(res.tempFilePath),
      fail: (err) => reject({ message: (err && err.errMsg) || '海报生成失败' }),
    });
  });
}

module.exports = { createPoster, normalizeQrcode };
