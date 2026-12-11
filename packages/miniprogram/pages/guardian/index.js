const app = getApp();
Page({
  data: { id: 0, phone: '', code: '', err: '', done: false },
  onLoad(o) { this.setData({ id: o.id }); },
  onPhone(e) { this.setData({ phone: e.detail.value }); },
  onCode(e) { this.setData({ code: e.detail.value }); },
  async confirm() {
    if (!this.data.phone || !this.data.code) return this.setData({ err: '请填写手机号和验证码' });
    try {
      await app.request(`/public/guardian-confirm/${this.data.id}`, 'POST', { phone: this.data.phone, code: this.data.code });
      this.setData({ done: true, err: '' });
      wx.showToast({ title: '确认成功' });
    } catch (e) { this.setData({ err: e.message }); }
  }
});
