import axios from 'axios';
export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || 'http://localhost:4000/api' });
api.interceptors.request.use(config => { const token = localStorage.getItem('rx_token') || sessionStorage.getItem('rx_token'); if (token) config.headers.Authorization = `Bearer ${token}`; return config; });
api.interceptors.response.use(r => r, error => { if (error.response?.status === 401) { localStorage.removeItem('rx_token'); localStorage.removeItem('rx_user'); sessionStorage.removeItem('rx_token'); sessionStorage.removeItem('rx_user'); window.dispatchEvent(new Event('rx:unauthorized')); } return Promise.reject(error); });
