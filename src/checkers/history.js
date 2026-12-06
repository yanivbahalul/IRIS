/** MEMO - the history checker. Did we catch this sender before? */
class HistoryChecker extends Checker {
  constructor(config, history) {
    super(config);
    this.history = history;
  }

  get name() { return 'MEMO'; }

  get compares() {
    return [`sender ↔ past scans (PHISHING verdicts in the last ${this.config.HISTORY_DAYS} days, cleared by a later SAFE)`];
  }

  check(mail) {
    const times = mail.sender ? this.history.timesFlagged(mail.sender, this.config.HISTORY_DAYS, mail.id) : 0;
    return times ? [this.found(`Caught ${times} time${times > 1 ? 's' : ''} before as phishing`, this.config.HISTORY_POINTS)] : [];
  }
}
