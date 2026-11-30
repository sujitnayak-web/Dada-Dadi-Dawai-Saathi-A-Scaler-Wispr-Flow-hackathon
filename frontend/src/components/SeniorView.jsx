import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  Moon,
  Sun,
  Sunset,
  Volume2
} from 'lucide-react';
import { resolveSeniorDisplay } from '../data/honorifics';
import { getLanguageMeta } from '../data/languages';
import { getLocaleStrings, interpolate } from '../data/localeStrings';
import {
  getDemoPhrasesForLanguage,
  getUiStrings,
  localizeMedicineName
} from '../data/uiStrings';
import { formatTime12h, submitDoseResponse } from '../services/api';
import {
  hasSpeechRecognition,
  startRecognition,
  stopSpeaking
} from '../services/speech';
import { appVoice } from '../voice/appVoice';

const REMINDER_THROTTLE_MS = 60_000;

function fillTemplate(template, vars) {
  let out = template || '';
  Object.entries(vars).forEach(([key, val]) => {
    out = out.replaceAll(`{${key}}`, String(val ?? ''));
  });
  return out;
}

function getTimeOfDayMeta(hhmm) {
  const hour = Number((hhmm || '08:00').split(':')[0]);
  if (hour < 12) return { label: 'Morning dose', Icon: Sun };
  if (hour < 17) return { label: 'Afternoon dose', Icon: Sunset };
  return { label: 'Night dose', Icon: Moon };
}

export default function SeniorView({
  senior,
  doses,
  languageCode,
  translations,
  activeReminderDoseId,
  reminderSignal,
  onLanguageChange,
  onDoseUpdated,
  onInterpretRecorded,
  onAnnounce
}) {
  const ui = getUiStrings(languageCode);
  const langMeta = getLanguageMeta(languageCode);
  const t = translations?.[languageCode] || translations?.['en-IN'] || {};
  const seniorDisplay = resolveSeniorDisplay(senior, languageCode);

  const pendingDoses = doses.filter(
    (d) => d.status === 'pending' || d.status === 'no_response'
  );
  const activeDose =
    pendingDoses.find((d) => Number(d.id) === Number(activeReminderDoseId)) ||
    pendingDoses[0] ||
    null;
  const nextDose = activeDose
    ? pendingDoses.find((d) => Number(d.id) !== Number(activeDose.id)) || null
    : null;

  const [listening, setListening] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [micUnsupported] = useState(() => !hasSpeechRecognition());
  const [retryCount, setRetryCount] = useState(0);
  const [transcriptPreview, setTranscriptPreview] = useState('');
  const [feedback, setFeedback] = useState(null); // { type: 'success' | 'info' | 'warning', text }
  const [noVoiceLang, setNoVoiceLang] = useState(null);
  const [demoOpen, setDemoOpen] = useState(false);
  const [customPhrase, setCustomPhrase] = useState('');

  const LFamily = getLocaleStrings(languageCode).family;
  const demoPhrases = getDemoPhrasesForLanguage(languageCode);

  const recognitionRef = useRef(null);
  const lastHandledReminderSeqRef = useRef(0);
  const lastReminderAtRef = useRef({});
  const reminderInProgressRef = useRef({ doseId: null, phase: null });
  const unmountedRef = useRef(false);
  const beginListeningRef = useRef(null);
  const activeDoseIdRef = useRef(activeDose?.id ?? null);
  activeDoseIdRef.current = activeDose?.id ?? null;

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
    };
  }, []);

  const weekdayLabel = new Date().toLocaleDateString('en-IN', { weekday: 'long' });
  const timeOfDay = getTimeOfDayMeta(activeDose?.time);
  const TimeIcon = timeOfDay.Icon;

  const localizedMed = activeDose
    ? localizeMedicineName(activeDose.medicine, languageCode)
    : '';
  const questionText = activeDose
    ? fillTemplate(t.ask_dose || '{name}, did you take your {medicine}?', {
        name: seniorDisplay.nativeName,
        medicine: localizedMed
      })
    : '';
  const englishSubQuestion = activeDose
    ? `${seniorDisplay.romanName}, did you take your ${activeDose.medicine}?`
    : '';

  // Stop audio cleanly on language change or unmount without cutting off "thanks" on dose rollover
  useEffect(() => {
    return () => {
      appVoice.stop();
      stopSpeaking();
    };
  }, [languageCode]);

  useEffect(() => {
    setRetryCount(0);
    setTranscriptPreview('');
    setNoVoiceLang(null);

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
    };
  }, [activeDose?.id, languageCode]);

  const runVoice = useCallback(
    async (speakTask, announcementText = '') => {
      if (announcementText && onAnnounce) onAnnounce(announcementText);
      const res = await speakTask();
      if (!res || res.method === 'stopped') return res;
      if (res.method === 'text') {
        setNoVoiceLang(languageCode);
      } else {
        setNoVoiceLang(null);
      }
      return res;
    },
    [languageCode, onAnnounce]
  );

  const handleActionResult = useCallback(
    async (result, doseSnapshot, rawTranscript, listenFn, currentRetry = 0) => {
      if (onInterpretRecorded) {
        onInterpretRecorded({
          transcript: rawTranscript || '',
          interpret: {
            intent: result.intent,
            confidence: result.confidence,
            message: result.message,
            retry: result.retry
          },
          dose: doseSnapshot
        });
      }

      if (result.dose && onDoseUpdated) {
        onDoseUpdated(result.dose);
      }

      // 1. Medical question guard: show ONLY the backend's fixed safe message.
      if (result.intent === 'medical_question') {
        const backendSafeMsg =
          result.message || 'Please ask your doctor or family about this.';
        setFeedback({ type: 'warning', text: backendSafeMsg });
        await runVoice(
          () => appVoice.sayForIntent(languageCode, 'medical_question', backendSafeMsg),
          backendSafeMsg
        );
        return;
      }

      // 2. Unclear / retry: ask again (max 2 retries = 3 attempts; backend escalates on silence)
      if (result.retry) {
        const nextRetry = currentRetry + 1;
        setRetryCount(nextRetry);

        const retryMsg =
          languageCode === 'en-IN'
            ? result.message || t.did_not_catch
            : fillTemplate(
                t.did_not_catch ||
                  'I did not catch that clearly. Please say Yes or Not yet.',
                {
                  name: seniorDisplay.nativeName,
                  status: result.dose?.status || 'pending',
                  time: formatTime12h(doseSnapshot.time)
                }
              );

        if (nextRetry <= 2) {
          setFeedback({ type: 'warning', text: retryMsg });
          const voiceRes = await runVoice(
            () => appVoice.say(languageCode, 'did_not_catch', { fallbackText: retryMsg }),
            retryMsg
          );
          if (voiceRes?.method !== 'stopped' && listenFn && !micDenied && !micUnsupported) {
            listenFn(nextRetry);
          }
        } else {
          setFeedback({ type: 'warning', text: ui.switchToButtons });
          await runVoice(
            () => appVoice.say(languageCode, 'did_not_catch', { fallbackText: ui.switchToButtons }),
            ui.switchToButtons
          );
        }
        return;
      }

      // 3. Confirmed yes: ONLY trust dose.status === 'taken' from backend
      if (result.intent === 'yes' && result.dose?.status === 'taken') {
        const medLocalized = localizeMedicineName(doseSnapshot.medicine, languageCode);
        const nextInfo = nextDose
          ? `${ui.nextDosePrefix}: ${localizeMedicineName(nextDose.medicine, languageCode)} (${formatTime12h(nextDose.time)})`
          : '';
        const thanksMsg =
          languageCode === 'en-IN' && result.message
            ? result.message
            : fillTemplate(
                t.thanks || 'Thank you {name}, marked {medicine} as taken.',
                {
                  name: seniorDisplay.nativeName,
                  medicine: medLocalized,
                  status: result.dose.status,
                  time: formatTime12h(doseSnapshot.time)
                }
              );
        const fullFeedback = nextInfo ? `${thanksMsg} ${nextInfo}` : thanksMsg;
        setFeedback({ type: 'success', text: fullFeedback });
        setRetryCount(0);
        await runVoice(() => appVoice.sayForIntent(languageCode, 'yes', thanksMsg), thanksMsg);
        return;
      }

      // 4. Not yet / No: stays pending; backend schedules the next reminder
      if (result.intent === 'not_yet' || result.intent === 'no') {
        const laterMsg =
          languageCode === 'en-IN' && result.message
            ? result.message
            : fillTemplate(
                t.remind_later ||
                  'No problem {name}. I will remind you again later.',
                {
                  name: seniorDisplay.nativeName,
                  minutes: 15,
                  status: result.dose?.status || 'pending',
                  time: formatTime12h(doseSnapshot.time)
                }
              );

        setFeedback({ type: 'info', text: laterMsg });
        setRetryCount(0);
        await runVoice(
          () => appVoice.sayForIntent(languageCode, result.intent, laterMsg),
          laterMsg
        );
        return;
      }

      // 5. Fallback for any other backend message (e.g. already missed / unknown status)
      if (result.message) {
        setFeedback({ type: 'info', text: result.message });
      }
    },
    [
      languageCode,
      micDenied,
      micUnsupported,
      nextDose,
      onDoseUpdated,
      onInterpretRecorded,
      runVoice,
      seniorDisplay.nativeName,
      t,
      ui.nextDosePrefix,
      ui.switchToButtons
    ]
  );

  const beginListening = useCallback(
    async (currentRetryCount = 0) => {
      if (!activeDose || listening || submitting) return;
      if (micUnsupported || micDenied) return;

      appVoice.unlock();
      appVoice.stop();
      stopSpeaking();
      setListening(true);
      setTranscriptPreview('');

      const session = startRecognition(languageCode, { timeoutMs: 12000 });
      recognitionRef.current = session;

      try {
        const { transcript } = await session.promise;
        setListening(false);

        const trimmed = String(transcript || '').trim();
        if (!trimmed) {
          throw Object.assign(new Error('No speech captured'), { code: 'no-speech' });
        }

        setTranscriptPreview(trimmed);
        setSubmitting(true);

        const res = await submitDoseResponse(activeDose.id, {
          transcript: trimmed,
          language: languageCode
        });

        setSubmitting(false);
        await handleActionResult(res, activeDose, trimmed, beginListening, currentRetryCount);
      } catch (err) {
        setListening(false);
        setSubmitting(false);

        if (err.code === 'not-allowed') {
          setMicDenied(true);
          setFeedback({ type: 'warning', text: ui.micDeniedBody });
          return;
        }

        if (err.code === 'unsupported') {
          setFeedback({ type: 'warning', text: ui.micUnsupportedBody });
          return;
        }

        if (err.code === 'aborted') {
          return;
        }

        if (err.code === 'no-speech' || err.code === 'recognition-error') {
          const nextRetry = currentRetryCount + 1;
          setRetryCount(nextRetry);

          if (nextRetry <= 2) {
            const promptAgain = fillTemplate(t.did_not_catch || questionText, {
              name: seniorDisplay.nativeName
            });
            setFeedback({ type: 'warning', text: promptAgain });
            const voiceRes = await runVoice(
              () => appVoice.say(languageCode, 'did_not_catch', { fallbackText: promptAgain }),
              promptAgain
            );
            if (voiceRes?.method !== 'stopped') {
              beginListening(nextRetry);
            }
          } else {
            setFeedback({ type: 'warning', text: ui.switchToButtons });
          }
          return;
        }

        setFeedback({ type: 'warning', text: err.message || 'Could not send reply.' });
      }
    },
    [
      activeDose,
      handleActionResult,
      languageCode,
      listening,
      micDenied,
      micUnsupported,
      questionText,
      runVoice,
      seniorDisplay.nativeName,
      submitting,
      t.did_not_catch,
      ui.micDeniedBody,
      ui.micUnsupportedBody,
      ui.switchToButtons
    ]
  );

  // Keep the latest callback without making the reminder effect depend on its
  // changing identity (it captures listening/submitting and the active dose).
  beginListeningRef.current = beginListening;

  // Voice flow step 2: On reminder_due SSE event, speak once, then start SpeechRecognition.
  // Dose updates can replace activeDose with a new object while the audio is playing;
  // use its ID (not the object) and a callback ref so that does not cancel this flow.
  useEffect(() => {
    if (!reminderSignal?.seq) return;
    if (reminderSignal.seq === lastHandledReminderSeqRef.current) return;
    if (!activeDose || Number(activeDose.id) !== Number(reminderSignal.doseId)) return;

    lastHandledReminderSeqRef.current = reminderSignal.seq;

    const doseId = Number(reminderSignal.doseId);
    const now = Date.now();
    const last = lastReminderAtRef.current[doseId] || 0;
    if (now - last < REMINDER_THROTTLE_MS) return;

    // Do not interrupt an existing reminder or a recognition session for this dose.
    const inProgress = reminderInProgressRef.current;
    if (
      (Number(inProgress.doseId) === doseId && inProgress.phase) ||
      listening ||
      submitting
    ) {
      return;
    }

    lastReminderAtRef.current[doseId] = now;
    reminderInProgressRef.current = { doseId, phase: 'speaking' };
    setFeedback({ type: 'info', text: questionText });

    (async () => {
      try {
        const voiceRes = await runVoice(
          () => appVoice.sayReminder(languageCode),
          questionText
        );

        if (unmountedRef.current) return;

        if (
          voiceRes?.method !== 'stopped' &&
          !micDenied &&
          !micUnsupported &&
          Number(activeDoseIdRef.current) === doseId
        ) {
          reminderInProgressRef.current = { doseId, phase: 'listening' };
          await beginListeningRef.current?.(0);
        }
      } catch (err) {
        console.error('[SeniorView] Reminder voice flow failed:', err);
      } finally {
        if (Number(reminderInProgressRef.current.doseId) === doseId) {
          reminderInProgressRef.current = { doseId: null, phase: null };
        }
      }
    })();
  }, [
    reminderSignal?.seq,
    reminderSignal?.doseId,
    activeDose?.id,
    languageCode,
    questionText,
    runVoice,
    micDenied,
    micUnsupported,
    listening,
    submitting
  ]);

  const handleReplayQuestion = () => {
    if (!questionText) return;
    appVoice.unlock();
    runVoice(
      () => appVoice.say(languageCode, 'ask_dose', { fallbackText: questionText }),
      questionText
    );
  };

  const submitTextReply = async (rawText) => {
    appVoice.unlock();
    appVoice.stop();
    stopSpeaking();
    const trimmed = String(rawText || '').trim();
    if (!trimmed || !activeDose || submitting) return;
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
    }

    setTranscriptPreview(trimmed);
    setSubmitting(true);
    try {
      const res = await submitDoseResponse(activeDose.id, {
        transcript: trimmed,
        language: languageCode
      });
      setSubmitting(false);
      await handleActionResult(res, activeDose, trimmed, beginListening);
    } catch (err) {
      setSubmitting(false);
      setFeedback({ type: 'warning', text: err.message || 'Could not reach server.' });
    }
  };

  if (doses.length === 0) {
    return (
      <section className="senior-view">
        <div className="senior-question-card">
          <p className="senior-question-text">{ui.noMedicines}</p>
        </div>
      </section>
    );
  }

  if (!activeDose) {
    return (
      <section className="senior-view">
        <div className="senior-meta-row">
          <span>{weekdayLabel}</span>
        </div>
        <div className="senior-question-card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              color: 'var(--taken-text)',
              marginBottom: '8px'
            }}
          >
            <CheckCircle2 size={28} strokeWidth={1.75} aria-hidden="true" />
            <span style={{ fontWeight: 600, fontSize: '20px' }}>
              {seniorDisplay.nativeName}
            </span>
          </div>
          <p className="senior-question-text">{ui.allDoneTitle}</p>
          <p className="senior-question-sub">{ui.allDoneSubtitle}</p>
        </div>
        {feedback && (
          <div className="senior-feedback-banner" role="status">
            {feedback.text}
          </div>
        )}
      </section>
    );
  }

  const nearestMeta = getLanguageMeta(langMeta.nearestFallback);

  return (
    <section className="senior-view" aria-labelledby="senior-question">
      <div className="senior-meta-row">
        <span className="senior-time-tag">
          <TimeIcon size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>
            {timeOfDay.label} · {weekdayLabel}, {formatTime12h(activeDose.time)}
          </span>
        </span>
      </div>

      <div className="senior-question-card">
        <p id="senior-question" className="senior-question-text">
          {questionText}
        </p>
        {languageCode !== 'en-IN' && (
          <p className="senior-question-sub">{englishSubQuestion}</p>
        )}
        <button
          type="button"
          className="senior-replay-btn"
          onClick={handleReplayQuestion}
        >
          <Volume2 size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{ui.replayAudio}</span>
        </button>
      </div>

      {noVoiceLang && (
        <div className="senior-voice-notice" role="status">
          <span>
            {fillTemplate(ui.noVoiceNotice, { language: langMeta.englishName })}
          </span>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onLanguageChange(langMeta.nearestFallback)}
          >
            {fillTemplate(ui.useNearestVoice, { nearest: nearestMeta.englishName })}
          </button>
        </div>
      )}

      {micDenied || micUnsupported ? (
        <div className="senior-feedback-banner senior-feedback-banner--warning" role="status">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 600 }}>
            <MicOff size={24} strokeWidth={1.75} aria-hidden="true" />
            <span>{ui.micDeniedTitle}</span>
          </div>
          <p style={{ margin: '8px 0 0' }}>
            {micDenied ? ui.micDeniedBody : ui.micUnsupportedBody}
          </p>
        </div>
      ) : (
        <div className="mic-stage">
          <div className={`mic-ring-wrap ${listening ? 'mic-ring-wrap--listening' : ''}`}>
            <button
              type="button"
              className="mic-button"
              onClick={() => beginListening(retryCount)}
              disabled={submitting}
              aria-label={listening ? ui.listening : ui.tapToSpeak}
            >
              <Mic size={58} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          <p className="mic-caption">
            {submitting ? ui.processing : listening ? ui.listening : ui.tapToSpeak}
          </p>
          {retryCount > 0 && (
            <div className="retry-dots" aria-label={`Voice attempt ${Math.min(retryCount + 1, 3)} of 3`}>
              <span className="retry-dot retry-dot--used" />
              <span className={`retry-dot ${retryCount >= 2 ? 'retry-dot--used' : ''}`} />
              <span className="retry-label">Try {Math.min(retryCount + 1, 3)} of 3</span>
            </div>
          )}
          {transcriptPreview && (
            <p className="senior-transcript-pill">“{transcriptPreview}”</p>
          )}
        </div>
      )}

      {feedback && (
        <div
          className={`senior-feedback-banner ${
            feedback.type === 'warning' ? 'senior-feedback-banner--warning' : ''
          }`}
          role="status"
        >
          {feedback.type === 'success' && (
            <CheckCircle2
              size={22}
              strokeWidth={1.75}
              style={{ verticalAlign: 'text-bottom', marginRight: '8px', color: 'var(--taken-text)' }}
              aria-hidden="true"
            />
          )}
          {feedback.text}
        </div>
      )}

      <div className="senior-actions-row">
        <button
          type="button"
          className="senior-btn senior-btn--yes"
          onClick={() => submitTextReply(ui.yesButton)}
          disabled={submitting}
        >
          {ui.yesButton}
        </button>
        <button
          type="button"
          className="senior-btn senior-btn--not-yet"
          onClick={() => submitTextReply(ui.notYetButton)}
          disabled={submitting}
        >
          {ui.notYetButton}
        </button>
      </div>

      <div className="drawer-panel no-print">
        <button
          type="button"
          className="drawer-trigger"
          aria-expanded={demoOpen}
          onClick={() => setDemoOpen((prev) => !prev)}
        >
          <span>{interpolate(LFamily.quickPhraseLabel, { lang: langMeta.nativeName })}</span>
          {demoOpen ? (
            <ChevronUp size={18} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>

        {demoOpen && (
          <div className="drawer-content">
            <div className="chip-wrap">
              {demoPhrases.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className="phrase-chip"
                  disabled={submitting}
                  onClick={() => submitTextReply(chip.label)}
                >
                  <span>{chip.label}</span>
                  <span className="phrase-chip-tag">{chip.tag}</span>
                </button>
              ))}
            </div>

            <form
              className="phrase-input-row"
              onSubmit={(e) => {
                e.preventDefault();
                submitTextReply(customPhrase);
                setCustomPhrase('');
              }}
            >
              <input
                type="text"
                className="text-input"
                style={{ flex: 1, minHeight: '44px' }}
                value={customPhrase}
                onChange={(e) => setCustomPhrase(e.target.value)}
                placeholder={LFamily.testPlaceholder}
                aria-label={LFamily.testPlaceholder}
              />
              <button type="submit" className="btn-secondary" disabled={submitting}>
                {LFamily.testBtn}
              </button>
            </form>
          </div>
        )}
      </div>
    </section>
  );
}
