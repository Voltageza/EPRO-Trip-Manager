// The office screens use /api with the office sign-in.
// The electricians' field app switches to /api/field with its own sign-in (see enableFieldApi).
let BASE = '/api';
let TOKEN_KEY = 'epro-auth-token';
export const FIELD_TOKEN_KEY = 'epro-field-token';

export function enableFieldApi() {
  BASE = '/api/field';
  TOKEN_KEY = FIELD_TOKEN_KEY;
}

async function authFetch(url, options = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const headers = { ...options.headers };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    window.dispatchEvent(new Event('auth-expired'));
    throw new Error('Session expired — please log in again');
  }
  return res;
}

// ===== Auth =====

export async function checkAuthStatus() {
  const res = await fetch(`${BASE}/auth/status`);
  if (!res.ok) throw new Error('Failed to check auth status');
  return res.json();
}

export async function loginApi(username, password) {
  const res = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Login failed');
  }
  return res.json();
}

// ===== Customers =====

export async function fetchCustomers(search) {
  const params = search ? `?search=${encodeURIComponent(search)}` : '';
  const res = await authFetch(`${BASE}/customers${params}`);
  if (!res.ok) throw new Error('Failed to fetch customers');
  return res.json();
}

export async function fetchCustomer(id) {
  const res = await authFetch(`${BASE}/customers/${id}`);
  if (!res.ok) throw new Error('Failed to fetch customer');
  return res.json();
}

export async function createCustomer(data) {
  const res = await authFetch(`${BASE}/customers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || 'Failed to create customer');
  }
  return res.json();
}

export async function updateCustomer(id, data) {
  const res = await authFetch(`${BASE}/customers/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Failed to update customer');
  return res.json();
}

export async function deleteCustomer(id) {
  const res = await authFetch(`${BASE}/customers/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || 'Failed to delete customer');
  }
  return res.json();
}

// ===== Jobs =====

export async function fetchJobs(filters = {}) {
  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  if (filters.assigned_to) params.set('assigned_to', filters.assigned_to);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.search) params.set('search', filters.search);
  if (filters.view) params.set('view', filters.view);
  const qs = params.toString();
  const res = await authFetch(`${BASE}/jobs${qs ? '?' + qs : ''}`);
  if (!res.ok) throw new Error('Failed to fetch jobs');
  return res.json();
}

export async function fetchJob(id) {
  const res = await authFetch(`${BASE}/jobs/${id}`);
  if (!res.ok) throw new Error('Failed to fetch job');
  return res.json();
}

export async function createJob(data) {
  const res = await authFetch(`${BASE}/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || 'Failed to create job');
  }
  return res.json();
}

export async function updateJob(id, data) {
  const res = await authFetch(`${BASE}/jobs/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('Failed to update job');
  return res.json();
}

export async function deleteJob(id) {
  const res = await authFetch(`${BASE}/jobs/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete job');
  return res.json();
}

export async function resendWebhook(id) {
  const res = await authFetch(`${BASE}/jobs/${id}/resend-webhook`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to resend webhook');
  return res.json();
}

export async function uploadPhotos(jobId, files) {
  const formData = new FormData();
  for (const file of files) formData.append('photos', file);
  const res = await authFetch(`${BASE}/jobs/${jobId}/photos`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || 'Failed to upload photos');
  }
  return res.json();
}

export async function deletePhoto(jobId, photoId) {
  const res = await authFetch(`${BASE}/jobs/${jobId}/photos/${photoId}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete photo');
  return res.json();
}

// ===== Archive / restore / history =====

async function jobAction(id, action) {
  const res = await authFetch(`${BASE}/jobs/${id}/${action}`, { method: 'POST' });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || `Failed to ${action} job`);
  }
  return res.json();
}

export const archiveJob = (id) => jobAction(id, 'archive');
export const restoreJob = (id) => jobAction(id, 'restore');

export async function fetchJobHistory(id) {
  const res = await authFetch(`${BASE}/jobs/${id}/history`);
  if (!res.ok) throw new Error('Failed to fetch history');
  return res.json();
}

// ===== Linked Trips =====

export async function fetchLinkedTrips(jobId) {
  const res = await authFetch(`${BASE}/jobs/${jobId}/linked-trips`);
  if (!res.ok) throw new Error('Failed to fetch linked trips');
  return res.json();
}

// ===== Electricians =====

export async function fetchElectricians() {
  const res = await authFetch(`${BASE}/microsoft/electricians`);
  if (!res.ok) throw new Error('Failed to fetch electricians');
  return res.json();
}

export async function createElectrician(name, phone) {
  const res = await authFetch(`${BASE}/microsoft/electricians`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, phone }),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || 'Failed to add electrician');
  }
  return res.json();
}

export async function updateElectrician(id, fields) {
  const res = await authFetch(`${BASE}/microsoft/electricians/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || 'Failed to update electrician');
  }
  return res.json();
}

export async function deleteElectrician(id) {
  const res = await authFetch(`${BASE}/microsoft/electricians/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete electrician');
  return res.json();
}

// ===== Teams (Electrical) =====

async function teamCall(url, options) {
  const res = await authFetch(url, options);
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || 'Team change failed');
  }
  return res.json();
}

const jsonPost = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const fetchTeams = () => teamCall(`${BASE}/teams`);
export const createTeam = (lead) => teamCall(`${BASE}/teams`, jsonPost({ lead }));
export const addHelper = (teamId, name) => teamCall(`${BASE}/teams/${teamId}/helpers`, jsonPost({ name }));
export const removeHelper = (teamId, name) =>
  teamCall(`${BASE}/teams/${teamId}/helpers/${encodeURIComponent(name)}`, { method: 'DELETE' });
export const archiveTeam = (teamId) => teamCall(`${BASE}/teams/${teamId}/archive`, { method: 'POST' });

// ===== Job card sign-off =====

async function signoffCall(url, options) {
  const res = await authFetch(url, options);
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error(d.error || 'Something went wrong, try again');
  }
  return res.json();
}

const postJson = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });

// Team: not finished yet (reason: need_stock | tomorrow | no_customer | other)
export const markNotFinished = (id, reason, note) => signoffCall(`${BASE}/jobs/${id}/not-finished`, postJson({ reason, note }));
// Team: job finished, send to the office
export const finishJob = (id, data) => signoffCall(`${BASE}/jobs/${id}/finish`, postJson(data));
// Office: typed into Pastel, close the card
export const markInvoiced = (id) => signoffCall(`${BASE}/jobs/${id}/invoiced`, postJson());
// Office: send back to the team with a reason
export const sendBack = (id, reason) => signoffCall(`${BASE}/jobs/${id}/send-back`, postJson({ reason }));
// Admin: undo "invoiced"
export const reopenJob = (id) => signoffCall(`${BASE}/jobs/${id}/reopen`, postJson());
// Stock, trips and travel/labour totals for one job
export const fetchSignoff = (id) => signoffCall(`${BASE}/jobs/${id}/signoff`);
// One bakkie's trips on one day (date = YYYY-MM-DD)
export const fetchDayTrips = (id, reg, date) =>
  signoffCall(`${BASE}/jobs/${id}/day-trips?reg=${encodeURIComponent(reg)}&date=${encodeURIComponent(date)}`);
// Search the Pastel stock list
export const searchStock = (q) => signoffCall(`${BASE}/stock?search=${encodeURIComponent(q)}`);
// All bakkies (from Car Track)
export const fetchVehicles = () => signoffCall(`${BASE}/vehicles`);

// ===== Electricians' field app =====

// Name tiles on the sign-in screen
export const fetchFieldPeople = () => signoffCall(`/api/field/people`);
// Sign in with name + 4-digit PIN -> { token, name, team }
export async function fieldLogin(name, pin) {
  const res = await fetch('/api/field/login', postJson({ name, pin })); // plain fetch: a wrong PIN is not "session expired"
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not sign in');
  return data;
}
// My team and its open jobs
export const fetchMyJobs = () => signoffCall(`${BASE}/my-jobs`);
// Office (admin): set or remove (pin = null) an electrician's PIN
export const setElectricianPin = (id, pin) => signoffCall(`${BASE}/microsoft/electricians/${id}/pin`, postJson({ pin }));

// Lunch breaks
// Field app: today's lunch for my team, and the big start / end button
export const fetchLunch = () => signoffCall(`${BASE}/lunch`);
export const startLunch = () => signoffCall(`${BASE}/lunch/start`, postJson());
export const endLunch = () => signoffCall(`${BASE}/lunch/end`, postJson());
// Office: add a lunch the team forgot ({ date, start: 'HH:MM', end: 'HH:MM' }), or remove a wrong one
export const addLunch = (jobId, data) => signoffCall(`${BASE}/jobs/${jobId}/lunch`, postJson(data));
export const removeLunch = (jobId, lunchId) => signoffCall(`${BASE}/jobs/${jobId}/lunch/${lunchId}`, { method: 'DELETE' });

// Office: signed-off job cards of one team between two dates, for printing
export const fetchDoneReport = (team, from, to) =>
  signoffCall(`${BASE}/jobs/report/done?team=${encodeURIComponent(team)}&from=${from}&to=${to}`);

// Solar fault -> new RMA / supplier ticket card for the same customer
export const makeRma = (jobId) => signoffCall(`${BASE}/jobs/${jobId}/make-rma`, postJson());
// Solar installations: read a pasted BOQ (nothing saved), and the BOQ next to the stock used
export const readBoq = (jobId, text) => signoffCall(`${BASE}/jobs/${jobId}/boq/read`, postJson({ text }));
export const fetchBoq = (jobId) => signoffCall(`${BASE}/jobs/${jobId}/boq`);
// Office: correct the team's sign-off (work done, note, stock) before invoicing
export const editSignoff = (id, data) => signoffCall(`${BASE}/jobs/${id}/signoff-edit`, postJson(data));
