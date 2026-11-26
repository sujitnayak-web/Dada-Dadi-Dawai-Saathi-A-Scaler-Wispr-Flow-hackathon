# Interpret rules engine - notes

Run: `node unit_tests.js` (uses `test_stub/`), `INTERPRET_DATA_DIR=./lexicons node server.js` (PORT env, default 3000).
Env: `INTERPRET_DATA_DIR` (default `./lexicons`), `INTERPRET_ML_PATH` (default `./ml/model.json`).

## Pipeline (interpret.js)
1. **Normalise**: NFC, lowercase, zero-width strip, native digits -> ASCII, apostrophes dropped, punctuation -> space,
   fillers removed (shared fillers for the language + `*`, plus lexicon `filler` entries; never anything labelled
   yes/no/negator/taken/not_yet, nor safety negators/contrast markers), `variants.json` applied (stated + hi + en),
   then two candidates: 3+ repeats -> 2 (primary) and -> 1 (alternate). The candidate with the best match wins.
2. **Medical guard** (first, final): any `medical_patterns` regex (stated + hi + en + `*`) on raw/normalised text,
   or a `question_cue` together with a detected medicine or a number/dosage word -> `medical_question`.
3. **Lexicon match**: longest phrase first, per language. Fallback hi+en is also run when language is weak (`od`),
   missing/unknown, or nothing decisive matched. Best language = highest match strength; negators and question
   cues found by the other consulted lexicons are merged in (can only make the result safer).
4. **Negation/context** (`decide`): a negator adjacent (gap <= `PAIR_MAX_GAP`) to a `taken` verb negates it ->
   not_yet. Plain negator / not_yet phrase alone -> not_yet. Plain `yes` + any negator or not_yet -> unclear.
   Yes + contrast marker or question cue -> unclear. Different negator texts with a taken verb (double negative)
   -> not_yet capped at `DOUBLE_NEG_CAP`. Safety negators (nahi, not, never, native forms...) block yes even if the
   lexicon missed them.
5. **Medicine**: canonical + aliases, exact or Levenshtein <= 1 for aliases of length >= 6. Any mentioned medicine
   different from `expected_medicine` -> never yes.
6. **Decision**: yes only with a clear yes/taken, no negator, no contrast, no mismatch, no medical cue, final >= 0.6.
7. **Confidence**: `final = rule * (0.6 + 0.4*rec)` (rec default 0.7); ML adds up to +0.08 when its argmax equals the
   rule intent, subtracts up to 0.2 when its probability for the rule intent is < 0.25; ML may only downgrade a yes
   to unclear via the threshold. Yes without any medicine named is capped at 0.85.
8. **followup_needed** = unclear, medical, mismatch, contrast, or confidence < 0.6. 9. **reason** lists evidence.

## Tuning (`CFG` at top of interpret.js)
- Fewer missed yeses: lower `YES_THRESHOLD` (min ~0.5) or raise `DEFAULT_REC_CONF`. Never relax negation rules.
- Stricter: raise `YES_THRESHOLD`, `NEEDS_REVIEW_PENALTY`, `COMPETING_PENALTY`.
- ML influence: `ML_AGREE_BONUS`, `ML_DISAGREE_PENALTY`, `ML_DISAGREE_PROB`.
- Weak recognition languages: `WEAK_LANGS`. Negator pairing distance: `PAIR_MAX_GAP`.
- Contrast markers / safety negators: constants at top, plus optional `shared/contrast.json`.

## Assumptions about data
- Label classes: yes, taken -> affirmative; no, negator, not_yet -> negation; question_cue; filler.
  The `note` (pre/post-verb) field is ignored: pairing is position-agnostic.
- `script` is informational; matching works on the normalised text of every entry.
- `medicines.json`, `medical_patterns.json` regexes use JS syntax, compiled `iu` (fallback `i`), run on lowercase text.
- `numerals.words` is used only for the "question cue + dosage number" guard.
- `contrast.json` (optional) is an array or `{lang:[...]}`; the contract has no contrast label, so a built-in list exists.
- ML text = normalised tokens joined by space. `language_specific` is ignored (one model). `interpret(input, {model})`
  second argument is a test-only hook. Elongation like "haannn" collapses to "haann"; add such forms to lexicon/variants.