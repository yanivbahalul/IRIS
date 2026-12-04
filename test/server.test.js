// The web server, as the load balancer and the browser use it: start it, call it, stop it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 20000 + Math.floor(Math.random() * 20000);
const BASE = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iris-test-'));
let server;

test.before(async () => {
  server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT, IRIS_DB: path.join(dir, 'scans.db'), LIVE_CHECKS: 'off', DB_HOST: '', CACHE_URL: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // ready when it answers /health
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/health`)).ok) return; } catch (e) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});

test.after(() => {
  server.kill();
  fs.rmSync(dir, { recursive: true, force: true });
});

const scan = (body, type = 'text/plain') => fetch(`${BASE}/scan`, { method: 'POST', headers: { 'content-type': type }, body });

test('GET /health answers 200, for the load balancer', async () => {
  const res = await fetch(`${BASE}/health`);
  assert.equal(res.status, 200);
});

test('GET / is the upload page', async () => {
  const res = await fetch(`${BASE}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /IRIS_ENDPOINT/);
});

test('POST /scan with a phishing email answers PHISHING with its reasons', async () => {
  const res = await scan(fs.readFileSync(path.join(__dirname, 'phishing.txt')), 'application/octet-stream');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.verdict, 'PHISHING');
  assert.ok(body.findings.length > 0);
});

test('POST /scan with a normal email answers SAFE', async () => {
  const body = await (await scan(fs.readFileSync(path.join(__dirname, 'safe.txt'), 'utf8'))).json();
  assert.equal(body.verdict, 'SAFE');
});

test('an email over 10 MB is refused, and the server keeps running', async () => {
  const res = await scan(Buffer.alloc(11 * 1024 * 1024, 'a')).catch(() => null);
  if (res) assert.equal(res.status, 400);
  assert.equal((await fetch(`${BASE}/health`)).status, 200);
});

test('an unknown address is 404', async () => {
  assert.equal((await fetch(`${BASE}/nope`)).status, 404);
});
