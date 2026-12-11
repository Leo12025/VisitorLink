const app = getApp();
const qrcode = require('../../utils/qrcode.js');
Page({
  data: { pass: null, invitationId: 0, countdown: 60, timer: null, digits: [], checkedOut: false, feedbackDone: false, score: 5, comment: '' },
  onLoad(options) { this.setData({ invitationId: options.invitationId }); this.load(); },
  onUnload() { if (this.data.timer) clearInterval(this.data.timer); },
  async load() {
    if (this.data.checkedOut) return;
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
  async checkout() {
    try {
      await app.request(`/visits/${this.data.invitationId}/checkout`, 'POST');
      if (this.data.timer) clearInterval(this.data.timer);
      this.setData({ checkedOut: true, timer: null });
      wx.showToast({ title: '已签离', icon: 'success' });
    } catch (e) { wx.showToast({ icon: 'none', title: e.message }); }
  },
  setScore(e) { this.setData({ score: Number(e.currentTarget.dataset.score) }); },
  onComment(e) { this.setData({ comment: e.detail.value }); },
  async submitFeedback() {
    try {
      await app.request('/feedback', 'POST', {
        invitationId: Number(this.data.invitationId), score: this.data.score, comment: this.data.comment,
      });
      this.setData({ feedbackDone: true });
      wx.showToast({ title: '评价已提交', icon: 'success' });
    } catch (e) { wx.showToast({ icon: 'none', title: e.message }); }
  },
});
