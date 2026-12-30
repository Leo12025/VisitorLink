const app = getApp();
const { resolveEntry } = require('../../utils/scene.js');
Page({
  data: { invitations: [], loading: true, sceneId: 'gate' },
  async onLoad(options) {
    if (options.scene) {
      try {
        const r = await resolveEntry(app, options.scene);
        this.setData({ sceneId: r.sceneId });
      } catch (e) { wx.showToast({ icon: 'none', title: e.message }); }
    } else {
      this.setData({ sceneId: wx.getStorageSync('vl_sceneId') || 'gate' });
    }
    await this.load();
  },
  async load() {
    try {
      const list = await app.request('/invitations/invited');
      this.setData({ invitations: list, loading: false });
    } catch (e) { wx.showToast({ icon: 'none', title: e.message }); this.setData({ loading: false }); }
  },
  go(url) { wx.navigateTo({ url }); },
  async openDedicated(e) {
    const id = e.currentTarget.dataset.id;
    try {
      const r = await app.request(`/invitations/${id}/dedicated-code`);
      wx.navigateTo({ url: `/pages/visitor/invitation?scene=${encodeURIComponent(r.scene)}` });
    } catch (err) { wx.showToast({ icon: 'none', title: err.message }); }
  },
});
