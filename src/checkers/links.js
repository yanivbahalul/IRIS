const HIDDEN_SOURCES = ['PDF', 'QR', 'picture'];

function isSite(domain, brandDomain) {
  if (domain === brandDomain || domain.endsWith('.' + brandDomain)) return true;
  return domain.split('.')[0] === brandDomain.split('.')[0] && !riskyTld(domain);
}

/** LINKY - the link checker. Where does each link really go? */
class LinksChecker extends Checker {
  get name() { return 'LINKY'; }

  get compares() {
    return ['link text ↔ where it really goes', 'address ↔ known phishing list', 'letters ↔ look-alike letters',
      'address ↔ names attackers copy', 'ending ↔ risky endings learned from data', 'IP addresses, short links, free hosting, "@" tricks', 'site name ↔ bait words (login, verify, free, money)'];
  }

  check(mail) {
    const cfg = this.config;
    const results = [];
    const used = new Set();
    // an authenticated business sender's links on a short or unusual ending (macb.li) or a hosting service (images on S3) count for nothing
    const trusted = trustedSender(mail, cfg.FREE_MAIL);
    const senderDomain = domainOfAddress(mail.sender);
    // each rule counts once per email
    const add = (rule, text, points = 0, critical = false) => {
      if (!used.has(rule)) { used.add(rule); results.push(this.found(text, points, critical)); }
    };

    for (const link of mail.links) {
      const host = hostOf(link.url);
      if (!host) continue;
      const where = link.source === 'body' ? '' : ` (hidden in ${link.source})`;
      // a link inside a PDF to a well-known site (a real invoice link) is not hidden away
      if (HIDDEN_SOURCES.some((s) => link.source.startsWith(s)) && !rank(host)) add('hidden', `Link hidden in ${link.source}: ${host}`, cfg.HIDDEN_LINK_POINTS);
      if (knownPhishing(host)) add('known', `Link goes to a known phishing site: ${host}${where}`, cfg.KNOWN_PHISHING_POINTS);

      const shownHost = unicodeHost(host);
      const seenAs = registered(skeleton(shownHost));
      const copy = imitates(seenAs);
      if (seenAs !== registered(host) && rank(seenAs)) add('fake-letters', `Fake letters: ${shownHost} is made to look like ${seenAs}${where}`, 0, true);
      else if (copy && (copy[1] === 'fake letters' || shownHost !== host)) add('fake-letters', `Fake letters: ${shownHost} is made to look like ${copy[0]}${where}`, 0, true);
      else if (copy) add('fake-letters', `${registered(host)} is one letter away from ${copy[0]}${where}`, cfg.LOOKALIKE_POINTS);
      else if (shownHost !== host || /[^\x00-\x7f]/.test(host)) add('fake-letters', `Address uses foreign look-alike letters: ${shownHost}${where}`, cfg.FAKE_LETTERS_POINTS);

      const platform = freeHosting(host);
      if (platform && !trusted) add('free-hosting', `Link to a free hosting site (${platform}), anyone can publish there: ${host}${where}`, cfg.FREE_HOSTING_POINTS);
      if (isIp(host)) add('ip', `Link goes to an IP address: ${host}${where}`, cfg.IP_POINTS);
      const shown = link.text.trim();
      if (shown.includes('.') && !shown.includes(' ')) {
        const textHost = hostOf(shown);
        // a trusted site in the text is the trick; an unknown one weighs half, and nothing when the link
        // goes through the sender's own click-tracker (click.sender.com), the way newsletters count clicks
        const known = textHost && rank(registered(textHost));
        const ownTracker = registered(host) === senderDomain && !known;
        if (textHost && registered(textHost) !== registered(host) && !ownTracker) {
          add('mismatch', `Text shows ${textHost}, link goes to ${host}`, known ? cfg.MISMATCH_POINTS : Math.floor(cfg.MISMATCH_POINTS / 2));
        }
      }
      if (cfg.SHORTENERS.has(registered(host))) add('short', `Short link hides the address: ${host}${where}`, cfg.SHORTENER_POINTS);
      if (!isIp(host) && !trusted && riskyTld(host)) add('tld', `Rare ending .${ending(host)}: ${host}${where}`, cfg.RARE_TLD_POINTS);
      // bait words in an unknown site's own name: freemoney.com, secure-login-verify.net
      const unknownSite = !isIp(host) && !trusted && !rank(registered(host)) && registered(host) !== senderDomain;
      const bad = unknownSite ? cfg.HOST_BAD_WORDS.filter((w) => host.includes(w)) : [];
      const bait = unknownSite ? cfg.HOST_BAIT_WORDS.filter((w) => host.includes(w)) : [];
      if (bad.length) add('host-bait', `The site's name says it is bad (${bad[0]}): ${host}${where}`, cfg.HOST_BAD_POINTS);
      else if (bait.length >= 2) add('host-bait', `The site's name is bait (${bait.slice(0, 3).join(' + ')}): ${host}${where}`, cfg.HOST_BAIT_POINTS);
      if (parseUrl(link.url).netloc.includes('@')) add('at', `'@' trick hides the real site${where}`, cfg.AT_TRICK_POINTS);

      const firstPath = parseUrl(link.url).path.replace(/^\/+|\/+$/g, '').split('/')[0];
      const words = new Set(skeleton(host).split(/[-_.\d]+/));
      if (cfg.SHORTENERS.has(registered(host)) || !rank(host)) skeleton(firstPath).split(/[-_.\d]+/).forEach((w) => words.add(w));
      const famous = popularNames();
      const hit = [...words].find((w) => famous.has(w) && !isSite(registered(host), famous.get(w)));
      if (hit) {
        const path = firstPath.toLowerCase().includes(hit) ? '/' + firstPath : '';
        add('brand-link', `Address pretends to be ${famous.get(hit)}: ${host}${path}${where}`, cfg.BRAND_IN_LINK_POINTS);
      }
    }

    // a button that asks you to act ("Verify account", "View document") and every link goes to an unknown site
    // that is not the sender's: "Adobe" <x@nem.foundation> -> secure-docs-view.net
    const bodyLinks = mail.links.filter((l) => l.source === 'body');
    const sites = [...new Set(bodyLinks.map((l) => registered(hostOf(l.url) || '')).filter(Boolean))];
    const unrelated = sites.length && sites.every((d) => d !== senderDomain && !rank(d));
    const asksToAct = bodyLinks.find((l) => new RegExp(cfg.ACTION_WORDS, 'i').test(l.text));
    if (unrelated && asksToAct && !trusted) {
      add('unrelated', `'${asksToAct.text.slice(0, 40)}' leads to ${sites[0]}, a site unrelated to the sender`, cfg.UNRELATED_LINKS_POINTS);
    }
    return results;
  }
}
