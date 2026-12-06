const VALID_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
const words = (text, min) => (text.match(new RegExp(`[\\p{L}\\p{N}_]{${min},}`, 'gu')) || []);

/** POSTY - the sender checker. Is the sender really who they say? */
class SenderChecker extends Checker {
  get name() { return 'POSTY'; }

  get compares() {
    return ['name shown ↔ the real address', 'address and name shown ↔ names attackers copy', 'address ↔ free hosting and throw-away endings', 'private mailbox ↔ hidden recipients',
      'Reply-To ↔ the sender', 'brand name ↔ buttons that write to a private mailbox', 'SPF / DKIM / DMARC from the receiving server'];
  }

  check(mail) {
    const cfg = this.config;
    const results = [];
    const addressDomain = mail.sender.includes('@') ? mail.sender.split('@').pop() : '';
    const dom = skeleton(domainOfAddress(mail.sender));
    const free = cfg.FREE_MAIL.has(dom);
    const names = words(skeleton(mail.displayName), 4);

    // 0) not a real address
    if (!VALID_DOMAIN.test(addressDomain)) results.push(this.found(`Not a real sender address: '${mail.sender || mail.displayName}'`, cfg.BAD_ADDRESS_POINTS));
    else if (!realEnding(addressDomain)) results.push(this.found(`Not a real sender address: .${ending(addressDomain)} is not an internet ending (${addressDomain})`, cfg.BAD_ADDRESS_POINTS));
    if (addressDomain && knownPhishing(addressDomain)) results.push(this.found(`Sender domain is on the known-phishing list: ${addressDomain}`, cfg.KNOWN_PHISHING_POINTS));

    if (dom && !free) {
      // 1) the address imitates the name it shows: "PayPal" <x@paypa1.com>
      const own = stem(dom);
      const twin = names.find((w) => fold(own) === fold(w) && own !== w);
      // ...or a name attackers copy (learned from the phishing list): support@paypa1.com, whatever name it shows
      const copy = imitates(dom);
      if (twin) results.push(this.found(`The address ${dom} is made to look like the name it shows ('${twin}')`, 0, true));
      else if (copy && copy[1] === 'fake letters') results.push(this.found(`${dom} is made to look like ${copy[0]}`, 0, true));
      else if (copy) results.push(this.found(`${dom} is one letter away from ${copy[0]}`, cfg.LOOKALIKE_POINTS));
      // 2) a free hosting site or a throw-away ending
      if (freeHosting(addressDomain)) results.push(this.found(`Sent from a free hosting site: ${addressDomain}`, cfg.FREE_HOSTING_SENDER_POINTS));
      else if (riskyTld(dom) && !rank(dom)) results.push(this.found(`Sent from a cheap throw-away ending: .${ending(dom)} (${dom})`, cfg.RARE_TLD_SENDER_POINTS));
    }

    // 3) the name shown is a name attackers copy (learned from the phishing list), the address is not that site:
    //    "Adobe Document Cloud" <x@nem.foundation>
    const famous = popularNames();
    const aboutItself = !!dom && names.map((w) => w.replace(/-/g, '')).includes(stem(dom).replace(/-/g, ''));
    const shownName = aboutItself ? undefined : names.find((w) => famous.has(w));
    const shown = shownName && famous.get(shownName);
    if (shown && !(dom === shown || dom.endsWith('.' + shown) || dom.includes(stem(shown)))) {
      results.push(this.found(`Name says '${mail.displayName}' (${shown}), but the address is ${dom || 'unknown'}`, cfg.DISPLAY_NAME_POINTS));
    }

    // 4) a private mailbox writing to hidden recipients
    if (free && (!mail.to.replace(/^[ ;:]+|[ ;:]+$/g, '') || mail.to.toLowerCase().includes('undisclosed'))) {
      results.push(this.found(`Sent from a private ${dom} mailbox to hidden recipients`, cfg.HIDDEN_RECIPIENTS_POINTS));
    }

    // 5) replies go to a private mailbox
    const reply = domainOfAddress(mail.replyTo);
    if (reply && reply !== dom && cfg.FREE_MAIL.has(reply)) results.push(this.found(`Replies go to a private ${reply} mailbox, not ${dom}`, cfg.REPLY_TO_POINTS));

    // 6) a sender that claims a brand (or has no address) whose buttons write to a private mailbox:
    //    "Report the user" -> mailto:solutionteam@hotmail.com. A real company never asks you to write to hotmail
    if (shown || !dom) {
      const mailto = [...`${mail.html} ${mail.body}`.matchAll(/mailto:\s*<?([^\s?<>"'&,;()]+@[^\s?<>"'&,;()]+)/gi)]
        .map((m) => m[1].toLowerCase()).find((a) => { const d = domainOfAddress(a); return cfg.FREE_MAIL.has(d) && d !== dom; });
      if (mailto) results.push(this.found(`A button writes to a private mailbox: ${mailto}, not ${shown || 'the sender'}`, cfg.REPLY_TO_POINTS));
    }

    // 7) SPF / DKIM / DMARC result from the receiving server
    const auth = mail.authResults.toLowerCase();
    const failed = ['spf', 'dkim', 'dmarc'].filter((m) => auth.includes(`${m}=fail`)).map((m) => m.toUpperCase());
    if (failed.length) results.push(this.found(`${failed.join(' / ')} check failed`, cfg.AUTH_FAIL_POINTS));
    return results;
  }
}
