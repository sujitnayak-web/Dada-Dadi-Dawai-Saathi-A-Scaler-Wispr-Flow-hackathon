'use strict';
// Tests the audio generator against a FAKE Sarvam server (no key, no internet needed)
// and checks that the backend serves the generated files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const express = require('express');
const { generate, cleanText, SPOKEN_KEYS, LANGS } = require('../scripts/generate-audio');
const { createAudioRouter } = require('../src/routes/audio');

// A tiny translations file: 2 languages, all 8 keys.
function writeTranslations(dir) {
  const block = (hello) => ({
    greeting: `${hello} {name}, reminder.`,
    ask_dose: 'Did you take your tablet?',
    thanks: 'Thank you, {name}. Take care.',
    remind_later: `OK {name}, later.`,
    did_not_catch: 'Sorry {name}, say yes or no.',
    family_summary: '{name}: {status} at {time}.',
    disclaimer: 'Ask your doctor.',
    medical_redirect: 'Please ask your doctor or family.',
  });
  const file = path.join(dir, 'translations.json');
  fs.writeFileSync(file, JSON.stringify({ hi: block('Namaste'), od: block('Namaskar') }));
  return file;
}

// Fake Sarvam. Options let a test make it misbehave.
function startFakeSarvam(opts = {}) {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const json = JSON.parse(body || '{}');
      calls.push({ headers: req.headers, body: json, url: req.url });
      if (req.headers['api-subscription-key'] !== 'good-key') {
        res.writeHead(403); return res.end('{}');
      }
      if (opts.rejectOdIN && json.target_language_code === 'od-IN') {
        res.writeHead(422); return res.end('{}');
      }
      if (opts.rejectMp3 && json.output_audio_codec === 'mp3') {
        res.writeHead(422); return res.end('{}');
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ audios: [Buffer.from('FAKEAUDIO:' + json.text).toString('base64')] }));
    });
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({ server, calls, url: `http://127.0.0.1:${server.address().port}` })
    )
  );
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dadi-audio-'));
const base = (fake, dir, extra = {}) => ({
  translationsPath: writeTranslations(dir),
  outDir: path.join(dir, 'audio'),
  apiKey: 'good-key',
  baseUrl: fake.url,
  langs: ['hi', 'od'], // the small test file only has these two
  callDelayMs: 0,
  retryDelayMs: 1,
  ...extra,
});

test('cleanText removes {name} without leaving stray punctuation', () => {
  assert.equal(cleanText('Namaste {name}, this is your reminder.'), 'Namaste, this is your reminder.');
  assert.equal(cleanText('Thank you, {name}. Take care.'), 'Thank you. Take care.');
  assert.equal(cleanText('नमस्ते {name}, यह रिमाइंडर है।'), 'नमस्ते, यह रिमाइंडर है।');
  assert.equal(cleanText('Hello {name}.', 'Dadi'), 'Hello Dadi.');
});

test('every language in the model has an entry in SARVAM_CODES', () => {
  const { SARVAM_CODES } = require('../scripts/generate-audio');
  for (const l of LANGS) assert.ok(SARVAM_CODES[l] && SARVAM_CODES[l].length, l);
});

test('generates one file per spoken message, writes the manifest, skips family_summary', async () => {
  const fake = await startFakeSarvam();
  const dir = tmp();
  try {
    const r = await generate(base(fake, dir));
    assert.equal(r.failed.length, 0);
    assert.equal(r.generated.length, 2 * SPOKEN_KEYS.length);
    assert.ok(!SPOKEN_KEYS.includes('family_summary'));

    const m = JSON.parse(fs.readFileSync(path.join(dir, 'audio', 'manifest.json'), 'utf8'));
    assert.equal(m.languages.hi.greeting.text, 'Namaste, reminder.');
    assert.equal(m.languages.hi.thanks.text, 'Thank you. Take care.');
    assert.ok(fs.existsSync(path.join(dir, 'audio', m.languages.od.ask_dose.file)));
    // The audio on disk is the decoded base64, not JSON text.
    const bytes = fs.readFileSync(path.join(dir, 'audio', m.languages.hi.ask_dose.file), 'utf8');
    assert.equal(bytes, 'FAKEAUDIO:Did you take your tablet?');
    // The API key is sent in the header, never in the body.
    assert.equal(fake.calls[0].headers['api-subscription-key'], 'good-key');
    assert.ok(!JSON.stringify(fake.calls[0].body).includes('good-key'));
  } finally { fake.server.close(); }
});

test('second run skips unchanged files and makes no API calls', async () => {
  const fake = await startFakeSarvam();
  const dir = tmp();
  try {
    await generate(base(fake, dir));
    const callsAfterFirst = fake.calls.length;
    const r = await generate(base(fake, dir));
    assert.equal(r.generated.length, 0);
    assert.equal(r.skipped.length, 2 * SPOKEN_KEYS.length);
    assert.equal(fake.calls.length, callsAfterFirst);
    // --force regenerates
    const f = await generate(base(fake, dir, { force: true }));
    assert.equal(f.generated.length, 2 * SPOKEN_KEYS.length);
  } finally { fake.server.close(); }
});

test('Odia falls back from od-IN to or-IN when the API refuses od-IN', async () => {
  const fake = await startFakeSarvam({ rejectOdIN: true });
  const dir = tmp();
  try {
    const r = await generate(base(fake, dir, { langs: ['od'] }));
    assert.equal(r.failed.length, 0);
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'audio', 'manifest.json'), 'utf8'));
    assert.equal(m.languages.od.ask_dose.langCode, 'or-IN');
  } finally { fake.server.close(); }
});

test('falls back to wav when the API refuses mp3', async () => {
  const fake = await startFakeSarvam({ rejectMp3: true });
  const dir = tmp();
  try {
    const r = await generate(base(fake, dir, { langs: ['hi'] }));
    assert.equal(r.failed.length, 0);
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'audio', 'manifest.json'), 'utf8'));
    assert.equal(m.languages.hi.ask_dose.file, 'hi/ask_dose.wav');
  } finally { fake.server.close(); }
});

test('a wrong API key stops at once with a clear message (no endless retries)', async () => {
  const fake = await startFakeSarvam();
  const dir = tmp();
  try {
    await assert.rejects(generate(base(fake, dir, { apiKey: 'bad-key' })), /rejected the API key/);
    assert.equal(fake.calls.length, 1);
  } finally { fake.server.close(); }
});

test('--text-only needs no key, makes no API calls, and still writes captions', async () => {
  const fake = await startFakeSarvam();
  const dir = tmp();
  try {
    const r = await generate(base(fake, dir, { textOnly: true, apiKey: '' }));
    assert.equal(fake.calls.length, 0);
    assert.equal(r.failed.length, 0);
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'audio', 'manifest.json'), 'utf8'));
    assert.equal(m.languages.od.ask_dose.file, null);
    assert.equal(m.languages.od.ask_dose.text, 'Did you take your tablet?');
  } finally { fake.server.close(); }
});

test('missing key without --text-only gives a helpful error', async () => {
  const dir = tmp();
  await assert.rejects(
    generate({ translationsPath: writeTranslations(dir), outDir: path.join(dir, 'a'), apiKey: '' }),
    /SARVAM_API_KEY is missing/
  );
});

test('backend serves the manifest and audio files; unknown files give 404', async () => {
  const fake = await startFakeSarvam();
  const dir = tmp();
  let appServer;
  try {
    await generate(base(fake, dir, { langs: ['hi'] }));
    const app = express();
    app.use('/api', createAudioRouter(path.join(dir, 'audio')));
    appServer = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const root = `http://127.0.0.1:${appServer.address().port}/api/audio`;

    const mRes = await fetch(`${root}/manifest.json`);
    assert.equal(mRes.status, 200);
    assert.equal(mRes.headers.get('cache-control'), 'no-cache');
    const m = await mRes.json();

    const aRes = await fetch(`${root}/${m.languages.hi.ask_dose.file}`);
    assert.equal(aRes.status, 200);
    assert.ok(aRes.headers.get('cache-control').includes('max-age'));
    assert.equal(await aRes.text(), 'FAKEAUDIO:Did you take your tablet?');

    assert.equal((await fetch(`${root}/hi/nothing.mp3`)).status, 404);
    assert.equal((await fetch(`${root}/`)).status, 404); // no directory listing
    assert.equal((await fetch(`${root}/../../package.json`)).status, 404); // no path escape
  } finally {
    fake.server.close();
    if (appServer) appServer.close();
  }
});
