'use strict';
/**
 * interpret.js - RULES ENGINE for the "Interpret" module (voice medicine reminder, 11 languages).
 * CommonJS, zero dependencies, synchronous, pure per call. Data is loaded once at require-time.
 * Env: INTERPRET_DATA_DIR (default ./lexicons next to this file), INTERPRET_ML_PATH (default ./ml/model.json).
 */
const fs = require('fs');
const path = require('path');

// ----------------------------------------------------------------------------------------------
// Constants (tune here - see ENGINE_NOTES.md)
// ----------------------------------------------------------------------------------------------
const LANGS = ['hi', 'od', 'gu', 'mr', 'ta', 'te', 'bn', 'kn', 'ml', 'pa', 'en'];
const WEAK_LANGS = new Set(['od']);          // recognition is weak: always also run fallback lexicons
const FALLBACK_LANGS = ['hi', 'en'];

const CFG = Object.freeze({
  YES_THRESHOLD: 0.6,           // a "yes" needs final confidence >= this
  DEFAULT_REC_CONF: 0.7,        // used when recognition_confidence is absent/invalid
  REC_BASE: 0.6, REC_WEIGHT: 0.4, // final = rule * (REC_BASE + REC_WEIGHT * rec)
  NO_MEDICINE_YES_CAP: 0.85,    // yes with no medicine named
  SHORT_CAP: 0.3, SHORT_MIN_CHARS: 2, // "very short utterance" cap
  NEEDS_REVIEW_PENALTY: 0.05, NEEDS_REVIEW_MAX: 0.1,
  COMPETING_PENALTY: 0.1,       // same phrase listed under several label classes
  MANY_SIGNALS_N: 3, MANY_SIGNALS_PENALTY: 0.05,
  ML_AGREE_BONUS: 0.08,         // max boost when ML argmax == rule intent
  ML_DISAGREE_PROB: 0.25,       // ML prob of rule intent below this => penalty
  ML_DISAGREE_PENALTY: 0.2,     // max penalty
  UNCLEAR_CONFLICT_CONF: 0.4,   // rule_conf for conflicts / contrast / mismatch
  NO_SIGNAL_CONF: 0.2,
  ONLY_FILLER_CONF: 0.1,
  DOUBLE_NEG_CAP: 0.5,          // final cap for non-emphatic double negatives
  MEDICAL_CONF: 0.9,
  PAIR_MAX_GAP: 1,              // max unmatched tokens between a negator and the "taken" verb it negates
  FUZZY_MIN_LEN: 6,             // aliases at least this long get Levenshtein<=1 tolerance
  MIN_REC_FOR_YES: 0.2,         // a yes needs recognition_confidence >= this when one is supplied
  FRAGMENT_YES_CAP: 0.45,       // lone yes + 1-2 char fragments: cap below YES_THRESHOLD
  MAX_INPUT_CHARS: 1000
});

const LABEL_CLASS = new Map([
  ['yes', 'Y'], ['taken', 'Y'], ['no', 'NEG'], ['negator', 'NEG'], ['not_yet', 'NEG'], ['question_cue', 'Q']
]);

// Safety net (NOT lexicon content): negators that must block a "yes" in any language even if the lexicon
// for the stated language missed them. They only ever push towards not_yet/unclear.
const SAFETY_NEGATORS_RAW = [
  'nahi', 'nahin', 'nahee', 'nhi', 'nahii', 'nahe', 'nai', 'nain', 'nathi', 'nthi', 'illa', 'ila', 'illai', 'illaa',
  'ledu', 'ledhu', 'ledhe', 'na', 'no', 'not', 'never', 'nope', 'dont', 'didnt', 'havent', 'hasnt', 'wont',
  'नहीं', 'नही', 'नहि', 'ਨਹੀਂ', 'ਨਹੀ', 'નહીં', 'નહિ', 'નથી', 'ନାହିଁ', 'ନାହି', 'இல்லை', 'இல்ல', 'లేదు', 'না', 'নেই',
  'ಇಲ್ಲ', 'ಇಲ್ಲಾ', 'ഇല്ല', 'ഇല്ലാ'
];
// Roman-script negators used as the base of the edit-distance-1 safety net (token length >= 3, base length >= 4).
// English contractions are deliberately NOT in this list (dont/went/done would collide with ordinary words).
const FUZZY_NEG_BASE_RAW = ['nahi', 'nahin', 'nahee', 'nahii', 'nathi', 'nthi', 'nain', 'illa', 'illai', 'illaa', 'ledu', 'ledhu', 'ledhe'];
// A Kannada-style negation suffix (tagondilla, togondilla, tindilla ...) is a negator even if the verb is unknown.
const NEG_SUFFIX_RE = /^[a-z]{3,}illa$/;
// The lexicon contract has no "contrast" label, so contrast markers live here (extendable via shared/contrast.json).
const CONTRAST_RAW = [
  'but', 'however', 'although', 'though', 'lekin', 'magar', 'par', 'parantu', 'kintu', 'pan', 'pari', 'paranthu',
  'aanal', 'aana', 'anal', 'kani', 'kaani', 'tobe', 'adare', 'aadare', 'pakshe', 'ennal',
  'लेकिन', 'मगर', 'परंतु', 'किंतु', 'पर', 'पण', 'પણ', 'પરંતુ', 'ஆனால்', 'ஆனா', 'కానీ', 'కాని', 'কিন্তু', 'ಆದರೆ',
  'പക്ഷേ', 'എന്നാൽ', 'ਪਰ', 'ମାତ୍ର', 'କିନ୍ତୁ'
];

// ----------------------------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------------------------
const clamp = (x, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x);
const r2 = (x) => Math.round(x * 100) / 100;
const uniq = (a) => Array.from(new Set(a));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const collapse = (s, n) => s.replace(/(.)\1{2,}/gsu, n === 2 ? '$1$1' : '$1');

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (_) { return fallback; }
}

const DATA_DIR = process.env.INTERPRET_DATA_DIR
  ? path.resolve(process.env.INTERPRET_DATA_DIR) : path.join(__dirname, 'lexicons');
const ML_PATH = process.env.INTERPRET_ML_PATH
  ? path.resolve(process.env.INTERPRET_ML_PATH) : path.join(__dirname, 'ml', 'model.json');
const shared = (f) => readJson(path.join(DATA_DIR, 'shared', f), null);

function normLang(x) {
  if (typeof x !== 'string') return null;
  let s = x.trim().toLowerCase().replace(/_/g, '-').split('-')[0];
  if (s === 'or') s = 'od';
  return LANGS.indexOf(s) >= 0 ? s : null;
}

// ----------------------------------------------------------------------------------------------
// Normalisation primitives
// ----------------------------------------------------------------------------------------------
const NUMERALS = shared('numerals.json') || {};
const DIGITS = new Map();
for (const [k, v] of Object.entries(NUMERALS.native_digits || {})) DIGITS.set(String(k).normalize('NFC'), String(v));
const DIGIT_BLOCKS = [0x30, 0x660, 0x6f0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66];
function digitFor(ch) {
  const m = DIGITS.get(ch);
  if (m !== undefined) return m;
  const cp = ch.codePointAt(0);
  for (const b of DIGIT_BLOCKS) if (cp >= b && cp <= b + 9) return String(cp - b);
  return ch;
}

/** NFC, lowercase, zero-width strip, native digits -> ASCII, apostrophes dropped, punctuation -> space. */
function norm(s) {
  s = String(s).normalize('NFC').toLowerCase();
  s = s.replace(/[\u200b-\u200d\u2060\ufeff]/g, '');
  s = s.replace(/\p{Nd}/gu, digitFor);
  s = s.replace(/['\u2019\u2018`\u00b4]/g, '');
  s = s.replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

// ----------------------------------------------------------------------------------------------
// Data loading (once)
// ----------------------------------------------------------------------------------------------
function buildIndex(entries) {
  const map = new Map(), fillers = new Set(), protect = new Set();
  let maxLen = 1;
  for (const e of entries) {
    if (!e || typeof e.text !== 'string') continue;
    const key = collapse(norm(e.text), 2);
    if (!key) continue;
    if (e.label === 'filler') { fillers.add(key); continue; }
    const cls = LABEL_CLASS.get(e.label);
    if (!cls) continue;
    let st = Number(e.strength);
    if (!Number.isFinite(st)) st = 0.7;
    const item = { key, label: e.label, cls, strength: clamp(st), review: e.needs_review === true };
    const arr = map.get(key);
    if (arr) arr.push(item); else map.set(key, [item]);
    const n = key.split(' ').length;
    if (n > maxLen) maxLen = n;
    if (cls !== 'Q') protect.add(key);
  }
  const long = [];
  for (const [k] of map) if (/^[a-z]{7,}$/.test(k)) long.push(k);
  return { map, maxLen, fillers, protect, long };
}

const IDX = {};
for (const l of LANGS) {
  let j = readJson(path.join(DATA_DIR, l + '.json'), null);
  if (!j && l === 'od') j = readJson(path.join(DATA_DIR, 'or.json'), null);
  IDX[l] = buildIndex(j && Array.isArray(j.entries) ? j.entries : []);
}

// fillers: lexicon "filler" entries + shared/fillers.json (per language and "*"/"all")
const SH_FILL = shared('fillers.json') || {};
function fillFor(langs) {
  const set = new Set();
  const add = (list) => { if (Array.isArray(list)) for (const w of list) { if (typeof w === 'string') { const k = norm(w); if (k) set.add(k); } } };
  add(SH_FILL['*']); add(SH_FILL.all);
  for (const l of langs) { for (const k of IDX[l].fillers) set.add(k); add(SH_FILL[l]); if (l === 'od') add(SH_FILL.or); }
  let max = 1;
  for (const k of set) max = Math.max(max, k.split(' ').length);
  return { set, max };
}
const FILL = {};
for (const l of LANGS) FILL[l] = fillFor([l]);
FILL._none = fillFor(FALLBACK_LANGS);

// variants (spelling normalisation), compiled to regexes
const SH_VAR = shared('variants.json') || {};
function compileVariants(lang) {
  const src = Object.assign({}, SH_VAR['*'] || {}, SH_VAR[lang] || {}, lang === 'od' ? (SH_VAR.or || {}) : {});
  const rules = [];
  for (const [k, v] of Object.entries(src)) {
    if (typeof v !== 'string') continue;
    const kk = norm(k), vv = norm(v);
    if (!kk || kk === vv) continue;
    try { rules.push({ len: kk.length, re: new RegExp('(?<= )' + esc(kk) + '(?= )', 'gu'), val: vv }); } catch (_) { /* skip */ }
  }
  rules.sort((a, b) => b.len - a.len);
  return rules;
}
const VARIANTS = {};
for (const l of LANGS) VARIANTS[l] = compileVariants(l);

const NUMWORDS = {};
for (const l of LANGS) {
  const w = (NUMERALS.words && NUMERALS.words[l]) || {};
  NUMWORDS[l] = new Set(Object.keys(w).map(norm).filter(Boolean));
}

const CLAUSE_SPLIT_RE = /\.{2,}|\u2026|[.!?\u0964]+(?=\s|$)|[,;|\n\u060c]|\s[-\u2013\u2014]\s/u; // , . ? ! ; ... pause = clause boundary
const BOUNDARY = '|';
const SAFETY_NEG = new Set(SAFETY_NEGATORS_RAW.map(norm).filter(Boolean));
const SAFETY_NEG_LANG = { od: new Set(['ni', 'nahin', 'nai']), bn: new Set(['ni', 'nai']), pa: new Set(['nahi', 'nahin', 'nai', 'ni']) };
const CONTRAST = new Set(CONTRAST_RAW.map(norm).filter(Boolean));
{
  const c = shared('contrast.json');
  const list = Array.isArray(c) ? c : c && typeof c === 'object' ? [].concat(...Object.values(c).filter(Array.isArray)) : [];
  for (const w of list) if (typeof w === 'string') { const k = norm(w); if (k && k.indexOf(' ') < 0) CONTRAST.add(k); }
}

// medical patterns
const PATTERNS = new Map();
{
  const arr = shared('medical_patterns.json');
  if (Array.isArray(arr)) for (const p of arr) {
    if (!p || typeof p.pattern !== 'string') continue;
    let re = null;
    try { re = new RegExp(p.pattern, 'iu'); } catch (_) { try { re = new RegExp(p.pattern, 'i'); } catch (__) { re = null; } }
    if (!re) continue;
    let lang = String(p.language || '*').toLowerCase();
    if (lang === 'or') lang = 'od'; else if (lang === 'all') lang = '*';
    if (!PATTERNS.has(lang)) PATTERNS.set(lang, []);
    PATTERNS.get(lang).push({ re, type: String(p.type || 'other') });
  }
}

// medicines
const MEDS = [];
{
  const arr = shared('medicines.json');
  if (Array.isArray(arr)) for (const m of arr) {
    if (!m || typeof m.canonical !== 'string') continue;
    const names = [m.canonical].concat(Array.isArray(m.aliases) ? m.aliases : []);
    const keys = [], seen = new Set();
    for (const n of names) {
      if (typeof n !== 'string') continue;
      const key = collapse(norm(n), 2);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      keys.push({ key, ntok: key.split(' ').length, fuzzy: key.length >= CFG.FUZZY_MIN_LEN });
    }
    if (keys.length) MEDS.push({ canon: m.canonical, keys, cat: m.category || '' });
  }
}

// Edit-distance-1 safety net (BUG 1). Base = Roman safety negators plus single-token Roman negators (length >= 5) from
// the non-English lexicons, minus anything that is also an English lexicon key. It only ever pushes towards not_yet/unclear.
const FUZZY_NEG = (() => {
  const base = new Set(FUZZY_NEG_BASE_RAW.map(norm));
  const enKeys = IDX.en.map;
  for (const l of LANGS) {
    if (l === 'en') continue;
    for (const [k, arr] of IDX[l].map) {
      if (/^[a-z]{5,}$/.test(k) && arr.some((e) => e.cls === 'NEG') && !enKeys.has(k)) base.add(k);
    }
  }
  return Array.from(base);
})();
const MED_CAT = {};
for (const m of MEDS) MED_CAT[m.canon] = m.cat;
// "BP ki goli" (generic BP tablet) is compatible with a specific BP medicine; any other category is a different medicine.
const MED_BP = new Set(MEDS.filter((m) => m.cat === 'bp').map((m) => m.canon));
const isGenericOf = (mentioned, expected) => mentioned === 'bp_tablet' && MED_BP.has(expected);
const MED_KEYS = new Set();
for (const m of MEDS) for (const k of m.keys) MED_KEYS.add(k.key);
// Ordinary function words that sit within one edit of a negator (naan~nain, rahi~nahi, thi~nthi ...) are never negators.
const FUNCTION_WORDS = new Set(['naan', 'nan', 'naanu', 'nenu', 'nanu', 'nyan', 'njan', 'ami', 'ahmi', 'mu', 'mui', 'mi', 'hu', 'mein', 'main', 'mai', 'mera', 'meri', 'mujhe', 'mujhko', 'mala', 'mane', 'enakku', 'naku', 'nanage', 'amake', 'rahi', 'rahe', 'raha', 'rahin', 'thi', 'tha', 'thhi', 'the', 'hai', 'hain', 'hui', 'hua', 'gaya', 'gayi', 'gayo', 'tahi', 'yahi', 'wahi', 'kahi', 'sahi', 'abhi', 'nahin', 'mahi', 'raho', 'raja', 'naam', 'nahan', 'naana', 'nani', 'nana', 'nain', 'naini']);
function isFuzzyNeg(tok) {
  if (FUNCTION_WORDS.has(tok) && !SAFETY_NEG.has(tok)) return false;
  if (tok.length < 4 || !/^[a-z]+$/.test(tok)) return false; // 3-letter tokens (thi, tha, the, hai ...) collide with ordinary words
  if (CONTRAST.has(tok) || MED_KEYS.has(tok)) return false;
  for (const l of LANGS) if (IDX[l].protect.has(tok)) return false;
  if (NEG_SUFFIX_RE.test(tok)) return true;
  for (const b of FUZZY_NEG) if (b !== tok && b[0] === tok[0] && lev1(tok, b)) return true;
  return false;
}

// Vowel-skeleton net for dropped-vowel ASR ("hvnt" = havent, "kzhichila" = kazhichilla, "inum sapdla" = innum sappidala).
// Only NEGATION can be recognised this way, and only if the skeleton is not shared with any yes/question word.
const skeleton = (w) => w.replace(/[aeiouy]/g, '').replace(/(.)\1+/g, '$1');
const SKEL = new Map(); // skeleton -> {neg, other} over all languages
const SKEL_L = {};      // per language
for (const l of LANGS) SKEL_L[l] = new Map();
{
  const feed = (k, cls, lang) => {
    if (!/^[a-z]{3,}$/.test(k)) return;
    const sk = skeleton(k);
    if (sk.length < 3) return;
    for (const m of lang ? [SKEL, SKEL_L[lang]] : [SKEL]) {
      const o = m.get(sk) || { neg: false, other: false };
      if (cls === 'NEG') o.neg = true; else o.other = true;
      m.set(sk, o);
    }
  };
  for (const l of LANGS) for (const [k, arr] of IDX[l].map) for (const e of arr) feed(k, e.cls, l);
  for (const k of SAFETY_NEG) feed(k, 'NEG');
}
function isSkeletonNeg(tok, stated) {
  if (FUNCTION_WORDS.has(tok)) return false;
  if (tok.length < 4 || !/^[a-z]+$/.test(tok)) return false;
  if (CONTRAST.has(tok) || MED_KEYS.has(tok) || SAFETY_NEG.has(tok)) return false;
  for (const l of LANGS) if (IDX[l].protect.has(tok) || IDX[l].map.has(tok)) return false;
  const sk = skeleton(tok);
  const g = SKEL.get(sk);
  if (g && g.neg && !g.other) return true;
  const o = stated && SKEL_L[stated] ? SKEL_L[stated].get(sk) : null; // unique inside the stated language and not a hi/en yes word
  const h = SKEL_L.hi.get(sk), e = SKEL_L.en.get(sk);
  return !!(o && o.neg && !o.other && !(h && h.other) && !(e && e.other));
}

// Uncertainty phrases ("pata nahi", "maybe", "don't remember"): never yes, never a confident not_yet -> unclear.
const UNCERTAIN_RAW = [
  'pata nahi', 'pata nhi', 'nahi pata', 'malum nahi', 'maloom nahi', 'yaad nahi', 'pakka nahi', 'shayad', 'ho sakta hai', 'dekhti hoon', 'dekhta hoon',
  'पता नहीं', 'पता नही', 'नहीं पता', 'मालूम नहीं', 'याद नहीं', 'शायद', 'पक्का नहीं',
  'maybe', 'perhaps', 'not sure', 'dont know', 'do not know', 'dont remember', 'do not remember', 'no idea', 'cant remember', 'i think so',
  'mahit nahi', 'mala mahit nahi', 'athavat nahi', 'kadachit', 'माहीत नाही', 'माहित नाही', 'आठवत नाही', 'कदाचित',
  'khabar nathi', 'khabar nahi', 'yaad nathi', 'kadach', 'ખબર નથી', 'યાદ નથી', 'કદાચ',
  'theriyala', 'theriyadhu', 'gnabagam illa', 'nyabagam illa', 'oruvela', 'தெரியல', 'தெரியாது', 'ஞாபகம் இல்ல', 'ஒருவேளை',
  'teliyadu', 'gurtu ledu', 'gurthu ledu', 'bahusha', 'తెలియదు', 'గుర్తులేదు', 'బహుశా',
  'jani na', 'mone nei', 'hoyto', 'জানি না', 'মনে নেই', 'হয়তো',
  'gottilla', 'nenapilla', 'bahusha', 'ಗೊತ್ತಿಲ್ಲ', 'ನೆನಪಿಲ್ಲ', 'ಬಹುಶಃ',
  'ariyilla', 'ormayilla', 'orupakshe', 'അറിയില്ല', 'ഓർമ്മയില്ല', 'ഒരുപക്ഷേ',
  'pata nahin', 'vekhda', 'vekhdi', 'dekhunga', 'dekhungi', 'dekh lunga', 'dekh lungi', 'jani paruni', 'jani parunahin', 'jani parini', 'ਪਤਾ ਨਹੀਂ', 'ਸ਼ਾਇਦ', 'ਯਾਦ ਨਹੀਂ',
  'janena', 'mane nahin', 'bodhahue', 'ଜାଣେନି', 'ମନେ ନାହିଁ', 'ବୋଧହୁଏ'
];
const UNCERTAIN = UNCERTAIN_RAW.map((p) => norm(p)).filter(Boolean).map((p) => p.split(' '));
function hasUncertainty(tokens) {
  for (const ph of UNCERTAIN) {
    for (let i = 0; i + ph.length <= tokens.length; i++) {
      let ok = true;
      for (let j = 0; j < ph.length; j++) if (tokens[i + j] !== ph[j]) { ok = false; break; }
      if (ok) return ph.join(' ');
    }
  }
  return null;
}
// Explicit double negation ("it is not that I have not taken it", "aisa nahi hai ki maine nahi li") is never trusted.
const COMPLEX_NEG_RE = [
  /\bnot that (i|we|she|he|it|they)\b/, /\bnot (true|the case) that\b/, /\bit (is|s) not like (i|we)\b/,
  /\b(didnt|did not|never) forget\b/, /\bevu nathi ke\b/, /\bnoy je\b/, /\b(ida|aida|eda|aisa|yeh|ye) nahi (hai )?ki\b/, /\bani kadu\b/, /\banta illa\b/, /\bennalla\b/, /\bnu illa\b/,
  /\baisa nahi (hai )?(ki|ke)\b/, /\byeh baat nahi (hai )?(ki|ke)\b/, /\bnahi hai ki\b/, /ऐसा नहीं (है )?कि/, /असे नाही की/, /એવું નથી કે/, /ਇਦਾਂ ਨਹੀਂ ਕਿ/
];

// Unknown drug names: Roman words with a typical drug-stem suffix count as "another medicine" (never confirm a yes for them).
const DRUG_SUFFIX_RE = /^[a-z]{5,}(pril|sartan|olol|dipine|statin|formin|glitazone|gliptin|gliflozin|mide|zole|prazole|mycin|cillin|oxacin|cycline|azepam|barbital|thyroxine|terol|fenac|profen|oxetine|triptyline|parin|ipramine|tidine|dronate|caine|vastatin|zepam|setron|dopa|vir|xaban|gatran)$/;
function looksLikeDrug(w) {
  return DRUG_SUFFIX_RE.test(w) && !MED_KEYS.has(w) && !MEDS.some((m) => m.keys.some((k) => k.fuzzy && lev1(w, k.key)));
}
const PILL_NOUNS = new Set(['goli', 'goliyan', 'gooli', 'tablet', 'tablets', 'tab', 'pill', 'pills', 'dawai', 'dawa', 'davai', 'dava', 'medicine', 'medicines', 'mathirai', 'maathirai', 'matre', 'matra', 'mathra', 'mathralu', 'mandu', 'gulika', 'gulike', 'gulige', 'ushudh', 'oshudh', 'ausadha', 'aushadh', 'aushadha', 'ausadh',
  'गोली', 'दवा', 'दवाई', 'गोळी', 'औषध', 'ગોળી', 'દવા', 'மாத்திரை', 'மருந்து', 'మాత్ర', 'మందు', 'ওষুধ', 'ট্যাবলেট', 'ಮಾತ್ರೆ', 'ಗುಳಿಗೆ', 'ഗുളിക', 'മരുന്ന്', 'ਗੋਲੀ', 'ਦਵਾਈ', 'ଗୋଳି', 'ଔଷଧ'].map((x) => norm(x)));
// "or not" tails ("li ya nahi", "lidhi ke nahi", "sappitena illaya") mean the senior does not know: never yes / confident not_yet.
const OR_NOT_RE = [/\b(ya|ki|ke|kya|ka|athava|aani|ane|illa?ya|ennu)\s+(nahi|nahin|nathi|nai|na|nahee|illa|illaya|ledha|nenjinaa)\b\s*$/, /\b(aano|aanu)\s+ennu\b/, /\b(kina|ki na)\s*$/, /(की|या)\s+(नाही|नहीं)\s*$/];
// ----------------------------------------------------------------------------------------------
// Optional ML second opinion (confidence only)
// ----------------------------------------------------------------------------------------------
function loadModel(m) {
  try {
    if (!m || typeof m !== 'object') return null;
    const [a, b] = m.ngram_range;
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > 8) return null;
    if (!m.vocab || typeof m.vocab !== 'object' || !Array.isArray(m.idf) || !Array.isArray(m.classes) ||
        !Array.isArray(m.coef) || !Array.isArray(m.intercept)) return null;
    const nf = m.idf.length, nc = m.classes.length;
    if (!nf || !nc || m.coef.length !== nc || m.intercept.length !== nc) return null;
    const vocab = new Map();
    for (const k of Object.keys(m.vocab)) {
      const i = m.vocab[k];
      if (!Number.isInteger(i) || i < 0 || i >= nf) return null;
      vocab.set(k, i);
    }
    const idf = Float64Array.from(m.idf);
    const coef = m.coef.map((r) => { if (!Array.isArray(r) || r.length !== nf) throw new Error('shape'); return Float64Array.from(r); });
    const icpt = Float64Array.from(m.intercept);
    for (const arr of [idf, icpt].concat(coef)) for (const v of arr) if (!Number.isFinite(v)) return null;
    return { a, b, vocab, idf, coef, icpt, classes: m.classes.map(String) };
  } catch (_) { return null; }
}
const MODEL = process.env.INTERPRET_DISABLE_ML === '1' ? null : loadModel(readJson(ML_PATH, null));

/** sklearn analyzer="char_wb": every whitespace word padded as " word ", n-grams of length a..b. */
function charWbCounts(text, a, b) {
  const counts = new Map();
  for (const w of text.split(' ')) {
    if (!w) continue;
    const p = Array.from(' ' + w + ' ');
    for (let n = a; n <= b; n++) for (let i = 0; i + n <= p.length; i++) {
      const g = p.slice(i, i + n).join('');
      counts.set(g, (counts.get(g) || 0) + 1);
    }
  }
  return counts;
}
function mlPredict(model, text) {
  const counts = charWbCounts(text, model.a, model.b);
  const x = new Map();
  let ss = 0;
  for (const [g, c] of counts) {
    const i = model.vocab.get(g);
    if (i === undefined) continue;
    const v = c * model.idf[i];
    x.set(i, v); ss += v * v;
  }
  if (ss <= 0) return null;
  const norm2 = Math.sqrt(ss);
  const logits = model.classes.map((_, k) => {
    let z = model.icpt[k];
    for (const [i, v] of x) z += model.coef[k][i] * (v / norm2);
    return z;
  });
  const mx = Math.max.apply(null, logits);
  const ex = logits.map((z) => Math.exp(z - mx));
  const sum = ex.reduce((s, v) => s + v, 0);
  const probs = Object.create(null);
  let top = null;
  model.classes.forEach((c, k) => { probs[c] = ex[k] / sum; if (top === null || probs[c] > probs[top]) top = c; });
  return { probs, top };
}

// ----------------------------------------------------------------------------------------------
// Pipeline pieces
// ----------------------------------------------------------------------------------------------
function normalise(text, stated) {
  const lower = text.normalize('NFC').toLowerCase();
  const rawNorm = norm(text);
  // BUG 2: "..." / ".." / "…" / ";" / "|" / spaced dash are clause boundaries; kept as a "|" token.
  const pieces = text.split(CLAUSE_SPLIT_RE).map(norm).filter(Boolean);
  let tokens = pieces.length ? pieces.join(' | ').split(' ') : [];
  const langs = uniq([stated, 'hi', 'en'].filter(Boolean));

  // strip fillers, never touching yes/no/negator/taken/not_yet words
  const f = FILL[stated || '_none'];
  const isProt = (k) => langs.some((l) => IDX[l].protect.has(k)) || SAFETY_NEG.has(k) || CONTRAST.has(k);
  if (f.set.size && tokens.length) {
    const out = [];
    let i = 0;
    while (i < tokens.length) {
      let skip = 0;
      for (let L = Math.min(f.max, tokens.length - i); L >= 1; L--) {
        const key = L === 1 ? tokens[i] : tokens.slice(i, i + L).join(' ');
        if (f.set.has(key) && !isProt(key)) { skip = L; break; }
      }
      if (skip) i += skip; else out.push(tokens[i++]);
    }
    tokens = out;
  }
  // variants map
  if (tokens.length) {
    let s = ' ' + tokens.join(' ') + ' ';
    for (const l of langs) for (const r of VARIANTS[l]) s = s.replace(r.re, () => r.val);
    tokens = s.trim().split(/\s+/).filter(Boolean);
  }
  // repeated-char collapse: primary = 3+ -> 2, alternate = 3+ -> 1
  const j = tokens.join(' ');
  const c2 = collapse(j, 2), c1 = collapse(j, 1);
  const variants = [{ text: c2, tokens: c2 ? c2.split(' ') : [] }];
  if (c1 !== c2) variants.push({ text: c1, tokens: c1 ? c1.split(' ') : [] });
  return { lower, rawNorm, variants };
}

function guard(texts, stated) {
  for (const l of uniq([stated, 'hi', 'en', '*'].filter(Boolean))) {
    const arr = PATTERNS.get(l);
    if (!arr) continue;
    for (const p of arr) for (const tx of texts) {
      const m = p.re.exec(tx);
      if (m) return { type: p.type, lang: l === '*' ? (stated || 'unknown') : l, hit: m[0].slice(0, 30) };
    }
  }
  return null;
}

function lev1(a, b) { // edit distance <= 1
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) return a.slice(i + 1) === b.slice(i + 1);
  if (la > lb) return a.slice(i + 1) === b.slice(i);
  return a.slice(i) === b.slice(i + 1);
}

function detectMeds(tokens) {
  const found = [];
  for (const m of MEDS) {
    let pos = -1;
    outer: for (const k of m.keys) {
      for (let i = 0; i + k.ntok <= tokens.length; i++) {
        const w = k.ntok === 1 ? tokens[i] : tokens.slice(i, i + k.ntok).join(' ');
        if (w === k.key || (k.fuzzy && lev1(w, k.key))) { pos = i; break outer; }
      }
    }
    if (pos >= 0) found.push({ canon: m.canon, pos });
  }
  found.sort((a, b) => a.pos - b.pos);
  return found.map((f) => f.canon);
}

function matchTokens(tokens, idx) { // longest match first, multi-word before single-word
  const hits = [];
  let i = 0;
  while (i < tokens.length) {
    let hit = null;
    for (let L = Math.min(idx.maxLen, tokens.length - i); L >= 1; L--) {
      const key = L === 1 ? tokens[i] : tokens.slice(i, i + L).join(' ');
      const e = idx.map.get(key);
      if (e) { hit = { start: i, end: i + L, entries: e }; break; }
    }
    if (!hit && idx.long && /^[a-z]{7,}$/.test(tokens[i])) { // spelling variant of a long lexicon word (veskunnanu~vesukunnanu)
      const cand = idx.long.filter((k) => k !== tokens[i] && lev1(tokens[i], k));
      const cls = new Set(cand.map((k) => idx.map.get(k)[0].cls));
      if (cand.length && cls.size === 1) {
        const e = idx.map.get(cand[0]).map((x) => Object.assign({}, x, { strength: x.strength * 0.85 }));
        hit = { start: i, end: i + 1, entries: e };
      }
    }
    if (hit) { hits.push(hit); i = hit.end; } else i++;
  }
  return hits;
}

function langResult(tokens, lang) {
  const sigs = [];
  for (const h of matchTokens(tokens, IDX[lang])) {
    let best = null;
    const classes = new Set();
    for (const e of h.entries) { classes.add(e.cls); if (!best || e.strength > best.strength) best = e; }
    sigs.push({ cls: best.cls, sub: best.label, start: h.start, end: h.end, strength: best.strength,
      review: best.review, competing: classes.size > 1, lang, safety: false });
  }
  return { lang, sigs, score: decisiveMax(sigs) };
}
function decisiveMax(sigs) {
  let m = 0;
  for (const s of sigs) if (s.cls !== 'Q' && s.strength > m) m = s.strength;
  return m;
}

function analyse(variants, stated) {
  let best = null;
  for (let vi = 0; vi < variants.length; vi++) {
    const tokens = variants[vi].tokens;
    const langs = [], results = [], added = [];
    if (stated) { langs.push(stated); results.push(langResult(tokens, stated)); }
    const primaryHit = results.some((r) => r.score > 0);
    if (!stated || WEAK_LANGS.has(stated) || !primaryHit) {
      for (const l of FALLBACK_LANGS) if (langs.indexOf(l) < 0) { langs.push(l); results.push(langResult(tokens, l)); added.push(l); }
    }
    let top = null;
    for (const r of results) if (r.score > 0 && (!top || r.score > top.score)) top = r;
    const sigs = top ? top.sigs.slice() : [];
    const overlaps = (a, b) => sigs.some((s) => a < s.end && b > s.start);
    // negation / question cues from every lexicon consulted are merged in (can only make the result safer)
    for (const r of results) {
      if (r === top) continue;
      for (const s of r.sigs) if ((s.cls === 'NEG' || s.cls === 'Q') && !overlaps(s.start, s.end)) sigs.push(s);
    }
    const covered = new Array(tokens.length).fill(false);
    for (const s of sigs) for (let k = s.start; k < s.end; k++) covered[k] = true;
    for (let i = 0; i < tokens.length; i++) {
      if (!covered[i] && (SAFETY_NEG.has(tokens[i]) || (stated && SAFETY_NEG_LANG[stated] && SAFETY_NEG_LANG[stated].has(tokens[i])) || isFuzzyNeg(tokens[i]) || isSkeletonNeg(tokens[i], stated))) {
        sigs.push({ cls: 'NEG', sub: 'negator', start: i, end: i + 1, strength: 0.8, review: false, competing: false, lang: '*', safety: true });
      }
    }
    sigs.sort((a, b) => a.start - b.start || a.end - b.end);
    const cand = { tokens, sigs, lang: top ? top.lang : (stated || 'unknown'), score: decisiveMax(sigs), added, vi };
    if (!best || cand.score > best.score) best = cand;
  }
  return best;
}

function strengthOf(list) {
  let m = 0, rev = 0, comp = 0;
  for (const s of list) { if (s.strength > m) m = s.strength; if (s.review) rev++; if (s.competing) comp = CFG.COMPETING_PENALTY; }
  let pen = comp + Math.min(rev * CFG.NEEDS_REVIEW_PENALTY, CFG.NEEDS_REVIEW_MAX);
  if (list.length > CFG.MANY_SIGNALS_N) pen += CFG.MANY_SIGNALS_PENALTY;
  return clamp(m - pen);
}

/** Negation / context rules (step 4) -> intent candidate. */
function decide(sigs, tokens, hasContrast) {
  const Y = sigs.filter((s) => s.cls === 'Y'), N = sigs.filter((s) => s.cls === 'NEG'), Q = sigs.filter((s) => s.cls === 'Q');
  const d = { intent: 'unclear', rule: CFG.NO_SIGNAL_CONF, notes: [], cap: 1, Y, N, Q };
  const txt = (s) => tokens.slice(s.start, s.end).join(' ');

  if (!Y.length && !N.length) { d.notes.push(Q.length ? 'question cue only' : 'no lexicon match'); return d; }

  if (!N.length) { // affirmative evidence only
    if (Q.length) { d.rule = CFG.UNCLEAR_CONFLICT_CONF; d.notes.push('question cue together with yes'); }
    else if (hasContrast) { d.rule = CFG.UNCLEAR_CONFLICT_CONF; d.notes.push('yes with contrast marker'); }
    else { d.intent = 'yes'; d.rule = strengthOf(Y); }
    return d;
  }
  if (!Y.length) { // negation only: plain nahi / abhi nahi / later / nahi nahi
    d.intent = 'not_yet'; d.rule = strengthOf(N); d.notes.push('negation/not-yet signal');
    return d;
  }
  // Both present. A negator directly beside a "taken" verb negates that verb ("nahi li", "li nahi").
  const paired = new Set();
  const crosses = (a, b) => tokens.slice(Math.min(a, b), Math.max(a, b)).indexOf(BOUNDARY) >= 0;
  for (let i = 0; i < sigs.length; i++) {
    const s = sigs[i];
    if (s.cls !== 'Y' || s.sub !== 'taken') continue;
    const prev = sigs[i - 1], next = sigs[i + 1];
    if (prev && prev.cls === 'NEG' && !paired.has(prev) && s.start - prev.end <= CFG.PAIR_MAX_GAP && !crosses(prev.end, s.start)) paired.add(prev), paired.add(s);
    else if (next && next.cls === 'NEG' && !paired.has(next) && next.start - s.end <= CFG.PAIR_MAX_GAP && !crosses(s.end, next.start)) paired.add(next), paired.add(s);
  }
  const unpairedY = Y.filter((y) => !paired.has(y));
  if (unpairedY.length) {
    d.rule = CFG.UNCLEAR_CONFLICT_CONF; d.notes.push('yes and negation in one utterance');
    return d;
  }
  d.intent = 'not_yet'; d.rule = strengthOf(N);
  if (new Set(N.map(txt)).size > 1) { d.cap = CFG.DOUBLE_NEG_CAP; d.notes.push('double negative -> not_yet, capped'); }
  else d.notes.push('taken verb negated');
  return d;
}

// ----------------------------------------------------------------------------------------------
// Public function
// ----------------------------------------------------------------------------------------------
function build(intent, conf, follow, med, lang, reason) {
  return { intent, confidence: r2(clamp(conf)), followup_needed: !!follow, medicine_mentioned: med, language_detected: lang, reason };
}
function fail(reason, conf) { return build('unclear', conf || 0, true, null, 'unknown', reason); }

function truncatedTokens(text) { // tokens immediately followed by ".." / "..." / "…" in the raw transcript
  const out = new Set();
  const re = /([\p{L}\p{M}]+)(?:\.{2,}|\u2026)/gu;
  let m;
  while ((m = re.exec(text.normalize('NFC').toLowerCase())) !== null) out.add(norm(m[1]));
  return out;
}

function run(input, opts) {
  if (input === null || typeof input !== 'object') return fail('invalid input: expected an object', 0);
  const t = input.transcript;
  if (typeof t !== 'string') return fail('invalid input: transcript must be a string', 0);
  const stated = normLang(input.language);
  const langOut = stated || 'unknown';
  const rec = (typeof input.recognition_confidence === 'number' && Number.isFinite(input.recognition_confidence))
    ? clamp(input.recognition_confidence) : CFG.DEFAULT_REC_CONF;
  if (!t.trim()) return build('unclear', 0, true, null, langOut, 'empty transcript');
  const text = t.length > CFG.MAX_INPUT_CHARS ? t.slice(0, CFG.MAX_INPUT_CHARS) : t;

  // 1. normalise
  const nz = normalise(text, stated);
  const allToks = nz.variants.map((v) => v.tokens);
  const meds = uniq([].concat(...allToks.map(detectMeds)), ...allToks.map((tk) => tk.filter(looksLikeDrug).map((w) => 'other:' + w)));
  const hasPillNoun = allToks.some((tk) => tk.some((w) => PILL_NOUNS.has(w)));

  // 2. medical guard (first, final)
  const g = guard(uniq([nz.lower, nz.rawNorm].concat(nz.variants.map((v) => v.text.split(' ' + BOUNDARY + ' ').join(' ')))), stated);
  if (g) {
    return build('medical_question', CFG.MEDICAL_CONF, true, meds[0] || null, g.lang,
      'medical question guard: ' + g.type + ' pattern matched ("' + g.hit + '")');
  }
  if (!nz.variants[0].tokens.length) {
    return build('unclear', CFG.ONLY_FILLER_CONF, true, meds[0] || null, langOut, 'no meaningful words (only fillers/punctuation)');
  }

  // 3. lexicon matching (+ fallback)
  const A = analyse(nz.variants, stated);
  const tokens = A.tokens;
  const sigs = A.sigs;
  const hasContrast = tokens.some((x) => CONTRAST.has(x));
  const hasNum = tokens.some((x) => /^\d+$/.test(x) || NUMWORDS.hi.has(x) || NUMWORDS.en.has(x) || (stated && NUMWORDS[stated].has(x)));
  const Qs = sigs.filter((s) => s.cls === 'Q');
  if (Qs.length && (meds.length || hasNum || hasPillNoun)) { // question cue + medicine/dosage word
    return build('medical_question', 0.8, true, meds[0] || null, A.lang,
      'medical question guard: question cue + ' + (meds.length ? 'medicine' : (hasNum ? 'number/dosage' : 'pill')) + ' word');
  }

  // 5. medicine comparison
  const exp = (typeof input.expected_medicine === 'string' && norm(input.expected_medicine)) ? norm(input.expected_medicine) : null;
  let expCanon = null, expKnown = false, expMentioned = false, mismatch = false, medOut = meds[0] || null;
  if (exp) {
    const f = detectMeds(exp.split(' '));
    if (f.length) { expCanon = f[0]; expKnown = true; expMentioned = meds.indexOf(expCanon) >= 0 || meds.some((m) => isGenericOf(m, expCanon)); mismatch = meds.some((m) => m !== expCanon && !isGenericOf(m, expCanon)); }
    else {
      expCanon = input.expected_medicine.trim();
      expMentioned = allToks.some((tk) => (' ' + tk.join(' ') + ' ').indexOf(' ' + exp + ' ') >= 0);
      mismatch = meds.length > 0;
    }
    if (mismatch) medOut = meds.find((m) => m !== expCanon && !isGenericOf(m, expCanon)) || meds[0];
    else if (expMentioned) medOut = expCanon;
  }

  // complex / double negation: unsafe to interpret
  if (COMPLEX_NEG_RE.some((re) => re.test(nz.rawNorm))) {
    return build('unclear', 0.3, true, medOut, A.lang, 'explicit double negation ("not that I have not ..."): cannot be trusted; ' + 'asking again');
  }

  // 4. negation + context -> intent candidate
  for (let k = sigs.length - 1; k >= 0; k--) { // "bilkul nahi li": the intensifier is not a yes
    const y = sigs[k];
    if (y.cls === 'Y' && y.sub === 'yes' && tokens[y.start] === 'bilkul' && sigs.some((n) => n.cls === 'NEG' && n.start >= y.end && n.start - y.end <= 1)) sigs.splice(k, 1);
  }
  const d = decide(sigs, tokens, hasContrast);
  let intent = d.intent, rule = d.rule;
  const notes = d.notes.slice();
  if (mismatch) {
    notes.push('different medicine mentioned');
    if (intent === 'yes') { intent = 'unclear'; rule = CFG.UNCLEAR_CONFLICT_CONF; }
  }
  if (hasContrast && intent === 'not_yet') notes.push('contrast marker present');
  const unc = hasUncertainty(tokens) || (OR_NOT_RE.some((re) => re.test(nz.rawNorm)) ? 'or not' : null);
  if (unc && (intent === 'yes' || intent === 'not_yet')) { intent = 'unclear'; rule = Math.min(rule, CFG.UNCLEAR_CONFLICT_CONF); notes.push('uncertainty phrase "' + unc + '"'); }
  // BUG 4: a lone "yes" word next to unmatched 1-2 character fragments ("ha.. kh..") is a truncated/noisy reply -> never a yes.
  if (intent === 'yes' && d.Y.length === 1 && d.Y[0].sub === 'yes') {
    const cov = new Set();
    for (const s of sigs) for (let k = s.start; k < s.end; k++) cov.add(k);
    // a fragment is an unmatched 1-2 char token that is truncated ("kh..") or has no vowel ("kh"); real short words (mu, hi, ne) are fine
    const trunc = truncatedTokens(text);
    const isFrag = (x) => !/^\d+$/.test(x) && ((Array.from(x).length <= 4 && trunc.has(x)) || (Array.from(x).length <= 2 && /^[bcdfghjklmnpqrstvwxz]+$/.test(x)));
    const frags = tokens.filter((x, i) => x !== BOUNDARY && !cov.has(i) && isFrag(x));
    const y0 = d.Y[0];
    if (tokens.slice(y0.start, y0.end).length === 1 && Array.from(tokens[y0.start]).length <= 2 && trunc.has(tokens[y0.start])) frags.push(tokens[y0.start]);
    if (frags.length) { d.cap = Math.min(d.cap, CFG.FRAGMENT_YES_CAP); notes.push('lone yes with fragments (' + frags.join(',') + '): truncated/noisy'); }
  }
  if (exp && !expMentioned && !mismatch) notes.push('expected medicine "' + exp + '" not mentioned');
  if (tokens.filter((x) => x !== BOUNDARY).join('').length < CFG.SHORT_MIN_CHARS) rule = Math.min(rule, CFG.SHORT_CAP);

  // 7. confidence combiner
  let final = clamp(rule * (CFG.REC_BASE + CFG.REC_WEIGHT * rec));
  let mlNote = 'ML not used';
  const model = opts && opts.model !== undefined ? loadModel(opts.model) : MODEL;
  if (model) {
    const p = mlPredict(model, tokens.filter((x) => x !== BOUNDARY).join(' '));
    if (p && p.probs[intent] !== undefined) {
      const pr = p.probs[intent];
      let delta = 0;
      if (p.top === intent) delta = CFG.ML_AGREE_BONUS * pr;
      else if (pr < CFG.ML_DISAGREE_PROB) delta = -CFG.ML_DISAGREE_PENALTY * (1 - pr / CFG.ML_DISAGREE_PROB);
      // ML may only lower a yes across the threshold, never lift one over it (a low-confidence yes stays unclear)
      if (intent === 'yes' && delta > 0 && final < CFG.YES_THRESHOLD) delta = 0;
      final = clamp(final + delta);
      mlNote = 'ML p(' + intent + ')=' + pr.toFixed(2) + ' (' + (delta >= 0 ? '+' : '') + delta.toFixed(2) + ')';
    }
  }
  final = Math.min(final, d.cap);
  if (intent === 'yes') {
    if (typeof input.recognition_confidence === 'number' && rec < CFG.MIN_REC_FOR_YES) { // ASR itself is (almost) sure of nothing
      final = Math.min(final, CFG.YES_THRESHOLD - 0.01); notes.push('very low recognition confidence');
    }
    if (!medOut) final = Math.min(final, CFG.NO_MEDICINE_YES_CAP);
    if (final < CFG.YES_THRESHOLD) { intent = 'unclear'; notes.push('confidence below yes threshold'); }
  }

  // 8. follow-up
  const follow = intent === 'unclear' || intent === 'medical_question' || mismatch || final < CFG.YES_THRESHOLD || hasContrast;

  // 9. reason
  const ev = sigs.slice(0, 4).map((s) => '"' + tokens.slice(s.start, s.end).join(' ') + '"=' + s.sub + (s.safety ? '(safety)' : ''));
  const parts = [];
  if (ev.length) parts.push('matched ' + ev.join(', '));
  for (const n of notes) parts.push(n);
  if (A.added.length) parts.push('fallback lexicons ' + A.added.join('+') + ' used');
  if (medOut) parts.push('medicine: ' + medOut);
  parts.push(mlNote);
  return build(intent, final, follow, medOut, A.lang, parts.join('; '));
}

function interpret(input, _opts) {
  try { return run(input, _opts); } catch (_) { return fail('internal error; defaulting to unclear', 0); }
}

function info() {
  return {
    languages_loaded: LANGS.filter((l) => IDX[l].map.size > 0),
    ml_loaded: !!MODEL,
    medicines: MEDS.length,
    medical_patterns: Array.from(PATTERNS.values()).reduce((n, a) => n + a.length, 0)
  };
}

module.exports = interpret;
module.exports.interpret = interpret;
module.exports.info = info;
module.exports.CFG = CFG;
module.exports._internals = { norm, normalise, normLang, lev1, loadModel, mlPredict, charWbCounts, detectMeds };