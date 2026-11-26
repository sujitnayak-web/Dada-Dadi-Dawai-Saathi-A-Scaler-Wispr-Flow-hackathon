'use strict';
const http = require('http');
const interpret = require('./interpret');

const PORT = Number(process.env.PORT) || 3000;
const MAX_BODY = 64 * 1024;

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = (req.url || '').split('?')[0];
  if (req.method === 'GET' && url === '/health') return send(res, 200, Object.assign({ status: 'ok' }, interpret.info()));
  if (url === '/interpret') {
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
    const chunks = [];
    let size = 0, dead = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { dead = true; send(res, 413, { error: 'payload too large' }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (dead) return;
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) { return send(res, 400, { error: 'invalid JSON' }); }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'body must be a JSON object' });
      send(res, 200, interpret(body));
    });
    req.on('error', () => { if (!dead) send(res, 400, { error: 'bad request' }); });
    return;
  }
  send(res, 404, { error: 'not found' });
});

if (require.main === module) server.listen(PORT, () => console.log('interpret listening on ' + PORT)); // never logs transcripts
module.exports = server;