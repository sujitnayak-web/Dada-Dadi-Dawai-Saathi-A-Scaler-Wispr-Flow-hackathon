/**
 * speak.js: Backend pre-recorded audio first, matching browser TTS second, soft chime + caption fallback third.
 * Plain browser JavaScript (ES module), no libraries.
 *
 * Usage:
 *   import { createVoice } from './speak.js';
 *   const voice = createVoice({ apiBase: 'http://localhost:3000/api', onCaption: (t) => setCaption(t) });
 *   await voice.unlock();
 *   await voice.sayReminder('or-IN');
 *   await voice.sayForIntent('or-IN', result.intent);
 *   await voice.say('ta-IN', 'did_not_catch');
 */

// What to say for each intent returned by the backend.
const KEY_FOR_INTENT = {
  yes: 'thanks',
  not_yet: 'remind_later',
  no: 'remind_later',
  unclear: 'did_not_catch',
  medical_question: 'medical_redirect' // fixed safe message: never answer medical questions
};

// "or-IN" / "hi_IN" / "ta" -> the key used in manifest.json ("od" is the model's code for Odia).
export function toLangKey(code) {
  const primary = String(code || 'hi').toLowerCase().split(/[-_]/)[0];
  return primary === 'or' ? 'od' : primary;
}

// manifest key -> BCP-47 tag that browser voices use.
function toBcp47(langKey) {
  return langKey === 'od' ? 'or-IN' : `${langKey}-IN`;
}

export function createVoice({ apiBase, onCaption } = {}) {
  const base = String(apiBase || '').replace(/\/$/, '');
  let manifestPromise = null;
  let manifest = null;
  let currentAudio = null;
  let cancelPendingAudio = null;
  let audioCtx = null;
  let playbackGen = 0;

  // ---- manifest (texts + file names), fetched once --------------------------------
  function load() {
    if (!manifestPromise) {
      manifestPromise = fetch(`${base}/audio/manifest.json`)
        .then((r) => (r.ok ? r.json() : null))
        .then((m) => {
          manifest = m;
          return m;
        })
        .catch(() => null);
    }
    return manifestPromise;
  }

  function entryFor(langKey, messageKey) {
    return manifest && manifest.languages && manifest.languages[langKey]
      ? manifest.languages[langKey][messageKey] || null
      : null;
  }

  // ---- browser voices ---------------------------------------------------------------
  function getVoices(timeoutMs = 1500) {
    return new Promise((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return resolve([]);
      const now = window.speechSynthesis.getVoices();
      if (now.length) return resolve(now);
      // Voices load slowly: wait for them, but not forever.
      const timer = setTimeout(() => resolve(window.speechSynthesis.getVoices()), timeoutMs);
      window.speechSynthesis.addEventListener(
        'voiceschanged',
        () => {
          clearTimeout(timer);
          resolve(window.speechSynthesis.getVoices());
        },
        { once: true }
      );
    });
  }

  function pickVoice(voices, bcp47) {
    const want = bcp47.toLowerCase();
    const primary = want.split('-')[0];
    const aliases = primary === 'or' ? ['or', 'ory'] : [primary];
    const norm = (v) => String(v.lang || '').toLowerCase().replace('_', '-');
    return (
      voices.find((v) => norm(v) === want) ||
      voices.find((v) => aliases.includes(norm(v).split('-')[0])) ||
      null
    );
  }

  function speakWithBrowser(text, voice) {
    return new Promise((resolve, reject) => {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 0.9; // a little slower for seniors
      u.onend = () => resolve();
      u.onerror = (e) => reject(new Error(e && e.error ? e.error : 'speech error'));
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    });
  }

  // ---- recorded audio ---------------------------------------------------------------
  function stopCurrentAudioOnly() {
    if (cancelPendingAudio) {
      const fn = cancelPendingAudio;
      cancelPendingAudio = null;
      fn();
    }
    if (currentAudio) {
      try {
        currentAudio.onended = null;
        currentAudio.onerror = null;
        currentAudio.pause();
      } catch (_) {
        /* ignore */
      }
      currentAudio = null;
    }
  }

  function playFile(url) {
    stopCurrentAudioOnly();
    return new Promise((resolve, reject) => {
      const audio = new Audio(url);
      currentAudio = audio;
      let settled = false;

      const cleanup = () => {
        audio.onended = null;
        audio.onerror = null;
        if (currentAudio === audio) currentAudio = null;
        cancelPendingAudio = null;
      };

      cancelPendingAudio = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ aborted: true });
      };

      audio.onended = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ aborted: false });
      };

      audio.onerror = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('audio failed to load'));
      };

      const p = audio.play();
      if (p && p.catch) {
        p.catch((err) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        });
      }
    });
  }

  // ---- soft chime (used when nothing can speak the language) ---------------------
  function chime() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = audioCtx || new Ctx();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 660;
      gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.9);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 1);
    } catch (_) {
      /* a chime is a bonus, never a requirement */
    }
  }

  // ---- public API ---------------------------------------------------------------------
  /** Call once from a click/tap handler. Browsers refuse to play sound before that. */
  function unlock() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        audioCtx = audioCtx || new Ctx();
        if (audioCtx.state === 'suspended') audioCtx.resume();
      }
    } catch (_) {
      /* ignore */
    }
    return load(); // start downloading the manifest right away
  }

  function stop() {
    playbackGen += 1;
    stopCurrentAudioOnly();
    try {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    } catch (_) {
      /* ignore */
    }
  }

  /**
   * Say one message in one language.
   * @param {string} lang        'hi-IN', 'or-IN', 'ta-IN', ...
   * @param {string} messageKey  greeting | ask_dose | thanks | remind_later | did_not_catch | medical_redirect | disclaimer
   * @param {object} [opts]      { fallbackText } used for captions if the manifest could not be loaded
   * @returns {Promise<{method: 'audio'|'tts'|'text'|'stopped', text: string}>}
   */
  async function say(lang, messageKey, opts = {}) {
    const myGen = (playbackGen += 1);
    await load();
    if (myGen !== playbackGen) return { method: 'stopped', text: opts.fallbackText || '' };

    const langKey = toLangKey(lang);
    const entry = entryFor(langKey, messageKey);
    const text = (entry && entry.text) || opts.fallbackText || '';
    if (onCaption) onCaption(text, lang, messageKey);

    // 1. recorded audio
    if (entry && entry.file) {
      try {
        const res = await playFile(`${base}/audio/${entry.file}`);
        if (res?.aborted || myGen !== playbackGen) return { method: 'stopped', text };
        return { method: 'audio', text };
      } catch (_) {
        if (myGen !== playbackGen) return { method: 'stopped', text };
        /* fall through */
      }
    }

    // 2. a browser voice that really matches the language
    if (text) {
      try {
        const voice = pickVoice(await getVoices(), toBcp47(langKey));
        if (myGen !== playbackGen) return { method: 'stopped', text };
        if (voice) {
          await speakWithBrowser(text, voice);
          if (myGen !== playbackGen) return { method: 'stopped', text };
          return { method: 'tts', text };
        }
      } catch (_) {
        if (myGen !== playbackGen) return { method: 'stopped', text };
        /* fall through */
      }
    }

    // 3. chime + text (the screen shows the caption)
    chime();
    return { method: 'text', text };
  }

  /** The two-part reminder: greeting, then the question. */
  async function sayReminder(lang) {
    const first = await say(lang, 'greeting');
    if (first.method === 'stopped') return first;
    const second = await say(lang, 'ask_dose');
    if (second.method === 'stopped') return second;
    return { method: second.method, text: `${first.text} ${second.text}`.trim() };
  }

  /** Speak the right reply for an intent from the backend ('yes', 'not_yet', ...). */
  function sayForIntent(lang, intent, fallbackText) {
    const key = KEY_FOR_INTENT[intent] || 'did_not_catch';
    return say(lang, key, { fallbackText });
  }

  /** True if recorded audio exists for this language (useful for a language picker). */
  async function hasAudio(lang) {
    await load();
    const block = manifest && manifest.languages && manifest.languages[toLangKey(lang)];
    return !!block && Object.values(block).some((e) => e && e.file);
  }

  return { load, unlock, stop, say, sayReminder, sayForIntent, hasAudio };
}
