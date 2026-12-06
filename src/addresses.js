/** Everything about web addresses: what an address really is, and what the public lists say about it. */
const LISTS = { psl: new Map(), phishing: new Set(), top: new Map(), risky: new Set(), impersonated: new Map() };
let popularCache = null;

/** The platform (Node or Gmail) fills the lists once at start. */
function setLists(lists) {
  Object.assign(LISTS, lists);
  popularCache = null;
}

function suffixOf(host) {
  const parts = host.split('.');
  for (let i = 0; i < parts.length; i++) {
    const cand = parts.slice(i).join('.');
    const wild = i + 1 < parts.length ? '*.' + parts.slice(i + 1).join('.') : '';
    if (LISTS.psl.has('!' + cand)) return [parts.slice(i + 1).join('.'), LISTS.psl.get('!' + cand)];
    if (LISTS.psl.has(cand)) return [cand, LISTS.psl.get(cand)];
    if (wild && LISTS.psl.has(wild)) return [cand, LISTS.psl.get(wild)];
  }
  return [parts[parts.length - 1], false];
}

/** Like Python's urlparse, but never throws: a broken link must not stop the scan. */
function parseUrl(url) {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)([^?#]*)(?:\?([^#]*))?/i.exec(String(url || '').trim());
  return m ? { scheme: m[1].toLowerCase(), netloc: m[2], path: m[3], query: m[4] || '' } : { scheme: '', netloc: '', path: '', query: '' };
}

function hostOf(url) {
  url = String(url || '');
  if (!url.includes('://')) url = 'http://' + url;
  let host = parseUrl(url).netloc;
  host = host.slice(host.lastIndexOf('@') + 1);
  host = host.startsWith('[') ? host.slice(1, host.indexOf(']') > 0 ? host.indexOf(']') : undefined) : host.split(':')[0];
  return host.toLowerCase();
}

function isIp(host) {
  if (/^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(host)) return true;
  // the same address written as one number, in octal or in hex (http://3232235777, http://0x7f000001): browsers open it
  if (/^(0x[0-9a-f]+|\d+)(\.(0x[0-9a-f]+|\d+)){0,3}$/i.test(host)) return true;
  return host.includes(':') && /^[0-9a-f:.]+$/i.test(host) && (host.match(/:/g) || []).length >= 2;
}

/** www.login.paypal.com -> paypal.com ; secure.leumi.co.il -> leumi.co.il ; x.github.io -> x.github.io */
function registered(host) {
  host = String(host || '').toLowerCase().replace(/^\.+|\.+$/g, '');
  if (isIp(host) || !host.includes('.')) return host;
  const suffix = suffixOf(host)[0];
  const rest = host.slice(0, host.length - suffix.length).replace(/\.+$/, '');
  return rest ? `${rest.split('.').pop()}.${suffix}` : host;
}

/** The platform if host is a page anyone could sign up for (PSL private part): x.web.app -> web.app. */
function freeHosting(host) {
  const [suffix, isPrivate] = suffixOf(String(host || '').toLowerCase().replace(/^\.+|\.+$/g, ''));
  return isPrivate ? suffix : '';
}

function domainOfAddress(address) {
  return address && address.includes('@') ? registered(address.split('@').pop()) : '';
}

function ending(host) {
  return host.split('.').pop();
}

const LOOKS_LIKE = { 0: 'o', 1: 'l', 3: 'e', 5: 's', 4: 'a', 7: 't', i: 'l' };

function fold(name) {
  return Array.from(name.replace(/rn/g, 'm').replace(/vv/g, 'w'), (c) => LOOKS_LIKE[c] || c).join('');
}

function stem(domain) {
  return registered(domain).split('.')[0];
}

function riskyTld(host) {
  return LISTS.risky.has(ending(host));
}

function knownPhishing(host) {
  const parts = host.toLowerCase().replace(/^\.+|\.+$/g, '').split('.');
  for (let i = 0; i < parts.length - 1; i++) if (LISTS.phishing.has(parts.slice(i).join('.'))) return true;
  return false;
}

function rank(domain) {
  return LISTS.top.get(domain) || LISTS.top.get(registered(domain));
}

function oneLetterAway(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) return [...a].filter((c, i) => c !== b[i]).length === 1;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  for (let i = 0; i < long.length; i++) if (long.slice(0, i) + long.slice(i + 1) === short) return true;
  return false;
}

/** A domain that copies a name attackers copy (learned list) but is not it: paypa1.com -> ['paypal.com', 'fake letters']. */
function imitates(domain) {
  if (!domain || rank(domain)) return null;
  const s = stem(domain);
  if (s.length < 5) return null;
  for (const [name, real] of popularNames()) {
    if (name === s || name.startsWith('gov')) continue;
    if (fold(s) === fold(name)) return [real, 'fake letters'];
    if (oneLetterAway(s, name)) return [real, 'one letter away'];
  }
  return null;
}

/** Names attackers copy, learned from the public lists: paypal -> paypal.com (+ "gov" names of public-sector sites). */
function popularNames() {
  if (popularCache) return popularCache;
  popularCache = new Map(LISTS.impersonated);
  for (const dom of LISTS.top.keys()) {
    const parts = dom.split('.');
    const gov = 'gov' + parts[parts.length - 1];
    if (parts.length >= 2 && parts[parts.length - 2] === 'gov' && !popularCache.has(gov)) popularCache.set(gov, 'gov.' + parts[parts.length - 1]);
  }
  return popularCache;
}

/** An ending on the public list (com, co.il): giaeg.zzr has none, so no such domain exists. */
function realEnding(host) {
  const end = ending(host);
  return !LISTS.psl.size || end.startsWith('xn--') || LISTS.psl.has(end);
}

/** The receiving server confirmed the sender's own business domain (DKIM or DMARC passed, nothing failed, not a free mailbox).
 *  A DKIM pass counts only for the domain in From: anyone can sign with a domain of their own (x.biz.ua) and write any From. */
function trustedSender(mail, freeMail) {
  const auth = mail.authResults.toLowerCase();
  const domain = domainOfAddress(mail.sender);
  if (!domain || freeMail.has(domain) || riskyTld(domain) || /\b(spf|dkim|dmarc)=fail\b/.test(auth)) return false;
  if (/\bdmarc=pass\b/.test(auth)) return true;
  const signed = [...auth.matchAll(/\bdkim=pass\b[^;]*?\bheader\.(?:i=[^@\s;]*@|d=)([a-z0-9.-]+)/g)].map((m) => registered(m[1]));
  return signed.includes(domain);
}
