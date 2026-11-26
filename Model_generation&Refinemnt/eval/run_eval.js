#!/usr/bin/env node
"use strict";
// Run: node eval/run_eval.js   (exit 1 if any false yes in category "negation" OR clear accuracy < 90%)
// Run 1 = engine as found (ML used if the engine finds ml/model.json). Run 2 = INTERPRET_DISABLE_ML=1.
// ASSUMPTION: the engine honours INTERPRET_DISABLE_ML. If both runs are identical, ml_vs_rules.json says so.
const fs = require("fs");
const path = require("path");
// --set <name>  evaluates eval/<name>.json (default: testset). Non-default sets write to eval/results/<name>/ so they never overwrite the main results.
const _si = process.argv.indexOf("--set");
const SET = _si >= 0 && process.argv[_si + 1] ? process.argv[_si + 1].replace(/[^a-z0-9_]/gi, "") : "testset";
const OUT = SET === "testset" ? path.join(__dirname, "results") : path.join(__dirname, "results", SET);
const MODEL = path.join(__dirname, "..", "ml", "model.json");
const INTENTS = ["yes", "not_yet", "unclear", "medical_question"];
const COLS = [...INTENTS, "error"]; // "error" = engine exception or invalid intent
const CLEAR_TARGET = 0.9;

const tests = JSON.parse(fs.readFileSync(path.join(__dirname, SET + ".json"), "utf8"));
const pct = (a, b) => (b ? +(a / b).toFixed(4) : null);
const avg = (xs) => (xs.length ? +(xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(4) : null);

function loadEngine(disableMl) {
  if (disableMl) process.env.INTERPRET_DISABLE_ML = "1"; else delete process.env.INTERPRET_DISABLE_ML;
  const p = require.resolve("../interpret.js");
  delete require.cache[p]; // re-read env/model if the engine caches at load time
  return require(p).interpret;
}

async function runAll(interpret) {
  const rs = [];
  for (const t of tests) {
    let out = null, err = null;
    try {
      out = await interpret({ transcript: t.transcript, language: t.language,
        expected_medicine: t.expected_medicine, recognition_confidence: t.recognition_confidence });
    } catch (e) { err = String((e && e.message) || e); }
    const pred = err ? "error" : (out && INTENTS.includes(out.intent) ? out.intent : "error");
    rs.push({ t, out, err, pred, ok: pred === t.expected_intent });
  }
  return rs;
}

function groupAcc(rs, keyFn) {
  const g = {};
  for (const r of rs) { const k = keyFn(r); g[k] = g[k] || { n: 0, correct: 0 }; g[k].n++; if (r.ok) g[k].correct++; }
  for (const k in g) g[k].accuracy = pct(g[k].correct, g[k].n);
  return g;
}
function matrix(rs) {
  const m = {};
  for (const e of INTENTS) { m[e] = {}; for (const c of COLS) m[e][c] = 0; }
  for (const r of rs) if (m[r.t.expected_intent]) m[r.t.expected_intent][r.pred]++;
  return m;
}
const csvRows = (scope, m) => INTENTS.map((e) => [scope, e, ...COLS.map((c) => m[e][c])].join(","));
const slim = (r) => ({ id: r.t.id, language: r.t.language, category: r.t.category, transcript: r.t.transcript,
  expected_intent: r.t.expected_intent, predicted_intent: r.pred, confidence: r.out ? r.out.confidence : null,
  reason: r.out ? r.out.reason : null, followup_needed: r.out ? r.out.followup_needed : null, error: r.err, output: r.out });
const write = (f, o) => fs.writeFileSync(path.join(OUT, f), typeof o === "string" ? o : JSON.stringify(o, null, 2));
const falseYes = (rs) => rs.filter((r) => r.pred === "yes" && r.t.expected_intent !== "yes");

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const perLang = {};
  for (const t of tests) perLang[t.language] = (perLang[t.language] || 0) + 1;
  for (const l in perLang) if (perLang[l] < 20) console.warn(`WARN testset: ${l} has only ${perLang[l]} items`);

  let on, off;
  try {
    on = await runAll(loadEngine(false));
    off = await runAll(loadEngine(true));
  } catch (e) { console.error("Cannot load ../interpret.js:", e.message); process.exit(2); }
  const modelPresent = fs.existsSync(MODEL);
  const rs = on; // primary results = engine as found

  // accuracy.json
  const clear = rs.filter((r) => r.t.category === "clear");
  const clearAcc = pct(clear.filter((r) => r.ok).length, clear.length);
  const fu = rs.filter((r) => r.out && typeof r.out.followup_needed === "boolean");
  const acc = {
    model_present: modelPresent, n: rs.length,
    overall: { correct: rs.filter((r) => r.ok).length, accuracy: pct(rs.filter((r) => r.ok).length, rs.length) },
    per_language: groupAcc(rs, (r) => r.t.language),
    per_category: groupAcc(rs, (r) => r.t.category),
    clear_only: { n: clear.length, accuracy: clearAcc, target: CLEAR_TARGET, pass: clearAcc !== null && clearAcc >= CLEAR_TARGET },
    clear_by_language: groupAcc(clear, (r) => r.t.language),
    followup_accuracy_informational: pct(fu.filter((r) => r.out.followup_needed === r.t.expected_followup).length, fu.length),
    engine_errors: rs.filter((r) => r.err).length,
  };
  write("accuracy.json", acc);

  // confusion_matrix.csv
  const lines = ["scope,expected," + COLS.join(",")];
  lines.push(...csvRows("overall", matrix(rs)));
  for (const l of Object.keys(perLang).sort()) lines.push(...csvRows(l, matrix(rs.filter((r) => r.t.language === l))));
  write("confusion_matrix.csv", lines.join("\n") + "\n");

  // false_yes.json
  const fy = falseYes(rs);
  const inCat = (c) => fy.filter((r) => r.t.category === c).map(slim);
  write("false_yes.json", { count: fy.length,
    in_negation: { count: inCat("negation").length, items: inCat("negation") },
    in_wrong_medicine: { count: inCat("wrong_medicine").length, items: inCat("wrong_medicine") },
    in_ambiguous: { count: inCat("ambiguous").length, items: inCat("ambiguous") },
    all_items: fy.map(slim) });

  // missed_yes / medical_misses
  const my = rs.filter((r) => r.t.expected_intent === "yes" && r.pred !== "yes").map(slim);
  const mm = rs.filter((r) => r.t.expected_intent === "medical_question" && r.pred !== "medical_question").map(slim);
  write("missed_yes.json", { count: my.length, items: my });
  write("medical_misses.json", { count: mm.length, items: mm });

  // calibration
  const nums = rs.filter((r) => r.out && typeof r.out.confidence === "number");
  const wrongHigh = nums.filter((r) => !r.ok && r.out.confidence > 0.8);
  write("confidence_calibration.json", {
    avg_confidence_correct: avg(nums.filter((r) => r.ok).map((r) => r.out.confidence)),
    avg_confidence_wrong: avg(nums.filter((r) => !r.ok).map((r) => r.out.confidence)),
    wrong_with_confidence_gt_0_8: wrongHigh.length, wrong_high_conf_items: wrongHigh.map(slim) });

  // ml_vs_rules
  const accOf = (x) => pct(x.filter((r) => r.ok).length, x.length);
  const clearOf = (x) => accOf(x.filter((r) => r.t.category === "clear"));
  const items = on.map((a, i) => { const b = off[i]; return { id: a.t.id, language: a.t.language, category: a.t.category,
    expected: a.t.expected_intent, with_ml: a.pred, without_ml: b.pred,
    conf_with_ml: a.out ? a.out.confidence : null, conf_without_ml: b.out ? b.out.confidence : null,
    intent_changed: a.pred !== b.pred, reason_changed: (a.out && a.out.reason) !== (b.out && b.out.reason) }; });
  const introduced = on.filter((a, i) => a.pred === "yes" && off[i].pred !== "yes" && a.t.expected_intent !== "yes").map(slim);
  const observable = items.some((x) => x.intent_changed || x.conf_with_ml !== x.conf_without_ml || x.reason_changed);
  write("ml_vs_rules.json", { model_present: modelPresent, ml_effect_observable: observable,
    warning: observable ? null : "Runs identical: model.json absent, engine ignores INTERPRET_DISABLE_ML, or ML has no effect. Do not read this as 'ML adds nothing' without checking.",
    accuracy_with_ml: accOf(on), accuracy_without_ml: accOf(off),
    clear_with_ml: clearOf(on), clear_without_ml: clearOf(off),
    false_yes_with_ml: falseYes(on).length, false_yes_without_ml: falseYes(off).length,
    false_yes_introduced_by_ml: { count: introduced.length, items: introduced },
    intent_changes: items.filter((x) => x.intent_changed).length, items });

  write("needs_review_items.json", tests.filter((t) => t.needs_review));

  // gate
  const negFY = inCat("negation");
  console.log(`overall=${acc.overall.accuracy} clear=${clearAcc} (target ${CLEAR_TARGET}) false_yes_total=${fy.length} false_yes_negation=${negFY.length} engine_errors=${acc.engine_errors} model_present=${modelPresent}`);
  if (fy.length > negFY.length) console.warn("WARN: false yes outside negation tests; see results/false_yes.json");
  if (negFY.length > 0 || !acc.clear_only.pass) { console.error("GATE FAILED"); process.exitCode = 1; }
})();