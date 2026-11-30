import { useCallback, useEffect, useRef, useState } from 'react';
import Header from './components/Header';
import Footer from './components/Footer';
import LanguagePicker from './components/LanguagePicker';
import SeniorView from './components/SeniorView';
import FamilyView from './components/FamilyView';
import SetupView from './components/SetupView';
import SkeletonLoader from './components/SkeletonLoader';
import {
  fetchAlerts,
  fetchDosesToday,
  fetchHealth,
  fetchSummary,
  subscribeToEvents,
  upsertAlert,
  upsertDose
} from './services/api';
import { appVoice } from './voice/appVoice';

const SENIOR_LANG_STORAGE_KEY = 'dawai_saathi_senior_lang_v1';
const FAMILY_LANG_STORAGE_KEY = 'dawai_saathi_family_lang_v1';
const LEGACY_LANG_STORAGE_KEY = 'dawai_saathi_language_v1';
const ROLE_STORAGE_KEY = 'dawai_saathi_role_v1';
const PROFILE_STORAGE_KEY = 'dawai_saathi_profile_v1';

function readInitialSeniorLanguage() {
  try {
    return (
      localStorage.getItem(SENIOR_LANG_STORAGE_KEY) ||
      localStorage.getItem(LEGACY_LANG_STORAGE_KEY) ||
      ''
    );
  } catch {
    return '';
  }
}

function readInitialFamilyLanguage() {
  try {
    return localStorage.getItem(FAMILY_LANG_STORAGE_KEY) || 'en-IN';
  } catch {
    return 'en-IN';
  }
}

function readInitialProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return { name: 'Dadi', family_contact: '+91 98000 00000 (Demo)' };
}

export default function App() {
  const [savedSeniorLanguage, setSavedSeniorLanguage] = useState(readInitialSeniorLanguage);
  const [familyLanguage, setFamilyLanguage] = useState(readInitialFamilyLanguage);
  const [profile, setProfile] = useState(readInitialProfile);

  const [savedRole, setSavedRole] = useState(() => {
    try {
      return localStorage.getItem(ROLE_STORAGE_KEY) || 'grandmother';
    } catch {
      return 'grandmother';
    }
  });

  const seniorLanguage = savedSeniorLanguage || 'hi-IN';

  // First launch shows Language Picker for Senior until a language is chosen
  const [mode, setMode] = useState(() => (savedSeniorLanguage ? 'senior' : 'language'));
  const [returnMode, setReturnMode] = useState('senior');
  const [pickerTarget, setPickerTarget] = useState('senior');

  const [translations, setTranslations] = useState(null);
  const [doses, setDoses] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [summary, setSummary] = useState(null);
  const [serverHealth, setServerHealth] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeReminderDoseId, setActiveReminderDoseId] = useState(null);
  const [reminderSignal, setReminderSignal] = useState(null);
  const [lastInterpret, setLastInterpret] = useState(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const summaryRefreshTimerRef = useRef(null);

  const refreshSummary = useCallback(async () => {
    try {
      const summaryRes = await fetchSummary();
      setSummary(summaryRes);
    } catch {
      // ignore background summary refresh errors
    }
  }, []);

  // Scheduler updates can emit dose_updated + reminder_due back-to-back.
  // Coalesce those events into one summary request instead of issuing one per event.
  const scheduleSummaryRefresh = useCallback(() => {
    if (summaryRefreshTimerRef.current) {
      window.clearTimeout(summaryRefreshTimerRef.current);
    }
    summaryRefreshTimerRef.current = window.setTimeout(() => {
      summaryRefreshTimerRef.current = null;
      refreshSummary();
    }, 250);
  }, [refreshSummary]);

  useEffect(() => () => {
    if (summaryRefreshTimerRef.current) {
      window.clearTimeout(summaryRefreshTimerRef.current);
    }
  }, []);

  const loadAppData = useCallback(async () => {
    setError('');
    try {
      const [doseRes, alertRes, summaryRes, healthRes] = await Promise.all([
        fetchDosesToday(),
        fetchAlerts(),
        fetchSummary(),
        fetchHealth().catch(() => null)
      ]);

      setDoses(doseRes.doses || []);
      setAlerts(alertRes.alerts || []);
      setSummary(summaryRes);
      if (healthRes) setServerHealth(healthRes);
      return true;
    } catch (err) {
      setError(
        err.message ||
          'Could not connect to backend. The Render free-tier server may still be waking up.'
      );
      return false;
    }
  }, []);

  // Preload audio manifest and unlock Web Audio on first user interaction
  useEffect(() => {
    appVoice.load();
    const handleGesture = () => {
      appVoice.unlock();
    };
    window.addEventListener('pointerdown', handleGesture, { capture: true, once: true });
    window.addEventListener('keydown', handleGesture, { capture: true, once: true });
    return () => {
      window.removeEventListener('pointerdown', handleGesture, { capture: true });
      window.removeEventListener('keydown', handleGesture, { capture: true });
    };
  }, []);

  // Voice flow step 1: on load, fetch doses, alerts, summary, and translations FIRST, then open SSE
  useEffect(() => {
    let active = true;
    let unsubscribeSse = null;

    Promise.all([
      loadAppData(),
      fetch('/translations.json')
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)
    ])
      .then(([initialOk, transRes]) => {
        if (!active) return;
        setTranslations(
          transRes || {
            'en-IN': {
              ask_dose: '{name}, did you take your {medicine}?',
              thanks: 'Thank you {name}, marked {medicine} as taken.',
              remind_later: 'No problem {name}. I will remind you again later.',
              did_not_catch: 'I did not catch that clearly.',
              disclaimer: 'Reminder tool only, not medical advice.',
              medical_redirect: 'Please ask your doctor or family member.'
            }
          }
        );
        setLoading(false);

        if (initialOk) {
          unsubscribeSse = subscribeToEvents({
            onReminderDue: (dose) => {
              console.info(
                `[SSE reminder_due] ${new Date().toISOString()} dose=${dose.id} status=${dose.status} attempts=${dose.attempts}`
              );
              setDoses((prev) => upsertDose(prev, dose));
              setActiveReminderDoseId(dose.id);
              setReminderSignal({ doseId: dose.id, seq: Date.now() });
              scheduleSummaryRefresh();
            },
            onDoseUpdated: (dose) => {
              setDoses((prev) => upsertDose(prev, dose));
              scheduleSummaryRefresh();
            },
            onAlertCreated: (alert) => {
              setAlerts((prev) => upsertAlert(prev, alert));
              scheduleSummaryRefresh();
            },
            onReconnect: () => {
              // Re-fetch doses & alerts because missed SSE events are not replayed
              loadAppData();
            }
          });
        }
      });

    return () => {
      active = false;
      if (unsubscribeSse) unsubscribeSse();
    };
  }, [loadAppData, scheduleSummaryRefresh]);

  const handleSelectSeniorLanguage = (code) => {
    setSavedSeniorLanguage(code);
    try {
      localStorage.setItem(SENIOR_LANG_STORAGE_KEY, code);
    } catch {
      // ignore storage failure
    }
  };

  const handleSelectFamilyLanguage = (code) => {
    setFamilyLanguage(code);
    try {
      localStorage.setItem(FAMILY_LANG_STORAGE_KEY, code);
    } catch {
      // ignore storage failure
    }
  };

  const handleSelectRole = (role) => {
    setSavedRole(role);
    try {
      localStorage.setItem(ROLE_STORAGE_KEY, role);
    } catch {
      // ignore storage failure
    }
  };

  const handleOpenLanguagePicker = (target = null) => {
    const resolvedTarget = target || (mode === 'senior' ? 'senior' : 'family');
    if (mode !== 'language') {
      setReturnMode(mode === 'setup' ? 'setup' : mode);
    }
    setPickerTarget(resolvedTarget);
    setMode('language');
  };

  const handleLanguageDone = () => {
    if (pickerTarget === 'senior' && !savedSeniorLanguage) {
      handleSelectSeniorLanguage('hi-IN');
    }
    setMode(returnMode === 'language' ? 'senior' : returnMode);
  };

  const handleDoseUpdatedFromPost = useCallback(
    (dose) => {
      setDoses((prev) => upsertDose(prev, dose));
      refreshSummary();
    },
    [refreshSummary]
  );

  const handleReminderSimulated = (doseId) => {
    appVoice.unlock();
    setActiveReminderDoseId(doseId);
    setReminderSignal({ doseId, seq: Date.now() });
    setMode('senior');
  };

  const effectiveSenior = {
    id: doses[0]?.senior_id || 1,
    name: profile.name || 'Dadi',
    role: savedRole,
    language_code: seniorLanguage,
    family_contact: profile.family_contact || '+91 98000 00000 (Demo)',
    medicines: doses.map((d) => ({
      id: d.id,
      medicine: d.medicine,
      dose_amount: d.dose_amount || '1 tablet',
      time: d.time
    }))
  };

  const activeLanguage =
    mode === 'senior'
      ? seniorLanguage
      : mode === 'language'
        ? pickerTarget === 'senior'
          ? seniorLanguage
          : familyLanguage
        : familyLanguage;

  const isSeniorLayout = mode === 'senior';

  return (
    <div className={`app-shell ${isSeniorLayout ? 'app-shell--senior' : ''}`}>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <Header
        mode={mode}
        onChangeMode={(next) => {
          appVoice.unlock();
          if (next !== 'senior') appVoice.stop();
          setMode(next);
        }}
        languageCode={activeLanguage}
        onOpenLanguagePicker={() =>
          handleOpenLanguagePicker(mode === 'senior' ? 'senior' : 'family')
        }
        onOpenSetup={() => setMode(mode === 'setup' ? 'family' : 'setup')}
        showModeToggle={mode !== 'language'}
      />

      <main className="app-main">
        {loading ? (
          <SkeletonLoader message="Connecting to server... First request on Render free tier can take 30 to 60 seconds." />
        ) : error ? (
          <div className="state-box state-box--error" role="alert">
            <p style={{ margin: 0, fontWeight: 600 }}>Could not reach medicine server</p>
            <p style={{ margin: 0 }}>{error}</p>
            <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-muted)' }}>
              If you see a CORS error in console, ask the backend owner to allow this origin ({window.location.origin}).
            </p>
            <button type="button" className="btn-secondary" onClick={loadAppData}>
              Retry
            </button>
          </div>
        ) : mode === 'language' ? (
          <LanguagePicker
            pickerTarget={pickerTarget}
            uiLanguage={activeLanguage}
            selectedLanguage={pickerTarget === 'senior' ? seniorLanguage : familyLanguage}
            selectedRole={savedRole}
            onSelectLanguage={
              pickerTarget === 'senior'
                ? handleSelectSeniorLanguage
                : handleSelectFamilyLanguage
            }
            onSelectRole={handleSelectRole}
            onDone={handleLanguageDone}
          />
        ) : mode === 'setup' ? (
          <SetupView
            senior={effectiveSenior}
            familyLanguage={familyLanguage}
            seniorLanguage={seniorLanguage}
            onSaved={async (newSeniorLang, newRole, newName, newContact) => {
              handleSelectSeniorLanguage(newSeniorLang);
              handleSelectRole(newRole);
              const nextProfile = {
                name: newName || 'Dadi',
                family_contact: newContact || '+91 98000 00000 (Demo)'
              };
              setProfile(nextProfile);
              try {
                localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
              } catch {
                // ignore storage failure
              }
              setMode('family');
            }}
            onCancel={() => setMode('family')}
          />
        ) : mode === 'family' ? (
          <FamilyView
            senior={effectiveSenior}
            doses={doses}
            alerts={alerts}
            summary={summary}
            serverHealth={serverHealth}
            familyLanguage={familyLanguage}
            translations={translations}
            lastInterpret={lastInterpret}
            onOpenSetup={() => setMode('setup')}
            onDataChanged={loadAppData}
            onDoseUpdated={handleDoseUpdatedFromPost}
            onReminderSimulated={handleReminderSimulated}
            onInterpretRecorded={setLastInterpret}
            onAnnounce={setLiveAnnouncement}
          />
        ) : (
          <SeniorView
            senior={effectiveSenior}
            doses={doses}
            languageCode={seniorLanguage}
            translations={translations}
            activeReminderDoseId={activeReminderDoseId}
            reminderSignal={reminderSignal}
            onLanguageChange={handleSelectSeniorLanguage}
            onDoseUpdated={handleDoseUpdatedFromPost}
            onInterpretRecorded={setLastInterpret}
            onAnnounce={setLiveAnnouncement}
          />
        )}
      </main>

      <Footer
        mode={mode}
        languageCode={activeLanguage}
        translations={translations}
      />
    </div>
  );
}
