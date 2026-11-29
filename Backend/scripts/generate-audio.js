#!/usr/bin/env node
/**
 * generate-audio.js
 *
 * Creates the spoken reminder audio for all 11 languages, ONCE, so the app does not
 * depend on voices installed in the browser (Windows/Chrome has no Odia, Gujarati or
 * Tamil voice, which is why only Hindi and English were speaking).
 *
 * Input : translations.json from the model folder (8 messages x 11 languages)
 * Output: Backend/public/audio/<lang>/<message>.mp3  and  Backend/public/audio/manifest.json
 *         (the backend serves these at /api/audio/..., see src/routes/audio.js)
 *
 * Uses the Sarvam "Bulbul" text-to-speech API. You need a key, but ONLY on the laptop
 * that runs this script. The generated audio files are committed to Git; the key never is.
 *
 * Usage (from the Backend folder):
 *   1. Put  SARVAM_API_KEY=your_key  in Backend/.env   (.env is in .gitignore)
 *   2. node scripts/generate-audio.js                 -> generate everything missing
 *      node scripts/generate-audio.js --langs od,ta   -> only these languages
 *      node scripts/generate-audio.js --force         -> regenerate everything
 *      node scripts/generate-audio.js --text-only     -> no key needed: writes manifest.json
 *                                                        with the texts only (captions + browser voice)
 *   3. Commit Backend/public/audio/
 *
 * Safe to re-run: files whose text, voice and settings did not change are skipped.
 *
 * Optional environment variables:
 *   SARVAM_API_KEY      required unless --text-only
 *   SARVAM_SPEAKER      default "priya"   (must be a bulbul:v3 voice)
 *   SARVAM_MODEL        default "bulbul:v3"
 *   AUDIO_PACE          default 0.9       (slightly slow, easier for seniors)
 *   AUDIO_CODEC         default "mp3"     (falls back to "wav" if the API refuses mp3)
 *   AUDIO_NAME          optional name to speak in place of {name}. Default: the name is left out.
 *   TRANSLATIONS_PATH   path to translations.json (otherwise a few usual places are searched)
 *   AUDIO_DIR           output folder (default Backend/public/audio)
 *   SARVAM_BASE_URL     default https://api.sarvam.ai
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Messages said to the senior. "family_summary" is skipped on purpose: it is for the
// family, and has {status} and {time} that change every time (show it as text instead).
const SPOKEN_KEYS = [
  'greeting',
  'ask_dose',
  'thanks',
  'remind_later',
  'did_not_catch',
  'medical_redirect',
  'disclaimer',
];

const LANGS = ['hi', 'od', 'gu', 'mr', 'ta', 'te', 'bn', 'kn', 'ml', 'pa', 'en'];

// Language codes Sarvam expects. Odia is listed twice because Sarvam's own pages show
// both "od-IN" and "or-IN": the script tries them in order and keeps the one that works.
const SARVAM_CODES = {
  hi: ['hi-IN'],
  od: ['od-IN', 'or-IN'],
  gu: ['gu-IN'],
  mr: ['mr-IN'],
  ta: ['ta-IN'],
  te: ['te-IN'],
  bn: ['bn-IN'],
  kn: ['kn-IN'],
  ml: ['ml-IN'],
  pa: ['pa-IN'],
  en: ['en-IN'],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Remove (or fill in) the {name} placeholder so the sentence still reads naturally. */
function cleanText(text, name) {
  let out = String(text || '');
  if (name) {
    out = out.replace(/\{name\}/g, name);
  } else {
    // "Thank you, {name}. Take care." -> "Thank you. Take care."
    // "Namaste {name}, this is..."    -> "Namaste, this is..."
    out = out.replace(/\s*,?\s*\{name\}/g, '');
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

function findTranslationsFile(explicit) {
  const candidates = [
    explicit,
    process.env.TRANSLATIONS_PATH,
    path.join(__dirname, '..', 'src', 'interpret', 'engine', 'translations.json'),
    path.join(__dirname, '..', 'src', 'interpret', 'translations.json'),
    path.join(__dirname, '..', '..', 'Model_generation&Refinemnt', 'translations.json'),
    path.join(__dirname, '..', 'translations.json'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(
    'translations.json not found. Set TRANSLATIONS_PATH, or copy the file to ' +
      'Backend/src/interpret/engine/translations.json. Looked in:\n  ' + candidates.join('\n  ')
  );
}

/**
 * Ask Sarvam for one audio clip. Returns { buffer, codec, langCode }.
 *  - wrong key (401/403)            -> throws at once (retrying cannot help)
 *  - bad request (400/404/422)      -> tries the next language code / codec
 *  - busy or network trouble        -> waits and retries a few times
 */
async function synthesize(text, lang, o) {
  const codecs = o.codec === 'wav' ? ['wav'] : [o.codec, 'wav'];
  let lastError = null;

  for (const langCode of SARVAM_CODES[lang]) {
    for (const codec of codecs) {
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const res = await o.fetchImpl(`${o.baseUrl}/text-to-speech`, {
            method: 'POST',
            headers: {
              'api-subscription-key': o.apiKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              text,
              target_language_code: langCode,
              speaker: o.speaker,
              model: o.model,
              pace: o.pace,
              output_audio_codec: codec,
            }),
          });

          if (res.ok) {
            const data = await res.json();
            if (!data || !Array.isArray(data.audios) || data.audios.length === 0) {
              throw new Error('Sarvam returned no audio');
            }
            // The audio comes back as base64 text, not as a file.
            const buffer = Buffer.from(data.audios.join(''), 'base64');
            if (buffer.length === 0) throw new Error('Sarvam returned empty audio');
            return { buffer, codec, langCode };
          }

          if (res.status === 401 || res.status === 403) {
            const err = new Error(
              `Sarvam rejected the API key (HTTP ${res.status}). Check SARVAM_API_KEY.`
            );
            err.fatal = true;
            throw err;
          }
          if ([400, 404, 422].includes(res.status)) {
            lastError = new Error(`HTTP ${res.status} for ${langCode}/${codec}`);
            break; // try the next codec or language code
          }
          lastError = new Error(`HTTP ${res.status}`); // 429 or 5xx: retry below
        } catch (err) {
          if (err.fatal) throw err;
          lastError = err;
        }
        await sleep(o.retryDelayMs * attempt);
      }
    }
  }
  throw lastError || new Error('Could not generate audio');
}

/**
 * Main function (also used by the tests).
 * options: { translationsPath, outDir, langs, force, textOnly, apiKey, baseUrl, speaker,
 *            model, pace, codec, name, fetchImpl, callDelayMs, retryDelayMs, log }
 */
async function generate(options = {}) {
  const log = options.log || (() => {});
  const o = {
    outDir: options.outDir || process.env.AUDIO_DIR || path.join(__dirname, '..', 'public', 'audio'),
    apiKey: options.apiKey || process.env.SARVAM_API_KEY || '',
    baseUrl: (options.baseUrl || process.env.SARVAM_BASE_URL || 'https://api.sarvam.ai').replace(/\/$/, ''),
    speaker: options.speaker || process.env.SARVAM_SPEAKER || 'priya',
    model: options.model || process.env.SARVAM_MODEL || 'bulbul:v3',
    pace: Number(options.pace || process.env.AUDIO_PACE || 0.9),
    codec: (options.codec || process.env.AUDIO_CODEC || 'mp3').toLowerCase(),
    name: options.name !== undefined ? options.name : process.env.AUDIO_NAME || '',
    fetchImpl: options.fetchImpl || globalThis.fetch,
    callDelayMs: options.callDelayMs !== undefined ? options.callDelayMs : 250,
    retryDelayMs: options.retryDelayMs !== undefined ? options.retryDelayMs : 1500,
  };
  const textOnly = !!options.textOnly;
  const force = !!options.force;
  const langs = (options.langs && options.langs.length ? options.langs : LANGS).filter((l) => LANGS.includes(l));

  if (!textOnly && !o.apiKey) {
    throw new Error('SARVAM_API_KEY is missing. Put it in Backend/.env, or use --text-only.');
  }
  if (!textOnly && typeof o.fetchImpl !== 'function') {
    throw new Error('This script needs Node 18+ (built-in fetch).');
  }

  const translationsPath = findTranslationsFile(options.translationsPath);
  const translations = JSON.parse(fs.readFileSync(translationsPath, 'utf8').replace(/^\uFEFF/, ''));
  fs.mkdirSync(o.outDir, { recursive: true });

  // Load the old manifest so unchanged files can be skipped.
  const manifestPath = path.join(o.outDir, 'manifest.json');
  let manifest = { version: 1, languages: {} };
  try {
    const old = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (old && old.languages) manifest = old;
  } catch (_) { /* first run */ }
  manifest.provider = 'sarvam';
  manifest.model = o.model;
  manifest.speaker = o.speaker;
  manifest.pace = o.pace;

  const result = { generated: [], skipped: [], failed: [], textOnly: [] };

  for (const lang of langs) {
    const block = translations[lang];
    if (!block) {
      result.failed.push({ lang, key: '*', error: 'language missing in translations.json' });
      continue;
    }
    manifest.languages[lang] = manifest.languages[lang] || {};

    for (const key of SPOKEN_KEYS) {
      if (!block[key]) {
        result.failed.push({ lang, key, error: 'message missing in translations.json' });
        continue;
      }
      const text = cleanText(block[key], o.name);
      const hash = crypto
        .createHash('sha1')
        .update([text, o.speaker, o.model, o.pace, o.codec].join('|'))
        .digest('hex')
        .slice(0, 12);

      const existing = manifest.languages[lang][key];
      const existingOk =
        existing && existing.file && existing.hash === hash &&
        fs.existsSync(path.join(o.outDir, existing.file));

      if (existingOk && !force) {
        result.skipped.push(`${lang}/${key}`);
        continue;
      }

      if (textOnly) {
        // Keep an already-valid audio file; otherwise record the text only.
        manifest.languages[lang][key] = existingOk ? existing : { text, file: null };
        result.textOnly.push(`${lang}/${key}`);
        continue;
      }

      try {
        const { buffer, codec, langCode } = await synthesize(text, lang, o);
        const rel = `${lang}/${key}.${codec}`;
        fs.mkdirSync(path.join(o.outDir, lang), { recursive: true });
        fs.writeFileSync(path.join(o.outDir, rel), buffer);
        manifest.languages[lang][key] = { text, file: rel, codec, hash, langCode };
        result.generated.push(rel);
        log(`  ok   ${rel} (${Math.round(buffer.length / 1024)} KB)`);
      } catch (err) {
        if (err.fatal) throw err;
        // Keep the text so the app can still show captions / try the browser voice.
        manifest.languages[lang][key] = { text, file: null };
        result.failed.push({ lang, key, error: err.message });
        log(`  FAIL ${lang}/${key}: ${err.message}`);
      }
      await sleep(o.callDelayMs);
    }

    // Save after every language, so an interrupted run loses nothing.
    manifest.generatedAt = new Date().toISOString();
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  }

  manifest.generatedAt = new Date().toISOString();
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return { ...result, manifestPath, outDir: o.outDir };
}

// ---- command line ----------------------------------------------------------------
function parseArgs(argv) {
  const args = { force: false, textOnly: false, langs: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--force') args.force = true;
    else if (argv[i] === '--text-only') args.textOnly = true;
    else if (argv[i] === '--langs' && argv[i + 1]) args.langs = argv[++i].split(',').map((s) => s.trim());
  }
  return args;
}

async function main() {
  try { require('dotenv').config(); } catch (_) { /* dotenv is optional here */ }
  const args = parseArgs(process.argv.slice(2));
  console.log(args.textOnly ? 'Writing text-only manifest...' : 'Generating audio with Sarvam...');
  const r = await generate({ ...args, log: console.log });
  console.log(
    `\nDone. generated: ${r.generated.length}, skipped (unchanged): ${r.skipped.length}, ` +
      `text-only: ${r.textOnly.length}, failed: ${r.failed.length}`
  );
  console.log(`Output: ${r.outDir}`);
  if (r.failed.length) {
    console.log('\nFailed items (run again to retry only these):');
    r.failed.forEach((f) => console.log(`  ${f.lang}/${f.key}: ${f.error}`));
    process.exitCode = 1;
  } else if (!args.textOnly) {
    console.log('\nNext: commit Backend/public/audio/ (never commit .env).');
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`\nERROR: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { generate, cleanText, SPOKEN_KEYS, LANGS, SARVAM_CODES };
