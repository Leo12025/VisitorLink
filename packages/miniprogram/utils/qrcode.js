/** 轻量二维码渲染占位：实际项目可引入 weapp.qrcode 等库。此处返回待生成 token 的展示文本。 */
function draw(canvasId, text) {
  return { canvasId, text };
}
module.exports = { draw };
