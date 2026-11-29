// Pure HTTP + SSE client for the Dadi-Dada Dawai Saathi backend.
// Contains zero intent or ML logic; dose status comes strictly from the backend.

const DEFAULT_API_URL = 'https://dada-dadi-saathi-backend.onrender.com';
const API_BASE = (
  import.meta.env?.VITE_API_URL ||
  import.meta.env?.REACT_APP_API_URL ||
  DEFAULT_API_URL
).replace(/\/$/, '');

const REQUEST_TIMEOUT_MS = 65000; // Render free tier cold start can take 30-60s
const ALLOWED_LANGUAGES = new Set([
  'hi-IN',
  'en-IN',
  'bn-IN',
  'ta-IN',
  'te-IN',
  'mr-IN',
  'gu-IN',
  'kn-IN',
  'ml-IN',
  'pa-IN',
  'or-IN'
]);

export function getApiBaseUrl() {
  return API_BASE;
}

export function formatTime12h(hhmm) {
  if (!hhmm || !String(hhmm).includes(':')) return hhmm || '';
  const [hStr, mStr] = String(hhmm).split(':');
  const h = Number(hStr);
  if (Number.isNaN(h)) return hhmm;
  const period = h >= 12 ? 'pm' : 'am';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${mStr} ${period}`;
}

export function normalizeDose(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  const status = typeof raw.status === 'string' && raw.status.trim() ? raw.status : 'unknown';
  return {
    ...raw,
    medicine: raw.medicine_name ?? raw.medicine ?? 'Medicine',
    time: raw.time_hhmm ?? raw.time ?? '',
    status
  };
}

export function upsertDose(list, incoming) {
  if (!incoming || incoming.id === undefined || incoming.id === null) return list;
  const normalized = normalizeDose(incoming);
  const exists = list.some((d) => Number(d.id) === Number(normalized.id));
  if (exists) {
    return list.map((d) => (Number(d.id) === Number(normalized.id) ? normalized : d));
  }
  return [...list, normalized].sort((a, b) => {
    const tA = String(a.scheduled_at || a.time || '');
    const tB = String(b.scheduled_at || b.time || '');
    return tA.localeCompare(tB) || Number(a.id) - Number(b.id);
  });
}

export function upsertAlert(list, incoming) {
  if (!incoming || incoming.id === undefined || incoming.id === null) return list;
  const exists = list.some((a) => Number(a.id) === Number(incoming.id));
  if (exists) {
    return list.map((a) => (Number(a.id) === Number(incoming.id) ? incoming : a));
  }
  return [incoming, ...list];
}

async function fetchWithRetryOnce(url, options) {
  const attempt = async () => {
    const controller = new AbortController();
    const timerId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timerId);
    }
  };

  try {
    return await attempt();
  } catch (err) {
    // Retry once on network / timeout failure (e.g. Render cold start)
    const isNetworkOrTimeout =
      err?.name === 'TypeError' || err?.name === 'AbortError';
    if (!isNetworkOrTimeout) throw err;
    return await attempt();
  }
}

async function requestJson(path, options = {}) {
  const response = await fetchWithRetryOnce(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg =
      data?.error?.message ||
      (typeof data?.error === 'string' ? data.error : '') ||
      `Request failed (${response.status})`;
    const err = new Error(msg);
    err.status = response.status;
    err.code = data?.error?.code;
    throw err;
  }
  return data;
}

export async function fetchHealth() {
  return requestJson('/api/health');
}

export async function fetchDosesToday() {
  const data = await requestJson('/api/doses/today');
  const rawDoses = Array.isArray(data?.doses) ? data.doses : [];
  return {
    ok: Boolean(data?.ok),
    date: data?.date || '',
    doses: rawDoses.map(normalizeDose)
  };
}

export async function fetchDoseById(doseId) {
  const data = await requestJson(`/api/doses/${encodeURIComponent(doseId)}`);
  return {
    ok: Boolean(data?.ok),
    dose: normalizeDose(data?.dose)
  };
}

export async function fetchAlerts() {
  const data = await requestJson('/api/alerts');
  return {
    ok: Boolean(data?.ok),
    alerts: Array.isArray(data?.alerts) ? data.alerts : []
  };
}

export async function fetchSummary() {
  const data = await requestJson('/api/summary');
  return {
    ok: Boolean(data?.ok),
    text: data?.text || '',
    summary_text: data?.text || '',
    counts: data?.counts || { total: 0, taken: 0, pending: 0, no_response: 0, missed: 0 },
    pendingDoses: Array.isArray(data?.pendingDoses) ? data.pendingDoses.map(normalizeDose) : []
  };
}

export async function submitDoseResponse(doseId, { transcript, language }) {
  const trimmed = String(transcript || '').trim();
  if (trimmed.length === 0) {
    const err = new Error('Please speak or tap a button before submitting.');
    err.status = 400;
    throw err;
  }
  const safeTranscript = trimmed.slice(0, 500);
  const safeLanguage = ALLOWED_LANGUAGES.has(language) ? language : 'hi-IN';

  const data = await requestJson(`/api/doses/${encodeURIComponent(doseId)}/response`, {
    method: 'POST',
    body: JSON.stringify({
      transcript: safeTranscript,
      language: safeLanguage
    })
  });

  return {
    ok: Boolean(data?.ok),
    dose: normalizeDose(data?.dose),
    retry: Boolean(data?.retry),
    message: data?.message || '',
    intent: data?.intent ?? null,
    confidence: data?.confidence ?? null
  };
}

export async function simulateReminder() {
  const data = await requestJson('/api/reminders/simulate', {
    method: 'POST',
    body: JSON.stringify({})
  });
  return {
    ok: Boolean(data?.ok),
    dose: normalizeDose(data?.dose)
  };
}

export async function resetDemo() {
  return requestJson('/api/reset', { method: 'POST' });
}

export function subscribeToEvents({ onReminderDue, onDoseUpdated, onAlertCreated, onReconnect }) {
  const eventSource = new EventSource(`${API_BASE}/api/events`);
  let openedBefore = false;

  eventSource.addEventListener('open', () => {
    if (openedBefore) {
      if (onReconnect) onReconnect();
    } else {
      openedBefore = true;
    }
  });

  eventSource.addEventListener('reminder_due', (e) => {
    try {
      const payload = e.data ? normalizeDose(JSON.parse(e.data)) : null;
      if (payload && onReminderDue) onReminderDue(payload);
    } catch {
      // ignore malformed SSE payload
    }
  });

  eventSource.addEventListener('dose_updated', (e) => {
    try {
      const payload = e.data ? normalizeDose(JSON.parse(e.data)) : null;
      if (payload && onDoseUpdated) onDoseUpdated(payload);
    } catch {
      // ignore malformed SSE payload
    }
  });

  eventSource.addEventListener('alert_created', (e) => {
    try {
      const payload = e.data ? JSON.parse(e.data) : null;
      if (payload && onAlertCreated) onAlertCreated(payload);
    } catch {
      // ignore malformed SSE payload
    }
  });

  return () => {
    eventSource.close();
  };
}
