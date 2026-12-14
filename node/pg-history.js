/** The scan history on AWS: the same two methods as SqliteHistory, kept in the RDS PostgreSQL database. */
const fs = require('fs');

// RDS changes the database password every 7 days (Secrets Manager rotation). This process keeps the password it
// was started with, so a "wrong password" means it changed: stop, systemd starts IRIS again, and start.sh reads the new one.
const WRONG_PASSWORD = '28P01';
function restartOnNewPassword(e) {
  if (e && e.code === WRONG_PASSWORD) {
    console.error(JSON.stringify({ event: 'restart', message: 'database password changed: restarting to read the new one' }));
    setTimeout(() => process.exit(1), 100);
  }
  throw e;
}

class PgHistory {
  constructor({ host, database, user, password, caFile }) {
    const { Pool } = require('pg');
    // RDS encrypts the connection; the AWS certificate bundle lets us check it is really RDS on the other side
    const ssl = caFile && fs.existsSync(caFile) ? { ca: fs.readFileSync(caFile, 'utf8') } : { rejectUnauthorized: false };
    this.pool = new Pool({ host, database, user, password, ssl, max: 5, connectionTimeoutMillis: 3000 });
    this.pool.on('error', (e) => {
      console.error(JSON.stringify({ event: 'error', message: `database: ${e.message}` }));
      try { restartOnNewPassword(e); } catch {}
    });
    this.counts = new Map();
    this.ready = this.query(`CREATE TABLE IF NOT EXISTS scans (
      id SERIAL PRIMARY KEY, scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      sender TEXT, subject TEXT, verdict TEXT, score INTEGER, findings JSONB)`)
      .then(() => this.query('ALTER TABLE scans ADD COLUMN IF NOT EXISTS msg_id TEXT'));
    this.ready.catch(() => {});
  }

  query(sql, values) {
    return this.pool.query(sql, values).catch(restartOnNewPassword);
  }

  /** Read before the scan starts (the checkers do not wait for the network): emails from this sender judged PHISHING,
   *  each email once and never the open one. A SAFE verdict does not erase them. */
  async prepare(sender, days, id = '') {
    await this.ready;
    const { rows } = await this.query(`SELECT COUNT(DISTINCT CASE WHEN COALESCE(msg_id, '') = '' THEN 'row' || id ELSE msg_id END)::int AS n
      FROM scans WHERE sender = $1 AND verdict = 'PHISHING' AND scanned_at > now() - make_interval(days => $2::int)
      AND ($3::text = '' OR COALESCE(msg_id, '') <> $3::text)`, [sender, days, id]);
    this.counts.set(sender, rows[0].n);
  }

  timesFlagged(sender) {
    return this.counts.get(sender) || 0;
  }

  save(mail, verdict, score, findings) {
    this.counts.delete(mail.sender);
    this.query('INSERT INTO scans (sender, subject, verdict, score, findings, msg_id) VALUES ($1, $2, $3, $4, $5, $6)',
      [mail.sender, mail.subject, verdict, score, JSON.stringify(findings), mail.id || ''])
      .catch((e) => console.error(JSON.stringify({ event: 'error', message: `history not saved: ${e.message}` })));
  }
}

module.exports = { PgHistory };
