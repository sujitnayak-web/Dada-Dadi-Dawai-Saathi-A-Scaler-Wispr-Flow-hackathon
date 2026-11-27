import { ClipboardList, Globe } from 'lucide-react';
import { getLanguageMeta } from '../data/languages';
import { getLocaleStrings } from '../data/localeStrings';

export default function Header({
  mode,
  onChangeMode,
  languageCode,
  onOpenLanguagePicker,
  onOpenSetup,
  showModeToggle = true
}) {
  const langMeta = getLanguageMeta(languageCode);
  const L = getLocaleStrings(languageCode).header;

  return (
    <header className="app-header">
      <h1 className="brand-title">{L.appName}</h1>

      <div className="header-controls">
        {mode !== 'senior' && mode !== 'language' && (
          <button
            type="button"
            className={`setup-pill ${mode === 'setup' ? 'setup-pill--active' : ''}`}
            onClick={onOpenSetup}
            aria-label={L.medicineSetup}
          >
            <ClipboardList size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>{L.medicineSetup}</span>
          </button>
        )}

        {mode !== 'language' && (
          <button
            type="button"
            className="lang-pill"
            onClick={onOpenLanguagePicker}
            aria-label={`Change language (${langMeta.englishName})`}
          >
            <Globe size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>{langMeta.nativeName}</span>
          </button>
        )}

        {showModeToggle && (
          <div className="segmented-toggle" role="tablist" aria-label="View mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'senior'}
              className={`segmented-btn ${mode === 'senior' ? 'segmented-btn--active' : ''}`}
              onClick={() => onChangeMode('senior')}
            >
              {L.seniorTab}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'family'}
              className={`segmented-btn ${mode === 'family' ? 'segmented-btn--active' : ''}`}
              onClick={() => onChangeMode('family')}
            >
              {L.familyTab}
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
