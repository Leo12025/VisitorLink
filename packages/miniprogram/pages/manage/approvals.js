const app = getApp();
Page({
  data: { list: [] },
  async onShow() {
    try { this.setData({ list: await app.request('/approvals/pending') }); }
    catch (e) { wx.showToast({ icon: 'none', title: e.message }); }
  },
  async approve(e) {
    await app.request(`/approvals/${e.currentTarget.dataset.id}/approve`, 'POST', {});
    wx.showToast({ title: '已通过' }); this.onShow();
  },
  async reject(e) {
    await app.request(`/approvals/${e.currentTarget.dataset.id}/reject`, 'POST', { comment: '移动审批驳回' });
    wx.showToast({ title: '已驳回' }); this.onShow();
  },
});
