export const SUPPORTED_LANGUAGES = [
  {
    code: 'hi-IN',
    nativeName: 'हिन्दी',
    englishName: 'Hindi',
    nearestFallback: 'en-IN',
    needsNativeReview: true
  },
  {
    code: 'or-IN',
    nativeName: 'ଓଡ଼ିଆ',
    englishName: 'Odia',
    nearestFallback: 'hi-IN',
    needsNativeReview: true
  },
  {
    code: 'gu-IN',
    nativeName: 'ગુજરાતી',
    englishName: 'Gujarati',
    nearestFallback: 'hi-IN',
    needsNativeReview: true
  },
  {
    code: 'mr-IN',
    nativeName: 'मराठी',
    englishName: 'Marathi',
    nearestFallback: 'hi-IN',
    needsNativeReview: true
  },
  {
    code: 'ta-IN',
    nativeName: 'தமிழ்',
    englishName: 'Tamil',
    nearestFallback: 'en-IN',
    needsNativeReview: true
  },
  {
    code: 'te-IN',
    nativeName: 'తెలుగు',
    englishName: 'Telugu',
    nearestFallback: 'en-IN',
    needsNativeReview: true
  },
  {
    code: 'bn-IN',
    nativeName: 'বাংলা',
    englishName: 'Bengali',
    nearestFallback: 'hi-IN',
    needsNativeReview: true
  },
  {
    code: 'kn-IN',
    nativeName: 'ಕನ್ನಡ',
    englishName: 'Kannada',
    nearestFallback: 'en-IN',
    needsNativeReview: true
  },
  {
    code: 'ml-IN',
    nativeName: 'മലയാളം',
    englishName: 'Malayalam',
    nearestFallback: 'en-IN',
    needsNativeReview: true
  },
  {
    code: 'pa-IN',
    nativeName: 'ਪੰਜਾਬੀ',
    englishName: 'Punjabi',
    nearestFallback: 'hi-IN',
    needsNativeReview: true
  },
  {
    code: 'en-IN',
    nativeName: 'English',
    englishName: 'English (India)',
    nearestFallback: 'hi-IN',
    needsNativeReview: false
  }
];

export function getLanguageMeta(code) {
  return SUPPORTED_LANGUAGES.find((lang) => lang.code === code) || SUPPORTED_LANGUAGES[0];
}
