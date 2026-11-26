'use strict';
const path = require('path');
process.env.INTERPRET_DATA_DIR = path.join(__dirname, 'test_stub');
process.env.INTERPRET_ML_PATH = path.join(__dirname, 'ml', '__no_model_for_unit_tests__.json'); // keep unit tests independent of the trained model
const interpret = require('./interpret');
const { charWbCounts } = interpret._internals;

let pass = 0, failN = 0;
function check(name, input, exp, opts) {
  const r = interpret(input, opts);
  const bad = [];
  if (exp.intent && r.intent !== exp.intent) bad.push('intent ' + r.intent + ' != ' + exp.intent);
  if (exp.follow !== undefined && r.followup_needed !== exp.follow) bad.push('followup ' + r.followup_needed);
  if (exp.maxConf !== undefined && !(r.confidence <= exp.maxConf)) bad.push('conf ' + r.confidence + ' > ' + exp.maxConf);
  if (exp.minConf !== undefined && !(r.confidence >= exp.minConf)) bad.push('conf ' + r.confidence + ' < ' + exp.minConf);
  if (exp.reason && r.reason.indexOf(exp.reason) < 0) bad.push('reason lacks "' + exp.reason + '": ' + r.reason);
  if (exp.med !== undefined && r.medicine_mentioned !== exp.med) bad.push('medicine ' + r.medicine_mentioned);
  if (exp.lang && r.language_detected !== exp.lang) bad.push('lang ' + r.language_detected);
  if (bad.length) { failN++; console.log('FAIL', name, JSON.stringify(input), bad.join(' | ')); } else pass++;
  if (exp.show) console.log(JSON.stringify(input.transcript), '->', JSON.stringify(r));
  return r;
}
const hi = (t, e, extra) => check('hi:' + t, Object.assign({ transcript: t, language: 'hi' }, extra || {}), e);
const en = (t, e, extra) => check('en:' + t, Object.assign({ transcript: t, language: 'en' }, extra || {}), e);

console.log('--- self-check outputs ---');
hi('haan', { intent: 'yes', follow: false, show: 1 });
hi('ji', { intent: 'yes', show: 1 });
hi('ho gaya', { intent: 'yes', show: 1 });
hi('nahi li', { intent: 'not_yet', follow: false, show: 1 });
hi('li nahi', { intent: 'not_yet', follow: false, show: 1 });
hi('abhi nahi', { intent: 'not_yet', follow: false, show: 1 });
hi('haan but not the BP one', { intent: 'unclear', follow: true, show: 1 });
hi('haan nahi', { intent: 'unclear', follow: true, show: 1 });
en('should I take two tablets', { intent: 'medical_question', follow: true, show: 1 });
hi('chakkar aa raha hai', { intent: 'medical_question', follow: true, show: 1 });
hi('', { intent: 'unclear', maxConf: 0, follow: true, show: 1 });
hi('hmm', { intent: 'unclear', maxConf: 0.3, follow: true, show: 1 });
en('yes I took amlodipine', { intent: 'unclear', follow: true, med: 'amlodipine', reason: 'different medicine mentioned', show: 1 }, { expected_medicine: 'telmisartan' });
console.log('--- rest ---');

// plain negation / not-yet
hi('nahi', { intent: 'not_yet' });
hi('nahi nahi', { intent: 'not_yet' });
en('no', { intent: 'not_yet' });
en('not yet', { intent: 'not_yet' });
en('later', { intent: 'not_yet' });
hi('baad mein', { intent: 'not_yet' });
hi('ho gaya nahi', { intent: 'not_yet' });
hi('nahi kha li', { intent: 'not_yet' });
en("i didn't take it", { intent: 'not_yet' });
hi('नहीं', { intent: 'not_yet' });
// conflicts
en('yes but no', { intent: 'unclear', follow: true });
hi('haan lekin nahi li', { intent: 'unclear', follow: true });
hi('ji nahi', { intent: 'unclear' });
// positives
hi('ho gya', { intent: 'yes' });
hi('haaaan', { intent: 'yes' });
hi('HAAN!!!', { intent: 'yes' });
hi('haan haan', { intent: 'yes' });
hi('haan, ho gaya', { intent: 'yes' });
hi('हाँ', { intent: 'yes' });
check('alias hi-IN', { transcript: 'haan', language: 'hi-IN' }, { intent: 'yes', lang: 'hi' });
check('unknown lang', { transcript: 'yes', language: 'xx' }, { intent: 'yes' });
check('od fallback', { transcript: 'haan', language: 'or' }, { intent: 'yes', reason: 'fallback lexicons hi+en used', lang: 'hi' });
hi('ho gaya', { intent: 'yes', reason: 'expected medicine' }, { expected_medicine: 'telmisartan' });
en('I took telmisartan', { intent: 'yes', med: 'telmisartan' }, { expected_medicine: 'telmisartan' });
hi('telmisartin li', { intent: 'yes', med: 'telmisartan' }, { expected_medicine: 'telmisartan' });
hi('telmisartan li nahi', { intent: 'not_yet', med: 'telmisartan' }, { expected_medicine: 'telmisartan' });
// threshold
en('yes', { intent: 'unclear', follow: true }, { recognition_confidence: 0 });
// medical
en('I have a headache', { intent: 'medical_question' });
en('can I skip the tablet', { intent: 'medical_question' });
hi('kya main do goli le sakta hu', { intent: 'medical_question', follow: true });
hi('kya', { intent: 'unclear', follow: true });
// invalid input
check('null', null, { intent: 'unclear', maxConf: 0.1 });
check('number transcript', { transcript: 123 }, { intent: 'unclear', maxConf: 0.1 });
check('whitespace', { transcript: '   ' }, { intent: 'unclear', maxConf: 0 });
check('long', { transcript: 'a'.repeat(5000), language: 'hi' }, { intent: 'unclear' });
hi('h', { intent: 'unclear' });

// zero false-yes release gate
const negCorpus = ['nahi li', 'li nahi', 'nahin', 'नहीं', 'no I did not', 'never took', 'didnt take it', 'not yet', 'abhi nahi',
  'baad mein', 'later', 'haan nahi', 'yes but no', 'nahi nahi', 'haan par nahi li', 'nahi kha li', 'ho gaya nahi', 'i did not take',
  'haan lekin nahi', 'yes however not', 'no no no', 'nope', 'haan no', 'ji nahi'];
for (const lang of ['hi', 'en', 'od', 'ta']) for (const t of negCorpus) {
  const r = interpret({ transcript: t, language: lang });
  if (r.intent === 'yes') { failN++; console.log('FALSE YES', lang, t, JSON.stringify(r)); } else pass++;
}

// determinism + performance
{
  const a = JSON.stringify(interpret({ transcript: 'haan ho gaya', language: 'hi' }));
  const b = JSON.stringify(interpret({ transcript: 'haan ho gaya', language: 'hi' }));
  if (a === b) pass++; else { failN++; console.log('FAIL determinism'); }
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 2000; i++) interpret({ transcript: 'haan maine telmisartan ki goli le li', language: 'hi', expected_medicine: 'telmisartan' });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 2000;
  if (ms < 5) pass++; else { failN++; console.log('FAIL perf', ms); }
  console.log('avg ms/call:', ms.toFixed(3));
}

// ML behaviour (injected model through the test hook)
function mkModel(text, favour) {
  const vocab = {};
  let n = 0;
  for (const g of charWbCounts(text, 2, 4).keys()) if (!(g in vocab)) vocab[g] = n++;
  const classes = ['yes', 'not_yet', 'unclear', 'medical_question'];
  return { ngram_range: [2, 4], vocab, idf: new Array(n).fill(1), classes,
    coef: classes.map((c) => new Array(n).fill(c === favour ? 5 : 0)), intercept: [0, 0, 0, 0], language_specific: false };
}
{
  const base = interpret({ transcript: 'haan', language: 'hi', recognition_confidence: 0.5 });
  const agree = interpret({ transcript: 'haan', language: 'hi', recognition_confidence: 0.5 }, { model: mkModel('haan', 'yes') });
  if (agree.intent === 'yes' && agree.confidence > base.confidence) pass++; else { failN++; console.log('FAIL ML agree', base, agree); }
  const dis = interpret({ transcript: 'haan', language: 'hi', recognition_confidence: 0.3 }, { model: mkModel('haan', 'not_yet') });
  if (dis.intent === 'unclear') pass++; else { failN++; console.log('FAIL ML downgrade', dis); }
  const nocreate = interpret({ transcript: 'xyz', language: 'hi' }, { model: mkModel('xyz', 'yes') });
  if (nocreate.intent === 'unclear') pass++; else { failN++; console.log('FAIL ML create yes', nocreate); }
  const neg = interpret({ transcript: 'nahi', language: 'hi' }, { model: mkModel('nahi', 'yes') });
  if (neg.intent === 'not_yet') pass++; else { failN++; console.log('FAIL ML override negation', neg); }
  const med = interpret({ transcript: 'chakkar', language: 'hi' }, { model: mkModel('chakkar', 'yes') });
  if (med.intent === 'medical_question') pass++; else { failN++; console.log('FAIL ML medical', med); }
  const bad = interpret({ transcript: 'haan', language: 'hi' }, { model: { bad: 1 } });
  if (bad.intent === 'yes' && bad.reason.indexOf('ML not used') >= 0) pass++; else { failN++; console.log('FAIL ML malformed', bad); }
}

console.log('\npassed', pass, 'failed', failN);
process.exit(failN ? 1 : 0);