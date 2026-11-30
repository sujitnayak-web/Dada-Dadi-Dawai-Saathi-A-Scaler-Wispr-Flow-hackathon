#!/usr/bin/env node
/**
 * make-review-page.js
 *
 * Builds public/audio/review.html: one page with every language, the text of each message
 * and a play button for each clip, so you and your team (and native speakers) can listen
 * and check the voices before the demo.
 *
 *   node scripts/make-review-page.js        (or: npm run audio:review)
 *
 * How to open it:
 *   - Double-click public/audio/review.html (works straight from the folder, no server needed)
 *   - Or, when the backend runs:  http://localhost:3000/api/audio/review.html
 *   - Or on your deployed site:   https://YOUR-RENDER-URL/api/audio/review.html
 *
 * The page contains no keys or secrets. Only text and links to the audio files.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const AUDIO_DIR = process.env.AUDIO_DIR || path.join(__dirname, '..', 'public', 'audio');

const LANG_NAMES = {
  hi: 'Hindi हिन्दी', od: 'Odia ଓଡ଼ିଆ', gu: 'Gujarati ગુજરાતી', mr: 'Marathi मराठी',
  ta: 'Tamil தமிழ்', te: 'Telugu తెలుగు', bn: 'Bengali বাংলা', kn: 'Kannada ಕನ್ನಡ',
  ml: 'Malayalam മലയാളം', pa: 'Punjabi ਪੰਜਾਬੀ', en: 'English',
};

const MESSAGE_LABELS = {
  greeting: 'Greeting',
  ask_dose: 'Question: did you take your tablet?',
  thanks: 'After "yes": thank you',
  remind_later: 'After "not yet": remind later',
  did_not_catch: 'Did not understand: ask again',
  medical_redirect: 'Medical question: ask doctor or family',
  disclaimer: 'Disclaimer',
};

const esc = (s) =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function buildHtml(manifest) {
  const langs = Object.keys(LANG_NAMES).filter((l) => manifest.languages && manifest.languages[l]);

  const nav = langs
    .map((l) => `<a href="#lang-${l}">${esc(LANG_NAMES[l])}</a>`)
    .join('');

  const sections = langs
    .map((l) => {
      const block = manifest.languages[l];
      const rows = Object.keys(MESSAGE_LABELS)
        .filter((k) => block[k])
        .map((k) => {
          const e = block[k];
          const player = e.file
            ? `<audio controls preload="none" src="${esc(encodeURI(e.file))}"></audio>`
            : '<em class="none">no audio (text only)</em>';
          return `<tr><td class="lbl">${esc(MESSAGE_LABELS[k])}</td><td class="txt" lang="${l === 'od' ? 'or' : l}">${esc(e.text)}</td><td>${player}</td></tr>`;
        })
        .join('\n');
      return `<section id="lang-${l}">
<h2>${esc(LANG_NAMES[l])} <button type="button" data-playall="lang-${l}">Play all</button></h2>
<table><tbody>
${rows}
</tbody></table>
</section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dadi-Dada Dawai Saathi: voice review</title>
<style>
  :root { --bg:#fff; --fg:#1f2328; --muted:#656d76; --line:#d0d7de; --accent:#0f766e; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0d1117; --fg:#e6edf3; --muted:#8b949e; --line:#30363d; --accent:#2dd4bf; } }
  body { margin:0; padding:16px; background:var(--bg); color:var(--fg); font:16px/1.5 system-ui, "Segoe UI", sans-serif; }
  main { max-width:960px; margin:0 auto; }
  nav { position:sticky; top:0; background:var(--bg); padding:8px 0; border-bottom:1px solid var(--line); display:flex; flex-wrap:wrap; gap:6px 14px; }
  nav a { color:var(--accent); text-decoration:none; font-size:14px; }
  h1 { margin:8px 0 4px; font-size:22px; }
  .help { color:var(--muted); font-size:14px; }
  h2 { margin:28px 0 8px; font-size:19px; display:flex; align-items:center; gap:12px; }
  button { cursor:pointer; border:1px solid var(--line); background:transparent; color:var(--fg); border-radius:6px; padding:4px 10px; }
  table { width:100%; border-collapse:collapse; }
  td { border-top:1px solid var(--line); padding:8px 6px; vertical-align:middle; }
  .lbl { width:22%; color:var(--muted); font-size:13px; }
  .txt { font-size:18px; width:48%; }
  audio { width:100%; min-width:160px; height:34px; }
  .none { color:var(--muted); }
  @media (max-width:640px) { td { display:block; border:0; padding:2px 0; } tr { display:block; border-top:1px solid var(--line); padding:8px 0; } .lbl, .txt { width:auto; } }
</style>
</head>
<body>
<main>
<h1>Voice review</h1>
<p class="help">Listen to each clip and read the text beside it. Check that the words are correct, the pronunciation sounds natural,
and the tone is polite for an elderly person. Voice: ${esc(manifest.provider || '')} ${esc(manifest.speaker || '')}.
Generated: ${esc(manifest.generatedAt || '')}.</p>
<nav>${nav}</nav>
${sections}
</main>
<script>
  // "Play all": plays the clips of one language one after another.
  document.querySelectorAll('[data-playall]').forEach(function (btn) {
    btn.addEventListener('click', async function () {
      document.querySelectorAll('audio').forEach(function (a) { a.pause(); });
      var players = document.querySelectorAll('#' + btn.dataset.playall + ' audio');
      for (var i = 0; i < players.length; i++) {
        await new Promise(function (resolve) {
          var a = players[i];
          a.onended = resolve; a.onerror = resolve;
          a.currentTime = 0;
          a.play().catch(resolve);
        });
      }
    });
  });
</script>
</body>
</html>
`;
}

function main() {
  const manifestPath = path.join(AUDIO_DIR, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    console.error('No manifest.json in ' + AUDIO_DIR + '. Run: npm run audio');
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
  const out = path.join(AUDIO_DIR, 'review.html');
  fs.writeFileSync(out, buildHtml(manifest));
  const clips = Object.values(manifest.languages || {}).reduce(
    (n, b) => n + Object.values(b).filter((e) => e && e.file).length, 0);
  console.log(`Written: ${out}`);
  console.log(`Languages: ${Object.keys(manifest.languages || {}).length}, playable clips: ${clips}`);
  console.log('Open it by double-clicking the file, or share the public/audio folder.');
}

if (require.main === module) main();
module.exports = { buildHtml };
