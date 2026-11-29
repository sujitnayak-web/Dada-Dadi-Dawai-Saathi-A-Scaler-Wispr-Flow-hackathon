# 💊 Dadi-Dada Dawai Saathi: Backend
 
A voice-first medicine reminder backend (prototype). It reminds a senior (Dadi) to take her medicines, listens to her spoken reply, and keeps her family informed. The frontend sends what she said as text; the backend decides what it means, updates the dose, and raises alerts when needed.
 
> **Safe by default:** no real messages are ever sent; transcripts are hidden from logs in production
 
## 🧰 Tech stack
 
| | Technology | Used for |
|---|---|---|
| 🟢 | Node.js 20+ | Runtime |
| 🚂 | Express | Web server and routing |
| 🗄️ | SQLite (`better-sqlite3`) | Database |
| 📡 | Server-Sent Events (SSE) | Live updates to the frontend |
| ⏱️ | Scheduler (`setInterval`) | Reminder timing |
| 🔐 | CORS + `express-rate-limit` | Basic API protection |
| 🧪 | Node built-in test runner | Tests |
| ☁️ | Render / Railway | Deployment |
 
---
 
## 🚀 Quick start
 
```bash
npm install
cp .env.example .env      # then edit if needed
npm start                 # API on http://localhost:3000
```
 
The database file is created automatically on first start and seeded with one senior, three medicines (BP tablet 08:00, Sugar tablet 13:00, Calcium 21:00) and today's doses.
 
Check it works:
 
```bash
curl http://localhost:3000/api/health
```
 
### Scripts
 
| Command | What it does |
|---|---|
| `npm start` | Starts the API and the reminder scheduler |
| `npm run seed` | Seeds the database only if it is empty |
| `npm run seed -- --reset` | Also wipes and recreates today's doses |
| `npm test` | Runs all tests (Node's built-in test runner) |
 
---
 
## ⚙️ Configuration (`.env`)
 
| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port the API listens on (set automatically on Render/Railway) |
| `FRONTEND_ORIGIN` | `http://localhost:5173` | Browser origin(s) allowed by CORS. Separate several with commas |
| `DEMO_MODE` | `false` | `true` = fast timings for live demos (see below) |
| `NODE_ENV` | `development` | `production` hides transcripts from logs |
| `DB_PATH` | `./data/dadi.db` | SQLite file. On a host, point it at the persistent disk |
| `TWILIO_*`, `FAMILY_WHATSAPP_TO` | unset | Reserved for the Twilio notifier stub. Not used by the prototype |
 
### Timings
 
| | Demo mode | Real mode |
|---|---|---|
| Wait for a reply after a reminder | 5 s | 20 s |
| Grace period before a dose is "missed" | 20 s | 1 hour |
| Delay before re-reminding after "not yet" | 15 s | 15 min |
| Scheduler tick | 1 s | 30 s |
 
---
 
## 🔄 How it works
 
### Dose status flow
 
```
pending ──► no_response ──► missed
   │
   └──► taken   (only via a confident "yes")
```
 
1. At the scheduled time, a **reminder** is sent (`reminder_due` event).
2. If there is no reply, she is asked a **second time**.
3. Still silent: the dose becomes `no_response` and a **warning alert** is created.
4. Once the grace period passes: the dose becomes `missed` and a **red alert** is created.
5. If she says "not yet", the dose stays `pending` and she is reminded again after a delay.
### 🔒 The golden rule
 
A dose is marked **taken** only when all three are true:
 
```
intent === 'yes'  AND  confidence >= 0.75  AND  followup_needed !== true
```
 
Anything less is **not** taken and the reminder flow carries on. Medical questions ("can I take two?", "I feel dizzy") never get an answer from the system: a fixed safe message is returned and the dose is left unchanged.
 
The rule lives in `services/responseService.js`, not in the interpreter, so a smarter interpreter can never weaken it.
 
---
 
## 🔌 API
 
All responses are JSON. Success: `{ "ok": true, ... }`. Failure: `{ "ok": false, "error": { "code", "message" } }`.
 
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Health check (used by Render/Railway) |
| GET | `/api/doses/today` | Today's doses |
| GET | `/api/doses/:id` | One dose |
| POST | `/api/doses/:id/response` | Send what she said |
| POST | `/api/reminders/simulate` | Force a reminder for the next pending dose (demos) |
| GET | `/api/alerts` | Alerts, newest first |
| GET | `/api/summary` | Plain-language summary for the family, with counts |
| GET | `/api/events` | Live event stream (SSE) |
| POST | `/api/reset` | Wipe and recreate today's doses (prototype only) |
 
### Send a reply
 
```bash
curl -X POST http://localhost:3000/api/doses/1/response \
  -H "Content-Type: application/json" \
  -d '{"transcript":"haan le li","language":"hi-IN"}'
```
 
- `transcript`: required, text, 1 to 500 characters
- `language`: optional, one of `hi-IN`, `en-IN`, `bn-IN`, `ta-IN`, `te-IN`, `mr-IN` (defaults to the senior's language)
More examples and sample responses are in [`docs/curl-examples.md`](docs/curl-examples.md). A Postman collection is in [`docs/postman.json`](docs/postman.json).
 
### Live events (SSE)
 
`GET /api/events` stays open and pushes:
 
| Event | When |
|---|---|
| `reminder_due` | A reminder should be spoken now |
| `dose_updated` | A dose changed status or attempts |
| `alert_created` | A new alert was raised |
 
```js
const es = new EventSource('http://localhost:3000/api/events');
es.addEventListener('reminder_due', (e) => console.log(JSON.parse(e.data)));
```
 
---
 
## 📁 Project structure
 
```
dadi-backend/
├── package.json
├── .env.example
├── render.yaml / railway.json     deploy configs
├── src/
│   ├── server.js                  entry point, wires everything
│   ├── app.js                     Express app, CORS, rate limit, routes
│   ├── config.js                  reads .env, exports timings
│   ├── logger.js                  safe logger (no transcripts in production)
│   ├── validate.js                input validation helpers and ApiError
│   ├── db/                        schema.sql, index.js, seed.js, repo.js (all SQL lives in repo.js)
│   ├── events/                    bus.js (EventEmitter), sse.js (GET /api/events)
│   ├── scheduler/                 stateMachine.js (pure), runner.js (tick), routes.js (simulate)
│   ├── interpret/index.js         keyword interpreter (replaceable, see below)
│   ├── services/                  responseService, alertService, summaryService
│   ├── notifier/                  console notifier + Twilio stub
│   └── routes/                    doses, responses, alerts, summary, admin
├── scripts/seed.js
├── tests/                         stateMachine, goldenRule, api.smoke
└── docs/                          curl-examples.md, postman.json
```
 
### Replacing the interpreter
 
`src/interpret/index.js` is a simple keyword matcher for English and Hindi/Hinglish. A real one can replace it as long as it keeps the same signature:
 
```js
interpret(transcript, language) -> { intent, confidence, followup_needed }
// intent: 'yes' | 'no' | 'not_yet' | 'unclear' | 'medical_question'
// confidence: 0 to 1
```
 
---
 
## 🧪 Tests
 
```bash
npm test
```
 
- `stateMachine.test.js`: reminder timing rules (pure, no database)
- `goldenRule.test.js`: the 0.75 confidence rule, alert and summary wording
- `api.smoke.test.js`: end-to-end check of every route using an in-memory database
---
 
## ☁️ Deploying
 
### Render
New → Blueprint → pick this repo. `render.yaml` sets up the service, health check and a 1 GB persistent disk at `/var/data`. Set `FRONTEND_ORIGIN` in the dashboard.
 
### Railway
`railway.json` is included. Add a volume (for example mounted at `/data`), set `DB_PATH=/data/dadi.db`, and set `FRONTEND_ORIGIN`.
 
> ⚠️ **Important:** `DB_PATH` must point at the persistent disk/volume, or the data is lost on every redeploy.
 
---
 
## 🛡️ Security notes
 
- CORS only allows the configured frontend origin(s).
- Request bodies are limited to 50 kB; `/api` is rate limited to 300 requests per minute.
- In production, transcripts are redacted from logs.
- `/api/reset` has no authentication. It is for the prototype only; add authentication before any real use.
- The notifier is a console stub. No real WhatsApp or SMS messages are sent.
 
