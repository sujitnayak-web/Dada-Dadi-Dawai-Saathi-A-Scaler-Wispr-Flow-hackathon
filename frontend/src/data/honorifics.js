// Culturally authentic Grandmother / Grandfather honorifics across all 11 supported languages.
// All non-English terms are flagged needsNativeReview: true for native speaker verification.

export const HONORIFICS_BY_LANGUAGE = {
  'hi-IN': {
    needsNativeReview: true,
    grandmother: { native: 'दादी', roman: 'Dadi', altNote: 'Dadi / Nani' },
    grandfather: { native: 'दादा', roman: 'Dada', altNote: 'Dada / Baba' }
  },
  'or-IN': {
    needsNativeReview: true,
    grandmother: { native: 'ଜେଜେମା', roman: 'Jejema', altNote: 'Jejema / Maa' },
    grandfather: { native: 'ଜେଜେବାପା', roman: 'Jejebapa', altNote: 'Jejebapa / Jeje' }
  },
  'gu-IN': {
    needsNativeReview: true,
    grandmother: { native: 'બા', roman: 'Baa', altNote: 'Baa / Dadi' },
    grandfather: { native: 'દાદા', roman: 'Dada', altNote: 'Dada / Bapa' }
  },
  'mr-IN': {
    needsNativeReview: true,
    grandmother: { native: 'आजी', roman: 'Aaji', altNote: 'Aaji' },
    grandfather: { native: 'आजोबा', roman: 'Ajoba', altNote: 'Ajoba / Baba' }
  },
  'ta-IN': {
    needsNativeReview: true,
    grandmother: { native: 'பாட்டி', roman: 'Paatti', altNote: 'Paatti / Ammamma' },
    grandfather: { native: 'தாத்தா', roman: 'Thatha', altNote: 'Thatha / Appa' }
  },
  'te-IN': {
    needsNativeReview: true,
    grandmother: { native: 'నానమ్మ', roman: 'Nanamma', altNote: 'Nanamma / Ammamma' },
    grandfather: { native: 'తాతయ్య', roman: 'Tatayya', altNote: 'Tatayya' }
  },
  'bn-IN': {
    needsNativeReview: true,
    grandmother: { native: 'ঠাকুমা', roman: 'Thakuma', altNote: 'Thakuma / Didima' },
    grandfather: { native: 'দাদু', roman: 'Dadu', altNote: 'Dadu / Thakurda' }
  },
  'kn-IN': {
    needsNativeReview: true,
    grandmother: { native: 'ಅಜ್ಜಿ', roman: 'Ajji', altNote: 'Ajji' },
    grandfather: { native: 'ತಾತ', roman: 'Taata', altNote: 'Taata / Ajja' }
  },
  'ml-IN': {
    needsNativeReview: true,
    grandmother: { native: 'അമ്മൂമ്മ', roman: 'Ammumma', altNote: 'Ammumma / Muthassi' },
    grandfather: { native: 'അപ്പൂപ്പൻ', roman: 'Appooppan', altNote: 'Appooppan / Muthachan' }
  },
  'pa-IN': {
    needsNativeReview: true,
    grandmother: { native: 'ਦਾਦੀ', roman: 'Dadi', altNote: 'Dadi / Bebe' },
    grandfather: { native: 'ਦਾਦਾ', roman: 'Dada', altNote: 'Dada / Baba' }
  },
  'en-IN': {
    needsNativeReview: false,
    grandmother: { native: 'Grandma', roman: 'Grandma', altNote: 'Grandma / Grandmother' },
    grandfather: { native: 'Grandpa', roman: 'Grandpa', altNote: 'Grandpa / Grandfather' }
  }
};

export function resolveSeniorDisplay(senior, languageCode) {
  const role = senior?.role || 'grandmother';
  const entry = HONORIFICS_BY_LANGUAGE[languageCode] || HONORIFICS_BY_LANGUAGE['en-IN'];

  if (role === 'custom' && senior?.name?.trim()) {
    const custom = senior.name.trim();
    return {
      nativeName: custom,
      romanName: custom,
      role: 'custom',
      pronounPossessive: 'their',
      altNote: ''
    };
  }

  const chosen = role === 'grandfather' ? entry.grandfather : entry.grandmother;
  return {
    nativeName: chosen.native,
    romanName: chosen.roman,
    role: role === 'grandfather' ? 'grandfather' : 'grandmother',
    pronounPossessive: role === 'grandfather' ? 'his' : 'her',
    altNote: chosen.altNote
  };
}
