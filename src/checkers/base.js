class Finding {
  constructor(checker, text, points = 0, critical = false) {
    this.checker = checker;
    this.text = text;
    this.points = points;
    this.critical = critical;
  }
}

/** Parent of every checker. A checker looks for ONE kind of danger and returns findings. */
class Checker {
  constructor(config) {
    if (new.target === Checker) throw new TypeError('Checker is abstract');
    if (this.check === Checker.prototype.check) throw new TypeError(`${new.target.name} must write check()`);
    this.config = config;
  }

  get name() { return 'BASE'; }

  /** What this checker compares, in plain words (shown in the add-on). */
  get compares() { return []; }

  check(mail) { throw new TypeError('not written'); }

  found(text, points = 0, critical = false) {
    return new Finding(this.name, text, points, critical);
  }
}
