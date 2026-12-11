import axios, { AxiosRequestConfig } from 'axios';

const http = axios.create({ baseURL: '/api/v1', timeout: 10000 });
http.interceptors.request.use((cfg) => {
  const token = localStorage.getItem('vl_token');
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});
http.interceptors.response.use((res) => {
  if (res.data.code !== 0) return Promise.reject(new Error(res.data.message || '请求失败'));
  return res.data.data;
}, (err) => Promise.reject(new Error(err.response?.data?.message || err.message)));

export const api = {
  get: <T = any>(url: string, cfg?: AxiosRequestConfig) => http.get(url, cfg) as unknown as Promise<T>,
  post: <T = any>(url: string, data?: any, cfg?: AxiosRequestConfig) => http.post(url, data, cfg) as unknown as Promise<T>,
  put: <T = any>(url: string, data?: any, cfg?: AxiosRequestConfig) => http.put(url, data, cfg) as unknown as Promise<T>,
};
export default api;
