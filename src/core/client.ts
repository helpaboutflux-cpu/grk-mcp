// GenRank API v2 client shared by the Cloudflare Worker and the local stdio entrypoint.
// - 5-minute cache (memory) + Cache API persistence (worker)
// - ETag / If-None-Match (304) revalidation
// - 429 / 503 Retry-After handling + stale cache + pre-verified snapshot fallback
// - X-GenRank-Stale detection, quota header capture, ?sim=error simulation
// - in-flight request deduplication

import { API_BASE, CACHE_TTL_SECONDS, PERSISTENT_TTL_SECONDS, FETCH_TIMEOUT_MS, VERSION, GITHUB_URL } from "./constants";
import type { CachedResponse, CacheStore, UpstreamHeaders } from "./cache";

export type ParamValue = string | number | boolean | null | undefined;

export class GenRankApiError extends Error {
  status: number;
  code: string;
  retryAfter?: number | null;

  constructor(status: number, code: string, message: string, retryAfter?: number | null) {
    super(message);
    this.name = "GenRankApiError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter ?? null;
  }
}

export interface ApiResult<T = unknown> {
  data: T;
  cached: boolean;
  revalidated: boolean;
  fallback: boolean;
  stale: boolean;
  staleAt: string | null;
  simulated: boolean;
  requests: number;
  headers: UpstreamHeaders;
  fetchedAt: number;
  notes: string[];
}

export interface ClientConfig {
  apiKey?: string | null;
  store: CacheStore;
  simError?: boolean;
  fetchImpl?: typeof fetch;
  userAgent?: string;
}

function canonicalQuery(params: Record<string, ParamValue>): string {
  const keys = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== "")
    .sort();
  return keys.map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`).join("&");
}

function num(h: Headers, k: string): number | undefined {
  const v = h.get(k);
  if (v == null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function captureHeaders(h: Headers): UpstreamHeaders {
  const out: UpstreamHeaders = {};
  const rl = num(h, "x-ratelimit-limit");
  const rr = num(h, "x-ratelimit-remaining");
  const rx = num(h, "x-ratelimit-reset");
  const ql = num(h, "x-quota-limit");
  const qr = num(h, "x-quota-remaining");
  const ml = num(h, "x-quota-month-limit");
  const mr = num(h, "x-quota-month-remaining");
  const ra = h.get("retry-after");
  const st = h.get("x-genrank-stale");
  if (rl !== undefined) out.rate_limit_limit = rl;
  if (rr !== undefined) out.rate_limit_remaining = rr;
  if (rx !== undefined) out.rate_limit_reset = rx;
  if (ql !== undefined) out.quota_limit = ql;
  if (qr !== undefined) out.quota_remaining = qr;
  if (ml !== undefined) out.quota_month_limit = ml;
  if (mr !== undefined) out.quota_month_remaining = mr;
  if (ra) out.retry_after = Number.isFinite(Number(ra)) ? Number(ra) : null;
  if (st) out.stale_at = st;
  return out;
}

function mergeHeaders(prev: UpstreamHeaders | undefined, next: UpstreamHeaders): UpstreamHeaders {
  const out: UpstreamHeaders = { ...(prev || {}) };
  for (const [k, v] of Object.entries(next)) {
    if (v !== undefined && v !== null) (out as Record<string, unknown>)[k] = v;
  }
  // A fresh response without X-GenRank-Stale clears any earlier stale marker.
  out.stale_at = next.stale_at ?? null;
  return out;
}

function isFresh(entry: CachedResponse, ttlMs: number, now = Date.now()): boolean {
  return now - entry.fetchedAt < ttlMs;
}

interface FailureInfo {
  status: number;
  code: string;
  message: string;
  retryAfter: number | null;
}

function parseErrorBody(text: string, status: number, retryAfter: number | null): FailureInfo {
  try {
    const j = JSON.parse(text) as { error?: string; code?: string; retry_after_seconds?: number };
    return {
      status,
      code: j.code || `HTTP_${status}`,
      message: j.error || `GenRank API 오류 (HTTP ${status})`,
      retryAfter: typeof j.retry_after_seconds === "number" ? j.retry_after_seconds : retryAfter,
    };
  } catch {
    return { status, code: `HTTP_${status}`, message: `GenRank API 오류 (HTTP ${status})`, retryAfter };
  }
}

export class GenRankClient {
  private apiKey: string | null;
  private store: CacheStore;
  private simError: boolean;
  private fetchImpl: typeof fetch;
  private userAgent: string;
  private inflight = new Map<string, Promise<ApiResult<unknown>>>();
  requests = 0;

  constructor(cfg: ClientConfig) {
    this.apiKey = cfg.apiKey || null;
    this.store = cfg.store;
    this.simError = !!cfg.simError;
    const f = cfg.fetchImpl || fetch;
    // Always invoke through a plain arrow: Workers' fetch throws "Illegal invocation"
    // when called as a method reference (this !== globalThis).
    this.fetchImpl = ((input: RequestInfo | URL, init?: RequestInit) => f(input, init)) as typeof fetch;
    this.userAgent = cfg.userAgent || `grk-mcp/${VERSION} (+${GITHUB_URL})`;
  }

  hasKey(): boolean {
    return !!this.apiKey;
  }

  /** True when this request is backed by the user's own bearer key (passthrough). */
  isUserKey(key: string | null): boolean {
    return !!key && key === this.apiKey;
  }

  private fromEntry<T>(entry: CachedResponse, opts: { revalidated?: boolean; stale?: boolean; notes?: string[] }): ApiResult<T> {
    return {
      data: JSON.parse(entry.body) as T,
      cached: true,
      revalidated: !!opts.revalidated,
      fallback: false,
      stale: !!opts.stale,
      staleAt: opts.stale ? entry.headers.stale_at || new Date(entry.fetchedAt).toISOString() : entry.headers.stale_at || null,
      simulated: false,
      requests: 0,
      headers: entry.headers,
      fetchedAt: entry.fetchedAt,
      notes: opts.notes ? [...opts.notes] : [],
    };
  }

  private fromFallback<T>(data: T, opts: { simulated: boolean; stale: boolean; staleAt: string | null; note: string }): ApiResult<T> {
    return {
      data,
      cached: true,
      revalidated: false,
      fallback: true,
      stale: opts.stale,
      staleAt: opts.staleAt,
      simulated: opts.simulated,
      requests: 0,
      headers: {},
      fetchedAt: Date.now(),
      notes: [opts.note],
    };
  }

  /**
   * GET an API v2 path with caching. `opts.fallback` returns a pre-verified snapshot payload
   * (upstream-shaped) when the live API is unavailable.
   */
  async get<T = unknown>(
    path: string,
    params: Record<string, ParamValue> = {},
    opts: { fallback?: () => T | null | undefined; fallbackNote?: string } = {}
  ): Promise<ApiResult<T>> {
    const qs = canonicalQuery(params);
    const key = `${path}?${qs}`;
    const now = Date.now();
    const ttlMs = CACHE_TTL_SECONDS * 1000;

    // ---- ?sim=error : never touch the network; serve the verified snapshot ----
    if (this.simError) {
      const fb = opts.fallback ? opts.fallback() : null;
      if (fb) {
        return this.fromFallback<T>(fb, {
          simulated: true,
          stale: false,
          staleAt: null,
          note: "?sim=error 시뮬레이션: 업스트림을 호출하지 않고 검증 스냅샷(2026-12-22)으로 응답했습니다.",
        });
      }
      throw new GenRankApiError(
        503,
        "SIMULATED_OUTAGE",
        "?sim=error 장애 시뮬레이션 중이며 이 요청에 대응하는 검증 스냅샷이 없습니다. 다른 프리셋으로 시도해 주세요.",
        30
      );
    }

    // ---- memory cache (fresh) ----
    const mem = this.store.getMemory(key);
    if (mem && isFresh(mem, ttlMs, now)) {
      return this.fromEntry<T>(mem, {});
    }

    // ---- no API key at all: snapshot fallback only ----
    if (!this.apiKey) {
      const fb = opts.fallback ? opts.fallback() : null;
      if (fb) {
        return this.fromFallback<T>(fb, {
          simulated: false,
          stale: true,
          staleAt: null,
          note: "GENRANK_API_KEY가 설정되지 않아 검증 스냅샷(2026-12-22)으로 응답했습니다.",
        });
      }
      throw new GenRankApiError(
        401,
        "NO_API_KEY",
        "GENRANK_API_KEY가 없습니다. 무료 키를 https://www.genrank.com/api-key 에서 발급해 서버 환경변수(로컬) 또는 Worker 시크릿(배포)으로 설정해 주세요."
      );
    }

    // ---- in-flight dedupe ----
    const pending = this.inflight.get(key);
    if (pending) return (await pending) as ApiResult<T>;

    const work = this.fetchLive<T>(path, qs, params, key, opts);
    this.inflight.set(key, work as Promise<ApiResult<unknown>>);
    try {
      return await work;
    } finally {
      this.inflight.delete(key);
    }
  }

  private async fetchLive<T>(
    path: string,
    qs: string,
    params: Record<string, ParamValue>,
    key: string,
    opts: { fallback?: () => T | null | undefined; fallbackNote?: string }
  ): Promise<ApiResult<T>> {
    const now = Date.now();
    const ttlMs = CACHE_TTL_SECONDS * 1000;
    let prev = this.store.getMemory(key);
    if (!prev) prev = await this.store.getPersistent(key);

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
      "User-Agent": this.userAgent,
    };
    if (prev?.etag) headers["If-None-Match"] = prev.etag;

    const url = `${API_BASE}${path}${qs ? `?${qs}` : ""}`;
    this.requests += 1;

    let res: Response;
    try {
      res = await this.fetchImpl(url, { method: "GET", headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    } catch (e) {
      const msg = (e as Error).message || String(e);
      console.warn(`[grk-mcp] upstream network error for ${path}: ${msg}`);
      return this.handleFailure<T>(
        { status: 503, code: "NETWORK_ERROR", message: `GenRank API 네트워크 오류: ${msg}`, retryAfter: null },
        prev,
        opts
      );
    }

    const seen = captureHeaders(res.headers);

    // ---- 304 Not Modified: refresh the cached entry (counts 0 quota) ----
    if (res.status === 304 && prev) {
      const entry: CachedResponse = {
        ...prev,
        fetchedAt: now,
        headers: mergeHeaders(prev.headers, seen),
      };
      this.store.setMemory(key, entry);
      void this.store.setPersistent(key, entry, PERSISTENT_TTL_SECONDS);
      return this.fromEntry<T>(entry, { revalidated: true, notes: ["ETag If-None-Match 304: 변경 없음, 캐시 본문 재사용"] });
    }

    if (res.status === 200) {
      const text = await res.text();
      const entry: CachedResponse = {
        key,
        body: text,
        etag: res.headers.get("etag"),
        fetchedAt: now,
        storedAt: now,
        headers: mergeHeaders(prev?.headers, seen),
      };
      this.store.setMemory(key, entry);
      void this.store.setPersistent(key, entry, PERSISTENT_TTL_SECONDS);
      const notes: string[] = [];
      if (seen.stale_at) notes.push(`X-GenRank-Stale: 이전 에디션 캐시 응답 (${seen.stale_at})`);
      return {
        data: JSON.parse(text) as T,
        cached: false,
        revalidated: false,
        fallback: false,
        stale: !!seen.stale_at,
        staleAt: seen.stale_at || null,
        simulated: false,
        requests: 1,
        headers: entry.headers,
        fetchedAt: now,
        notes,
      };
    }

    // ---- 429 / 503 / other errors ----
    const text = await res.text().catch(() => "");
    const ra = seen.retry_after ?? null;
    const info = parseErrorBody(text, res.status, ra);

    if (res.status === 429 || res.status === 503 || res.status >= 500) {
      return this.handleFailure<T>(info, prev, opts);
    }

    if (res.status === 401 || res.status === 403) {
      throw new GenRankApiError(
        res.status,
        info.code,
        `GenRank API가 요청을 거부했습니다(HTTP ${res.status}). 사용 중인 API 키가 유효한지 확인해 주세요.`,
        info.retryAfter
      );
    }

    throw new GenRankApiError(res.status, info.code, info.message, info.retryAfter);
  }

  private handleFailure<T>(
    info: FailureInfo,
    prev: CachedResponse | null,
    opts: { fallback?: () => T | null | undefined; fallbackNote?: string }
  ): ApiResult<T> {
    const raText = info.retryAfter ? ` Retry-After ${info.retryAfter}초.` : "";
    // 1) expired cache entry -> stale cache
    if (prev) {
      return this.fromEntry<T>(prev, {
        stale: true,
        notes: [`업스트림 오류(HTTP ${info.status} ${info.code}).${raText} 직전 캐시 본문을 대체 응답으로 표시합니다.`],
      });
    }
    // 2) pre-verified snapshot
    const fb = opts.fallback ? opts.fallback() : null;
    if (fb) {
      return this.fromFallback<T>(fb, {
        simulated: false,
        stale: true,
        staleAt: null,
        note: `업스트림 오류(HTTP ${info.status} ${info.code}).${raText} ${opts.fallbackNote || "검증 스냅샷(2026-12-22)으로 응답했습니다."}`,
      });
    }
    throw new GenRankApiError(info.status, info.code, info.message, info.retryAfter);
  }
}

export function quotaFromHeaders(h: UpstreamHeaders): {
  limit_minute?: number;
  remaining_minute?: number;
  limit_day?: number;
  remaining_day?: number;
  limit_month?: number;
  remaining_month?: number;
} | undefined {
  const q: Record<string, number> = {};
  if (h.rate_limit_limit !== undefined) q.limit_minute = h.rate_limit_limit;
  if (h.rate_limit_remaining !== undefined) q.remaining_minute = h.rate_limit_remaining;
  if (h.quota_limit !== undefined) q.limit_day = h.quota_limit;
  if (h.quota_remaining !== undefined) q.remaining_day = h.quota_remaining;
  if (h.quota_month_limit !== undefined) q.limit_month = h.quota_month_limit;
  if (h.quota_month_remaining !== undefined) q.remaining_month = h.quota_month_remaining;
  return Object.keys(q).length ? q : undefined;
}
