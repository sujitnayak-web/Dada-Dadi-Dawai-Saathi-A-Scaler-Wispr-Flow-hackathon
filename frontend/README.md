# Dadi-Dada Dawai Saathi — Frontend

Mobile-first voice medicine reminder web interface built with React, Vite, and plain CSS variables.

> **Reminder tool only, not medical advice.**

## Features

- **11-Language Picker & Culturally Localized Elder Honorifics** (`hi-IN`, `or-IN`, `gu-IN`, `mr-IN`, `ta-IN`, `te-IN`, `bn-IN`, `kn-IN`, `ml-IN`, `pa-IN`, `en-IN`) using `public/translations.json` and `src/data/honorifics.js` (automatically switches between *Dadi/Dada*, *Jejema/Jejebapa*, *Aaji/Ajoba*, *Baa/Dada*, *Paatti/Thatha*, *Thakuma/Dadu*, *Grandma/Grandpa*, etc.; non-English strings marked for native speaker review).
- **Senior View**: Single-task medicine reminder with time-of-day cues, `speechSynthesis` + `SpeechRecognition`, gentle chime fallback, `164px` primary mic button with reduced-motion-safe listening ring, retry attempt indicator, `76px` `Yes` / `Not yet` fallback buttons, and microphone-denied button-only mode.
- **Family View**: Desktop two-column layout and mobile alert-first stacking, alternating sunken/surface schedule rows, progress bar, 7-day clinic pattern mini-strip, printable A4 chart (`@media print`), clay-tinted alert card with SMS/WhatsApp alert preview and `Call` action, spoken summary, SSE live event sync (`GET /api/events`), and collapsed `Demo tools` drawer with a **Voice Brain Inspector** + 1-click noisy-hall phrase simulator.
- **Setup View**: Grandmother/Grandfather/Custom persona selector, quick-add medicine chips, language, and schedule editor.
- **Mock Mode (`VITE_USE_MOCK=true`)**: Runs standalone without waiting on the backend, with in-browser mock intent matching adhering to the golden rule (`intent === "yes" && confidence >= 0.75`).

## Local Setup

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in **Google Chrome** or **Microsoft Edge**.

### Connecting to the Backend Later

Edit `.env`:

```env
VITE_USE_MOCK=false
VITE_API_BASE_URL=http://localhost:3001
```

## Real Phone Testing (`360px` width)

Chrome on Android requires a secure origin (`localhost` or `https://`) for microphone access. To test voice input on a connected Android device over USB:

```bash
adb reverse tcp:5173 tcp:5173
```

Then open `http://localhost:5173` on the phone's Chrome browser.
