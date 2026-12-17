import api from './axiosInstance';

// Asset audits (permissions asset_audits:read / asset_audits:perform).
// Every mutation answers the full audit: { ...audit, items, timeline }.
export const assetAuditsApi = {
  // filters: { status?: 'in_progress'|'completed'|'cancelled', employeeId? }
  getAll: (filters = {}) => api.get('/asset-audits', { params: filters }).then((res) => res.data.data),

  labels: signal => api.get('/asset-audits/labels', { signal }).then(res => res.data.data),
  confirmLabels: items => api.post('/asset-audits/labels', {
    labels: items.map(({ id, assetId, serialNumber }) => ({ id, assetId, serialNumber })),
  }),

  candidates: (employeeId, signal) => api.get('/asset-audits/candidates', {
    params: { employeeId }, signal,
  }).then((res) => res.data.data),

  getById: (id, signal) => api.get(`/asset-audits/${id}`, { signal }).then((res) => res.data.data),

  // data: { employeeId, note? }
  start: (data) => api.post('/asset-audits', data).then((res) => res.data.data),

  // data: { result: 'verified'|'damaged'|'missing', remarks?, foundQuantity? }
  checkItem: (id, itemId, data) => api.patch(`/asset-audits/${id}/items/${itemId}`, data).then((res) => res.data.data),

  addRemark: (id, note) => api.post(`/asset-audits/${id}/remarks`, { note }).then((res) => res.data.data),

  complete: (id, remarks) => api.post(`/asset-audits/${id}/complete`, { remarks }).then((res) => res.data.data),

  cancel: (id, reason) => api.post(`/asset-audits/${id}/cancel`, { reason }).then((res) => res.data.data),
};

// The employee already has an audit in progress: its id, else null.
export const getExistingAuditId = (err) => (
  err?.response?.status === 409 ? err.response.data?.details?.auditId || null : null
);
