const app = getApp();
Page({
  data: { code: '', result: null, method: 2 },
  onCode(e) { this.setData({ code: e.detail.value }); },
  async verify() {
    if (!this.data.code) return wx.showToast({ icon: 'none', title: '请输入数字码' });
    try {
      const r = await app.request('/device/verify', 'POST', {
        digitalCode: this.data.code, deviceId: 'MINI-GATE-01', method: 2
      });
      this.setData({ result: r });
      wx.vibrateShort({ type: 'heavy' });
    } catch (e) { wx.showToast({ icon: 'none', title: e.message }); }
  },
  scan() {
    wx.scanCode({ success: (res) => {
      try {
        const token = JSON.parse(res.result).token || res.result;
        app.request('/device/verify', 'POST', { token, deviceId: 'MINI-GATE-01', method: 1 })
          .then((r) => this.setData({ result: r }))
          .catch((e) => wx.showToast({ icon: 'none', title: e.message }));
      } catch { wx.showToast({ icon: 'none', title: '二维码格式无效' }); }
    }});
  },
});
