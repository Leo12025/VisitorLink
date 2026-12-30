function resolveEntry(app, scene) {
  const raw = decodeURIComponent(scene || '');
  return app.request(`/public/resolve-entry?scene=${encodeURIComponent(raw)}`).then((r) => {
    wx.setStorageSync('vl_tenantCode', r.tenant?.code || 'shiyan');
    wx.setStorageSync('vl_tenantId', r.tenantId);
    wx.setStorageSync('vl_sceneId', r.sceneId);
    app.globalData.tenantCode = r.tenant?.code || 'shiyan';
    return r;
  });
}

module.exports = { resolveEntry };
