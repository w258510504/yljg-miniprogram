/**
 * 打卡照片水印工具（小程序端）
 * 在照片底部叠加：【打卡类型】护理员 时间 + 服务地址 + 定位坐标。
 * 走离屏 canvas 2d 绘制；任何一步不支持/失败都回退原图路径，绝不阻断打卡主流程。
 * 注意：水印时间是手机本地时间（仅展示用），留痕的服务时间以服务端入库时间为准。
 */
function fmtNow() {
  const d = new Date();
  const p = (n) => (n < 10 ? '0' + n : '' + n);
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
    ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

/** 组装水印文字行 */
function buildLines(ctx) {
  const c = ctx || {};
  const lines = [];
  const head = (c.label ? '【' + c.label + '】' : '') + (c.staffName || '护理员') + '  ' + fmtNow();
  lines.push(head);
  if (c.address) lines.push(String(c.address));
  if (c.gps) lines.push('定位 ' + c.gps);
  return lines;
}

/**
 * 给照片叠水印，返回新图片临时路径（失败返回原路径）
 * @param {string} src 本地图片路径
 * @param {string[]} lines 水印文字行
 * @returns {Promise<string>}
 */
function draw(src, lines) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (p) => { if (!done) { done = true; resolve(p || src); } };
    const texts = (lines || []).filter(Boolean);
    if (!src || !texts.length) return finish(src);
    try {
      if (typeof wx.createOffscreenCanvas !== 'function') return finish(src);
      wx.getImageInfo({
        src,
        success: (info) => {
          try {
            const W = info.width || 720;
            const H = info.height || 1280;
            let canvas;
            try {
              canvas = wx.createOffscreenCanvas({ type: '2d', width: W, height: H });
            } catch (e) {
              canvas = wx.createOffscreenCanvas(W, H);
            }
            const ctx = canvas.getContext('2d');
            const img = canvas.createImage();
            img.onload = () => {
              try {
                ctx.drawImage(img, 0, 0, W, H);
                const fs = Math.max(14, Math.round(W / 26));
                const pad = Math.round(fs * 0.75);
                const lineH = Math.round(fs * 1.5);
                const boxH = pad * 2 + lineH * texts.length;
                ctx.fillStyle = 'rgba(0,0,0,0.55)';
                ctx.fillRect(0, H - boxH, W, boxH);
                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold ' + fs + 'px sans-serif';
                ctx.textBaseline = 'top';
                const maxChars = Math.max(8, Math.floor((W - pad * 2) / (fs * 0.62)));
                texts.forEach((t, i) => {
                  let s = String(t);
                  if (s.length > maxChars) s = s.slice(0, maxChars - 1) + '…';
                  ctx.fillText(s, pad, H - boxH + pad + i * lineH);
                });
                wx.canvasToTempFilePath({
                  canvas,
                  fileType: 'jpg',
                  quality: 0.85,
                  success: (r) => finish(r.tempFilePath),
                  fail: () => finish(src),
                });
              } catch (e) { finish(src); }
            };
            img.onerror = () => finish(src);
            img.src = src;
          } catch (e) { finish(src); }
        },
        fail: () => finish(src),
      });
    } catch (e) { finish(src); }
  });
}

module.exports = { draw, buildLines, fmtNow };
