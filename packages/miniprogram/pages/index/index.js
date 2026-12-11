const app = getApp();
Page({
  data: { tenantCode: 'shiyan', phone: '13800000001', logged: false, tenantId: 0 },
  onLoad(options) {
    if (options.scene) {
      const raw = decodeURIComponent(options.scene);
      const m = raw.match(/tenantId=(\d+)/) || raw.match(/(\d+)/);
      if (m) this.setData({ tenantCode: m[1] === '1' ? 'shiyan' : 'sanzHong' });
    }
    const token = wx.getStorageSync('vl_token');
    if (token) { app.globalData.token = token; this.setData({ logged: true, tenantId: wx.getStorageSync('vl_tenantId') }); }
  },
  onTenantInput(e) { this.setData({ tenantCode: e.detail.value }); },
  onPhoneInput(e) { this.setData({ phone: e.detail.value }); },
  async login() {
    try {
      const r = await app.request('/auth/wx-login', 'POST', { tenantCode: this.data.tenantCode, phone: this.data.phone });
      app.globalData.token = r.token; app.globalData.tenantId = r.tenantId;
      wx.setStorageSync('vl_token', r.token); wx.setStorageSync('vl_tenantId', r.tenantId);
      this.setData({ logged: true, tenantId: r.tenantId });
      wx.showToast({ title: '登录成功' });
    } catch (e) { wx.showToast({ icon: 'none', title: e.message }); }
  },
  go(url) {
    const tabPages = ['/pages/visitor/index', '/pages/invite/create', '/pages/manage/approvals'];
    if (tabPages.includes(url)) wx.switchTab({ url });
    else wx.navigateTo({ url });
  },
});
