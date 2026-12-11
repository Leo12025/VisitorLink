App({
  globalData: { baseUrl: 'http://localhost:3000/api/v1', token: '', tenantId: 0 },
  onLaunch() {
    const token = wx.getStorageSync('vl_token');
    if (token) this.globalData.token = token;
  },
  request(path, method = 'GET', data = {}) {
    return new Promise((resolve, reject) => {
      wx.request({
        url: this.globalData.baseUrl + path,
        method,
        data,
        header: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.globalData.token}` },
        success: (res) => {
          const body = res.data || {};
          if (body.code === 0) resolve(body.data);
          else reject(new Error(body.message || '请求失败'));
        },
        fail: (err) => reject(new Error(err.errMsg || '网络错误')),
      });
    });
  }
});
