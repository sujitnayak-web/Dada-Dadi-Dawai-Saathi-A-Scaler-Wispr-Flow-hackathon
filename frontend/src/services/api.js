import { createInitialMockState } from '../data/mockData';
import { resolveSeniorDisplay } from '../data/honorifics';
import { mockInterpret } from './mockInterpret';

const USE_MOCK = import.meta.env.VITE_USE_MOCK !== 'false';
const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001').replace(/\/$/, '');
const STORAGE_KEY = 'dawai_saathi_mock_state_v2';

// In-memory mock store persisted to localStorage for smooth reloads in mock mode
let mockState = loadMockState();
const mockSubscribers = new Set();

function loadMockState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.senior && Array.isArray(parsed.doses)) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return createInitialMockState();
}

function saveMockState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(mockState));
  } catch {
    // ignore storage errors
  }
}

function emitMockEvent(type, payload) {
  const evt = { type, payload, timestamp: new Date().toISOString() };
  mockSubscribers.forEach((cb) => {
    try {
      cb(evt);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function isMockMode() {
  return USE_MOCK;
}

export function formatTime12h(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return hhmm || '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const period = h >= 12 ? 'pm' : 'am';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${mStr} ${period}`;
}

function buildSummaryFromState(state) {
  const total = state.doses.length;
  const taken = state.doses.filter((d) => d.status === 'taken').length;
  const pendingDoses = state.doses.filter((d) => d.status === 'pending');
  const missed = state.doses.filter((d) => d.status === 'missed').length;
  const noResponse = state.doses.filter((d) => d.status === 'no_response').length;
  const display = resolveSeniorDisplay(state.senior, state.senior?.language_code || 'hi-IN');
  const name = display.romanName || state.senior?.name || 'Dadi';

  let pendingNote = '';
  if (total === 0) {
    pendingNote = 'No medicines are scheduled yet.';
  } else if (taken === total) {
    pendingNote = 'All medicines for today are taken.';
  } else if (pendingDoses.length > 0) {
    const next = pendingDoses[0];
    pendingNote = `The ${formatTime12h(next.time)} ${next.medicine} is pending.`;
  } else if (missed + noResponse > 0) {
    pendingNote = `${missed + noResponse} dose needs follow-up.`;
  }

  return {
    senior_name: name,
    taken,
    total,
    pending: pendingDoses.length,
    missed,
    no_response: noResponse,
    pending_note: pendingNote,
    summary_text: `${name} took ${taken} of ${total} medicines today. ${pendingNote}`.trim()
  };
}

async function requestJson(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

export async function fetchDosesToday() {
  if (USE_MOCK) {
    return {
      senior: mockState.senior,
      doses: mockState.doses.map((d) => ({ ...d }))
    };
  }
  const data = await requestJson('/api/doses/today');
  return Array.isArray(data) ? { senior: null, doses: data } : data;
}

export async function fetchAlerts() {
  if (USE_MOCK) {
    return { alerts: [...mockState.alerts] };
  }
  const data = await requestJson('/api/alerts');
  return Array.isArray(data) ? { alerts: data } : data;
}

export async function fetchSummary() {
  if (USE_MOCK) {
    return buildSummaryFromState(mockState);
  }
  return requestJson('/api/summary');
}

export async function submitDoseResponse(
  doseId,
  { transcript, language, expected_medicine, recognition_confidence, directAction }
) {
  if (USE_MOCK) {
    const doseIndex = mockState.doses.findIndex((d) => d.id === doseId);
    if (doseIndex === -1) {
      throw new Error('Dose not found');
    }

    const dose = mockState.doses[doseIndex];
    const nowIso = new Date().toISOString();

    let interpretResult;
    if (directAction === 'yes') {
      interpretResult = {
        intent: 'yes',
        confidence: 1,
        followup_needed: false,
        medicine_mentioned: dose.medicine,
        language_detected: language,
        reason: 'Senior tapped Yes button directly.'
      };
    } else if (directAction === 'not_yet') {
      interpretResult = {
        intent: 'not_yet',
        confidence: 1,
        followup_needed: false,
        medicine_mentioned: dose.medicine,
        language_detected: language,
        reason: 'Senior tapped Not Yet button directly.'
      };
    } else {
      interpretResult = mockInterpret({
        transcript,
        language,
        expected_medicine: expected_medicine || dose.medicine,
        recognition_confidence
      });
    }

    // Golden rule from shared contract:
    // A dose becomes Taken ONLY when intent is yes AND confidence >= 0.75.
    const isClearYes = interpretResult.intent === 'yes' && interpretResult.confidence >= 0.75;

    if (isClearYes) {
      const updated = {
        ...dose,
        status: 'taken',
        updated_at: nowIso,
        attempts: (dose.attempts || 0) + 1
      };
      mockState.doses[doseIndex] = updated;
      saveMockState();
      emitMockEvent('dose_updated', updated);

      return {
        dose: updated,
        interpret: interpretResult,
        retry: false,
        medical_question: false
      };
    }

    if (interpretResult.intent === 'medical_question') {
      return {
        dose: { ...dose },
        interpret: interpretResult,
        retry: false,
        medical_question: true,
        safe_message: 'Reminder tool only. Please ask your doctor or family member.'
      };
    }

    if (interpretResult.intent === 'not_yet') {
      const updated = {
        ...dose,
        status: 'pending',
        updated_at: nowIso,
        attempts: (dose.attempts || 0) + 1
      };
      mockState.doses[doseIndex] = updated;
      saveMockState();
      emitMockEvent('dose_updated', updated);

      return {
        dose: updated,
        interpret: interpretResult,
        retry: false,
        re_remind: true,
        medical_question: false
      };
    }

    // unclear or low-confidence yes -> stays pending + retry: true
    return {
      dose: { ...dose },
      interpret: interpretResult,
      retry: true,
      medical_question: false
    };
  }

  return requestJson(`/api/doses/${encodeURIComponent(doseId)}/response`, {
    method: 'POST',
    body: JSON.stringify({
      transcript,
      language,
      expected_medicine,
      recognition_confidence,
      directAction
    })
  });
}

export async function simulateReminder(doseId = null) {
  if (USE_MOCK) {
    const target =
      (doseId && mockState.doses.find((d) => d.id === doseId)) ||
      mockState.doses.find((d) => d.status === 'pending') ||
      mockState.doses[0];

    if (!target) {
      return { ok: false, message: 'No medicines configured.' };
    }

    const updated = {
      ...target,
      status: 'pending',
      attempts: Math.max(1, target.attempts || 1),
      updated_at: new Date().toISOString()
    };

    mockState.doses = mockState.doses.map((d) => (d.id === updated.id ? updated : d));
    saveMockState();
    emitMockEvent('reminder_due', updated);
    emitMockEvent('dose_updated', updated);
    return { ok: true, dose: updated };
  }

  return requestJson('/api/reminders/simulate', {
    method: 'POST',
    body: JSON.stringify(doseId ? { doseId } : {})
  });
}

export async function resetDemo() {
  if (USE_MOCK) {
    const prevLang = mockState.senior?.language_code;
    const prevRole = mockState.senior?.role;
    mockState = createInitialMockState();
    if (prevLang) mockState.senior.language_code = prevLang;
    if (prevRole) mockState.senior.role = prevRole;
    saveMockState();
    emitMockEvent('dose_updated', { reset: true });
    return { ok: true, state: mockState };
  }
  return requestJson('/api/reset', { method: 'POST' });
}

export async function updateSeniorSetup(profile) {
  if (USE_MOCK) {
    const existingById = new Map(mockState.doses.map((d) => [d.id, d]));
    const nowIso = new Date().toISOString();

    const nextMedicines = (profile.medicines || []).map((m, idx) => ({
      id: m.id || `dose-${Date.now()}-${idx}`,
      medicine: m.medicine.trim(),
      dose_amount: (m.dose_amount || '1 tablet').trim(),
      time: m.time
    }));

    const nextDoses = nextMedicines.map((m) => {
      const prev = existingById.get(m.id);
      return {
        id: m.id,
        medicine: m.medicine,
        dose_amount: m.dose_amount,
        time: m.time,
        status: prev ? prev.status : 'pending',
        updated_at: nowIso,
        attempts: prev ? prev.attempts : 0,
        weekHistory: prev?.weekHistory || ['taken', 'taken', 'taken', 'taken', 'taken', 'taken']
      };
    });

    const validDoseIds = new Set(nextDoses.map((d) => d.id));

    mockState = {
      ...mockState,
      senior: {
        ...mockState.senior,
        name: profile.name?.trim() || 'Dadi',
        role: profile.role || mockState.senior.role || 'grandmother',
        language_code: profile.language_code || mockState.senior.language_code,
        family_contact: profile.family_contact || mockState.senior.family_contact,
        medicines: nextMedicines
      },
      doses: nextDoses,
      alerts: mockState.alerts.filter((a) => validDoseIds.has(a.dose_id))
    };

    saveMockState();
    emitMockEvent('dose_updated', { setup: true });
    return { ok: true, senior: mockState.senior, doses: mockState.doses };
  }

  return requestJson('/api/senior', {
    method: 'PUT',
    body: JSON.stringify(profile)
  });
}

export async function updateSeniorLanguageAndRole(languageCode, role) {
  if (!USE_MOCK) return;
  mockState = {
    ...mockState,
    senior: {
      ...mockState.senior,
      language_code: languageCode || mockState.senior.language_code,
      role: role || mockState.senior.role || 'grandmother'
    }
  };
  saveMockState();
  emitMockEvent('dose_updated', { persona: true });
}

// Mock-mode helper for reminder state machine escalation (2nd silence -> no_response, grace -> missed)
export function markMockDoseEscalation(doseId, targetStatus) {
  if (!USE_MOCK) return null;
  const dose = mockState.doses.find((d) => d.id === doseId);
  if (!dose || dose.status === 'taken') return null;

  const nowIso = new Date().toISOString();
  const updated = {
    ...dose,
    status: targetStatus,
    updated_at: nowIso
  };
  mockState.doses = mockState.doses.map((d) => (d.id === doseId ? updated : d));

  const display = resolveSeniorDisplay(mockState.senior, mockState.senior?.language_code || 'hi-IN');
  const name = display.romanName || mockState.senior?.name || 'Dadi';
  const severity = targetStatus === 'missed' ? 'red' : 'warning';
  const alertText =
    targetStatus === 'missed'
      ? `${name} missed the ${dose.medicine} scheduled for ${formatTime12h(dose.time)}.`
      : `${name} did not respond for the ${dose.medicine} at ${formatTime12h(dose.time)}.`;

  const alreadyExists = mockState.alerts.some(
    (a) => a.dose_id === doseId && a.severity === severity
  );

  if (!alreadyExists) {
    const newAlert = {
      id: `alert-${Date.now()}`,
      dose_id: doseId,
      text: alertText,
      severity,
      time: nowIso
    };
    mockState.alerts = [newAlert, ...mockState.alerts];
    emitMockEvent('alert_created', newAlert);
  }

  saveMockState();
  emitMockEvent('dose_updated', updated);
  return updated;
}

export function subscribeToEvents(onEvent) {
  if (USE_MOCK) {
    mockSubscribers.add(onEvent);
    return () => {
      mockSubscribers.delete(onEvent);
    };
  }

  const eventSource = new EventSource(`${API_BASE}/api/events`);
  const handleEvent = (type) => (e) => {
    try {
      const payload = e.data ? JSON.parse(e.data) : {};
      onEvent({ type, payload });
    } catch {
      onEvent({ type, payload: {} });
    }
  };

  eventSource.addEventListener('reminder_due', handleEvent('reminder_due'));
  eventSource.addEventListener('dose_updated', handleEvent('dose_updated'));
  eventSource.addEventListener('alert_created', handleEvent('alert_created'));

  return () => {
    eventSource.close();
  };
}
