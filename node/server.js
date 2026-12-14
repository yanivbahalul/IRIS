#!/usr/bin/env node
/** The IRIS web app: an upload page and a scan API. The same server runs on the EC2 instances on AWS. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const iris = require('./iris');

const PORT = process.env.PORT || 8080;
const MAX_BYTES = 10 * 1024 * 1024;
const app = iris.forServer();
const page = fs.readFileSync(path.join(__dirname, '..', 'ui', 'report.html'), 'utf8')
  .replace('</head>', '<script>window.IRIS_ENDPOINT = "/scan";</script>\n</head>');
const faces = fs.readFileSync(path.join(__dirname, '..', 'ui', 'faces.js'), 'utf8');

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BYTES) { reject(new Error('email is larger than 10 MB')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const send = (res, code, type, body) => { res.writeHead(code, { 'content-type': type, 'x-content-type-options': 'nosniff' }); res.end(body); };

http.createServer(async (req, res) => {
  const started = Date.now();
  try {
    if (req.method === 'GET' && req.url === '/') return send(res, 200, 'text/html; charset=utf-8', page);
    if (req.method === 'GET' && req.url === '/faces.js') return send(res, 200, 'text/javascript; charset=utf-8', faces);
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, 'text/plain', 'ok');
    if (req.method === 'POST' && req.url === '/scan') {
      const body = await readBody(req);
      // a file keeps its bytes (latin1 = one char per byte); pasted text is already Unicode
      const raw = (req.headers['content-type'] || '').startsWith('text/') ? body.toString('utf8') : body.toString('latin1');
      const mail = iris.parseEmail(raw);
      await app.before(mail);
      const result = app.scanner.scanEmail(mail);
      const live = mail.live ? { cacheHits: mail.live.stats.hits, asked: mail.live.stats.asked } : {};
      console.log(JSON.stringify({ event: 'scan', server: process.env.IRIS_SERVER, verdict: result.verdict, score: result.score, findings: result.findings.length, ...live, ms: Date.now() - started }));
      return send(res, 200, 'application/json', JSON.stringify(iris.toView(result)));
    }
    send(res, 404, 'text/plain', 'not found');
  } catch (e) {
    console.error(JSON.stringify({ event: 'error', message: e.message }));
    send(res, 400, 'text/plain', e.message);
  }
}).listen(PORT, () => console.log(`IRIS is running on http://localhost:${PORT} · history in ${app.where} · cache in ${app.cache} · Safe Browsing ${app.safeBrowsing ? 'on' : 'off (no key)'}`));
