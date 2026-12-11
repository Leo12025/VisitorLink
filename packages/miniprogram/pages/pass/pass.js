const app = getApp();
const qrcode = require('../../utils/qrcode.js');
Page({
  data: { pass: null, invitationId: 0, countdown: 60, timer: null, digits: [] },
  onLoad(options) { this.setData({ invitationId: options.invitationId }); this.load(); },
  onUnload() { if (this.data.timer) clearInterval(this.data.timer); },
  async load() {
    try {
      const p = await app.request(`/passes/current?invitationId=${this.data.invitationId}`);
      this.setData({ pass: p, countdown: 60, digits: String(p.digitalCode).split('') });
      const ctx = wx.createCanvasContext('qr', this);
      qrcode.draw('qr', p.token, ctx);
      if (!this.data.timer) {
        const timer = setInterval(() => {
          if (this.data.countdown <= 1) { this.load(); }
          else this.setData({ countdown: this.data.countdown - 1 });
        }, 1000);
        this.setData({ timer });
      }
    } catch (e) { wx.showToast({ icon: 'none', title: e.message }); }
  },
});
