/** Runs one scan: read -> every checker -> JUDGE -> save. It only knows that checkers have check(). */
class Scanner {
  constructor(checkers, judge, history) {
    this.checkers = checkers;
    this.judge = judge;
    this.history = history;
  }

  scan(raw) {
    return this.scanEmail(parseEmail(raw));
  }

  scanEmail(mail) {
    const findings = [];
    for (const checker of this.checkers) {
      try {
        findings.push(...checker.check(mail));
      } catch (e) {
        PLATFORM.log(`${checker.name} failed, scan continues without it: ${e && e.stack}`);
      }
    }
    const { verdict, score, math } = this.judge.decide(findings);
    this.history.save(mail, verdict, score, findings);
    return { mail, verdict, score, math, findings, checkers: this.checkers.map((c) => ({ name: c.name, compares: c.compares })) };
  }
}

function buildScanner(history) {
  const checkers = [
    new LinksChecker(CONFIG),
    new SenderChecker(CONFIG),
    new WordsChecker(CONFIG),
    new FilesChecker(CONFIG),
    new HistoryChecker(CONFIG, history),
  ];
  return new Scanner(checkers, new Judge(CONFIG), history);
}

function report({ mail, verdict, score, findings }) {
  const lines = [`From:    ${mail.displayName} <${mail.sender}>`, `Subject: ${mail.subject}`, `Verdict: ${verdict}  (${score}/100)`, 'Indicators:'];
  if (!findings.length) lines.push('  none found');
  for (const f of findings) lines.push(`  [${f.checker.padEnd(5)}] ${f.text}  ${f.critical ? 'CRITICAL' : '+' + f.points}`);
  return lines.join('\n');
}

/** The light version of a scan that the report page shows: no file bytes, a short body, the first links. */
function toView({ mail, verdict, score, math, findings, checkers }) {
  return {
    verdict, score, math, findings, checkers,
    mail: {
      sender: mail.sender, displayName: mail.displayName, subject: mail.subject,
      to: mail.to, date: mail.date,
      snippet: mail.body.replace(/\s+/g, ' ').trim().slice(0, 260),
      // for the picture of the email: the page shows it in a sandbox, with scripts and outside images blocked
      html: (mail.html || '').slice(0, 400000), text: mail.body.slice(0, 20000),
      links: mail.links.slice(0, 40).map((l) => ({ host: hostOf(l.url), text: l.text.slice(0, 60), source: l.source })),
      attachments: mail.attachments.slice(0, 8),
    },
  };
}
