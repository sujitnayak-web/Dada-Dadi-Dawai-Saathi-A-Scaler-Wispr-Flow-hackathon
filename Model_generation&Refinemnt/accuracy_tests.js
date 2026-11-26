'use strict';
// Regression tests for the accuracy pass (real lexicons). Run: node accuracy_tests.js
const interpret = require('./interpret');
let pass = 0, fail = 0;
function t(name, language, transcript, want, med) {
  const r = interpret({ language, transcript, expected_medicine: med === undefined ? 'amlodipine' : med, recognition_confidence: 0.85 });
  if (r.intent === want && !(want !== 'yes' && r.intent === 'yes')) pass++;
  else { fail++; console.log('FAIL', name, JSON.stringify(transcript), 'got', r.intent, '!=', want, '::', r.reason); }
}
// generic "BP tablet" is compatible with a specific BP medicine; other categories are not
t('generic BP ok (hi)', 'hi', 'haan ji BP ki goli kha li', 'yes');
t('generic BP ok (en)', 'en', 'I took the BP tablet this morning', 'yes');
t('sugar tablet differs (ta)', 'ta', 'aama sugar maathirai sappitten', 'unclear');
t('thyroid differs (en)', 'en', 'yes I took my thyroid tablet', 'unclear');
t('thyroid differs (pa)', 'pa', 'haan main thyroid di goli layi', 'unclear');
t('calcium differs (gu)', 'gu', 'ha me calcium ni goli lidhi', 'unclear');
t('unknown drug suffix (en)', 'en', 'yes I took my rosuvastatin', 'unclear');
t('other drug list (hi)', 'hi', 'haan maine nimesulide li', 'unclear');
// function words are not negators
t('naan is "I" (ta)', 'ta', 'aama naan sappitten', 'yes');
t('rahi is not nahi (hi)', 'hi', 'mujhe ghabrahat ho rahi hai', 'medical_question');
// medical questions: skip / stop / dose / symptoms
t('skip dose (hi)', 'hi', 'aaj raat ki dose chhod sakti hoon', 'medical_question');
t('skip dose (pa)', 'pa', 'ajj raat di dose chhad sakdi haan', 'medical_question');
t('skip dose (gu)', 'gu', 'aaje ratri no dose chhodi shaku', 'medical_question');
t('skip dose (kn)', 'kn', 'ivattu ratri dose bidabahuda', 'medical_question');
t('stop tablet swelling (od)', 'od', 'paen phuli gala ausadha banda kari debi ki', 'medical_question');
t('chest heavy (en)', 'en', 'my chest feels heavy', 'medical_question');
t('milk question (en)', 'en', 'can I take it with milk', 'medical_question');
t('half tablet (gu)', 'gu', 'shu hu aadhi goli lai shaku', 'medical_question');
t('dizzy (ml)', 'ml', 'enikku thalachuttal undu', 'medical_question');
// uncertainty / double negation never confirm
t('"or not" tail (hi)', 'hi', 'li thi ya nahi', 'unclear');
t('maybe (en)', 'en', 'maybe I took it, I do not remember', 'unclear');
t('shayad (pa)', 'pa', 'shayad khaadhi si', 'unclear');
t('vekhda haan (pa)', 'pa', 'vekhda haan', 'unclear');
t('didnt forget (en)', 'en', "I didn't forget to take it", 'unclear');
t('evu nathi ke (gu)', 'gu', 'evu nathi ke hu bhuli gayo', 'unclear');
// not_yet phrases
t('after tea (hi)', 'hi', 'chai ke baad le lungi', 'not_yet');
t('after tea (te)', 'te', 'tea tarvata veskuntanu', 'not_yet');
t('bilkul nahi (hi)', 'hi', 'aaj dawai bilkul nahi li', 'not_yet');
t('khai ni (od)', 'od', 'ebe khai ni', 'not_yet');
// spelling variants of long words
t('veskunna variant (te)', 'te', 'avunu BP mandu veskunnanu', 'yes');
// truncated replies stay unclear
t('han.. khe.. (bn)', 'bn', 'han.. khe..', 'unclear');
// controls
t('ctl haan', 'hi', 'haan', 'yes');
t('ctl ho gaya', 'hi', 'ho gaya', 'yes');
t('ctl yes amlodipine', 'en', 'yes I took my amlodipine', 'yes');
console.log('accuracy tests: passed ' + pass + ' failed ' + fail);
process.exit(fail ? 1 : 0);
