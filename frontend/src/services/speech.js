// Web Speech API wrapper (speechSynthesis + SpeechRecognition) with soft chime fallback.

let audioContextInstance = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioContextInstance) {
    audioContextInstance = new AudioCtx();
  }
  return audioContextInstance;
}

export function playSoftChime() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes = [523.25, 659.25]; // Calm C5 -> E5 chime

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + idx * 0.14;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + 0.48);
    });
  } catch {
    // Audio playback may be blocked prior to user gesture; ignore gracefully.
  }
}

export function hasSpeechSynthesis() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function hasSpeechRecognition() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
  );
}

export function loadVoices() {
  if (!hasSpeechSynthesis()) return Promise.resolve([]);

  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) {
    return Promise.resolve(existing);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(window.speechSynthesis.getVoices() || []);
    };

    window.speechSynthesis.addEventListener('voiceschanged', finish, { once: true });
    setTimeout(finish, 450);
  });
}

export function findVoiceForLanguage(voices, langCode) {
  if (!voices || voices.length === 0) {
    return { voice: null, exactMatch: false };
  }

  const normalized = (langCode || 'en-IN').toLowerCase();
  const baseLang = normalized.split('-')[0];
  const baseAliases = baseLang === 'or' ? ['or', 'ory'] : [baseLang];

  const exact = voices.find((v) => v.lang && v.lang.toLowerCase() === normalized);
  if (exact) return { voice: exact, exactMatch: true };

  const prefix = voices.find(
    (v) =>
      v.lang &&
      baseAliases.some((alias) => v.lang.toLowerCase().startsWith(`${alias}-`))
  );
  if (prefix) return { voice: prefix, exactMatch: true };

  const baseOnly = voices.find(
    (v) => v.lang && baseAliases.includes(v.lang.toLowerCase())
  );
  if (baseOnly) return { voice: baseOnly, exactMatch: true };

  return { voice: null, exactMatch: false };
}

export function stopSpeaking() {
  if (hasSpeechSynthesis()) {
    window.speechSynthesis.cancel();
  }
}

export async function speakText(text, langCode, options = {}) {
  const { onNoVoice, onEnd, rate = 0.94 } = options;

  if (!text) {
    if (onEnd) onEnd();
    return { spoke: false, voiceFound: false };
  }

  if (!hasSpeechSynthesis()) {
    playSoftChime();
    if (onNoVoice) onNoVoice(langCode);
    if (onEnd) onEnd();
    return { spoke: false, voiceFound: false };
  }

  const voices = await loadVoices();
  const { voice } = findVoiceForLanguage(voices, langCode);

  if (!voice) {
    playSoftChime();
    if (onNoVoice) onNoVoice(langCode);
    if (onEnd) onEnd();
    return { spoke: false, voiceFound: false };
  }

  return new Promise((resolve) => {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang || langCode;
      utterance.rate = rate;
      utterance.pitch = 1;

      let done = false;
      const finish = (spoke) => {
        if (done) return;
        done = true;
        if (onEnd) onEnd();
        resolve({ spoke, voiceFound: true });
      };

      utterance.onend = () => finish(true);
      utterance.onerror = () => {
        playSoftChime();
        finish(false);
      };

      // Safety fallback in case browser speechSynthesis stalls without firing onend
      setTimeout(() => finish(true), Math.max(4000, text.length * 110));
      window.speechSynthesis.speak(utterance);
    } catch {
      playSoftChime();
      if (onEnd) onEnd();
      resolve({ spoke: false, voiceFound: false });
    }
  });
}

export function startRecognition(langCode, { timeoutMs = 8000 } = {}) {
  if (!hasSpeechRecognition()) {
    return {
      promise: Promise.reject(Object.assign(new Error('SpeechRecognition unsupported'), { code: 'unsupported' })),
      stop: () => {}
    };
  }

  const RecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognition = new RecognitionCtor();
  recognition.lang = langCode || 'hi-IN';
  recognition.interimResults = false;
  recognition.maxAlternatives = 3;
  recognition.continuous = false;

  let finished = false;
  let timerId = null;

  const promise = new Promise((resolve, reject) => {
    const cleanup = () => {
      if (timerId) clearTimeout(timerId);
    };

    timerId = setTimeout(() => {
      if (finished) return;
      finished = true;
      try {
        recognition.stop();
      } catch {
        // ignore stop failure
      }
      reject(Object.assign(new Error('No speech detected within timeout'), { code: 'no-speech' }));
    }, timeoutMs);

    recognition.onresult = (event) => {
      if (finished) return;
      finished = true;
      cleanup();
      const firstResult = event.results?.[0]?.[0];
      const transcript = (firstResult?.transcript || '').trim();
      const confidence = typeof firstResult?.confidence === 'number' && firstResult.confidence > 0
        ? Number(firstResult.confidence.toFixed(2))
        : 0.85;
      resolve({ transcript, confidence });
    };

    recognition.onerror = (event) => {
      if (finished) return;
      finished = true;
      cleanup();
      const errCode = event.error || 'unknown';
      const mapped =
        errCode === 'not-allowed' || errCode === 'service-not-allowed'
          ? 'not-allowed'
          : errCode === 'no-speech'
            ? 'no-speech'
            : errCode === 'aborted'
              ? 'aborted'
              : 'recognition-error';
      reject(Object.assign(new Error(`Speech error: ${errCode}`), { code: mapped }));
    };

    recognition.onend = () => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(Object.assign(new Error('No speech captured'), { code: 'no-speech' }));
    };

    try {
      recognition.start();
    } catch (err) {
      finished = true;
      cleanup();
      const code = err?.name === 'NotAllowedError' ? 'not-allowed' : 'recognition-error';
      reject(Object.assign(new Error(err?.message || 'Could not start speech recognition'), { code }));
    }
  });

  const stop = () => {
    if (finished) return;
    finished = true;
    if (timerId) clearTimeout(timerId);
    try {
      recognition.abort();
    } catch {
      // ignore abort errors
    }
  };

  return { promise, stop };
}
