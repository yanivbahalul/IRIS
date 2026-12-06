/** The scan history on AWS: the same two methods as SqliteHistory, kept in the RDS PostgreSQL database. */
const fs = require('fs');

class PgHistory {
  constructor({ host, database, user, password, caFile }) {
    const { Pool } = require('pg');
    // RDS encrypts the connection; the AWS certificate bundle lets us check it is really RDS on the other side
    const ssl = caFile && fs.existsSync(caFile) ? { ca: fs.readFileSync(caFile, 'utf8') } : { rejectUnauthorized: false };
    this.pool = new Pool({ host, database, user, password, ssl, max: 5, connectionTimeoutMillis: 3000 });
    this.pool.on('error', (e) => console.error(JSON.stringify({ event: 'error', message: `database: ${e.message}` })));
    this.counts = new Map();
    this.ready = this.pool.query(`CREATE TABLE IF NOT EXISTS scans (
      id SERIAL PRIMARY KEY, scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      sender TEXT, subject TEXT, verdict TEXT, score INTEGER, findings JSONB)`);
    this.ready.catch(() => {});
  }

  /** The checkers do not wait for the network, so the count is read before the scan starts. */
  async prepare(sender, days) {
    await this.ready;
    const { rows } = await this.pool.query(`SELECT COUNT(*)::int AS n FROM scans
      WHERE sender = $1 AND verdict = 'PHISHING' AND scanned_at > now() - make_interval(days => $2::int)
      AND scanned_at > COALESCE((SELECT MAX(scanned_at) FROM scans WHERE sender = $1 AND verdict = 'SAFE'), '-infinity')`, [sender, days]);
    this.counts.set(sender, rows[0].n);
  }

  timesFlagged(sender) {
    return this.counts.get(sender) || 0;
  }

  save(mail, verdict, score, findings) {
    this.counts.delete(mail.sender);
    this.pool.query('INSERT INTO scans (sender, subject, verdict, score, findings) VALUES ($1, $2, $3, $4, $5)',
      [mail.sender, mail.subject, verdict, score, JSON.stringify(findings)])
      .catch((e) => console.error(JSON.stringify({ event: 'error', message: `history not saved: ${e.message}` })));
  }
}

module.exports = { PgHistory };
