<div align="center">

<img src="assets/logo.svg" alt="Dada-Dadi Dawai Saathi logo" width="130" />

# Dada-Dadi Dawai Saathi

### *Medicine Companion*

**A voice-first medicine reminder for elderly people in India, in their own language.**

[![Status](https://img.shields.io/badge/status-prototype-E8590C?style=for-the-badge)]()
[![Languages](https://img.shields.io/badge/languages-11-0F766E?style=for-the-badge)]()
[![Node](https://img.shields.io/badge/node-%E2%89%A520-339933?style=for-the-badge&logo=node.js&logoColor=white)]()
[![Python](https://img.shields.io/badge/python-3.9%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)]()
[![scikit-learn](https://img.shields.io/badge/scikit--learn-ML%20second%20opinion-F7931E?style=for-the-badge&logo=scikitlearn&logoColor=white)]()
[![Tests](https://img.shields.io/badge/tests-222%20passing-2EA44F?style=for-the-badge)]()

### 🌐 [Visit Live Website](https://dada-dadi-dawai-saathi-a-scaler-wis.vercel.app/)

[The Problem](#-the-problem) · [How It Works](#-how-it-works) · [Languages](#-11-languages) · [Interpret Module](#-the-interpret-module) · [Results](#-results-the-honest-version) · [Limitations](#-known-limitations) · [Team](#-team--credits)

</div>

---

## 🧓 The Problem

Elderly people often take **4 to 8 medicines a day**. They may forget doses, accidentally take medicines twice, or stop medication when they feel fine. Their children may live in other cities and cannot always check on them.

A missed blood pressure or diabetes tablet can have serious consequences.

- **Who:** Seniors with chronic conditions, living alone or with a spouse, across towns and cities in India.
- **How many:** India has over **140 million people aged 60+**.
- **How often:** Every day, several times a day.

## 🗣️ How It Works

At the scheduled time, the application is designed to communicate with the senior in their preferred language.

> *"Dadi, it is 8 AM. Did you take your BP tablet?"*

The senior can respond with "Yes" or "Not yet". The system interprets the response and determines the appropriate next action.

### Workflow

```mermaid
flowchart LR
    A([⏰ Scheduled time]) --> B[🔊 Speak reminder in her language]
    B --> C{🎙️ She replies}
    C -->|Yes| D[✅ Log dose as taken]
    C -->|Not yet| E[⏳ Remind again in 15 min]
    C -->|No reply / unclear| F[📞 Family escalation]
    C -->|Medical question| G[🩺 Refer to doctor / family]
    E --> C
    D --> H[👨‍👩‍👧 Family can check medication status]
```

### What Is Built in This Repository?

| Component | Status |
|---|---|
| **Interpret Module:** Converts speech-recognition transcripts into structured decisions | ✅ Built and tested |
| Reminder text in 11 languages (`translations.json`) | ✅ Drafted, needs native review |
| Text-to-speech, scheduler, family alerts, mobile or web app | 🛠️ Planned |

## 🧠 The Interpret Module

The Interpret module takes the transcript from browser speech recognition and returns a structured decision.

**It never makes network calls**, so the Node.js backend can import it directly.

### Example

```js
const interpret = require('./DDDS/interpret');

interpret({
  transcript: 'haan li',
  language: 'hi',
  expected_medicine: 'amlodipine',
  recognition_confidence: 0.9
});
```

### Example Response

```json
{
  "intent": "yes",
  "confidence": 0.85,
  "followup_needed": false,
  "medicine_mentioned": null,
  "language_detected": "hi",
  "reason": "matched 'haan li'=taken; ... ML p(yes)=1.00 (+0.08)"
}
```

### Supported Intents

| Intent | Meaning | Expected Action |
|---|---|---|
| ✅ `yes` | Clear, un-negated yes about the correct medicine | Log the dose |
| ⏳ `not_yet` | Medicine not taken yet or will be taken later | Remind again in 15 minutes |
| ❓ `unclear` | Response cannot be interpreted confidently | Ask again, then escalate |
| 🩺 `medical_question` | Questions such as "Can I take two tablets?" or "I feel dizzy" | **Never answer. Refer to a doctor or family member.** |

### 🛡️ Safety First

> **A wrong "yes" is worse than a missed "yes".**

A false confirmation can give family members a misleading sense of security. When uncertain, the system should choose `unclear`.

- Negations are understood: *"nahi li"*, *"li nahi"*, *"haan but not the BP one"*.
- A yes followed by a no in the same sentence is classified as `unclear`.
- A different medicine than expected cannot produce a positive confirmation.
- Uncertainty ("pata nahi", "maybe") never produces a yes.
- Truncated or noisy replies never produce a confident yes.
- The system never answers medical questions.
- The ML model only adjusts confidence. It cannot override safety rules.

### ⚙️ Interpretation Pipeline

```text
transcript
    ↓
normalise
    ↓
lexicon + rules
    ↓
negation and clauses
    ↓
medicine check
    ↓
medical-question guard
    ↓
confidence calculation
    ↓
ML second opinion (confidence only)
    ↓
structured decision
```

## 🌏 11 Languages

Each language has a lexicon with native script and Roman transliteration, along with mixed Hindi and English forms.

| | Language | Native Name | Lexicon Entries |
|:-:|---|---|--:|
| 🟠 | Hindi | हिन्दी | 214 |
| 🟡 | Odia | ଓଡ଼ିଆ | 181 |
| 🟢 | Gujarati | ગુજરાતી | 176 |
| 🔵 | Marathi | मराठी | 186 |
| 🟣 | Tamil | தமிழ் | 210 |
| 🔴 | Telugu | తెలుగు | 207 |
| 🟤 | Bengali | বাংলা | 184 |
| ⚪ | Kannada | ಕನ್ನಡ | 182 |
| 🟠 | Malayalam | മലയാളം | 287 |
| 🟡 | Punjabi | ਪੰਜਾਬੀ | 180 |
| 🟢 | English | English | 154 |

> ⚠️ All non-English lexicons are drafts. Every entry requiring native-speaker review is listed in [`DDDS/lexicons/needs_review.json`](DDDS/lexicons/needs_review.json).

## 📊 Results (The Honest Version)

The main test set was used while building the engine, so its score is a **development score** and looks very high.

The more meaningful measurement is how the engine performed the first time it encountered a fresh test set.

| Test Set | First Run on Unseen Data | False Yes | After Fixes |
|---|:-:|:-:|:-:|
| `holdout` (330 phrases) | **78.2%** | 10 | 95.5% |
| `holdout2` (110, written blind) | **82.7%** | 10 | 99.1% |
| `holdout3` (110, written blind) | **88.2%** | 3 | 100% |

After the fixes, **false yes is 0 on every set**.

A realistic expectation for completely new real-world phrases is approximately **80–90%**.

More details: [`DDDS/README.md`](DDDS/README.md).

## ⚠️ Known Limitations

- Lexicons, patterns and test items have not yet been verified by native speakers.
- Training data is synthetic. There is no real elderly speech data or real speech-recognition output in the evaluation.
- Test sets are small and were written by the same author as the engine, so accuracy may be overstated.
- A rare medicine name that is not in the list can still produce a false yes.
- Text-to-speech, scheduler, family alerts and other planned features are not yet fully implemented in the prototype.

## 🗺️ Roadmap

- [ ] Native-speaker review of all 11 lexicons and reminder messages.
- [ ] A fresh blind test set written by native speakers.
- [ ] Real recorded speech from elderly users through browser speech recognition.
- [ ] Text-to-speech in 11 languages.
- [ ] Scheduler, 15-minute retry and family escalation.
- [ ] Family question: "Did Dadi take her medicines today?"
- [ ] Further improvements to the mobile and web experience.

## 🩺 Disclaimer

Dada-Dadi Dawai Saathi is a **medicine reminder companion, not a medical-advice system**.

It does not replace doctors, pharmacists, or qualified healthcare professionals. AI-generated interpretations should not be treated as medical diagnoses or medication instructions.

For medical questions or uncertainty about medication, contact a qualified healthcare professional.

---

## 👥 Team & Credits

### Team Odyssey

| Team Member | Role |
|---|---|
| **Aditya Priyadarshan** | 👑 Team Lead |
| **Sujit Kumar Nayak** | 🧠 ML Lead |
| **Saitirtha Behera** | 🎨 Frontend & Deployment Lead |

### Contributors

- **[Aditya Priyadarshan](https://github.com/Thankso112)**
- **[Sujit Kumar Nayak](https://github.com/sujitnayak-web)**
- **[Saitirtha Behera](https://github.com/SaitirthaBehera)**

### AI Tools

AI tools were used during the development of this project:

- **Claude (Anthropic):** Pipeline, validation, ML and API code, and documentation.
- **Gemini & Google AI Studio:** Frontend prototyping and development assistance.

### Open-Source Technologies

React, Vite, Tailwind CSS, FastAPI, pandas, scikit-learn and other open-source libraries.

For the complete dependency list, refer to the project's `package.json` and `backend/requirements.txt` files.

### Hackathon

**Built for the Scaler × Wispr Flow Hackathon.**

---

<div align="center">

### Made with ❤️ by Team Odyssey

*Technology should make caring for our elders easier.*

**Dada-Dadi Dawai Saathi 🧡**

</div>
