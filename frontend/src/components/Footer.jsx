export default function Footer({ mode, languageCode, translations }) {
  const disclaimerText =
    translations?.[languageCode]?.disclaimer || 'Reminder tool only, not medical advice.';

  return (
    <footer className={`app-footer ${mode === 'senior' ? 'app-footer--senior' : ''}`}>
      <span>{disclaimerText}</span>
    </footer>
  );
}
