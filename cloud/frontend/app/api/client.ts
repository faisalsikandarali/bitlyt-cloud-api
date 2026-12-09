const API_BASE = typeof window !== 'undefined' ? '' : 'http://localhost:3000';

export async function apiRequest(endpoint: string, options: RequestInit = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...options.headers,
    },
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'API request failed');
  }
  return data;
}

// Auth APIs
export const authAPI = {
  register: (data: any) => apiRequest('/api/cloud/auth/register', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  login: (data: any) => apiRequest('/api/cloud/auth/login', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  me: () => apiRequest('/api/cloud/auth/me'),
};

// Admin APIs
export const adminAPI = {
  overview: () => apiRequest('/api/cloud/admin/overview'),
  plans: () => apiRequest('/api/cloud/plans'),
  updatePlan: (id: number, data: any) => apiRequest(`/api/cloud/admin/plans/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  verifyPayment: (id: number, data: any) => apiRequest(`/api/cloud/admin/payments/${id}/verify`, {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  issueLicense: (data: any) => apiRequest('/api/cloud/admin/licenses', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  updateLicenseStatus: (id: number, status: string) => apiRequest(`/api/cloud/admin/licenses/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  }),
  expiringLicenses: () => apiRequest('/api/cloud/admin/expiring'),
  notifyLicense: (id: number, data: any) => apiRequest(`/api/cloud/admin/licenses/${id}/notify`, {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  renewLicense: (id: number, days: number) => apiRequest(`/api/cloud/admin/licenses/${id}/renew`, {
    method: 'POST',
    body: JSON.stringify({ days }),
  }),
  supportTickets: () => apiRequest('/api/cloud/admin/support'),
  replySupport: (id: number, reply: string, close: boolean) => apiRequest(`/api/cloud/admin/support/${id}/reply`, {
    method: 'POST',
    body: JSON.stringify({ reply, close }),
  }),
};

// Owner APIs
export const ownerAPI = {
  employees: () => apiRequest('/api/cloud/owner/employees'),
  createEmployee: (data: any) => apiRequest('/api/cloud/owner/employees', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  updateEmployeeStatus: (id: number, isActive: boolean) => apiRequest(`/api/cloud/owner/employees/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  }),
  submitPayment: (data: any) => apiRequest('/api/cloud/payments', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  supportTickets: () => apiRequest('/api/cloud/support'),
  submitSupport: (data: any) => apiRequest('/api/cloud/support', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
};
