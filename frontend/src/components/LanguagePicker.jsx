import { useEffect } from 'react';
import { Check } from 'lucide-react';
import { HONORIFICS_BY_LANGUAGE } from '../data/honorifics';
import { SUPPORTED_LANGUAGES } from '../data/languages';
import { getLocaleStrings } from '../data/localeStrings';
import { stopSpeaking } from '../services/speech';
import { appVoice } from '../voice/appVoice';

export default function LanguagePicker({
  pickerTarget = 'senior',
  uiLanguage = 'en-IN',
  selectedLanguage,
  selectedRole,
  onSelectLanguage,
  onSelectRole,
  onDone
}) {
  const L = getLocaleStrings(uiLanguage).picker;
  const honorific =
    HONORIFICS_BY_LANGUAGE[selectedLanguage] || HONORIFICS_BY_LANGUAGE['hi-IN'];

  useEffect(() => {
    return () => {
      appVoice.stop();
      stopSpeaking();
    };
  }, []);

  const handleSelect = (lang) => {
    appVoice.unlock();
    appVoice.stop();
    stopSpeaking();
    onSelectLanguage(lang.code);
    if (pickerTarget === 'senior') {
      const entry = HONORIFICS_BY_LANGUAGE[lang.code];
      const elderWord =
        selectedRole === 'grandfather' ? entry?.grandfather?.native : entry?.grandmother?.native;
      appVoice.say(lang.code, 'greeting', {
        fallbackText: elderWord ? `${lang.nativeName}, ${elderWord}` : lang.nativeName
      });
    } else {
      appVoice.say(lang.code, 'greeting', { fallbackText: lang.nativeName });
    }
  };

  return (
    <section className="picker-wrap" aria-labelledby="picker-title">
      <div>
        <h2 id="picker-title" className="picker-heading">
          {pickerTarget === 'family' ? L.titleFamily : L.titleSenior}
        </h2>
        <p className="picker-sub">
          {pickerTarget === 'family' ? L.subFamily : L.subSenior}
        </p>
      </div>

      {pickerTarget === 'senior' && (
        <div className="persona-bar" role="radiogroup" aria-label="Elder relation">
          <button
            type="button"
            role="radio"
            aria-checked={selectedRole !== 'grandfather'}
            className={`persona-pill ${selectedRole !== 'grandfather' ? 'persona-pill--active' : ''}`}
            onClick={() => onSelectRole('grandmother')}
          >
            <span className="persona-native">{honorific.grandmother.native}</span>
            <span className="persona-sub">
              {honorific.grandmother.roman} · {L.grandmother}
            </span>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={selectedRole === 'grandfather'}
            className={`persona-pill ${selectedRole === 'grandfather' ? 'persona-pill--active' : ''}`}
            onClick={() => onSelectRole('grandfather')}
          >
            <span className="persona-native">{honorific.grandfather.native}</span>
            <span className="persona-sub">
              {honorific.grandfather.roman} · {L.grandfather}
            </span>
          </button>
        </div>
      )}

      <div className="language-grid" role="radiogroup" aria-label="Supported languages">
        {SUPPORTED_LANGUAGES.map((lang) => {
          const isSelected = lang.code === selectedLanguage;
          const entry = HONORIFICS_BY_LANGUAGE[lang.code];
          const localElder =
            selectedRole === 'grandfather'
              ? `${entry?.grandfather?.native} (${entry?.grandfather?.roman})`
              : `${entry?.grandmother?.native} (${entry?.grandmother?.roman})`;

          return (
            <button
              key={lang.code}
              type="button"
              role="radio"
              aria-checked={isSelected}
              className={`language-card ${isSelected ? 'language-card--selected' : ''}`}
              onClick={() => handleSelect(lang)}
            >
              <div className="language-card-top">
                <span className="language-native">{lang.nativeName}</span>
                {isSelected && (
                  <Check
                    size={20}
                    strokeWidth={1.75}
                    className="language-check"
                    aria-hidden="true"
                  />
                )}
              </div>
              <span className="language-english">{lang.englishName}</span>
              {pickerTarget === 'senior' && (
                <span className="language-elder-hint">{localElder}</span>
              )}
            </button>
          );
        })}
      </div>

      <div>
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            appVoice.unlock();
            onDone();
          }}
        >
          {L.continueBtn}
        </button>
      </div>
    </section>
  );
}
