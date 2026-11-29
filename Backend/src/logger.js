// Tiny logger so every log line has a time and a level.
const { isProd } = require('./config');

function stamp() {
  return new Date().toISOString();
}

function info(...args) {
  console.log(stamp(), '[info]', ...args);
}

function warn(...args) {
  console.warn(stamp(), '[warn]', ...args);
}

function error(...args) {
  console.error(stamp(), '[error]', ...args);
}

// Transcripts are private (what an elderly person said). In production we never print them.
function logTranscript(text) {
  if (isProd) return; // print nothing
  console.log(stamp(), '[transcript]', text);
}

module.exports = { info, warn, error, logTranscript };