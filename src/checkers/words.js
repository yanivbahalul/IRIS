/** WORDY - the words checker. Does the text push you to act fast? */
class WordsChecker extends Checker {
  get name() { return 'WORDY'; }

  get compares() {
    return ['text ↔ pressure words (English + Hebrew)', 'requests ↔ passwords, cards, codes', 'text ↔ money, prize and delivery bait', 'greeting ↔ no name', 'text ↔ document, voicemail, HR and IT lures',
      'words ↔ invisible characters and letters from other alphabets'];
  }

  check(mail) {
    const cfg = this.config;
    // the whole body: scams fake quoted mail to hide words
    const text = `${mail.subject} ${mail.body}`.toLowerCase();
    const results = [];
    // a specific phrase ("if this wasn't you") is rare in real mail; one common word ("immediately") is not
    const weigh = (found, phrase, word) => found.reduce((s, w) => s + (/\s/.test(w.trim()) ? phrase : word), 0);
    const urgent = cfg.URGENT_WORDS.filter((w) => text.includes(w));
    if (urgent.length) results.push(this.found(`Pressure words: ${urgent.join(', ')}`, Math.min(30, weigh(urgent, cfg.PHRASE_POINTS, cfg.WORD_POINTS))));
    const fileContext = new RegExp(cfg.FILE_CONTEXT, 'i');
    const request = new RegExp(cfg.REQUEST_WORDS);
    const sentences = text.split(/[.!?\n]+/).filter((x) => !fileContext.test(x));
    const asks = [...new Set(sentences.filter((x) => request.test(x)).flatMap((x) => cfg.SENSITIVE_ASKS.filter((w) => x.includes(w))))].sort();
    if (asks.length) results.push(this.found(`Asks for: ${asks.join(', ')}`, asks.some((a) => /\s/.test(a.trim())) ? cfg.SENSITIVE_POINTS : cfg.SENSITIVE_WORD_POINTS));
    const bait = cfg.MONEY_BAIT.filter((w) => text.includes(w));
    if (bait.length) results.push(this.found(`Money bait: ${bait.join(', ')}`, Math.min(30, weigh(bait, cfg.MONEY_BAIT_POINTS, cfg.WORD_POINTS))));
    const reward = cfg.REWARD_WORDS.filter((w) => text.includes(w));
    // a shop's own authenticated newsletter ("limited time", "redeem") is marketing; the same words from anyone else weigh more
    const pushed = urgent.length && !trustedSender(mail, cfg.FREE_MAIL);
    if (reward.length) results.push(this.found(`Prize or points bait: ${reward.join(', ')}`, pushed ? cfg.REWARD_WITH_PRESSURE_POINTS : cfg.REWARD_POINTS));
    const delivery = cfg.DELIVERY_WORDS.filter((w) => text.includes(w));
    if (delivery.length) results.push(this.found(`Delivery or invoice bait: ${delivery.join(', ')}`, cfg.DELIVERY_POINTS));
    const greeting = cfg.GREETINGS.filter((w) => text.includes(w));
    if (greeting.length) results.push(this.found(`A greeting with no name: ${greeting[0]}`, cfg.GREETING_POINTS));
    const lure = cfg.LURE_WORDS.filter((w) => text.includes(w));
    if (lure.length) results.push(this.found(`A common lure: ${lure.slice(0, 3).join(', ')}`, cfg.LURE_POINTS));

    if (mail.invisibleSplits >= cfg.HIDDEN_CHARS_MIN) {
      results.push(this.found(`Invisible characters hide words (${mail.invisibleSplits} found inside words)`, cfg.HIDDEN_CHARS_POINTS));
    }
    if (mail.mixedWords.length) {
      const points = cfg.MIXED_LETTERS_POINTS + (mail.mixedWords.length >= 3 ? 15 : 0);
      results.push(this.found(`Look-alike letters from other alphabets: ${mail.mixedWords.slice(0, 3).join(', ')}`, points));
    }

    return results;
  }
}
