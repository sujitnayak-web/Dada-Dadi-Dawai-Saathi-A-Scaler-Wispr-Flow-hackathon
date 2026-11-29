'use strict';
// Checks that the real Interpret engine is wired in and behaves safely.
const test = require('node:test');
const assert = require('node:assert/strict');
const { interpret } = require('../src/interpret');
const { isConfirmedTaken } = require('../src/services/responseService');

const taken = (t, lang = 'hi-IN', med) => isConfirmedTaken(interpret(t, lang, { expected_medicine: med }));

test('clear yes is accepted', () => {
  assert.equal(taken('haan le li', 'hi-IN'), true);
  assert.equal(taken('yes I took it', 'en-IN'), true);
});

test('negations are never taken', () => {
  for (const t of ['nahi li', 'abhi nahi', 'haan but not the BP one', 'not yet', 'pata nahi']) {
    assert.equal(taken(t, 'hi-IN'), false, t);
  }
});

test('medical questions are flagged and never taken', () => {
  const r = interpret('kya main do goli le sakta hoon', 'hi-IN');
  assert.equal(r.intent, 'medical_question');
  assert.equal(isConfirmedTaken(r), false);
});

test('a different medicine can never give a yes', () => {
  assert.equal(taken('haan metformin le li', 'hi-IN', 'amlodipine'), false);
});

test('garbage / empty input is safe', () => {
  for (const t of ['', '   ', 'ha.. kh..', '???']) {
    const r = interpret(t, 'hi-IN');
    assert.equal(isConfirmedTaken(r), false, JSON.stringify(t));
  }
  assert.equal(interpret(null, 'xx-YY').intent !== 'yes', true);
});

test('other Indian languages load', () => {
  assert.equal(typeof interpret('हाँ ले ली', 'hi-IN').intent, 'string');
  assert.equal(typeof interpret('হ্যাঁ খেয়েছি', 'bn-IN').intent, 'string');
  assert.equal(typeof interpret('ஆம் சாப்பிட்டேன்', 'ta-IN').intent, 'string');
});
