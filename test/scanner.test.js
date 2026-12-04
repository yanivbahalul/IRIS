// The scanner: each checker on the trick it is built for, JUDGE's math, and bad input.
// Run with: npm test (no lists needed, no network, no database)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const iris = require('../node/iris');

// history kept in memory: `flagged` says how many times a sender was caught before
const memory = (flagged = 0) => ({ saved: [], save(mail, verdict) { this.saved.push(verdict); }, timesFlagged: () => flagged });
const scan = (raw, history = memory()) => iris.buildScanner(history).scan(raw);
const by = (result, checker) => result.findings.filter((f) => f.checker === checker);

const email = (from, subject, { headers = '', type = 'text/plain', body = '' } = {}) =>
  `From: ${from}\r\nTo: me@example.com\r\nSubject: ${subject}\r\nDate: Fri, 4 Dec 2026 10:00:00 +0200\r\n` +
  `Message-ID: <1@example.com>\r\n${headers}Content-Type: ${type}\r\n\r\n${body}\r\n`;

test('a normal email is SAFE with no findings', () => {
  const r = scan(email('Dana Levi <dana@company-example.org>', 'Lunch on Thursday?', { body: 'Are we still on for 12?' }));
  assert.equal(r.verdict, 'SAFE');
  assert.equal(r.score, 0);
  assert.deepEqual(r.findings, []);
});

test('the sample files: phishing is caught, the normal one passes', () => {
  const read = (f) => iris.readEmail(path.join(__dirname, f));
  assert.equal(scan(read('phishing.txt')).verdict, 'PHISHING');
  assert.equal(scan(read('safe.txt')).verdict, 'SAFE');
});

test('LINKY: link text shows one site, the link goes to another', () => {
  const r = scan(email('Support <help@example.net>', 'Your invoice', {
    type: 'text/html', body: '<a href="http://pay-secure-login.example.top/x">https://www.paypal.com</a>',
  }));
  assert.ok(by(r, 'LINKY').some((f) => /paypal\.com/.test(f.text) && f.points > 0));
});

test('LINKY: a link to a bare IP address', () => {
  const r = scan(email('IT <it@example.net>', 'Mailbox full', { body: 'Keep your mailbox: http://192.168.10.5/login' }));
  assert.ok(by(r, 'LINKY').some((f) => f.text.includes('192.168.10.5')));
});

test('POSTY: a brand name on a look-alike address, replies to a private mailbox', () => {
  const r = scan(email('PayPal Service <service@paypa1-security.xyz>', 'Account notice', {
    headers: 'Reply-To: helpdesk.paypal@gmail.com\r\n', body: 'Please reply with your details.',
  }));
  const posty = by(r, 'POSTY');
  assert.ok(posty.some((f) => /gmail\.com/.test(f.text)));
  // knowing that "PayPal" belongs to paypal.com needs the public lists (npm run lists; CI downloads them)
  if (iris.rank('paypal.com')) {
    assert.ok(posty.some((f) => /PayPal/.test(f.text)));
    assert.equal(r.verdict, 'PHISHING');
  }
});

test('WORDY: pressure words and a request for a password and card', () => {
  const r = scan(email('Bank <no-reply@example.net>', 'URGENT action required', {
    body: 'Your account will be suspended within 24 hours. Verify your password and credit card number immediately.',
  }));
  const wordy = by(r, 'WORDY');
  assert.ok(wordy.some((f) => /urgent/i.test(f.text)));
  assert.ok(wordy.some((f) => /password/.test(f.text)));
});

test('FILO: a program hidden behind a double ending is critical, so PHISHING 100', () => {
  const r = scan(email('HR <hr@example.net>', 'Salary update', {
    type: 'multipart/mixed; boundary="B"',
    body: '--B\r\nContent-Type: text/plain\r\n\r\nSee attached.\r\n--B\r\n' +
      'Content-Type: application/octet-stream; name="salary.pdf.exe"\r\n' +
      'Content-Disposition: attachment; filename="salary.pdf.exe"\r\nContent-Transfer-Encoding: base64\r\n\r\nTVqQAAMAAAAEAAAA\r\n--B--',
  }));
  assert.ok(by(r, 'FILO').some((f) => f.critical && f.text.includes('salary.pdf.exe')));
  assert.equal(r.verdict, 'PHISHING');
  assert.equal(r.score, 100);
});

test('MEMO: a sender caught before adds points; a new sender adds none', () => {
  const raw = email('Someone <a@example.net>', 'Hello', { body: 'Hi' });
  assert.deepEqual(by(scan(raw, memory(0)), 'MEMO'), []);
  const memo = by(scan(raw, memory(2)), 'MEMO');
  assert.equal(memo.length, 1);
  assert.match(memo[0].text, /2 times/);
});

test('every scan is saved to the history with its verdict', () => {
  const h = memory();
  scan(email('Dana <dana@company-example.org>', 'Hi', { body: 'Hi' }), h);
  assert.deepEqual(h.saved, ['SAFE']);
});

test('JUDGE: thresholds, agreement bonus, critical, and the 0-100 range', () => {
  const { judge } = iris.buildScanner(memory());
  const { SUSPICIOUS_FROM, PHISHING_FROM, AGREEMENT_BONUS } = iris.CONFIG;
  const f = (checker, points, critical = false) => ({ checker, text: 't', points, critical });

  assert.equal(judge.decide([]).verdict, 'SAFE');
  assert.equal(judge.decide([f('A', SUSPICIOUS_FROM - 1)]).verdict, 'SAFE');
  assert.equal(judge.decide([f('A', SUSPICIOUS_FROM)]).verdict, 'SUSPICIOUS');
  assert.equal(judge.decide([f('A', PHISHING_FROM)]).verdict, 'PHISHING');

  // two checkers agreeing score more than one checker with the same points
  assert.equal(judge.decide([f('A', 10), f('B', 10)]).score, 20 + AGREEMENT_BONUS);
  assert.equal(judge.decide([f('A', 10), f('A', 10)]).score, 20);

  assert.deepEqual([judge.decide([f('A', 0, true)]).verdict, judge.decide([f('A', 0, true)]).score], ['PHISHING', 100]);
  assert.equal(judge.decide([f('A', 500)]).score, 100);
  assert.equal(judge.decide([f('A', -50)]).score, 0);
});

test('a checker that crashes does not stop the scan', () => {
  const scanner = iris.buildScanner(memory());
  scanner.checkers.unshift({ name: 'BROKEN', check() { throw new Error('boom'); } });
  const logged = [];
  const log = PLATFORM.log;
  PLATFORM.log = (m) => logged.push(m);
  const r = scanner.scan(email('PayPal <service@paypa1-security.xyz>', 'Hi', { headers: 'Reply-To: x@gmail.com\r\n', body: 'Hi' }));
  assert.ok(r.findings.length > 0, 'the other checkers still ran');
  PLATFORM.log = log;
  assert.ok(['SAFE', 'SUSPICIOUS', 'PHISHING'].includes(r.verdict));
  assert.match(logged[0], /BROKEN failed/);
});

test('input that is not an email does not throw and is not called SAFE', () => {
  for (const raw of ['', '\u0000\u0001 not an email', 'Subject: only a subject\r\n\r\n', fs.readFileSync(__filename, 'latin1')]) {
    const r = scan(raw);
    assert.notEqual(r.verdict, 'SAFE', JSON.stringify(raw.slice(0, 30)));
  }
});
