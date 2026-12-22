import api from './axiosInstance';

const REPORT_TIMEOUT_MS = 60000;
const withoutBlanks = filters => Object.fromEntries(Object.entries(filters).filter(([, value]) => value));

// Asset audits (permissions asset_audits:read / asset_audits:perform).
// Every mutation answers the full audit: { ...audit, items, timeline }.
export const assetAuditsApi = {
  // filters: { status?: 'in_progress'|'completed'|'cancelled', employeeId? }
  getAll: (filters = {}, signal) => api.get('/asset-audits', { params: filters, signal }).then((res) => res.data.data),

  labels: signal => api.get('/asset-audits/labels', { signal }).then(res => res.data.data),
  confirmLabels: items => api.post('/asset-audits/labels', {
    labels: items.map(({ id, assetId, serialNumber, result }) => ({ id, assetId, serialNumber, result })),
  }),

  // Totals plus one row per employee; `since` (YYYY-MM-DD) ignores older audits.
  overview: (since, signal) => api.get('/asset-audits/overview', { params: { since }, signal }).then(res => res.data.data),

  // Every recorded check of one asset, newest first.
  assetFindings: (assetId, signal) => api.get(`/asset-audits/assets/${assetId}/findings`, { signal }).then(res => res.data.data),

  // type: 'employees'|'assets'|'missing'|'damaged'; filters: { from?, to?, q? }
  report: (type, filters, signal) => api.get(`/asset-audits/reports/${type}`, {
    params: withoutBlanks(filters), signal, timeout: REPORT_TIMEOUT_MS,
  }).then(res => res.data.data),
  reportFile: (type, filters, format) => api.get(`/asset-audits/reports/${type}`, {
    params: { ...withoutBlanks(filters), format }, responseType: 'blob', timeout: REPORT_TIMEOUT_MS,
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

  complete: (id, remarks, revision) => api.post(`/asset-audits/${id}/complete`, { remarks, revision }).then((res) => res.data.data),

  cancel: (id, reason, revision) => api.post(`/asset-audits/${id}/cancel`, { reason, revision }).then((res) => res.data.data),
};

// The employee already has an audit in progress: its id, else null.
export const getExistingAuditId = (err) => (
  err?.response?.status === 409 ? err.response.data?.details?.auditId || null : null
);
