const app = getApp();
Page({
  data: { code: '', result: null, method: 2, deviceId: '', devices: [] },
  async onLoad() {
    try {
      const devices = await app.request('/admin/verify-devices');
      const deviceId = wx.getStorageSync('vl_deviceId') || (devices[0] && devices[0].id) || '';
      this.setData({ devices, deviceId });
      if (deviceId) wx.setStorageSync('vl_deviceId', deviceId);
    } catch (e) {
      wx.showToast({ icon: 'none', title: '请先登录门岗/管理员账号' });
    }
  },
  onDevice(e) {
    const deviceId = this.data.devices[e.detail.value].id;
    this.setData({ deviceId });
    wx.setStorageSync('vl_deviceId', deviceId);
  },
  onCode(e) { this.setData({ code: e.detail.value }); },
  async verify() {
    if (!this.data.code) return wx.showToast({ icon: 'none', title: '请输入数字码' });
    if (!this.data.deviceId) return wx.showToast({ icon: 'none', title: '缺少核验设备' });
    try {
      const r = await app.request('/device/verify', 'POST', {
        digitalCode: this.data.code, deviceId: this.data.deviceId, method: 2
      });
      this.setData({ result: r });
      wx.vibrateShort({ type: 'heavy' });
    } catch (e) { wx.showToast({ icon: 'none', title: e.message }); }
  },
  scan() {
    wx.scanCode({ success: (res) => {
      let token = res.result;
      try { const parsed = JSON.parse(token); token = parsed.token || token; } catch {}
      app.request('/device/verify', 'POST', { token, deviceId: this.data.deviceId, method: 1 })
        .then((r) => this.setData({ result: r }))
        .catch((e) => wx.showToast({ icon: 'none', title: e.message }));
    }});
  },
});
