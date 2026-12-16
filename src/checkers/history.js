/** MEMO - the history checker. Did we catch this sender before? */
class HistoryChecker extends Checker {
  constructor(config, history) {
    super(config);
    this.history = history;
  }

  get name() { return 'MEMO'; }

  get compares() {
    return [`sender ↔ past scans (emails judged PHISHING in the last ${this.config.HISTORY_DAYS} days)`];
  }

  check(mail) {
    const skip = this.config.MEMO_SKIP.includes((mail.sender || '').toLowerCase());
    const times = mail.sender && !skip ? this.history.timesFlagged(mail.sender, this.config.HISTORY_DAYS, mail.id) : 0;
    return times ? [this.found(`Caught ${times} time${times > 1 ? 's' : ''} before as phishing`, times > 1 ? this.config.HISTORY_REPEAT_POINTS : this.config.HISTORY_POINTS)] : [];
  }
}
