import api from './axiosInstance';
export const getNotifications = (signal) => api.get('/notifications', { signal });
