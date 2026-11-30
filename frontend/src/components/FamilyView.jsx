import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  MessageSquare,
  Phone,
  Printer,
  RotateCcw,
  Volume2,
  X
} from 'lucide-react';
import { resolveSeniorDisplay } from '../data/honorifics';
import { getLocaleStrings, interpolate } from '../data/localeStrings';
import { localizeMedicineName } from '../data/uiStrings';
import { formatTime12h, resetDemo, simulateReminder } from '../services/api';
import { speakText } from '../services/speech';
import { appVoice } from '../voice/appVoice';

function StatusChip({ status, labels }) {
  if (status === 'taken') {
    return (
      <span className="status-chip status-chip--taken">
        <Check size={14} strokeWidth={2} aria-hidden="true" />
        <span>{labels.statusTaken}</span>
      </span>
    );
  }
  if (status === 'missed' || status === 'no_response') {
    return (
      <span className={`status-chip status-chip--${status}`}>
        <X size={14} strokeWidth={2} aria-hidden="true" />
        <span>{status === 'no_response' ? labels.statusNoResponse : labels.statusMissed}</span>
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span className="status-chip status-chip--pending">
        <Clock size={14} strokeWidth={1.75} aria-hidden="true" />
        <span>{labels.statusPending}</span>
      </span>
    );
  }
  // Graceful fallback for any unknown status value
  return (
    <span className="status-chip status-chip--unknown">
      <Clock size={14} strokeWidth={1.75} aria-hidden="true" />
      <span>{String(status || 'Unknown')}</span>
    </span>
  );
}

const DEMO_WEEK_BASELINES = {
  'bp tablet': ['taken', 'missed', 'taken', 'taken', 'missed', 'taken'],
  'sugar tablet': ['taken', 'taken', 'taken', 'taken', 'taken', 'taken'],
  'calcium': ['taken', 'taken', 'missed', 'taken', 'taken', 'taken']
};

function getBaselineHistory(medicineName) {
  const key = String(medicineName || '').trim().toLowerCase();
  return DEMO_WEEK_BASELINES[key] || ['taken', 'taken', 'taken', 'taken', 'taken', 'taken'];
}

function buildWeeklyStats(doses) {
  let totalSlots = 0;
  let takenSlots = 0;
  let topMissedMed = null;
  let maxMissedCount = 0;

  doses.forEach((dose) => {
    const history = Array.isArray(dose.weekHistory)
      ? dose.weekHistory
      : getBaselineHistory(dose.medicine);
    const week = [...history.slice(-6), dose.status];
    totalSlots += week.length;
    takenSlots += week.filter((s) => s === 'taken').length;

    const missedCount = week.filter((s) => s === 'missed' || s === 'no_response').length;
    if (missedCount > maxMissedCount) {
      maxMissedCount = missedCount;
      topMissedMed = { medicine: dose.medicine, time: dose.time, count: missedCount };
    }
  });

  return { totalSlots, takenSlots, topMissedMed };
}

export default function FamilyView({
  senior,
  doses,
  alerts,
  summary,
  serverHealth,
  familyLanguage,
  translations,
  lastInterpret,
  onOpenSetup,
  onDataChanged,
  onDoseUpdated,
  onReminderSimulated,
  onInterpretRecorded,
  onAnnounce
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [spokenSummaryVisible, setSpokenSummaryVisible] = useState(false);
  const [callNote, setCallNote] = useState('');
  const [demoNotice, setDemoNotice] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const L = getLocaleStrings(familyLanguage).family;
  const seniorDisplay = resolveSeniorDisplay(senior, familyLanguage);
  const seniorName = seniorDisplay.nativeName || senior?.name || 'Dadi';

  const formattedToday = new Date().toLocaleDateString(familyLanguage, {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });

  const latestAlert = alerts?.[0] || null;
  const totalCount = doses.length;
  const takenCount = doses.filter((d) => d.status === 'taken').length;
  const pendingDoses = doses.filter((d) => d.status === 'pending');
  const noResponseCount = doses.filter((d) => d.status === 'no_response').length;
  const missedCount = doses.filter((d) => d.status === 'missed').length;
  const progressPct = totalCount > 0 ? Math.round((takenCount / totalCount) * 100) : 0;

  const weekly = buildWeeklyStats(doses);

  let pendingNote = '';
  if (totalCount > 0 && takenCount === totalCount) {
    pendingNote = L.allTakenNote;
  } else if (pendingDoses.length > 0) {
    const next = pendingDoses[0];
    pendingNote = interpolate(L.pendingNote, {
      time: formatTime12h(next.time),
      medicine: localizeMedicineName(next.medicine, familyLanguage)
    });
  } else if (missedCount + noResponseCount > 0) {
    pendingNote = interpolate(L.followupNote, { count: missedCount + noResponseCount });
  }

  const t = translations?.[familyLanguage] || translations?.['en-IN'];
  const summaryInSync =
    summary?.text &&
    summary?.counts?.taken === takenCount &&
    summary?.counts?.total === totalCount &&
    summary?.counts?.pending === pendingDoses.length;

  const summaryText =
    familyLanguage === 'en-IN' && summaryInSync
      ? summary.text
      : t?.family_summary
        ? interpolate(t.family_summary, {
            name: seniorName,
            taken: takenCount,
            total: totalCount,
            pending_note: pendingNote
          }).trim()
        : `${seniorName} took ${takenCount} of ${totalCount} medicines today. ${pendingNote}`.trim();

  let localizedAlertText = latestAlert?.text || '';
  if (latestAlert && familyLanguage !== 'en-IN') {
    const matchedDose = doses.find((d) => Number(d.id) === Number(latestAlert.dose_id));
    if (matchedDose) {
      const alertTemplate =
        latestAlert.kind === 'missed' || latestAlert.severity === 'red'
          ? L.missedAlertText
          : L.noResponseAlertText;
      localizedAlertText = interpolate(alertTemplate, {
        name: seniorName,
        time: formatTime12h(matchedDose.time),
        medicine: localizeMedicineName(matchedDose.medicine, familyLanguage)
      });
    }
  }

  const handleAskSummary = async () => {
    appVoice.unlock();
    setSpokenSummaryVisible(true);
    if (onAnnounce) onAnnounce(summaryText);

    await speakText(summaryText, familyLanguage, {
      onNoVoice: () => {
        if (familyLanguage !== 'en-IN') {
          speakText(summary?.text || summaryText, 'en-IN');
        }
      }
    });
  };

  const handleSimulateReminder = async () => {
    appVoice.unlock();
    setBusyAction(true);
    setDemoNotice('');
    try {
      const res = await simulateReminder();
      if (res?.dose && onDoseUpdated) onDoseUpdated(res.dose);
      if (onDataChanged) await onDataChanged();
      if (onReminderSimulated && res?.dose?.id) {
        onReminderSimulated(res.dose.id);
      }
    } catch (err) {
      // Branch on HTTP status (404 when no pending doses are left)
      setDemoNotice(
        err.status === 404
          ? err.message || 'No pending dose left to simulate. Click Reset first.'
          : err.message || 'Could not simulate reminder.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleResetDemo = async () => {
    setBusyAction(true);
    setDemoNotice('');
    try {
      await resetDemo();
      setSpokenSummaryVisible(false);
      setCallNote('');
      if (onInterpretRecorded) onInterpretRecorded(null);
      if (onDataChanged) await onDataChanged();
    } catch (err) {
      setDemoNotice(err.message || 'Could not reset demo doses.');
    } finally {
      setBusyAction(false);
    }
  };

  const sanitizedTel = (senior?.family_contact || '+919800000000').replace(/[^+\d]/g, '');

  const interpretData = lastInterpret?.interpret || null;
  const confPct = interpretData ? Math.round((interpretData.confidence || 0) * 100) : 0;

  return (
    <section className="family-view" aria-labelledby="family-heading">
      <div className="family-header-row">
        <div>
          <h2 id="family-heading" className="family-heading">
            {interpolate(L.chartHeading, { name: seniorName })}
          </h2>
          <p className="family-date">{formattedToday}</p>
        </div>

        <button
          type="button"
          className="btn-secondary no-print"
          onClick={() => window.print()}
        >
          <Printer size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>{L.printChart}</span>
        </button>
      </div>

      {totalCount > 0 && (
        <div className="progress-strip" aria-label={L.todayProgress}>
          <div className="progress-strip-top">
            <span>{L.todayProgress}</span>
            <span>
              {interpolate(L.progressCount, { taken: takenCount, total: totalCount })}
            </span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      )}

      {doses.length === 0 ? (
        <div className="state-box">
          <p style={{ margin: 0 }}>
            {interpolate(L.emptySchedule, { name: seniorName })}
          </p>
          <button type="button" className="btn-secondary" onClick={onOpenSetup}>
            <span>{L.addInSetup}</span>
          </button>
        </div>
      ) : (
        <div className="family-grid">
          {/* Left column on desktop: Medicine chart + live summary + live counts */}
          <div className="family-left">
            <div className="chart-card" role="table" aria-label={L.chartHeading}>
              {doses.map((dose, idx) => (
                <div
                  key={dose.id}
                  role="row"
                  className={`chart-row ${idx % 2 === 0 ? 'chart-row--odd' : 'chart-row--even'}`}
                >
                  <span role="cell" className="chart-time">
                    {formatTime12h(dose.time)}
                  </span>
                  <span role="cell" className="chart-medicine">
                    <span>{localizeMedicineName(dose.medicine, familyLanguage)}</span>
                  </span>
                  <span role="cell">
                    <StatusChip status={dose.status} labels={L} />
                  </span>
                </div>
              ))}
            </div>

            {summaryText && <p className="family-summary-line">{summaryText}</p>}

            <div className="weekly-card">
              <div className="weekly-card-head">
                <span className="weekly-title">{L.weeklyTitle}</span>
                <span className="weekly-ratio">
                  {interpolate(L.weeklyRatio, {
                    taken: weekly.takenSlots,
                    total: weekly.totalSlots
                  })}
                </span>
              </div>

              <div className="weekly-rows">
                {doses.map((dose) => {
                  const history = Array.isArray(dose.weekHistory)
                    ? dose.weekHistory
                    : getBaselineHistory(dose.medicine);
                  const sevenDays = [...history.slice(-6), dose.status];
                  const medDisplay = localizeMedicineName(dose.medicine, familyLanguage);
                  return (
                    <div key={dose.id} className="weekly-med-row">
                      <span className="weekly-med-name">{medDisplay}</span>
                      <div className="weekly-dots" aria-label={`${medDisplay} 7 day history`}>
                        {sevenDays.map((st, dayIdx) => (
                          <span
                            key={dayIdx}
                            className={`week-dot week-dot--${st}`}
                            title={dayIdx === 6 ? `Today (live): ${st}` : `Day -${6 - dayIdx}: ${st}`}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {weekly.topMissedMed && weekly.topMissedMed.count > 0 && (
                <p className="weekly-insight">
                  {interpolate(L.weeklyInsight, {
                    time: formatTime12h(weekly.topMissedMed.time),
                    medicine: localizeMedicineName(weekly.topMissedMed.medicine, familyLanguage),
                    count: weekly.topMissedMed.count
                  })}
                </p>
              )}
              <p className="weekly-baseline-note">
                Last dot = live today status · First 6 dots = demo baseline
              </p>
            </div>
          </div>

          {/* Right column on desktop (stacks ABOVE chart on mobile): Alert card, Ask button, Demo tools */}
          <div className="family-right">
            {latestAlert ? (
              <div className="alert-card" role="alert">
                <div className="alert-body">
                  <AlertTriangle
                    size={20}
                    strokeWidth={1.75}
                    className="alert-icon"
                    aria-hidden="true"
                  />
                  <p className="alert-text">{localizedAlertText}</p>
                </div>

                {alerts.length > 1 && (
                  <p className="sms-preview" style={{ margin: 0 }}>
                    +{alerts.length - 1} earlier alert{alerts.length > 2 ? 's' : ''} today
                  </p>
                )}

                <div className="sms-preview">
                  <MessageSquare size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>{interpolate(L.smsPreview, { text: localizedAlertText })}</span>
                </div>

                <a
                  href={`tel:${sanitizedTel}`}
                  className="btn-secondary no-print"
                  onClick={() =>
                    setCallNote(
                      interpolate(L.callingNote, {
                        name: seniorName,
                        contact: senior?.family_contact || 'Demo'
                      })
                    )
                  }
                >
                  <Phone size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>{interpolate(L.callSenior, { name: seniorName })}</span>
                </a>
                {callNote && (
                  <p style={{ margin: 0, fontSize: '14px', color: 'var(--clay-text)' }}>
                    {callNote}
                  </p>
                )}
              </div>
            ) : (
              <div className="alert-card alert-card--calm">
                <p className="alert-text" style={{ color: 'var(--text-muted)' }}>
                  {interpolate(L.noAlerts, { name: seniorName })}
                </p>
              </div>
            )}

            <button
              type="button"
              className="btn-primary no-print"
              onClick={handleAskSummary}
            >
              <Volume2 size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>
                {interpolate(L.askButton, {
                  name: seniorName,
                  possessive: seniorDisplay.pronounPossessive
                })}
              </span>
            </button>

            {spokenSummaryVisible && summaryText && (
              <div className="spoken-answer-box" role="status">
                {summaryText}
              </div>
            )}

            <div className="drawer-panel no-print">
              <button
                type="button"
                className="drawer-trigger"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen((prev) => !prev)}
              >
                <span>{L.demoDrawer}</span>
                {drawerOpen ? (
                  <ChevronUp size={18} strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>

              {drawerOpen && (
                <div className="drawer-content">
                  {serverHealth && (
                    <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}>
                      Server status: Connected ·{' '}
                      {serverHealth.demoMode ? 'DEMO_MODE ON (seconds)' : 'Normal schedule'}
                    </p>
                  )}

                  <div className="drawer-actions">
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleSimulateReminder}
                      disabled={busyAction}
                    >
                      {L.simulateReminder}
                    </button>

                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleResetDemo}
                      disabled={busyAction}
                    >
                      <RotateCcw size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>{L.resetBtn}</span>
                    </button>
                  </div>

                  {demoNotice && (
                    <p className="voice-brain-reason" role="status">
                      {demoNotice}
                    </p>
                  )}

                  {interpretData && (
                    <div className="voice-brain-card" aria-label={L.voiceBrainTitle}>
                      <div className="voice-brain-head">
                        <strong>{L.voiceBrainTitle}</strong>
                        <span className={`intent-badge intent-badge--${interpretData.intent}`}>
                          {interpretData.intent || 'unknown'}
                        </span>
                      </div>
                      <p className="voice-brain-line">
                        &ldquo;{lastInterpret.transcript}&rdquo;
                      </p>
                      <div className="confidence-row">
                        <span>{interpolate(L.confidenceLabel, { pct: confPct })}</span>
                        <div className="confidence-track">
                          <div
                            className="confidence-fill"
                            style={{ width: `${Math.min(100, confPct)}%` }}
                          />
                          <span className="confidence-threshold" title="0.75 threshold" />
                        </div>
                      </div>
                      {interpretData.message && (
                        <p className="voice-brain-reason">{interpretData.message}</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
