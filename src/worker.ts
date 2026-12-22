// Cloudflare Worker entrypoint for grk-mcp.
// Routes: SSR home (/), /mcp (Streamable HTTP MCP), /api/health, /api/tools, /api/tool/{name},
//         /robots.txt, /sitemap.xml, 404. Static assets (styles.css, app.js, og/home.png, fonts) come from ./public.

import { GenRankClient } from "./core/client";
import { WorkerCache } from "./core/cache";
import {
  DISCLAIMER,
  GITHUB_URL,
  MCP_ENDPOINT,
  SERVER_NAME,
  SERVER_TITLE,
  SITE_BASE,
  SOURCE,
  VERSION,
} from "./core/constants";
import { PRESETS, TOOLS, executeTool, getTool, toolCatalog } from "./core/tools";
import { SNAPSHOT_BUILT_AT } from "./core/fallback";
import { MCP_SERVER_CARD, handleRpcPayload } from "./mcp";
import { esc, renderHome, renderNotFound } from "./render";

export interface Env {
  GENRANK_API_KEY?: string;
  SITE_BASE?: string;
  ASSETS?: Fetcher;
}

let STORE: WorkerCache | null = null;
function store(): WorkerCache {
  if (!STORE) STORE = new WorkerCache();
  return STORE;
}

const CORS_OPEN = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept",
  "Access-Control-Max-Age": "86400",
};

const MCP_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept, Mcp-Session-Id, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, X-Grk-Cached, X-Grk-Fallback, X-Grk-Stale, X-GenRank-Quota-Remaining, X-GenRank-RateLimit-Remaining",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

// ---- very light per-isolate soft rate limit (protects the shared server key) ----
const RL_WINDOW_MS = 60_000;
const RL_MAX = 45;
const rlBuckets = new Map<string, { count: number; resetAt: number }>();
function softLimit(ip: string): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  const b = rlBuckets.get(ip);
  if (!b || b.resetAt <= now) {
    rlBuckets.set(ip, { count: 1, resetAt: now + RL_WINDOW_MS });
    if (rlBuckets.size > 5000) rlBuckets.clear();
    return { ok: true, retryAfter: 0 };
  }
  b.count += 1;
  if (b.count > RL_MAX) return { ok: false, retryAfter: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
  return { ok: true, retryAfter: 0 };
}

function clientFor(env: Env, opts: { simError?: boolean; apiKey?: string | null } = {}): GenRankClient {
  return new GenRankClient({
    apiKey: opts.apiKey !== undefined ? opts.apiKey : env.GENRANK_API_KEY || null,
    store: store(),
    simError: !!opts.simError,
  });
}

function renderRobots(): string {
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /mcp",
    "",
    `Sitemap: ${SITE_BASE}/sitemap.xml`,
    "",
  ].join("\n");
}

function renderSitemap(): string {
  const urls: { loc: string; pr?: string }[] = [{ loc: "/", pr: "1.0" }, ...TOOLS.map((t) => ({ loc: `/#tool-${t.name}`, pr: "0.8" }))];
  const body = urls.map((u) => `  <url><loc>${SITE_BASE}${esc(u.loc)}</loc><changefreq>weekly</changefreq><priority>${u.pr || "0.7"}</priority></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

// ---------- /api/tool/{name} ----------

async function handleToolApi(request: Request, env: Env, url: URL, name: string): Promise<Response> {
  const def = getTool(name);
  if (!def) {
    return json({ ok: false, error: { code: "UNKNOWN_TOOL", message: `알 수 없는 툴입니다: ${name}. 사용 가능한 툴: ${TOOLS.map((t) => t.name).join(", ")}` } }, 404, CORS_OPEN);
  }
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const limited = softLimit(ip);
  if (!limited.ok) {
    return json(
      {
        ok: false,
        tool: name,
        error: { code: "RATE_LIMITED", message: `요청이 잠시 몰렸습니다. ${limited.retryAfter}초 후 다시 시도해 주세요.` },
        meta: { source: SOURCE, disclaimer: DISCLAIMER, cached: false, source_url: "https://www.genrank.com/ko-kr", retrieved_at: new Date().toISOString() },
      },
      429,
      { ...CORS_OPEN, "Retry-After": String(limited.retryAfter) }
    );
  }

  let rawArgs: Record<string, unknown> = {};
  let sim = url.searchParams.get("sim") === "error";
  if (request.method === "POST") {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ ok: false, error: { code: "INVALID_JSON", message: "요청 본문이 올바른 JSON이 아닙니다." } }, 400, CORS_OPEN);
    }
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    rawArgs = (b.args && typeof b.args === "object" ? (b.args as Record<string, unknown>) : b) || {};
    if (rawArgs.sim === "error" || b.sim === "error") sim = true;
    delete rawArgs.sim;
  } else {
    for (const [k, v] of url.searchParams) {
      if (k === "sim") continue;
      if (rawArgs[k] === undefined) rawArgs[k] = v;
      else if (Array.isArray(rawArgs[k])) (rawArgs[k] as string[]).push(v);
      else rawArgs[k] = [rawArgs[k] as string, v];
    }
  }

  const client = clientFor(env, { simError: sim });
  const exec = await executeTool(name, rawArgs, { client, source: "api" });
  const status = exec.ok ? 200 : exec.error?.code === "INVALID_INPUT" ? 400 : exec.error?.code === "UNKNOWN_TOOL" ? 404 : 502;
  return json(
    {
      ok: exec.ok,
      tool: exec.tool,
      args: exec.args,
      summary: exec.summary,
      structured: exec.structured,
      meta: exec.meta,
      timing_ms: exec.timing_ms,
      error: exec.error ?? null,
      sim,
    },
    status,
    CORS_OPEN
  );
}

// ---------- /mcp Streamable HTTP ----------

async function handleMcpHttp(request: Request, env: Env): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: MCP_CORS });
  }
  if (method === "GET") {
    const accept = (request.headers.get("accept") || "").toLowerCase();
    if (accept.includes("text/event-stream") && !accept.includes("application/json")) {
      // We do not offer a server-initiated SSE stream (spec: 405 Method Not Allowed).
      return new Response(JSON.stringify({ error: "이 서버는 GET SSE 스트림을 제공하지 않습니다. POST /mcp 로 JSON-RPC 요청을 보내세요.", code: "METHOD_NOT_ALLOWED" }), {
        status: 405,
        headers: { "Content-Type": "application/json; charset=utf-8", Allow: "POST, GET, DELETE, OPTIONS", ...MCP_CORS },
      });
    }
    return json(
      {
        ...MCP_SERVER_CARD,
        usage: {
          initialize: "POST /mcp { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name, version } } }",
          toolsList: "POST /mcp { jsonrpc: '2.0', id: 2, method: 'tools/list' }",
          toolsCall: "POST /mcp { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_category_rankings', arguments: { key: 'products-food-instant', language: 'ko', limit: 5 } } }",
          auth: "선택: Authorization: Bearer grk_... 헤더를 주면 서버 키 대신 그 키로 업스트림을 호출합니다.",
          contentType: "POST 본문은 Content-Type: application/json 이어야 합니다. 응답은 application/json(JSON-RPC)입니다.",
        },
        attribution: { source: SOURCE, disclaimer: DISCLAIMER, site: "https://www.genrank.com" },
      },
      200,
      MCP_CORS
    );
  }
  if (method === "DELETE") {
    return json({ ok: true, message: "grk-mcp는 무상태(stateless) 서버라 세션을 따로 보관하지 않습니다. 세션이 종료된 것으로 처리합니다." }, 200, MCP_CORS);
  }
  if (method !== "POST") {
    return new Response(JSON.stringify({ error: "Method Not Allowed", code: "METHOD_NOT_ALLOWED" }), {
      status: 405,
      headers: { "Content-Type": "application/json; charset=utf-8", Allow: "POST, GET, DELETE, OPTIONS", ...MCP_CORS },
    });
  }

  // Optional user-supplied GenRank key (passthrough)
  let userKey: string | null = null;
  const auth = request.headers.get("authorization");
  if (auth) {
    const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (!m || !m[1].trim().startsWith("grk_")) {
      return json(
        { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Authorization 헤더는 'Bearer grk_...' 형식의 GenRank API 키여야 합니다." } },
        401,
        { ...MCP_CORS, "WWW-Authenticate": 'Bearer realm="grk-mcp"' }
      );
    }
    userKey = m[1].trim();
  }

  const ct = (request.headers.get("content-type") || "").toLowerCase();
  if (!ct.includes("application/json")) {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Content-Type: application/json 이 필요합니다." } }, 415, MCP_CORS);
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error: 요청 본문이 올바른 JSON이 아닙니다." } }, 400, MCP_CORS);
  }

  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const limited = softLimit(ip);
  if (!limited.ok) {
    return json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: `요청이 잠시 몰렸습니다. ${limited.retryAfter}초 후 다시 시도해 주세요.` } },
      429,
      { ...MCP_CORS, "Retry-After": String(limited.retryAfter) }
    );
  }

  const isInit = Array.isArray(body)
    ? body.some((m) => m && typeof m === "object" && (m as { method?: string }).method === "initialize")
    : !!(body && typeof body === "object" && (body as { method?: string }).method === "initialize");

  const client = clientFor(env, { apiKey: userKey || env.GENRANK_API_KEY || null });
  const out = await handleRpcPayload(body, { client, userKey: !!userKey, source: "mcp-http" });

  const headers: Record<string, string> = { ...MCP_CORS, "Cache-Control": "no-store" };
  if (isInit) headers["Mcp-Session-Id"] = crypto.randomUUID();
  const lastMeta = out.metas.length ? out.metas[out.metas.length - 1] : null;
  if (lastMeta) {
    headers["X-Grk-Cached"] = String(lastMeta.cached);
    headers["X-Grk-Fallback"] = String(!!lastMeta.fallback);
    headers["X-Grk-Stale"] = String(!!lastMeta.stale);
    if (lastMeta.quota?.remaining_day !== undefined) headers["X-GenRank-Quota-Remaining"] = String(lastMeta.quota.remaining_day);
    if (lastMeta.quota?.remaining_minute !== undefined) headers["X-GenRank-RateLimit-Remaining"] = String(lastMeta.quota.remaining_minute);
  }

  if (out.responses.length === 0) {
    // notifications only (e.g. notifications/initialized)
    return new Response(null, { status: 202, headers });
  }
  const payload = Array.isArray(body) ? out.responses : out.responses[0];
  return new Response(JSON.stringify(payload), { status: 200, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
}

// ---------- Worker fetch ----------

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    let path = url.pathname.replace(/\/+$/, "") || "/";

    if (method === "OPTIONS") {
      const cors = path === "/mcp" ? MCP_CORS : CORS_OPEN;
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      if (path === "/robots.txt") {
        return new Response(renderRobots(), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
      }
      if (path === "/sitemap.xml") {
        return new Response(renderSitemap(), { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
      }
      if (path === "/favicon.ico") {
        return Response.redirect(`${url.origin}/favicon.svg`, 302);
      }
      if (path === "/api/health") {
        return json(
          {
            ok: true,
            service: SERVER_NAME,
            title: SERVER_TITLE,
            version: VERSION,
            time: new Date().toISOString(),
            tools: TOOLS.length,
            presets: PRESETS.length,
            endpoint: MCP_ENDPOINT,
            github: GITHUB_URL,
            upstream_configured: !!env.GENRANK_API_KEY,
            snapshot_built_at: SNAPSHOT_BUILT_AT,
            attribution: { source: SOURCE, disclaimer: DISCLAIMER },
          },
          200,
          CORS_OPEN
        );
      }
      if (path === "/api/tools") {
        return json(
          {
            ok: true,
            count: TOOLS.length,
            tools: toolCatalog(),
            presets: PRESETS,
            endpoint: MCP_ENDPOINT,
            stdio: "npx github:helpaboutflux-cpu/grk-mcp",
            attribution: { source: SOURCE, disclaimer: DISCLAIMER },
          },
          200,
          CORS_OPEN
        );
      }
      const toolMatch = path.match(/^\/api\/tool\/([a-z_]+)$/);
      if (toolMatch) {
        if (method !== "GET" && method !== "POST") return json({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "GET 또는 POST만 지원합니다." } }, 405, { ...CORS_OPEN, Allow: "GET, POST, OPTIONS" });
        return await handleToolApi(request, env, url, toolMatch[1]);
      }
      if (path === "/mcp") {
        return await handleMcpHttp(request, env);
      }
      if (path === "/" && (method === "GET" || method === "HEAD")) {
        const sim = url.searchParams.get("sim") === "error";
        const client = clientFor(env, { simError: sim });
        const initial = await executeTool(PRESETS[0].tool, PRESETS[0].args, { client, source: "ssr" });
        const html = renderHome({ initial, sim });
        return new Response(html, {
          status: 200,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "strict-origin-when-cross-origin",
          },
        });
      }
      // Fallback: let static assets binding try first (when not served automatically)
      if (env.ASSETS && (method === "GET" || method === "HEAD")) {
        const asset = await env.ASSETS.fetch(request);
        if (asset.status !== 404) return asset;
      }
      if (method !== "GET" && method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      return new Response(renderNotFound(url.pathname), {
        status: 404,
        headers: { "Content-Type": "text/html; charset=utf-8", "X-Content-Type-Options": "nosniff" },
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error("grk-mcp worker error:", message);
      if (path.startsWith("/api/") || path === "/mcp") {
        return json({ ok: false, error: { code: "INTERNAL_ERROR", message: "서버 내부 오류가 발생했습니다." } }, 500, CORS_OPEN);
      }
      return new Response(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>500 · grk-mcp</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"></head><body><main class="wrap notfound"><p class="eyebrow">500 · INTERNAL ERROR</p><h1>일시적인 오류가 발생했습니다</h1><p class="lede">잠시 후 다시 시도해 주세요. ${esc(SOURCE)} · ${esc(DISCLAIMER)}</p><div class="hero-actions"><a class="btn btn-primary" href="/">홈으로</a></div></main></body></html>`, {
        status: 500,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
  },
};
