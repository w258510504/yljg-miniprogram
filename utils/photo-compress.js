/**
 * 统一照片压缩工具（小程序端）
 * 目标：所有拍照/选图在上传前先压到几百K，减少流量和服务器压力。
 * 后端 image-opt 会再兜底压一次，前端这层主要减少上传耗时。
 *
 * 做法（与主流 App 一致）：
 *   1. wx.compressImage 按质量逐级压缩（100→80→60→40），每级后量体积
 *   2. 达标(<targetKB)即停；都不达标就用质量最低那张
 *   3. 压缩失败/不支持则回退原图，绝不影响拍照主流程
 */
const DEFAULT = {
  targetKB: 400,        // 前端目标 400KB（后端再压到 300KB 内）
  qualities: [80, 65, 50, 40],
};

/**
 * 压缩图片到目标体积，返回本地临时路径。
 * @param {string} src 原图临时路径
 * @param {object} opts { targetKB }
 * @returns {Promise<string>} 压缩后临时路径（失败返回原图）
 */
function compress(src, opts) {
  const o = Object.assign({}, DEFAULT, opts || {});
  return new Promise((resolve) => {
    if (!src) return resolve(src);
    let idx = 0;
    let lastOk = src;
    const tryNext = () => {
      if (idx >= o.qualities.length) return resolve(lastOk);
      const q = o.qualities[idx++];
      wx.compressImage({
        src: lastOk,
        quality: q,
        success: (res) => {
          const out = res.tempFilePath || lastOk;
          getKB(out).then((kb) => {
            if (kb <= o.targetKB) return resolve(out); // 达标
            lastOk = out; // 记录最小的一次，继续降质
            tryNext();
          }).catch(() => resolve(out));
        },
        fail: () => resolve(lastOk), // 该级失败用当前最小
      });
    };
    tryNext();
  });
}

function getKB(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileInfo({
      filePath,
      success: (r) => resolve(Math.round((r.size || 0) / 1024)),
      fail: reject,
    });
  });
}

/**
 * 压缩并读成 data URL（签到照直接入库用）
 * @param {string} src 原图临时路径
 * @param {object} opts
 * @returns {Promise<string>} 'data:image/jpeg;base64,...'
 */
function compressToBase64(src, opts) {
  return compress(src, opts).then((path) => new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath: path,
      encoding: 'base64',
      success: (r) => resolve('data:image/jpeg;base64,' + r.data),
      fail: reject,
    });
  }));
}

/**
 * 从 wx.chooseMedia 结果里取第一张图并压缩，返回 data URL。
 * 兼容 chooseImage 的 tempFilePaths。
 */
function pickOneAndCompress(res, opts) {
  let src = null;
  if (res && res.tempFiles && res.tempFiles[0]) src = res.tempFiles[0].tempFilePath;
  else if (res && res.tempFilePaths && res.tempFilePaths[0]) src = res.tempFilePaths[0];
  if (!src) return Promise.reject({ message: '没有取到照片' });
  return compressToBase64(src, opts);
}

module.exports = { compress, compressToBase64, pickOneAndCompress, getKB };
