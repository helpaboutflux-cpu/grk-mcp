// Two-layer cache store: per-isolate memory Map + Cloudflare Cache API (when available).
// Stores raw upstream JSON bodies with ETag and captured rate-limit/quota headers.

export interface UpstreamHeaders {
  rate_limit_limit?: number;
  rate_limit_remaining?: number;
  rate_limit_reset?: number;
  quota_limit?: number;
  quota_remaining?: number;
  quota_month_limit?: number;
  quota_month_remaining?: number;
  retry_after?: number | null;
  stale_at?: string | null;
}

export interface CachedResponse {
  key: string;
  body: string;
  etag: string | null;
  fetchedAt: number; // ms epoch of last successful validation (200 or 304)
  storedAt: number; // ms epoch when the body was first fetched
  headers: UpstreamHeaders;
  fromSnapshot?: boolean;
}

export interface CacheStore {
  getMemory(key: string): CachedResponse | null;
  setMemory(key: string, entry: CachedResponse): void;
  getPersistent(key: string): Promise<CachedResponse | null>;
  setPersistent(key: string, entry: CachedResponse, ttlSeconds: number): Promise<void>;
}

const MAX_MEMORY_ENTRIES = 250;

export class MemoryCache implements CacheStore {
  private map = new Map<string, CachedResponse>();

  getMemory(key: string): CachedResponse | null {
    const v = this.map.get(key);
    if (!v) return null;
    // refresh LRU order
    this.map.delete(key);
    this.map.set(key, v);
    return v;
  }

  setMemory(key: string, entry: CachedResponse): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, entry);
    while (this.map.size > MAX_MEMORY_ENTRIES) {
      const first = this.map.keys().next();
      if (first.done) break;
      this.map.delete(first.value);
    }
  }

  async getPersistent(_key: string): Promise<CachedResponse | null> {
    return null;
  }

  async setPersistent(_key: string, _entry: CachedResponse, _ttlSeconds: number): Promise<void> {
    // memory only
  }
}

async function hashKey(key: string): Promise<string> {
  const data = new TextEncoder().encode(key);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Worker cache: memory Map (hot) + Cloudflare Cache API (survives isolate restarts inside a colo).
 * Cache API entries are kept for PERSISTENT_TTL_SECONDS so an expired entry can still serve as
 * a stale fallback when the upstream returns 429/503.
 */
export class WorkerCache extends MemoryCache {
  private persistentAvailable: boolean;
  private cacheBase = "https://cache.grk-mcp.internal/v1/";

  constructor() {
    super();
    this.persistentAvailable = typeof caches !== "undefined" && !!(caches as unknown as { default?: Cache }).default;
  }

  private defaultCache(): Cache | null {
    if (!this.persistentAvailable) return null;
    try {
      return (caches as unknown as { default: Cache }).default;
    } catch {
      return null;
    }
  }

  async getPersistent(key: string): Promise<CachedResponse | null> {
    const c = this.defaultCache();
    if (!c) return null;
    try {
      const url = this.cacheBase + (await hashKey(key));
      const res = await c.match(new Request(url, { method: "GET" }));
      if (!res) return null;
      const text = await res.text();
      const parsed = JSON.parse(text) as CachedResponse;
      if (!parsed || parsed.key !== key) return null;
      // hydrate memory for subsequent hits
      this.setMemory(key, parsed);
      return parsed;
    } catch {
      return null;
    }
  }

  async setPersistent(key: string, entry: CachedResponse, ttlSeconds: number): Promise<void> {
    const c = this.defaultCache();
    if (!c) return;
    try {
      const url = this.cacheBase + (await hashKey(key));
      const res = new Response(JSON.stringify(entry), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": `public, max-age=${ttlSeconds}`,
        },
      });
      await c.put(new Request(url, { method: "GET" }), res);
    } catch {
      // Cache API is best-effort; memory layer still works.
    }
  }
}
