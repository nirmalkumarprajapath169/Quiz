import axios from 'axios';

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api', timeout: 15000 });
api.interceptors.request.use(config => {
  const token = localStorage.getItem('quizclub-token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});
api.interceptors.response.use(response => response, error => {
  if (error.response?.status === 401) { localStorage.removeItem('quizclub-token'); localStorage.removeItem('quizclub-user'); }
  return Promise.reject(error);
});
export function messageFor(error) { return error?.response?.data?.error || error?.message || 'Something went wrong. Try again.'; }
