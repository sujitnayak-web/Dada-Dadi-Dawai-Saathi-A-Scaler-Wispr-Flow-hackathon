/**
 * API smoke test (merge step): checks that Parts A, B and C work together.
 * Uses an in-memory database and Node's built-in test runner + fetch (no extra packages).
 * Run:  node --test tests/api.smoke.test.js
 */
'use strict';

// Must be set BEFORE anything from src/ is loaded.
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.DEMO_MODE = 'false';

const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/db');
db.init();
require('../src/db/seed').seedIfEmpty();
const app = require('../src/app');

let server;
let base;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}/api`;
});

test.after(async () => {
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  db.close();
});

async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

test('GET /health returns ok', async () => {
  const { status, json } = await call('GET', '/health');
  assert.equal(status, 200);
  assert.equal(json.ok, true);
});

test('POST /reset recreates today\'s pending doses', async () => {
  const { status, json } = await call('POST', '/reset');
  assert.equal(status, 200);
  assert.equal(json.ok, true);
});

test('GET /doses/today returns the 3 seeded doses, all pending', async () => {
  const { status, json } = await call('GET', '/doses/today');
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  assert.equal(json.doses.length, 3);
  assert.ok(json.doses.every((d) => d.status === 'pending'));
});

test('POST /reminders/simulate reminds the next pending dose', async () => {
  const { status, json } = await call('POST', '/reminders/simulate');
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  assert.equal(json.dose.attempts, 1);
});

test('POST /doses/:id/response with a clear "yes" marks the dose taken', async () => {
  const today = await call('GET', '/doses/today');
  const dose = today.json.doses[0];
  const { status, json } = await call('POST', `/doses/${dose.id}/response`, {
    transcript: 'haan le li',
    language: 'hi-IN',
  });
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  const after = await call('GET', `/doses/${dose.id}`);
  assert.equal(after.json.dose.status, 'taken');
});

test('golden rule: an unclear answer must NOT mark the dose taken', async () => {
  const today = await call('GET', '/doses/today');
  const dose = today.json.doses.find((d) => d.status !== 'taken');
  const { status } = await call('POST', `/doses/${dose.id}/response`, {
    transcript: 'hmm pata nahi',
  });
  assert.equal(status, 200);
  const after = await call('GET', `/doses/${dose.id}`);
  assert.notEqual(after.json.dose.status, 'taken');
});

test('POST /doses/:id/response rejects bad input with a JSON error', async () => {
  const empty = await call('POST', '/doses/1/response', { transcript: '   ' });
  assert.equal(empty.status, 400);
  assert.equal(empty.json.ok, false);

  const badId = await call('POST', '/doses/abc/response', { transcript: 'haan' });
  assert.equal(badId.status, 400);

  const missing = await call('POST', '/doses/99999/response', { transcript: 'haan' });
  assert.equal(missing.status, 404);
});

test('GET /alerts returns a list', async () => {
  const { status, json } = await call('GET', '/alerts');
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  assert.ok(Array.isArray(json.alerts));
});

test('GET /summary returns text and counts that add up', async () => {
  const { status, json } = await call('GET', '/summary');
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  assert.equal(typeof json.text, 'string');
  assert.equal(json.counts.total, 3);
  assert.ok(json.counts.taken >= 1);
});

test('unknown route gives a JSON 404', async () => {
  const { status, json } = await call('GET', '/nope');
  assert.equal(status, 404);
  assert.equal(json.ok, false);
});
