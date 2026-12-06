/** JUDGE - reads all findings and decides. Also returns how it got there, so the add-on can show the math. */
class Judge {
  constructor(config) {
    this.config = config;
  }

  decide(findings) {
    const cfg = this.config;
    const sum = findings.reduce((s, f) => s + f.points, 0);
    const voters = [...new Set(findings.filter((f) => f.points > 0 || f.critical).map((f) => f.checker))];
    const bonus = voters.length > 1 ? cfg.AGREEMENT_BONUS * (voters.length - 1) : 0;
    const critical = findings.find((f) => f.critical);
    const score = critical ? 100 : Math.max(0, Math.min(sum + bonus, 100));
    const verdict = critical || score >= cfg.PHISHING_FROM ? 'PHISHING' : score >= cfg.SUSPICIOUS_FROM ? 'SUSPICIOUS' : 'SAFE';
    return { verdict, score, math: { sum, voters, bonus, critical: critical ? critical.text : '', suspiciousFrom: cfg.SUSPICIOUS_FROM, phishingFrom: cfg.PHISHING_FROM } };
  }
}
