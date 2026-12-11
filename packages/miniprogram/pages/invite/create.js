const app = getApp();
Page({
  data: { form: { visitorName: '', visitorPhone: '', reason: '', areaId: 1, needApproval: true } },
  bind(e) { this.setData({ [`form.${e.currentTarget.dataset.k}`]: e.detail.value }); },
  toggle(e) { this.setData({ 'form.needApproval': e.detail.value }); },
  async submit() {
    const f = this.data.form;
    if (!f.visitorName || !f.visitorPhone) return wx.showToast({ icon: 'none', title: '请填写访客姓名和手机号' });
    try {
      const r = await app.request('/invitations', 'POST', {
        ...f,
        startTime: new Date().toISOString(),
        endTime: new Date(Date.now() + 2 * 3600e3).toISOString(),
      });
      const dc = await app.request(`/invitations/${r.id}/dedicated-code`);
      wx.showToast({ title: '邀约已创建' });
      wx.setClipboardData({ data: dc.scene });
      wx.navigateTo({ url: `/pages/visitor/invitation?scene=${encodeURIComponent(dc.scene)}` });
    } catch (e) { wx.showToast({ icon: 'none', title: e.message }); }
  },
});
