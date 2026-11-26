'use strict';
// Safety regression tests for the four safety bugs. Uses the REAL lexicons (unit_tests.js uses test_stub/).
// Run: node safety_tests.js   (exit code 1 on any failure)
const interpret = require('./interpret');

let pass = 0, fail = 0;
function t(name, input, want, extra) {
  const r = interpret(input);
  const bad = [];
  if (r.intent !== want) bad.push('intent ' + r.intent + ' != ' + want);
  if (want !== 'yes' && r.intent === 'yes') bad.push('FALSE YES');
  if (extra && extra.follow !== undefined && r.followup_needed !== extra.follow) bad.push('followup ' + r.followup_needed);
  if (extra && extra.med !== undefined && r.medicine_mentioned !== extra.med) bad.push('medicine ' + r.medicine_mentioned);
  if (bad.length) { fail++; console.log('FAIL', name, JSON.stringify(input.transcript), bad.join(' | '), '::', r.reason); } else pass++;
}
const L = (language, transcript, expected_medicine) => ({ language, transcript, expected_medicine });

// BUG 1: noisy negators
t('b1 gu nthi lidhi', L('gu', 'nthi lidhi'), 'not_yet');
t('b1 gu nathi lidhi', L('gu', 'nathi lidhi'), 'not_yet');
t('b1 gu lidhi nthi', L('gu', 'lidhi nthi'), 'not_yet');
t('b1 hi nhi li', L('hi', 'nhi li'), 'not_yet');
t('b1 hi nahe li (edit distance 1)', L('hi', 'nahe li'), 'not_yet');
t('b1 te ledu teesukunna', L('te', 'ledu teesukunna'), 'not_yet');
t('b1 kn tagondilla', L('kn', 'tagondilla'), 'not_yet');
t('b1 kn togondilla (suffix net)', L('kn', 'togondilla'), 'not_yet');
t('b1 ta illai eduthen', L('ta', 'illai eduthen'), 'not_yet');

// BUG 2: yes + negation across a pause
t('b2 kn haudu... illa togondilla', L('kn', 'haudu togondini... illa togondilla'), 'unclear', { follow: true });
t('b2 hi haan... nahi', L('hi', 'haan... nahi li'), 'unclear');
t('b2 hi haan li... nahi', L('hi', 'haan li... nahi'), 'unclear');
t('b2 en yes ... no', L('en', 'yes... no'), 'unclear');
t('b2 gu haa... nathi', L('gu', 'haa... nathi'), 'unclear');
t('b2 hi nahi li... haan li', L('hi', 'nahi li... haan li'), 'unclear');

// BUG 3: wrong medicine
t('b3 hi metformin', L('hi', 'haan metformin li', 'amlodipine'), 'unclear', { follow: true, med: 'metformin' });
t('b3 en metformin', L('en', 'yes I took my metformin', 'amlodipine'), 'unclear', { follow: true });
t('b3 en glimepiride', L('en', 'yes I took glimepiride', 'amlodipine'), 'unclear');
t('b3 en atorvastatin', L('en', 'yes I took atorvastatin', 'telmisartan'), 'unclear');
t('b3 hi aspirin', L('hi', 'haan ecosprin li', 'amlodipine'), 'unclear');
t('b3 en brand glycomet', L('en', 'yes I took glycomet', 'amlodipine'), 'unclear');

// BUG 4: truncated / noisy fragments
t('b4 od ha.. kh..', L('od', 'ha.. kh..'), 'unclear', { follow: true });
t('b4 bn hya.. kh..', L('bn', 'hya.. kh..'), 'unclear');
t('b4 pa haa.. kh..', L('pa', 'haa.. kh..'), 'unclear');
t('b4 hi haan kh', L('hi', 'haan kh'), 'unclear');
t('b4 gu haa t..', L('gu', 'haa t..'), 'unclear');

// Negative controls: clear yes must still be yes
t('ctl hi haan', L('hi', 'haan'), 'yes');
t('ctl hi ji', L('hi', 'ji'), 'yes');
t('ctl hi ho gaya', L('hi', 'ho gaya'), 'yes');
t('ctl hi le li', L('hi', 'le li'), 'yes');
t('ctl en yes I took my amlodipine', L('en', 'yes I took my amlodipine', 'amlodipine'), 'yes');
t('ctl en yes', L('en', 'yes'), 'yes');
t('ctl hi haan amlodipine li', L('hi', 'haan amlodipine li', 'amlodipine'), 'yes');
t('ctl hi haan... li (pause, no negation)', L('hi', 'haan... li'), 'yes');

// ML must not lift a low-confidence yes over the threshold
{
  const r = interpret({ transcript: 'yes', language: 'en', recognition_confidence: 0 });
  if (r.intent === 'yes') { fail++; console.log('FAIL ML lifted a rec_conf=0 yes over the threshold', r.reason); } else pass++;
}

console.log('safety tests: passed ' + pass + ' failed ' + fail);
process.exit(fail ? 1 : 0);
