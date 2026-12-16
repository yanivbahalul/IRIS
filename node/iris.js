/** Runs the shared IRIS code (src/) in Node: the same files Gmail runs, loaded in the same order. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const FILES = require('../src/files.json');

globalThis.PLATFORM = {
  decode: (bytes, charset) => new TextDecoder(charset).decode(bytes),
  log: (msg) => console.error(msg),
};
for (const file of FILES) vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'src', file), 'utf8'), { filename: file });
// senders MEMO ignores, from the environment: IRIS_MEMO_SKIP="a@x.com, b@y.com"
vm.runInThisContext('CONFIG').MEMO_SKIP = (process.env.IRIS_MEMO_SKIP || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
const iris = vm.runInThisContext('({ CONFIG, buildScanner, parseEmail, report, toView, setLists, registered, hostOf, freeHosting, suffixOf, rank, LinksChecker })');

function read(name) {
  try { return fs.readFileSync(path.join(DATA, name), 'utf8'); } catch (e) { return ''; }
}

function loadLists() {
  const psl = new Map();
  let isPrivate = false;
  for (let line of read('public_suffix_list.dat').split('\n')) {
    line = line.trim();
    if (line.includes('BEGIN PRIVATE DOMAINS')) isPrivate = true;
    if (line && !line.startsWith('//')) psl.set(line.split(/\s/)[0].toLowerCase(), isPrivate);
  }
  const top = new Map(read('top_sites.txt').split('\n').filter(Boolean).map((l) => { const i = l.lastIndexOf(','); return [l.slice(0, i), +l.slice(i + 1)]; }));
  const impersonated = new Map(read('impersonated.txt').split('\n').filter(Boolean).map((l) => l.split(',').slice(0, 2)));
  iris.setLists({
    psl,
    top,
    impersonated,
    phishing: new Set(read('phishing_domains.txt').split('\n').filter(Boolean)),
    risky: new Set(read('risky_tlds.txt').split('\n').filter(Boolean)),
  });
  const updated = Date.parse(read('updated.txt').trim());
  if (!top.size) console.error('public lists missing: run  node data/update_lists.js');
  else if (Date.now() - updated > 14 * 864e5) console.error('public lists are over 14 days old: run  node data/update_lists.js');
}

/** Every scan is saved. shortcut: SQLite file for now, swap for an RDS class with the same two methods on AWS. */
class SqliteHistory {
  constructor(file) {
    const emit = process.emitWarning;
    process.emitWarning = (w, ...rest) => (String(w).includes('SQLite') ? undefined : emit.call(process, w, ...rest));
    const { DatabaseSync } = require('node:sqlite');
    process.emitWarning = emit;
    this.db = new DatabaseSync(file);
    this.db.exec('CREATE TABLE IF NOT EXISTS scans (id INTEGER PRIMARY KEY, scanned_at TEXT, sender TEXT, subject TEXT, verdict TEXT, score INTEGER, findings TEXT)');
    try { this.db.exec('ALTER TABLE scans ADD COLUMN msg_id TEXT'); } catch { /* already there */ }
  }

  save(mail, verdict, score, findings) {
    this.db.prepare('INSERT INTO scans (scanned_at, sender, subject, verdict, score, findings, msg_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(new Date().toISOString(), mail.sender, mail.subject, verdict, score, JSON.stringify(findings), mail.id || '');
  }

  /** Emails from this sender judged PHISHING in the last `days` (each email once, never the open one). A SAFE verdict
   *  does not erase them: one harmless email must not clear a sender. */
  timesFlagged(sender, days, id = '') {
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const row = this.db.prepare("SELECT COUNT(DISTINCT CASE WHEN COALESCE(msg_id, '') = '' THEN 'row' || id ELSE msg_id END) AS n "
      + "FROM scans WHERE sender = ? AND verdict = 'PHISHING' AND scanned_at > ? AND (? = '' OR COALESCE(msg_id, '') <> ?)").get(sender, since, id, id);
    return row.n;
  }
}

/** LINKY on the server: the same checks, plus what the live lookups (node/live.js) found for this email. */
class LiveLinksChecker extends iris.LinksChecker {
  get compares() {
    return [...super.compares, 'domain ↔ its registration date (RDAP, live)', 'link ↔ Google Safe Browsing (live)'];
  }

  check(mail) {
    const found = super.check(mail);
    const live = mail.live;
    if (!live) return found;
    const cfg = this.config;
    const [domain, days] = [...live.ages].filter(([, d]) => d < cfg.NEW_DOMAIN_DAYS).sort((a, b) => a[1] - b[1])[0] || [];
    if (domain) found.push(this.found(`Link goes to ${domain}, registered ${days === 0 ? 'today' : `${days} day${days > 1 ? 's' : ''} ago`}`, cfg.NEW_DOMAIN_POINTS));
    if (live.listed.length) found.push(this.found(`Google Safe Browsing lists this link as dangerous: ${iris.hostOf(live.listed[0])}`, 0, true));
    return found;
  }
}

/** The web server's scanner. On AWS (DB_HOST, CACHE_URL set) history is in RDS and live answers in ElastiCache;
 *  locally SQLite and this process's memory.
 *  before(mail) does the network work (history count, live checks) so the checkers themselves stay the same everywhere. */
function forServer(env = process.env) {
  let history;
  if (env.DB_HOST) {
    const { PgHistory } = require('./pg-history');
    history = new PgHistory({ host: env.DB_HOST, database: env.DB_NAME, user: env.DB_USER, password: env.DB_PASSWORD, caFile: env.DB_CA_FILE });
  } else {
    history = new SqliteHistory(env.IRIS_DB || path.join(ROOT, 'scans.db'));
  }
  const scanner = iris.buildScanner(history);
  const liveOn = env.LIVE_CHECKS !== 'off';
  if (liveOn) scanner.checkers = scanner.checkers.map((c) => (c instanceof iris.LinksChecker ? new LiveLinksChecker(iris.CONFIG) : c));
  const live = require('./live');
  const cache = require('./cache').makeCache(env.CACHE_URL);
  const known = (d) => Boolean(iris.rank(d));

  async function before(mail) {
    const jobs = [];
    if (history.prepare && mail.sender) {
      jobs.push(history.prepare(mail.sender, iris.CONFIG.HISTORY_DAYS, mail.id)
        .catch((e) => console.error(JSON.stringify({ event: 'error', message: `history not read: ${e.message}` }))));
    }
    if (liveOn) jobs.push(live.lookup(mail, { hostOf: iris.hostOf, registered: iris.registered, known }, env.SAFE_BROWSING_KEY, cache).then((r) => { mail.live = r; }));
    await Promise.all(jobs);
  }
  return { scanner, before, where: env.DB_HOST ? 'RDS' : 'SQLite', cache: env.CACHE_URL ? 'ElastiCache' : 'memory', safeBrowsing: Boolean(env.SAFE_BROWSING_KEY) };
}

loadLists();

module.exports = {
  ...iris,
  forServer,
  SqliteHistory,
  /** An email file as text with one byte per character, the way the shared reader expects it. */
  readEmail: (file) => fs.readFileSync(file).toString('latin1'),
  scanner: (db = path.join(ROOT, 'scans.db')) => iris.buildScanner(new SqliteHistory(db)),
};
