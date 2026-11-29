// Serves the pre-generated reminder audio (see scripts/generate-audio.js).
//
//   GET /api/audio/manifest.json   -> which messages exist, their text and audio file names
//   GET /api/audio/hi/ask_dose.mp3 -> one audio clip
//
// Nothing is generated at request time: no API key, no cost, works offline.
// If the folder does not exist yet, these URLs simply return the normal JSON 404.
const path = require('path');
const express = require('express');

const DEFAULT_AUDIO_DIR = process.env.AUDIO_DIR
  ? path.resolve(process.env.AUDIO_DIR)
  : path.join(__dirname, '..', '..', 'public', 'audio');

function createAudioRouter(dir = DEFAULT_AUDIO_DIR) {
  const router = express.Router();
  router.use(
    '/audio',
    express.static(dir, {
      index: false, // never list the folder
      dotfiles: 'ignore',
      maxAge: '7d', // audio files rarely change
      setHeaders(res, filePath) {
        // The manifest must always be fresh, so a regenerated file is picked up.
        if (filePath.endsWith('manifest.json')) res.setHeader('Cache-Control', 'no-cache');
      },
    })
  );
  return router;
}

// app.js mounts this file's export under /api, like the other route files.
const router = createAudioRouter();
module.exports = router;
module.exports.createAudioRouter = createAudioRouter;
module.exports.DEFAULT_AUDIO_DIR = DEFAULT_AUDIO_DIR;
