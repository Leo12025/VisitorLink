const app = getApp();
const { resolveEntry } = require('../../utils/scene.js');
Page({
  data: {
    form: { visitorName: '', visitorPhone: '', isMinor: false, guardianName: '', guardianPhone: '', guardianRelation: '', reason: '', sceneId: 'gate' },
    relations: ['父亲', '母亲', '祖父母', '其他监护人'],
  },
  async onLoad(options) {
    if (options.scene) {
      try {
        const r = await resolveEntry(app, options.scene);
        this.setData({ 'form.sceneId': r.sceneId });
      } catch (e) { wx.showToast({ icon: 'none', title: e.message }); }
    } else {
      this.setData({ 'form.sceneId': wx.getStorageSync('vl_sceneId') || 'gate' });
    }
  },
  bind(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  toggleMinor(e) { this.setData({ 'form.isMinor': e.detail.value }); },
  onRelation(e) { this.setData({ 'form.guardianRelation': this.data.relations[e.detail.value] }); },
  async submit() {
    const f = this.data.form;
    if (!f.visitorName || !f.visitorPhone) return wx.showToast({ icon: 'none', title: '请填写姓名和手机号' });
    try {
      const r = await app.request('/visits/self-register', 'POST', {
        ...f,
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 2 * 3600e3).toISOString(),
      });
      wx.showToast({ title: '登记成功' });
      if (f.isMinor) wx.navigateTo({ url: `/pages/guardian/index?id=${r.id}` });
      else if (r.status === 2) wx.navigateTo({ url: `/pages/pass/pass?invitationId=${r.id}` });
      else wx.switchTab({ url: '/pages/visitor/index' });
    } catch (e) { wx.showToast({ icon: 'none', title: e.message }); }
  },
});
