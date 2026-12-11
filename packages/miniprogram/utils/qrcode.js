/** 标准二维码绘制：基于 qrcode-generator（纯 JS，无 DOM 依赖，可在小程序运行） */
const qrcode = require('./vendor/qrcode.js');

function draw(canvasId, text, ctx) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const size = 260;
  const cell = size / count;
  ctx.clearRect(0, 0, size, size);
  ctx.setFillStyle('#ffffff');
  ctx.fillRect(0, 0, size, size);
  ctx.setFillStyle('#16324f');
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) ctx.fillRect(col * cell, row * cell, cell, cell);
    }
  }
  ctx.draw();
}

module.exports = { draw };
