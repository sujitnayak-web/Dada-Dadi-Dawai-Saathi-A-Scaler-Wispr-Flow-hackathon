import { useEffect, useRef, useState } from 'react';
import { Check, FileUp, Plus, Sparkles, Trash2 } from 'lucide-react';
import { HONORIFICS_BY_LANGUAGE } from '../data/honorifics';
import { SUPPORTED_LANGUAGES } from '../data/languages';
import { getLocaleStrings, interpolate } from '../data/localeStrings';
import { localizeMedicineName } from '../data/uiStrings';
import { updateSeniorSetup } from '../services/api';
import {
  DEFAULT_TIMES_BY_FREQUENCY,
  SAMPLE_PRESCRIPTIONS,
  TIME_SLOT_PRESETS,
  expandMedicineGroupsToDoses,
  extractPrescriptionFromFile,
  groupDosesForSetup,
  parsePrescriptionText
} from '../services/prescriptionParser';

const QUICK_MEDICINES = [
  { medicine: 'BP tablet', doseAmount: '1 tablet', times: ['08:00'] },
  { medicine: 'Sugar tablet', doseAmount: '1 tablet', times: ['13:00'] },
  { medicine: 'Calcium', doseAmount: '1 tablet', times: ['21:00'] },
  { medicine: 'Thyroid tablet', doseAmount: '1 tablet', times: ['07:00'] },
  { medicine: 'Vitamin D', doseAmount: '1 capsule', times: ['14:00'] }
];

const DOSE_AMOUNT_SUGGESTIONS = [
  '1 tablet',
  '1/2 tablet',
  '2 tablets',
  '1 capsule',
  '5 ml',
  '10 ml'
];

const PRESET_VALUES = new Set(TIME_SLOT_PRESETS.map((p) => p.value));

export default function SetupView({
  senior,
  familyLanguage,
  seniorLanguage,
  onSaved,
  onCancel
}) {
  const L = getLocaleStrings(familyLanguage).setup;
  const LP = getLocaleStrings(familyLanguage).picker;
  const LT = getLocaleStrings(familyLanguage).timePresets;

  const [role, setRole] = useState(senior?.role || 'grandmother');
  const [name, setName] = useState(senior?.name || 'Dadi');
  const [targetSeniorLang, setTargetSeniorLang] = useState(
    seniorLanguage || senior?.language_code || 'hi-IN'
  );
  const [familyContact, setFamilyContact] = useState(
    senior?.family_contact || '+91 98000 00000 (Demo)'
  );
  const [medicines, setMedicines] = useState(() =>
    groupDosesForSetup(senior?.medicines || [])
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');

  // Upload Prescription state
  const [rxText, setRxText] = useState('');
  const [rxPreviewUrl, setRxPreviewUrl] = useState('');
  const [rxScanning, setRxScanning] = useState(false);
  const [rxProgress, setRxProgress] = useState(0);
  const [rxMessage, setRxMessage] = useState('');
  const [rxExtracted, setRxExtracted] = useState([]);
  const [rxApplyMode, setRxApplyMode] = useState('addon'); // 'addon' | 'reset'
  const [showCustomTimeSlots, setShowCustomTimeSlots] = useState({});

  const fileInputRef = useRef(null);

  useEffect(() => {
    return () => {
      if (rxPreviewUrl) URL.revokeObjectURL(rxPreviewUrl);
    };
  }, [rxPreviewUrl]);

  // Persona cards strictly follow the Family view language;
  // Senior's voice language is configured in the dropdown below.
  const familyHonorific =
    HONORIFICS_BY_LANGUAGE[familyLanguage] || HONORIFICS_BY_LANGUAGE['en-IN'];
  const seniorHonorific =
    HONORIFICS_BY_LANGUAGE[targetSeniorLang] || HONORIFICS_BY_LANGUAGE['hi-IN'];

  const handleSelectRole = (nextRole) => {
    setRole(nextRole);
    if (nextRole === 'grandmother') {
      setName(familyHonorific.grandmother.roman);
    } else if (nextRole === 'grandfather') {
      setName(familyHonorific.grandfather.roman);
    }
  };

  const handleAddRow = (preset = null) => {
    setMedicines((prev) => [
      ...prev,
      {
        id: `group-${Date.now()}-${prev.length}`,
        medicine: preset ? preset.medicine : '',
        doseAmount: preset ? preset.doseAmount : '1 tablet',
        times: preset ? [...preset.times] : ['08:00'],
        doseIds: []
      }
    ]);
  };

  const handleRemoveRow = (index) => {
    setMedicines((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleGroupFieldChange = (index, field, value) => {
    setMedicines((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
  };

  const handleFrequencyChange = (index, freqNum) => {
    const count = Math.max(1, Math.min(4, Number(freqNum) || 1));
    const defaults = DEFAULT_TIMES_BY_FREQUENCY[count] || ['08:00'];

    setMedicines((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const nextTimes = Array.from({ length: count }, (_, slotIdx) => {
          return row.times[slotIdx] || defaults[slotIdx] || '08:00';
        });
        return { ...row, times: nextTimes };
      })
    );
  };

  const handleSlotTimeChange = (medIdx, slotIdx, nextVal) => {
    const slotKey = `${medIdx}-${slotIdx}`;
    if (nextVal === '__custom__') {
      setShowCustomTimeSlots((prev) => ({ ...prev, [slotKey]: true }));
      return;
    }

    setShowCustomTimeSlots((prev) => ({ ...prev, [slotKey]: false }));
    setMedicines((prev) =>
      prev.map((row, idx) => {
        if (idx !== medIdx) return row;
        const nextTimes = row.times.map((t, s) => (s === slotIdx ? nextVal : t));
        return { ...row, times: nextTimes };
      })
    );
  };

  const handleCustomTimeInput = (medIdx, slotIdx, timeVal) => {
    setMedicines((prev) =>
      prev.map((row, idx) => {
        if (idx !== medIdx) return row;
        const nextTimes = row.times.map((t, s) => (s === slotIdx ? timeVal : t));
        return { ...row, times: nextTimes };
      })
    );
  };

  const handlePrescriptionFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setRxMessage('');
    setStatusNotice('');
    if (rxPreviewUrl) {
      URL.revokeObjectURL(rxPreviewUrl);
      setRxPreviewUrl('');
    }
    if (file.type.startsWith('image/')) {
      setRxPreviewUrl(URL.createObjectURL(file));
    }

    setRxScanning(true);
    setRxProgress(0);
    const result = await extractPrescriptionFromFile(file, {
      onProgress: (pct) => setRxProgress(pct)
    });
    setRxScanning(false);

    if (result.rawText) setRxText(result.rawText);
    setRxExtracted(result.items || []);
    setRxMessage(result.message || '');
    e.target.value = '';
  };

  const handleParseText = (textToParse = rxText) => {
    setRxMessage('');
    const items = parsePrescriptionText(textToParse);
    setRxExtracted(items);
    if (items.length > 0) {
      setRxMessage(interpolate(L.reviewTitle, { count: items.length }));
    } else {
      setRxMessage(L.pastePlaceholder);
    }
  };

  const handleLoadSample = (sample) => {
    setRxText(sample.text);
    handleParseText(sample.text);
  };

  const handleExtractedEdit = (idx, field, value) => {
    setRxExtracted((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveExtracted = (idx) => {
    setRxExtracted((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleApplyPrescription = () => {
    const valid = rxExtracted
      .filter((item) => item.medicine.trim())
      .map((item, idx) => ({
        id: `rx-group-${Date.now()}-${idx}`,
        medicine: item.medicine.trim(),
        doseAmount: item.doseAmount || '1 tablet',
        times: item.times && item.times.length > 0 ? [...item.times] : ['08:00'],
        doseIds: []
      }));

    if (valid.length === 0) return;

    if (rxApplyMode === 'reset') {
      setMedicines(valid);
      setStatusNotice(interpolate(L.appliedResetNotice, { count: valid.length }));
    } else {
      setMedicines((prev) => [...prev, ...valid]);
      setStatusNotice(interpolate(L.appliedAddonNotice, { count: valid.length }));
    }

    setRxExtracted([]);
    setRxMessage('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const expanded = expandMedicineGroupsToDoses(medicines);
    if (role === 'custom' && !name.trim()) {
      setError(L.errName);
      return;
    }
    if (expanded.length === 0) {
      setError(L.errMeds);
      return;
    }

    const resolvedName =
      role === 'grandmother'
        ? seniorHonorific.grandmother.roman
        : role === 'grandfather'
          ? seniorHonorific.grandfather.roman
          : name.trim();

    setSaving(true);
    try {
      await updateSeniorSetup({
        name: resolvedName,
        role,
        language_code: targetSeniorLang,
        family_contact: familyContact.trim(),
        medicines: expanded
      });
      await onSaved(targetSeniorLang, role);
    } catch (err) {
      setError(err.message || 'Could not save schedule.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="family-view" aria-labelledby="setup-heading">
      <div>
        <h2 id="setup-heading" className="family-heading">
          {L.heading}
        </h2>
        <p className="family-date">{L.subtitle}</p>
      </div>

      {/* Upload Prescription Panel */}
      <div className="rx-upload-box">
        <div className="rx-upload-head">
          <div>
            <h3 className="rx-title">{L.uploadTitle}</h3>
            <p className="rx-sub">{L.uploadSub}</p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.txt,.csv,.pdf"
            className="sr-only"
            onChange={handlePrescriptionFile}
          />
          <button
            type="button"
            className="btn-secondary"
            onClick={() => fileInputRef.current?.click()}
            disabled={rxScanning}
          >
            <FileUp size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>
              {rxScanning
                ? interpolate(L.scanning, { pct: rxProgress })
                : L.uploadBtn}
            </span>
          </button>
        </div>

        {rxPreviewUrl && (
          <img
            src={rxPreviewUrl}
            alt="Uploaded prescription preview"
            className="rx-preview-img"
          />
        )}

        <div className="field-group">
          <label htmlFor="rx-paste-box" className="rx-label">
            {L.pasteLabel}
          </label>
          <textarea
            id="rx-paste-box"
            rows={3}
            className="text-input rx-textarea"
            value={rxText}
            onChange={(e) => setRxText(e.target.value)}
            placeholder={L.pastePlaceholder}
          />
          <div className="chip-wrap">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => handleParseText(rxText)}
              disabled={!rxText.trim() || rxScanning}
            >
              <Sparkles size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>{L.detectBtn}</span>
            </button>

            <button
              type="button"
              className="phrase-chip"
              onClick={() => handleLoadSample(SAMPLE_PRESCRIPTIONS[0])}
            >
              {L.sample1}
            </button>
            <button
              type="button"
              className="phrase-chip"
              onClick={() => handleLoadSample(SAMPLE_PRESCRIPTIONS[1])}
            >
              {L.sample2}
            </button>
          </div>
        </div>

        {rxMessage && (
          <p className="rx-status-msg" role="status">
            {rxMessage}
          </p>
        )}

        {rxExtracted.length > 0 && (
          <div className="rx-review-card">
            <div className="rx-review-head">
              <strong>{interpolate(L.reviewTitle, { count: rxExtracted.length })}</strong>
            </div>

            <div className="rx-extracted-list">
              {rxExtracted.map((item, idx) => (
                <div key={item.id} className="rx-extracted-row">
                  <input
                    type="text"
                    className="text-input"
                    aria-label={`Extracted medicine ${idx + 1}`}
                    value={item.medicine}
                    onChange={(e) => handleExtractedEdit(idx, 'medicine', e.target.value)}
                  />
                  <input
                    type="text"
                    className="text-input"
                    aria-label={`Extracted dose ${idx + 1}`}
                    value={item.doseAmount}
                    onChange={(e) => handleExtractedEdit(idx, 'doseAmount', e.target.value)}
                  />
                  <span className="rx-times-badge">
                    {item.times.length}× ({item.times.join(', ')})
                  </span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => handleRemoveExtracted(idx)}
                    aria-label={`Remove extracted medicine ${idx + 1}`}
                  >
                    <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>

            <div className="field-group">
              <span className="rx-label">{L.applyQuestion}</span>
              <div className="rx-mode-grid" role="radiogroup" aria-label="Prescription apply mode">
                <button
                  type="button"
                  role="radio"
                  aria-checked={rxApplyMode === 'addon'}
                  className={`rx-mode-card ${rxApplyMode === 'addon' ? 'rx-mode-card--active' : ''}`}
                  onClick={() => setRxApplyMode('addon')}
                >
                  <div className="rx-mode-top">
                    <strong>{L.addonTitle}</strong>
                    {rxApplyMode === 'addon' && <Check size={16} strokeWidth={2} />}
                  </div>
                  <span>{L.addonSub}</span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={rxApplyMode === 'reset'}
                  className={`rx-mode-card ${rxApplyMode === 'reset' ? 'rx-mode-card--active' : ''}`}
                  onClick={() => setRxApplyMode('reset')}
                >
                  <div className="rx-mode-top">
                    <strong>{L.resetTitle}</strong>
                    {rxApplyMode === 'reset' && <Check size={16} strokeWidth={2} />}
                  </div>
                  <span>{L.resetSub}</span>
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-primary"
                style={{ flex: 1 }}
                onClick={handleApplyPrescription}
              >
                {rxApplyMode === 'reset' ? L.applyResetBtn : L.applyAddonBtn}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setRxExtracted([]);
                  setRxMessage('');
                }}
              >
                {L.discardBtn}
              </button>
            </div>
          </div>
        )}
      </div>

      {statusNotice && (
        <div className="spoken-answer-box" role="status">
          {statusNotice}
        </div>
      )}

      <form className="setup-card" onSubmit={handleSubmit}>
        <div className="field-group">
          <span className="field-label">{L.whoFor}</span>
          <div className="persona-bar" role="radiogroup" aria-label="Senior relation">
            <button
              type="button"
              role="radio"
              aria-checked={role === 'grandmother'}
              className={`persona-pill ${role === 'grandmother' ? 'persona-pill--active' : ''}`}
              onClick={() => handleSelectRole('grandmother')}
            >
              <span className="persona-native">{familyHonorific.grandmother.native}</span>
              <span className="persona-sub">{LP.grandmother}</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={role === 'grandfather'}
              className={`persona-pill ${role === 'grandfather' ? 'persona-pill--active' : ''}`}
              onClick={() => handleSelectRole('grandfather')}
            >
              <span className="persona-native">{familyHonorific.grandfather.native}</span>
              <span className="persona-sub">{LP.grandfather}</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={role === 'custom'}
              className={`persona-pill ${role === 'custom' ? 'persona-pill--active' : ''}`}
              onClick={() => handleSelectRole('custom')}
            >
              <span className="persona-native">{L.customOption}</span>
              <span className="persona-sub">{L.customSub}</span>
            </button>
          </div>
        </div>

        {role === 'custom' && (
          <div className="field-group">
            <label htmlFor="senior-name" className="field-label">
              {L.seniorNameLabel}
            </label>
            <input
              id="senior-name"
              type="text"
              className="text-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Baba / Kamla"
              required
            />
          </div>
        )}

        <div className="field-group">
          <label htmlFor="senior-lang" className="field-label">
            {L.seniorLangLabel}
          </label>
          <select
            id="senior-lang"
            className="select-input"
            value={targetSeniorLang}
            onChange={(e) => setTargetSeniorLang(e.target.value)}
          >
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.nativeName} — {lang.englishName}
              </option>
            ))}
          </select>
        </div>

        <div className="field-group">
          <label htmlFor="family-contact" className="field-label">
            {L.familyContactLabel}
          </label>
          <input
            id="family-contact"
            type="text"
            className="text-input"
            value={familyContact}
            onChange={(e) => setFamilyContact(e.target.value)}
          />
        </div>

        <div className="field-group">
          <span className="field-label">{L.medsSectionLabel}</span>
          <datalist id="dose-amount-options">
            {DOSE_AMOUNT_SUGGESTIONS.map((opt) => (
              <option key={opt} value={opt} />
            ))}
          </datalist>

          {medicines.map((row, idx) => {
            const dosesPerDay = row.times?.length || 1;

            return (
              <div key={row.id} className="med-group-card">
                <div className="med-group-top">
                  <div className="field-group" style={{ flex: 2, minWidth: '150px' }}>
                    <label htmlFor={`med-name-${idx}`} className="rx-label">
                      {interpolate(L.medicineLabel, { n: idx + 1 })}
                    </label>
                    <input
                      id={`med-name-${idx}`}
                      type="text"
                      className="text-input"
                      value={row.medicine}
                      onChange={(e) => handleGroupFieldChange(idx, 'medicine', e.target.value)}
                      placeholder="e.g. BP tablet"
                      required
                    />
                  </div>

                  <div className="field-group" style={{ flex: 1, minWidth: '120px' }}>
                    <label htmlFor={`med-dose-${idx}`} className="rx-label">
                      {L.doseLabel}
                    </label>
                    <input
                      id={`med-dose-${idx}`}
                      type="text"
                      list="dose-amount-options"
                      className="text-input"
                      value={row.doseAmount || '1 tablet'}
                      onChange={(e) => handleGroupFieldChange(idx, 'doseAmount', e.target.value)}
                      placeholder="1 tablet"
                    />
                  </div>

                  <div className="field-group" style={{ minWidth: '150px' }}>
                    <label htmlFor={`med-freq-${idx}`} className="rx-label">
                      {L.dosesPerDayLabel}
                    </label>
                    <select
                      id={`med-freq-${idx}`}
                      className="select-input"
                      value={dosesPerDay}
                      onChange={(e) => handleFrequencyChange(idx, e.target.value)}
                    >
                      {[1, 2, 3, 4].map((count) => (
                        <option key={count} value={count}>
                          {interpolate(L.doseCountOption, { n: count })}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    className="icon-btn"
                    style={{ alignSelf: 'flex-end' }}
                    onClick={() => handleRemoveRow(idx)}
                    aria-label={`Remove medicine ${idx + 1}`}
                  >
                    <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>

                <div className="dose-slots-grid">
                  {row.times.map((slotTime, slotIdx) => {
                    const slotKey = `${idx}-${slotIdx}`;
                    const isCustom =
                      Boolean(showCustomTimeSlots[slotKey]) || !PRESET_VALUES.has(slotTime);
                    const selectValue = isCustom ? '__custom__' : slotTime;

                    return (
                      <div key={slotKey} className="dose-slot-row">
                        <label htmlFor={`slot-${slotKey}`} className="dose-slot-label">
                          {dosesPerDay > 1
                            ? interpolate(L.doseNTimeLabel, { n: slotIdx + 1 })
                            : L.reminderTimeLabel}
                        </label>
                        <div className="dose-slot-inputs">
                          <select
                            id={`slot-${slotKey}`}
                            className="select-input"
                            style={{ flex: 1 }}
                            value={selectValue}
                            onChange={(e) => handleSlotTimeChange(idx, slotIdx, e.target.value)}
                          >
                            {TIME_SLOT_PRESETS.map((preset) => (
                              <option key={preset.value} value={preset.value}>
                                {LT[preset.value] || preset.label}
                              </option>
                            ))}
                            <option value="__custom__">{L.customTimeOption}</option>
                          </select>

                          {isCustom && (
                            <input
                              type="time"
                              className="text-input"
                              aria-label={`Custom time for dose ${slotIdx + 1}`}
                              value={slotTime}
                              onChange={(e) =>
                                handleCustomTimeInput(idx, slotIdx, e.target.value)
                              }
                              required
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className="chip-wrap">
            <button type="button" className="btn-secondary" onClick={() => handleAddRow()}>
              <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>{L.addMedBtn}</span>
            </button>
            {QUICK_MEDICINES.map((preset) => (
              <button
                key={preset.medicine}
                type="button"
                className="phrase-chip"
                onClick={() => handleAddRow(preset)}
              >
                + {localizeMedicineName(preset.medicine, familyLanguage)}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="state-box state-box--error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <button type="submit" className="btn-primary" style={{ flex: 1 }} disabled={saving}>
            {saving ? L.savingBtn : L.saveBtn}
          </button>
          <button type="button" className="btn-secondary" onClick={onCancel}>
            {L.cancelBtn}
          </button>
        </div>
      </form>
    </section>
  );
}
