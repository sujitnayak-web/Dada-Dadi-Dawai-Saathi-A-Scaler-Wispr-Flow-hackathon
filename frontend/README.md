# Dadi-Dada Dawai Saathi — Frontend

Mobile-first voice medicine reminder web interface built with React, Vite, and plain CSS variables, connected to the live backend API and multilingual interpretation engine.

> **Reminder tool only, not medical advice.**

## Features

- **Live Backend + SSE Sync**: Connects over HTTP/SSE (`VITE_API_URL`) to the Express + SQLite + NLP/ML backend, handles Render cold starts (`30–60s` with automatic single retry), and dedupes updates by `dose.id` while re-fetching on SSE reconnect.
- **Independent Senior & Family Languages (11 Languages)**: Senior tab and Family tab remember separate chosen languages (`hi-IN`, `or-IN`, `gu-IN`, `mr-IN`, `ta-IN`, `te-IN`, `bn-IN`, `kn-IN`, `ml-IN`, `pa-IN`, `en-IN`) with culturally localized Grandmother/Grandfather honorifics.
- **Senior Voice Flow**: Speaks reminders via `speechSynthesis` on `reminder_due` SSE events, listens via `SpeechRecognition` in the same language code, retries up to 2 times on unclear replies, displays exact backend messages for `medical_question`, and includes `Yes` / `Not yet` fallback buttons.
- **Family View**: Live dose chart, alerts list updated via `alert_created` SSE, live summary counts, printable A4 chart (`@media print`), and Demo tools (`Simulate reminder`, `Reset`, `Voice Brain Inspector`).

## Local Setup

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in **Google Chrome** or **Microsoft Edge**.

### Environment Configuration

`.env` and `.env.example` use:

```env
VITE_API_URL=https://dada-dadi-saathi-backend.onrender.com
```

Make sure the backend `FRONTEND_ORIGIN` includes your local origin (`http://localhost:5173`) and deployed frontend URL to allow CORS.
