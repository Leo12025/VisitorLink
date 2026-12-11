const app = getApp();
const wxqrcode = require('../../utils/qrcode.js');
Page({
  data: { invitation: null, scene: '', error: '' },
  async onLoad(options) {
    this.setData({ scene: options.scene || '' });
    if (options.scene) {
      try {
        const r = await app.request(`/invitations/resolve?scene=${encodeURIComponent(options.scene)}`);
        this.setData({ invitation: r.invitation });
      } catch (e) { this.setData({ error: e.message }); }
    }
  },
  goPass() { wx.navigateTo({ url: `/pages/pass/pass?invitationId=${this.data.invitation.id}` }); },
});
