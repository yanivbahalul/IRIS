/** A memory for answers from the internet (RDAP, Safe Browsing), so the same question is not asked again.
 *  On AWS it is ElastiCache (Redis), shared by both servers: what server A learned, server B already knows.
 *  Locally, or if ElastiCache does not answer, it is a plain Map in this process. A cache never stops a scan. */
const WAIT_MS = 300;

class MemoryCache {
  constructor() { this.map = new Map(); }

  async get(key) {
    const hit = this.map.get(key);
    if (!hit || hit.until < Date.now()) return undefined;
    return hit.value;
  }

  async set(key, value, seconds) {
    this.map.set(key, { value, until: Date.now() + seconds * 1000 });
  }
}

class RedisCache {
  constructor(url) {
    const { createClient } = require('redis');
    this.local = new MemoryCache();
    this.client = createClient({ url, socket: { connectTimeout: 2000, reconnectStrategy: (n) => Math.min(n * 500, 5000) } });
    let told = false;
    this.client.on('error', (e) => {
      if (!told) console.error(JSON.stringify({ event: 'error', message: `cache: ${e.message}` }));
      told = true;
    });
    this.client.on('ready', () => { told = false; });
    this.client.connect().catch(() => {});
  }

  // a slow cache is worse than none: give up after WAIT_MS and use this server's own memory
  async within(job) {
    if (!this.client.isReady) return undefined;
    return Promise.race([job().catch(() => undefined), new Promise((r) => setTimeout(r, WAIT_MS))]);
  }

  async get(key) {
    const raw = await this.within(() => this.client.get(key));
    return raw == null ? this.local.get(key) : JSON.parse(raw);
  }

  async set(key, value, seconds) {
    await this.local.set(key, value, seconds);
    await this.within(() => this.client.set(key, JSON.stringify(value), { EX: seconds }));
  }
}

const makeCache = (url) => (url ? new RedisCache(url) : new MemoryCache());

module.exports = { makeCache, MemoryCache };
