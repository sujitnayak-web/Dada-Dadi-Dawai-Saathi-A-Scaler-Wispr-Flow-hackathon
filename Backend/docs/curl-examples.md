# curl examples

```bash
BASE=http://localhost:3000   # change to your PORT or deployed URL
```

> Shapes for endpoints owned by Parts A and B (health, doses, simulate, reset, events)
> are samples. Check their code for exact fields. Dose id `3` is the 9 PM tablet in the demo seed.

## GET /api/health

```bash
curl $BASE/api/health
```
```json
{ "ok": true, "status": "up", "demoMode": true }
```

## GET /api/doses/today

```bash
curl $BASE/api/doses/today
```
```json
{
  "ok": true,
  "doses": [
    {
      "id": 3, "medicine_id": 3, "senior_id": 1, "medicine_name": "BP tablet",
      "time_hhmm": "21:00", "date_local": "2026-11-25",
      "scheduled_at": "2026-11-25T15:30:00.000Z", "status": "pending", "attempts": 1,
      "last_reminded_at": "2026-11-25T15:30:00.000Z", "next_reminder_at": null, "responded_at": null
    }
  ]
}
```

## POST /api/doses/:id/response

### Yes, high confidence (marked taken)

```bash
curl -X POST $BASE/api/doses/3/response \
  -H "Content-Type: application/json" \
  -d '{"transcript":"haan le li","language":"hi-IN"}'
```
```json
{
  "ok": true,
  "dose": { "id": 3, "medicine_name": "BP tablet", "status": "taken", "responded_at": "2026-11-25T15:32:10.000Z", "next_reminder_at": null },
  "retry": false,
  "message": "Great, Dadi. Medicine noted as taken.",
  "intent": "yes",
  "confidence": 0.9
}
```

### Low confidence (NOT marked taken, asks again)

```bash
curl -X POST $BASE/api/doses/3/response \
  -H "Content-Type: application/json" \
  -d '{"transcript":"hmm ok","language":"en-IN"}'
```
```json
{
  "ok": true,
  "dose": { "id": 3, "status": "pending" },
  "retry": true,
  "message": "Sorry Dadi, I did not understand. Please say yes if you took the medicine, or say not yet.",
  "intent": "yes",
  "confidence": 0.6
}
```

### Not yet

```bash
curl -X POST $BASE/api/doses/3/response \
  -H "Content-Type: application/json" \
  -d '{"transcript":"abhi nahi","language":"hi-IN"}'
```
```json
{
  "ok": true,
  "dose": { "id": 3, "status": "pending", "next_reminder_at": "2026-11-25T15:47:10.000Z" },
  "retry": false,
  "message": "Okay, Dadi. I will remind you again in about 15 minutes.",
  "intent": "not_yet",
  "confidence": 0.9
}
```

### Medical question (fixed safe answer, dose unchanged)

```bash
curl -X POST $BASE/api/doses/3/response \
  -H "Content-Type: application/json" \
  -d '{"transcript":"can I take two tablets?","language":"en-IN"}'
```
```json
{
  "ok": true,
  "dose": { "id": 3, "status": "pending" },
  "retry": false,
  "message": "Please ask your doctor or family about this.",
  "intent": "medical_question",
  "confidence": 0.9
}
```

### Validation error (400) and missing dose (404)

```bash
curl -X POST $BASE/api/doses/3/response -H "Content-Type: application/json" -d '{"transcript":"   "}'
```
```json
{ "ok": false, "error": { "code": "VALIDATION_ERROR", "message": "transcript must not be empty." } }
```
```bash
curl -X POST $BASE/api/doses/9999/response -H "Content-Type: application/json" -d '{"transcript":"haan"}'
```
```json
{ "ok": false, "error": { "code": "NOT_FOUND", "message": "Dose 9999 was not found." } }
```

## GET /api/alerts

```bash
curl $BASE/api/alerts
```
```json
{
  "ok": true,
  "alerts": [
    { "id": 2, "dose_id": 3, "text": "Dadi missed the BP tablet scheduled at 9:00 PM.", "severity": "red", "kind": "missed", "created_at": "2026-11-25T16:30:00.000Z" },
    { "id": 1, "dose_id": 3, "text": "Dadi did not respond for the BP tablet at 9:10 PM.", "severity": "warning", "kind": "no_response", "created_at": "2026-11-25T15:40:00.000Z" }
  ]
}
```

## GET /api/summary

```bash
curl $BASE/api/summary
```
```json
{
  "ok": true,
  "text": "Dadi took 2 of 3 medicines today. The 9 PM tablet is pending.",
  "counts": { "total": 3, "taken": 2, "pending": 1, "no_response": 0, "missed": 0 },
  "pendingDoses": [ { "id": 3, "medicine_name": "BP tablet", "time_hhmm": "21:00", "status": "pending" } ]
}
```

## POST /api/reminders/simulate  (Part B, demo only)

```bash
curl -X POST $BASE/api/reminders/simulate \
  -H "Content-Type: application/json" \
  -d '{"doseId":3}'
```
```json
{ "ok": true, "message": "Reminder simulated for dose 3." }
```

## POST /api/reset  (Part A, demo only)

```bash
curl -X POST $BASE/api/reset
```
```json
{ "ok": true, "message": "Demo data reset." }
```

## GET /api/events  (live stream, Server-Sent Events)

```bash
curl -N $BASE/api/events
```
```text
event: reminder_due
data: {"id":3,"medicine_name":"BP tablet","status":"pending","attempts":1}

event: dose_updated
data: {"id":3,"medicine_name":"BP tablet","status":"taken"}

event: alert_created
data: {"id":1,"dose_id":3,"kind":"no_response","severity":"warning","text":"Dadi did not respond for the BP tablet at 9:10 PM."}
```