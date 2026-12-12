import axios, { AxiosRequestConfig } from 'axios';

const http = axios.create({ baseURL: '/api/v1', timeout: 10000 });
http.interceptors.request.use((cfg) => {
  // 平台接口使用平台 token，其余使用租户 token，避免相互污染
  const url = cfg.url || '';
  const isPlatform = url.startsWith('/platform/') && !url.startsWith('/platform/auth/');
  const mode = localStorage.getItem('vl_login_mode') || 'tenant';
  const key = isPlatform ? 'vl_platform_token' : (mode === 'employee' ? 'vl_employee_token' : 'vl_token');
  const token = localStorage.getItem(key);
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});
http.interceptors.response.use((res) => {
  if (res.data.code !== 0) return Promise.reject(new Error(res.data.message || '请求失败'));
  return res.data.data;
}, (err) => Promise.reject(new Error(err.response?.data?.message || err.message)));

const api = {
  get: <T = any>(url: string, cfg?: AxiosRequestConfig) => http.get(url, cfg) as unknown as Promise<T>,
  post: <T = any>(url: string, data?: any, cfg?: AxiosRequestConfig) => http.post(url, data, cfg) as unknown as Promise<T>,
  put: <T = any>(url: string, data?: any, cfg?: AxiosRequestConfig) => http.put(url, data, cfg) as unknown as Promise<T>,
  delete: <T = any>(url: string, cfg?: AxiosRequestConfig) => http.delete(url, cfg) as unknown as Promise<T>,
};
export default api;
