import { useEffect, useRef, useState } from 'react';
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
import { formatTime12h, markMockDoseEscalation, submitDoseResponse } from '../services/api';
import {
  hasSpeechRecognition,
  playSoftChime,
  speakText,
  startRecognition,
  stopSpeaking
} from '../services/speech';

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
  fastTimers,
  activeReminderDoseId,
  onLanguageChange,
  onDataChanged,
  onInterpretRecorded,
  onAnnounce
}) {
  const ui = getUiStrings(languageCode);
  const langMeta = getLanguageMeta(languageCode);
  const t = translations?.[languageCode] || translations?.['en-IN'] || {};
  const seniorDisplay = resolveSeniorDisplay(senior, languageCode);

  const pendingDoses = doses.filter((d) => d.status === 'pending');
  const activeDose =
    pendingDoses.find((d) => d.id === activeReminderDoseId) || pendingDoses[0] || null;
  const nextDose = activeDose
    ? pendingDoses.find((d) => d.id !== activeDose.id) || null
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
  const reRemindTimerRef = useRef(null);

  const weekdayLabel = new Date().toLocaleDateString('en-IN', { weekday: 'long' });
  const timeOfDay = getTimeOfDayMeta(activeDose?.time);
  const TimeIcon = timeOfDay.Icon;

  const doseSuffix =
    activeDose?.dose_amount && activeDose.dose_amount !== '1 tablet'
      ? ` (${activeDose.dose_amount})`
      : '';
  const localizedMed = activeDose
    ? `${localizeMedicineName(activeDose.medicine, languageCode)}${doseSuffix}`
    : '';
  const questionText = activeDose
    ? fillTemplate(t.ask_dose || '{name}, did you take your {medicine}?', {
        name: seniorDisplay.nativeName,
        medicine: localizedMed
      })
    : '';
  const englishSubQuestion = activeDose
    ? `${seniorDisplay.romanName}, did you take your ${activeDose.medicine}${doseSuffix}?`
    : '';

  useEffect(() => {
    setRetryCount(0);
    setTranscriptPreview('');
    setNoVoiceLang(null);

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      if (reRemindTimerRef.current) {
        clearTimeout(reRemindTimerRef.current);
      }
      stopSpeaking();
    };
  }, [activeDose?.id, languageCode]);

  const speakLine = async (line) => {
    if (!line) return;
    if (onAnnounce) onAnnounce(line);

    await speakText(line, languageCode, {
      onNoVoice: () => {
        setNoVoiceLang(languageCode);
      }
    });
  };

  const handleReplayQuestion = () => {
    if (!questionText) return;
    speakLine(questionText);
  };

  const handleActionResult = async (result, doseSnapshot, rawTranscript) => {
    if (onInterpretRecorded && result?.interpret) {
      onInterpretRecorded({
        transcript: rawTranscript || '',
        interpret: result.interpret,
        dose: doseSnapshot
      });
    }

    const medLocalized = localizeMedicineName(doseSnapshot.medicine, languageCode);

    if (result.medical_question) {
      const msg = t.medical_redirect || 'Please ask your doctor or family member.';
      setFeedback({ type: 'warning', text: msg });
      await speakLine(msg);
      return;
    }

    if (result.retry) {
      const nextRetry = retryCount + 1;
      setRetryCount(nextRetry);

      if (nextRetry < 2) {
        const retryMsg =
          t.did_not_catch ||
          'I did not catch that clearly. Please say Yes or Not yet.';
        setFeedback({ type: 'warning', text: retryMsg });
        await speakLine(retryMsg);
        beginListening(nextRetry);
      } else {
        const fallbackMsg = ui.switchToButtons;
        setFeedback({ type: 'warning', text: fallbackMsg });
        await speakLine(fallbackMsg);
      }
      return;
    }

    if (result.dose?.status === 'taken') {
      const nextInfo = nextDose
        ? `${ui.nextDosePrefix}: ${localizeMedicineName(nextDose.medicine, languageCode)} (${formatTime12h(nextDose.time)})`
        : '';
      const thanksMsg = fillTemplate(t.thanks || 'Thank you {name}, marked {medicine} as taken.', {
        name: seniorDisplay.nativeName,
        medicine: medLocalized
      });
      const fullFeedback = nextInfo ? `${thanksMsg} ${nextInfo}` : thanksMsg;
      setFeedback({ type: 'success', text: fullFeedback });
      setRetryCount(0);
      await speakLine(thanksMsg);
      if (onDataChanged) await onDataChanged();
      return;
    }

    if (result.re_remind) {
      const delayMs = fastTimers ? 15000 : 15 * 60 * 1000;
      const baseLaterMsg = fillTemplate(
        t.remind_later || 'No problem {name}. I will remind you again in {minutes} minutes.',
        { name: seniorDisplay.nativeName, minutes: 15 }
      );
      const laterMsg = fastTimers
        ? `${baseLaterMsg} (Demo fast timer: 15s)`
        : baseLaterMsg;

      setFeedback({
        type: 'info',
        text: laterMsg
      });
      setRetryCount(0);
      await speakLine(baseLaterMsg);
      if (onDataChanged) await onDataChanged();

      if (reRemindTimerRef.current) clearTimeout(reRemindTimerRef.current);
      reRemindTimerRef.current = setTimeout(() => {
        playSoftChime();
        speakLine(questionText);
        setFeedback({ type: 'info', text: questionText });
      }, delayMs);
    }
  };

  const beginListening = async (currentRetryCount = retryCount) => {
    if (!activeDose || listening || submitting) return;
    if (micUnsupported || micDenied) return;

    stopSpeaking();
    setListening(true);
    setTranscriptPreview('');

    const timeoutMs = fastTimers ? 5000 : 20000;
    const session = startRecognition(languageCode, { timeoutMs });
    recognitionRef.current = session;

    try {
      const { transcript, confidence } = await session.promise;
      setListening(false);
      setTranscriptPreview(transcript);
      setSubmitting(true);

      const res = await submitDoseResponse(activeDose.id, {
        transcript,
        language: languageCode,
        expected_medicine: activeDose.medicine,
        recognition_confidence: confidence
      });

      setSubmitting(false);
      await handleActionResult(res, activeDose, transcript);
    } catch (err) {
      setListening(false);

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

      const nextRetry = currentRetryCount + 1;
      setRetryCount(nextRetry);

      if (nextRetry < 2) {
        const promptAgain = t.did_not_catch || questionText;
        setFeedback({ type: 'warning', text: promptAgain });
        await speakLine(promptAgain);
        beginListening(nextRetry);
      } else {
        markMockDoseEscalation(activeDose.id, 'no_response');
        setFeedback({ type: 'warning', text: ui.switchToButtons });
        if (onDataChanged) await onDataChanged();
      }
    }
  };

  const handleButtonTap = async (action) => {
    if (!activeDose || submitting) return;
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
    }

    const label = action === 'yes' ? ui.yesButton : ui.notYetButton;
    setSubmitting(true);
    try {
      const res = await submitDoseResponse(activeDose.id, {
        transcript: label,
        language: languageCode,
        expected_medicine: activeDose.medicine,
        recognition_confidence: 1,
        directAction: action
      });
      setSubmitting(false);
      await handleActionResult(res, activeDose, label);
    } catch (err) {
      setSubmitting(false);
      setFeedback({ type: 'warning', text: err.message });
    }
  };

  const handleDemoPhraseTest = async (phraseText) => {
    const phrase = phraseText.trim();
    if (!phrase || !activeDose || submitting) return;
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
    }

    setTranscriptPreview(phrase);
    setSubmitting(true);
    try {
      const res = await submitDoseResponse(activeDose.id, {
        transcript: phrase,
        language: languageCode,
        expected_medicine: activeDose.medicine,
        recognition_confidence: 0.9
      });
      setSubmitting(false);
      await handleActionResult(res, activeDose, phrase);
    } catch (err) {
      setSubmitting(false);
      setFeedback({ type: 'warning', text: err.message });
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--taken-text)', marginBottom: '8px' }}>
            <CheckCircle2 size={28} strokeWidth={1.75} aria-hidden="true" />
            <span style={{ fontWeight: 600, fontSize: '20px' }}>{seniorDisplay.nativeName}</span>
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

      {(micDenied || micUnsupported) ? (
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
            <div className="retry-dots" aria-label={`Voice attempt ${retryCount + 1} of 2`}>
              <span className="retry-dot retry-dot--used" />
              <span className={`retry-dot ${retryCount >= 2 ? 'retry-dot--used' : ''}`} />
              <span className="retry-label">Try {Math.min(retryCount + 1, 2)} of 2</span>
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
          onClick={() => handleButtonTap('yes')}
          disabled={submitting}
        >
          {ui.yesButton}
        </button>
        <button
          type="button"
          className="senior-btn senior-btn--not-yet"
          onClick={() => handleButtonTap('not_yet')}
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
                  onClick={() => handleDemoPhraseTest(chip.label)}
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
                handleDemoPhraseTest(customPhrase);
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
