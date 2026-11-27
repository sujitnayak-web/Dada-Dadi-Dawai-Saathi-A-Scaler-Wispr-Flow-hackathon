import { useCallback, useEffect, useState } from 'react';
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
  fetchSummary,
  subscribeToEvents,
  updateSeniorLanguageAndRole
} from './services/api';

const SENIOR_LANG_STORAGE_KEY = 'dawai_saathi_senior_lang_v1';
const FAMILY_LANG_STORAGE_KEY = 'dawai_saathi_family_lang_v1';
const LEGACY_LANG_STORAGE_KEY = 'dawai_saathi_language_v1';
const ROLE_STORAGE_KEY = 'dawai_saathi_role_v1';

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

export default function App() {
  const [savedSeniorLanguage, setSavedSeniorLanguage] = useState(readInitialSeniorLanguage);
  const [familyLanguage, setFamilyLanguage] = useState(readInitialFamilyLanguage);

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
  const [pickerTarget, setPickerTarget] = useState('senior'); // 'senior' | 'family'

  const [translations, setTranslations] = useState(null);
  const [senior, setSenior] = useState(null);
  const [doses, setDoses] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [summary, setSummary] = useState(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [fastTimers, setFastTimers] = useState(true);
  const [activeReminderDoseId, setActiveReminderDoseId] = useState(null);
  const [lastInterpret, setLastInterpret] = useState(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const loadAppData = useCallback(async () => {
    setError('');
    try {
      const [doseRes, alertRes, summaryRes] = await Promise.all([
        fetchDosesToday(),
        fetchAlerts(),
        fetchSummary()
      ]);

      setSenior(doseRes.senior);
      setDoses(doseRes.doses || []);
      setAlerts(alertRes.alerts || []);
      setSummary(summaryRes);
    } catch (err) {
      setError(err.message || 'Could not load medicine data.');
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      loadAppData(),
      fetch('/translations.json')
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)
    ])
      .then(([, transRes]) => {
        if (!active) return;
        setTranslations(
          transRes || {
            'en-IN': {
              ask_dose: '{name}, did you take your {medicine}?',
              thanks: 'Thank you {name}, marked {medicine} as taken.',
              remind_later: 'No problem {name}. I will remind you again in {minutes} minutes.',
              did_not_catch: 'I did not catch that clearly.',
              disclaimer: 'Reminder tool only, not medical advice.',
              medical_redirect: 'Please ask your doctor or family member.'
            }
          }
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadAppData]);

  useEffect(() => {
    const unsubscribe = subscribeToEvents((evt) => {
      if (evt.type === 'reminder_due' && evt.payload?.id) {
        setActiveReminderDoseId(evt.payload.id);
      }
      loadAppData();
    });
    return unsubscribe;
  }, [loadAppData]);

  const handleSelectSeniorLanguage = async (code) => {
    setSavedSeniorLanguage(code);
    try {
      localStorage.setItem(SENIOR_LANG_STORAGE_KEY, code);
    } catch {
      // ignore storage failure
    }
    await updateSeniorLanguageAndRole(code, savedRole);
    await loadAppData();
  };

  const handleSelectFamilyLanguage = (code) => {
    setFamilyLanguage(code);
    try {
      localStorage.setItem(FAMILY_LANG_STORAGE_KEY, code);
    } catch {
      // ignore storage failure
    }
  };

  const handleSelectRole = async (role) => {
    setSavedRole(role);
    try {
      localStorage.setItem(ROLE_STORAGE_KEY, role);
    } catch {
      // ignore storage failure
    }
    await updateSeniorLanguageAndRole(seniorLanguage, role);
    await loadAppData();
  };

  const handleOpenLanguagePicker = (target = null) => {
    const resolvedTarget =
      target || (mode === 'senior' ? 'senior' : 'family');
    if (mode !== 'language') {
      setReturnMode(mode === 'setup' ? 'setup' : mode);
    }
    setPickerTarget(resolvedTarget);
    setMode('language');
  };

  const handleLanguageDone = async () => {
    if (pickerTarget === 'senior' && !savedSeniorLanguage) {
      await handleSelectSeniorLanguage('hi-IN');
    }
    setMode(returnMode === 'language' ? 'senior' : returnMode);
  };

  const handleReminderSimulated = (doseId) => {
    setActiveReminderDoseId(doseId);
    setMode('senior');
  };

  const effectiveSenior = senior
    ? { ...senior, role: senior.role || savedRole, language_code: seniorLanguage }
    : { id: 'senior-dadi', name: 'Dadi', role: savedRole, language_code: seniorLanguage };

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
        onChangeMode={(next) => setMode(next)}
        languageCode={activeLanguage}
        onOpenLanguagePicker={() =>
          handleOpenLanguagePicker(mode === 'senior' ? 'senior' : 'family')
        }
        onOpenSetup={() => setMode(mode === 'setup' ? 'family' : 'setup')}
        showModeToggle={mode !== 'language'}
      />

      <main className="app-main">
        {loading ? (
          <SkeletonLoader />
        ) : error ? (
          <div className="state-box state-box--error" role="alert">
            <p style={{ margin: 0, fontWeight: 600 }}>Could not reach medicine schedule</p>
            <p style={{ margin: 0 }}>{error}</p>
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
            onSaved={async (newSeniorLang, newRole) => {
              setSavedSeniorLanguage(newSeniorLang);
              setSavedRole(newRole);
              try {
                localStorage.setItem(SENIOR_LANG_STORAGE_KEY, newSeniorLang);
                localStorage.setItem(ROLE_STORAGE_KEY, newRole);
              } catch {
                // ignore storage failure
              }
              await loadAppData();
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
            familyLanguage={familyLanguage}
            translations={translations}
            fastTimers={fastTimers}
            lastInterpret={lastInterpret}
            onToggleFastTimers={setFastTimers}
            onOpenSetup={() => setMode('setup')}
            onDataChanged={loadAppData}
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
            fastTimers={fastTimers}
            activeReminderDoseId={activeReminderDoseId}
            onLanguageChange={handleSelectSeniorLanguage}
            onDataChanged={loadAppData}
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
