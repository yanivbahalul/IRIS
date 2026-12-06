/** Live checks, server only (on AWS): how new a link's domain is (RDAP) and whether Google Safe Browsing lists the link.
 *  Every answer goes into the shared cache (node/cache.js), so A and B ask the internet once per domain or link.
 *  A service that is slow or down only means fewer findings: the scan never waits more than TIMEOUT_MS for it. */
const TIMEOUT_MS = 2500;
const MAX_DOMAINS = 5;
const DAY = 864e5;
const AGE_TTL = 24 * 3600; // a registration date does not change
const LIST_TTL = 30 * 60; // a link can be reported at any time, so the answer is kept for half an hour

const warn = (message) => console.error(JSON.stringify({ event: 'live-check', message }));

async function getJson(url, init) {
  // rdap.org refuses (403) a request without a User-Agent of its own, which is what Node's fetch sends by default
  const headers = { 'user-agent': 'IRIS-phishing-detector/1.0', ...(init && init.headers) };
  const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

/** Days since the domain was registered, from RDAP (the public registry of domain names). null when unknown. */
async function domainAge(domain, cache, stats) {
  const hit = await cache.get(`rdap:${domain}`);
  if (hit) { stats.hits++; return hit.days; }
  stats.asked++;
  const rdap = await getJson(`https://rdap.org/domain/${encodeURIComponent(domain)}`);
  const reg = (rdap.events || []).find((e) => e.eventAction === 'registration');
  const days = reg && !Number.isNaN(Date.parse(reg.eventDate)) ? Math.floor((Date.now() - Date.parse(reg.eventDate)) / DAY) : null;
  await cache.set(`rdap:${domain}`, { days }, AGE_TTL);
  return days;
}

/** The links Google Safe Browsing lists as dangerous. Only links not in the cache are sent. */
async function safeBrowsing(urls, key, cache, stats) {
  if (!key || !urls.length) return [];
  const known = await Promise.all(urls.map((u) => cache.get(`sb:${u}`)));
  const listed = urls.filter((u, i) => known[i] && known[i].listed);
  const ask = urls.filter((u, i) => !known[i]);
  stats.hits += urls.length - ask.length;
  if (!ask.length) return listed;
  stats.asked += ask.length;
  const body = {
    client: { clientId: 'iris', clientVersion: '1.0' },
    threatInfo: {
      threatTypes: ['SOCIAL_ENGINEERING', 'MALWARE', 'UNWANTED_SOFTWARE'],
      platformTypes: ['ANY_PLATFORM'],
      threatEntryTypes: ['URL'],
      threatEntries: ask.map((url) => ({ url })),
    },
  };
  const res = await getJson(`https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${encodeURIComponent(key)}`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const bad = new Set((res.matches || []).map((m) => m.threat.url));
  await Promise.all(ask.map((u) => cache.set(`sb:${u}`, { listed: bad.has(u) }, LIST_TTL)));
  return [...listed, ...ask.filter((u) => bad.has(u))];
}

/** Asks both services at once. `known(domain)` says the domain is a well-known site, so its age is not asked. */
async function lookup(mail, { hostOf, registered, known }, key, cache) {
  const stats = { hits: 0, asked: 0 };
  const urls = [...new Set(mail.links.map((l) => l.url).filter((u) => /^https?:\/\//i.test(u)))].slice(0, 100);
  const domains = [...new Set(urls.map((u) => registered(hostOf(u) || '')))]
    .filter((d) => d && /[a-z]/i.test(d.split('.').pop()) && !known(d))
    .slice(0, MAX_DOMAINS);
  const [found, listed] = await Promise.all([
    Promise.all(domains.map((d) => domainAge(d, cache, stats).then((days) => [d, days], (e) => { warn(`RDAP ${d}: ${e.message}`); return [d, null]; }))),
    safeBrowsing(urls, key, cache, stats).catch((e) => { warn(`Safe Browsing: ${e.message}`); return []; }),
  ]);
  return { ages: new Map(found.filter(([, days]) => days !== null)), listed, stats };
}

module.exports = { lookup };
