<div align="center">

<img src="assets/logo.svg" alt="Dadi-Dada Dawai Saathi logo" width="130" />

# Dadi-Dada Dawai Saathi
### *Medicine Companion*

**A voice-first medicine reminder for elderly people in India, in their own language.**

![Status](https://img.shields.io/badge/status-prototype-E8590C?style=for-the-badge)
![Languages](https://img.shields.io/badge/languages-11-0F766E?style=for-the-badge)
![Node](https://img.shields.io/badge/node-%E2%89%A518-339933?style=for-the-badge&logo=node.js&logoColor=white)
![Python](https://img.shields.io/badge/python-3.9%2B-3776AB?style=for-the-badge&logo=python&logoColor=white)
![scikit-learn](https://img.shields.io/badge/scikit--learn-ML%20second%20opinion-F7931E?style=for-the-badge&logo=scikitlearn&logoColor=white)
![Tests](https://img.shields.io/badge/tests-222%20passing-2EA44F?style=for-the-badge)

[The problem](#-the-problem) · [How it works](#-how-it-works) · [Languages](#-11-languages) · [Quick start](#-quick-start) · [Results](#-results-the-honest-version) · [Limitations](#-known-limitations)

</div>

---

## 🧓 The problem

Elderly people often take **4 to 8 medicines a day**. They forget doses, double up, or stop when they feel fine. Their children live in other cities and cannot check on them. A missed blood pressure or diabetes tablet can lead to a hospital admission.

- **Who:** seniors with chronic conditions, living alone or with a spouse, across towns and cities in India
- **How many:** India has over **140 million people aged 60+**
- **How often:** every day, several times a day

## 🗣️ How it works

At the scheduled time the app speaks in the senior's language:

> *"Dadi, it is 8 AM. Did you take your BP tablet?"*

She answers "Yes" or "Not yet." If she says "Not yet", it reminds her again in 15 minutes. If there is no reply, a family member gets a call or a message. The family can also ask, *"Did Dadi take her medicines today?"* and hear the answer.

```mermaid
flowchart LR
    A([⏰ Scheduled time]) --> B[🔊 Speak reminder<br/>in her language]
    B --> C{🎙️ She replies}
    C -->|Yes| D[✅ Log dose as taken]
    C -->|Not yet| E[⏳ Remind again in 15 min]
    C -->|No reply / unclear| F[📞 Alert a family member]
    C -->|Medical question| G[🩺 Never answer.<br/>Refer to doctor / family]
    E --> C
    D --> H[👨‍👩‍👧 Family can ask:<br/>Did Dadi take her medicines?]
```

### What is built in this repo

| Part | Status |
|---|---|
| **Interpret module**: turns the speech-recognition transcript into a safe, structured decision | ✅ Built and tested |
| Reminder text in 11 languages (`translations.json`) | ✅ Drafted, needs native review |
| Text-to-speech, scheduler, family alerts, mobile or web app | 🛠️ Planned |

## 🧠 The Interpret module

It takes the transcript from the browser's speech recognition and returns a decision. **It never makes network calls**, so the Node backend can import it directly.

```js
const interpret = require('./DDDS/interpret');

interpret({
  transcript: 'haan li',
  language: 'hi',
  expected_medicine: 'amlodipine',   // optional
  recognition_confidence: 0.9        // optional, 0 to 1
});
```

```json
{
  "intent": "yes",
  "confidence": 0.85,
  "followup_needed": false,
  "medicine_mentioned": null,
  "language_detected": "hi",
  "reason": "matched \"haan li\"=taken; ... ML p(yes)=1.00 (+0.08)"
}
```

| Intent | Meaning | What the app does |
|---|---|---|
| ✅ `yes` | Clear, un-negated yes about the right medicine | Log the dose |
| ⏳ `not_yet` | Not taken yet, or will take later | Remind again in 15 minutes |
| ❓ `unclear` | Cannot be sure | Ask again, then alert family |
| 🩺 `medical_question` | e.g. "can I take two tablets?", "I feel dizzy" | **Never answer.** Refer to doctor or family |

### 🛡️ Safety first

> **A wrong "yes" is worse than a missed "yes"**, because it gives the family false reassurance. When in doubt, the answer is `unclear`.

- Negations are understood: *"nahi li"*, *"li nahi"*, *"haan but not the BP one"*
- A yes followed by a no in the same sentence is `unclear`
- A **different medicine** than expected can never give a yes
- Uncertainty ("pata nahi", "maybe") and double negation never give a yes
- Truncated or noisy replies ("ha.. kh..") never give a yes
- The product **never answers medical questions**
- The ML model only raises or lowers confidence. It can never override a safety rule.

### ⚙️ Pipeline

```
transcript → normalise → lexicon + rules → negation and clauses → medicine check
          → medical-question guard → confidence → ML second opinion (confidence only)
```

## 🌏 11 languages

Each language has a lexicon with native script and Roman transliteration, plus mixed Hindi and English forms.

| | Language | Native name | Lexicon entries |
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

> ⚠️ All non-English lexicons are drafts. Every entry that needs a native speaker's review is listed in [`DDDS/lexicons/needs_review.json`](DDDS/lexicons/needs_review.json).

## 🚀 Quick start

```bash
git clone https://github.com/sujitnayak-web/Dadi-Dada-Dawai-Saathi-Medicine-Companion.git
cd Dadi-Dada-Dawai-Saathi-Medicine-Companion/DDDS

# 1. Run the tests (Node 18+, no installs needed)
node unit_tests.js
node safety_tests.js
node accuracy_tests.js

# 2. Train the ML second opinion (optional, Python 3.9+)
pip install -r ml/requirements.txt
python ml/generate_data.py
python ml/train.py

# 3. Evaluate
node eval/run_eval.js                  # main test set
node eval/run_eval.js --set holdout3   # any other set in eval/

# 4. Try the API
node server.js                         # http://localhost:3000
curl -X POST localhost:3000/interpret \
  -H 'content-type: application/json' \
  -d '{"transcript":"kya main do goli le sakta hoon","language":"hi"}'
# -> {"intent":"medical_question", ...}
```

## 📁 Repository structure

```
DDDS/
├── interpret.js          # the Interpret module (pure JS, no network)
├── server.js             # POST /interpret wrapper for testing
├── translations.json     # 8 reminder messages x 11 languages
├── Engine_Notes.md       # engine design notes
├── lexicons/             # per-language JSON + shared/ (medicines, patterns, variants)
├── ml/                   # synthetic data, training script, exported model.json
├── eval/                 # test sets, run_eval.js, results/
├── unit_tests.js         # 153 tests (stub lexicons)
├── safety_tests.js       # 35 tests (real lexicons)
└── accuracy_tests.js     # 34 tests (real lexicons)
```

## 📊 Results (the honest version)

The main test set was used while building the engine, so its score is a **development score** and looks very high. The real accuracy is how the engine did the **first time it saw a fresh set**:

| Test set | First run on unseen data | False yes | After fixing the causes (now tuned) |
|---|:-:|:-:|:-:|
| `holdout` (330 phrases) | **78.2%** | 10 | 95.5% |
| `holdout2` (110, written blind) | **82.7%** | 10 | 99.1% |
| `holdout3` (110, written blind) | **88.2%** | 3 | 100% |

After the fixes, **false yes is 0 on every set**. A realistic expectation for brand-new real phrases is about **80 to 90%**. Details: [`DDDS/README.md`](DDDS/README.md).

## ⚠️ Known limitations

- Lexicons, patterns and test items are **not yet verified by native speakers**
- Training data is synthetic. There is **no real elderly speech** and no real speech-recognition output yet
- Test sets are small and were written by the same author as the engine, so accuracy is probably overstated
- A rare medicine name that is not in the list can still give a false yes. Keep the prompt specific ("your BP tablet")
- No text-to-speech, scheduler, family alerts or app yet

## 🗺️ Roadmap

- [ ] Native-speaker review of all 11 lexicons and the reminder messages
- [ ] A fresh blind test set written by native speakers
- [ ] Real recorded speech from elderly users through the browser's speech recognition
- [ ] Text-to-speech in 11 languages
- [ ] Scheduler, 15-minute retry and family escalation (call or message)
- [ ] Family question: "Did Dadi take her medicines today?"
- [ ] Mobile or web app

## 🩺 Disclaimer

Dawai Saathi is a **reminder tool, not medical advice**. It never answers medical questions and must never replace a doctor. For any health question, contact a doctor or a family member.

## 👥 Team

<!-- TODO: add names and roles -->
| Name | Role |
|---|---|
| TODO | TODO |

## 📄 License

<!-- TODO: choose a license, for example MIT -->
TODO

## 📬 Contact

<!-- TODO: add email or link -->
TODO

<div align="center">

*Made with care for every Dadi and Dada.* 🧡

</div>
