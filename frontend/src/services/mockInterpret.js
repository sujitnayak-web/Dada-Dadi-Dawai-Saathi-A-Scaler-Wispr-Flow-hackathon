// In-browser mock interpret function matching the shared contract from Prompt 2.
// Used ONLY when VITE_USE_MOCK=true; when connected to backend, POST /api/doses/:id/response runs ./interpret.

const MEDICAL_PATTERNS = [
  /should i/i,
  /can i skip/i,
  /two tablets/i,
  /double dose/i,
  /feel dizzy/i,
  /dizzy/i,
  /side effect/i,
  /chest pain/i,
  /headache/i,
  /doctor/i,
  /चक्कर/,
  /दो गोली/,
  /छोड़ दूं/,
  /छोड़ सकता/,
  /साइड इफेक्ट/,
  /डॉक्टर/
];

const INDIC_BOUNDARY_NEGATIONS = [
  'नहीं',
  'अभी नहीं',
  'बाद में',
  'मत',
  'ना',
  'ଏବେ ନୁହେଁ',
  'ନୁହେଁ',
  'ନାହିଁ',
  'હજી નહીં',
  'નહીં',
  'ના',
  'अजून नाही',
  'नाही',
  'இன்னும் இல்லை',
  'இல்லை',
  'ಇನ್ನೂ ಇಲ್ಲ',
  'ಇಲ್ಲ',
  'ఇంకా లేదు',
  'లేదు',
  'এখনো না',
  'না',
  'ഇതുവരെ ഇല്ല',
  'ഇല്ല',
  'ਅਜੇ ਨਹੀਂ',
  'ਨਹੀਂ'
];

const INDIC_BOUNDARY_YES = [
  'हाँ',
  'हां',
  'जी',
  'ले ली',
  'खा ली',
  'हो गया',
  'ହଁ',
  'ହାଁ',
  'ଖାଇଛି',
  'ખાય',
  'હા',
  'લીધી',
  'हो',
  'घेतली',
  'ஆம்',
  'எடுத்தேன்',
  'అవును',
  'వేసుకున్నా',
  'হ্যাঁ',
  'খেয়েছি',
  'ಹೌದು',
  'ತೆಗೆದುಕೊಂಡೆ',
  'അതെ',
  'കഴിച്ചു',
  'ਹਾਂ',
  'ਲੈ ਲਈ'
];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesIndicPhrase(text, phrases) {
  return phrases.some((phrase) => {
    const re = new RegExp(`(?:^|[\\s,।.!?])${escapeRegex(phrase)}(?=$|[\\s,।.!?])`, 'u');
    return re.test(text);
  });
}

const NEGATION_PATTERNS = [
  /\bnot yet\b/i,
  /\bnot\b/i,
  /\bno\b/i,
  /\bnope\b/i,
  /\bnever\b/i,
  /\blater\b/i,
  /\bdid not\b/i,
  /\bdidn'?t\b/i,
  /\bdon'?t\b/i,
  /\bhaven'?t\b/i,
  /\bnot taken\b/i,
  /\bnahi\b/i,
  /\bnahin\b/i,
  /\bnaa?\b/i,
  /\babhi nahi\b/i,
  /\bbaad mein\b/i,
  /\bnahi li\b/i,
  /\bli nahi\b/i,
  /\bkhaai nahi\b/i
];

const YES_PATTERNS = [
  /\byes\b/i,
  /\byeah\b/i,
  /\byep\b/i,
  /\btaken\b/i,
  /\btook it\b/i,
  /\bdone\b/i,
  /\bhaan\b/i,
  /\bha\b/i,
  /\bji\b/i,
  /\bho gaya\b/i,
  /\bkha li\b/i,
  /\ble li\b/i,
  /\bavunu\b/i,
  /\baam\b/i,
  /\bathe\b/i,
  /\bhou\b/i,
  /\bsari\b/i
];

const MEDICINE_KEYWORDS = [
  { canonical: 'BP tablet', regex: /\b(bp|blood pressure|pressure)\b|बीपी|ବିପି|બીપી|बीपी/i },
  { canonical: 'Sugar tablet', regex: /\b(sugar|diabetes|glucose)\b|शुगर|ସୁଗାର|શુગર/i },
  { canonical: 'Calcium', regex: /\b(calcium|bone|vitamin)\b|कैल्शियम|କ୍ୟାଲସିୟମ୍|કેલ્શિયમ|कॅल्शियम/i }
];

function detectMedicine(text) {
  for (const item of MEDICINE_KEYWORDS) {
    if (item.regex.test(text)) return item.canonical;
  }
  return null;
}

export function mockInterpret({
  transcript = '',
  language = 'en-IN',
  expected_medicine = null,
  recognition_confidence = 0.85
}) {
  const normalized = String(transcript || '').normalize('NFC').trim();
  const recConf = typeof recognition_confidence === 'number' ? recognition_confidence : 0.85;

  if (!normalized) {
    return {
      intent: 'unclear',
      confidence: 0.1,
      followup_needed: true,
      medicine_mentioned: null,
      language_detected: language,
      reason: 'Empty transcript'
    };
  }

  if (MEDICAL_PATTERNS.some((re) => re.test(normalized))) {
    return {
      intent: 'medical_question',
      confidence: 0.92,
      followup_needed: false,
      medicine_mentioned: detectMedicine(normalized),
      language_detected: language,
      reason: 'Detected medical question or symptom phrase; redirecting safely.'
    };
  }

  const medicineMentioned = detectMedicine(normalized);
  const hasNegation =
    NEGATION_PATTERNS.some((re) => re.test(normalized)) ||
    matchesIndicPhrase(normalized, INDIC_BOUNDARY_NEGATIONS);
  const hasYes =
    YES_PATTERNS.some((re) => re.test(normalized)) ||
    matchesIndicPhrase(normalized, INDIC_BOUNDARY_YES);

  // Negation + medicine mismatch (e.g., "haan but not the BP one")
  if (hasYes && hasNegation) {
    const mismatch =
      expected_medicine &&
      medicineMentioned &&
      medicineMentioned.toLowerCase() !== expected_medicine.toLowerCase();

    return {
      intent: 'unclear',
      confidence: 0.35,
      followup_needed: true,
      medicine_mentioned: medicineMentioned,
      language_detected: language,
      reason: mismatch
        ? `Mixed yes/no with another medicine (${medicineMentioned}); asking follow-up.`
        : 'Both affirmative and negation detected in same phrase; staying safe as unclear.'
    };
  }

  if (hasNegation) {
    return {
      intent: 'not_yet',
      confidence: Number(Math.min(0.95, 0.8 + recConf * 0.15).toFixed(2)),
      followup_needed: false,
      medicine_mentioned: medicineMentioned,
      language_detected: language,
      reason: 'Matched negation/not-yet rule.'
    };
  }

  if (hasYes) {
    if (
      expected_medicine &&
      medicineMentioned &&
      medicineMentioned.toLowerCase() !== expected_medicine.toLowerCase()
    ) {
      return {
        intent: 'unclear',
        confidence: 0.45,
        followup_needed: true,
        medicine_mentioned: medicineMentioned,
        language_detected: language,
        reason: `Mentioned ${medicineMentioned} instead of ${expected_medicine}; asking follow-up.`
      };
    }

    const baseConf = normalized.length < 3 ? 0.72 : 0.88;
    const combined = Number((baseConf * 0.7 + recConf * 0.3).toFixed(2));
    return {
      intent: 'yes',
      confidence: combined,
      followup_needed: combined < 0.75,
      medicine_mentioned: medicineMentioned || expected_medicine,
      language_detected: language,
      reason:
        combined >= 0.75
          ? 'Clear affirmative match.'
          : 'Affirmative word detected but confidence below 0.75 threshold.'
    };
  }

  return {
    intent: 'unclear',
    confidence: 0.3,
    followup_needed: true,
    medicine_mentioned: medicineMentioned,
    language_detected: language,
    reason: 'No clear yes or not-yet match.'
  };
}
