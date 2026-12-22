#!/usr/bin/env python3
"""Local Worker check (run against `wrangler dev` at BASE, default http://127.0.0.1:8788).
Exercises SSR/SEO/API/MCP/404/sim=error and scans every response for the secret value."""
import json, os, re, sys, time, urllib.request, urllib.parse, urllib.error

BASE = os.environ.get("LOCAL_BASE", "http://127.0.0.1:8788").rstrip("/")
SECRET = os.environ.get("GENRANK_API_KEY", "")
responses_text = []


def req(method, path, body=None, headers=None, timeout=60):
    h = {"User-Agent": "grk-local-check"}
    if headers:
        h.update(headers)
    data = None
    if body is not None:
        if isinstance(body, (dict, list)):
            data = json.dumps(body).encode()
            h.setdefault("Content-Type", "application/json")
        else:
            data = body.encode() if isinstance(body, str) else body
    r = urllib.request.Request(BASE + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            raw = resp.read()
            return resp.status, raw.decode("utf-8", "replace"), {k.lower(): v for k, v in resp.headers.items()}
    except urllib.error.HTTPError as e:
        raw = e.read()
        return e.code, raw.decode("utf-8", "replace"), {k.lower(): v for k, v in e.headers.items()}


results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), str(detail)[:300]))
    print(("PASS " if ok else "FAIL ") + name + ((" — " + str(detail)[:220]) if detail else ""), flush=True)


def keep(txt):
    responses_text.append(txt)


def main():
    # ---- SSR / SEO ----
    st, html, hdr = req("GET", "/")
    keep(html)
    check("GET / 200 html", st == 200 and len(html) > 20000, f"{len(html)} chars, {hdr.get('content-type')}")
    check("title", "<title>" in html and "grk-mcp" in html and "젠랭크 에이전트 허브" in html)
    check("meta description", re.search(r'<meta name="description" content="[^"]{60,}"', html) is not None)
    check("canonical", '<link rel="canonical" href="https://grk-mcp.helpaboutflux.workers.dev/">' in html)
    check("og:title/description/image", all(x in html for x in ['property="og:title"', 'property="og:description"', 'property="og:image" content="https://grk-mcp.helpaboutflux.workers.dev/og/home.png"']))
    check("JSON-LD SoftwareApplication", '"@type":"SoftwareApplication"' in html and '"@type":"FAQPage"' in html)
    check("attribution in SSR", html.count("출처: GenRank.com") >= 5 and "AI 추천 순위는 품질·판매 순위가 아닌 주요 AI(웹 검색 활성화)의 추천 합의 결과입니다." in html)
    check("all 6 tool names in SSR body", all(n in html for n in ["get_category_rankings", "compare_brand_consensus", "get_brand_history_trends", "get_citation_evidence", "explore_comention_graph", "compare_regions"]))
    check("verified endpoint table in SSR", "GET /categories/{key}/matrix" in html and "GET /entities/{id}/overview" in html and "200 OK" in html)
    check("FAQ items in SSR", html.count('<details class="faq-item">') >= 6)
    check("SSR initial result panel", 'id="result-live"' in html and "농심 신라면" in html and "에디션 2026-12-20" in html)
    check("SSR snippets tabs", all(x in html for x in ["data-snippet-tab=\"remote\"", "data-snippet-tab=\"claude\"", "data-snippet-tab=\"cursor\"", "data-snippet-tab=\"gemini\"", "YOUR_GENRANK_API_KEY"]))
    check("no broken npx -y grk-mcp snippet", '"args": ["-y", "grk-mcp"]' not in html and "npx -y grk-mcp" not in html)
    check("disclaimer visible", 'class="disclaimer-bar"' in html)
    check("SSR has no inline secret", (not SECRET) or (SECRET not in html))

    # static assets
    for p, ctype in [("/robots.txt", "text/plain"), ("/sitemap.xml", "xml"), ("/og/home.png", "image/png"), ("/styles.css", "text/css"), ("/app.js", "javascript"), ("/favicon.svg", "svg"), ("/vendor/fonts/PretendardVariable.woff2", "font")]:
        st, txt, h = req("GET", p)
        if p.endswith(".png") or p.endswith(".woff2"):
            ok = st == 200 and len(txt) > 500
        else:
            keep(txt)
            ok = st == 200 and ctype in h.get("content-type", "")
        check(f"GET {p}", ok, f"{st} {h.get('content-type')} {len(txt)} chars")

    st, txt, _ = req("GET", "/robots.txt")
    check("robots has sitemap", "Sitemap: https://grk-mcp.helpaboutflux.workers.dev/sitemap.xml" in txt)
    st, txt, _ = req("GET", "/sitemap.xml")
    check("sitemap has tool anchors", txt.count("<url>") >= 7 and "#tool-compare_regions" in txt)

    # 404
    st, txt, _ = req("GET", "/no-such-page-xyz")
    keep(txt)
    check("unknown route 404 html", st == 404 and "404" in txt and "찾을 수 없는" in txt)
    st, txt, _ = req("GET", "/api/tool/no_such_tool")
    check("unknown tool 404 JSON", st == 404 and json.loads(txt).get("error", {}).get("code") == "UNKNOWN_TOOL")

    # ---- APIs ----
    st, txt, _ = req("GET", "/api/tools")
    keep(txt)
    j = json.loads(txt)
    check("/api/tools", st == 200 and j.get("count") == 6 and len(j.get("tools", [])) == 6 and len(j.get("presets", [])) == 8)

    presets = j.get("presets", [])
    for p in presets:
        args = p["args"]
        qs = urllib.parse.urlencode(args)
        st, txt, _ = req("GET", f"/api/tool/{p['tool']}?{qs}")
        keep(txt)
        d = json.loads(txt)
        m = d.get("meta", {})
        ok = st == 200 and d.get("ok") is True and m.get("source") == "출처: GenRank.com" and "disclaimer" in m and d.get("summary", "").find("출처: GenRank.com") >= 0 and "structured" in d and "meta" in d.get("structured", {})
        check(f"/api/tool preset {p['id']}", ok, f"{d.get('timing_ms')}ms cached={m.get('cached')} fallback={m.get('fallback')} stale={m.get('stale')} edition={m.get('edition')} quota_day={m.get('quota', {}).get('remaining_day')}")

    # sim=error on all presets (snapshot fallback)
    for p in presets:
        qs = urllib.parse.urlencode(p["args"])
        st, txt, _ = req("GET", f"/api/tool/{p['tool']}?{qs}&sim=error")
        keep(txt)
        d = json.loads(txt)
        m = d.get("meta", {})
        ok = st == 200 and d.get("ok") is True and m.get("fallback") is True and m.get("simulated") is True and m.get("cached") is True
        check(f"/api/tool sim=error preset {p['id']}", ok, f"fallback={m.get('fallback')} simulated={m.get('simulated')} notes={len(m.get('notes', []))}")

    # invalid input -> 400
    st, txt, _ = req("GET", "/api/tool/compare_brand_consensus")
    d = json.loads(txt)
    check("invalid input -> 400 INVALID_INPUT", st == 400 and d.get("ok") is False and d.get("error", {}).get("code") == "INVALID_INPUT" and d["meta"]["source"] == "출처: GenRank.com", d.get("error", {}).get("message"))

    # q search path
    st, txt, _ = req("GET", "/api/tool/get_category_rankings?q=" + urllib.parse.quote("커피") + "&language=ko&limit=3")
    keep(txt)
    d = json.loads(txt)
    check("q search '커피' picks products-food-coffee", st == 200 and d["structured"]["category"]["key"] == "products-food-coffee", d["structured"].get("mode"))

    # browse path
    st, txt, _ = req("GET", "/api/tool/get_category_rankings?language=ko")
    d = json.loads(txt)
    check("category list browse", st == 200 and d["structured"]["mode"] == "category_list" and len(d["structured"]["categories"]) > 5)

    # ---- MCP over HTTP ----
    init = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "local-check", "version": "1"}}}
    st, txt, h = req("POST", "/mcp", init, {"Accept": "application/json, text/event-stream"})
    keep(txt)
    j = json.loads(txt)
    check("POST /mcp initialize", st == 200 and j.get("result", {}).get("protocolVersion") == "2025-06-18" and h.get("mcp-session-id") and j["result"]["serverInfo"]["name"] == "grk-mcp", f"session={bool(h.get('mcp-session-id'))} cap={list(j.get('result', {}).get('capabilities', {}).keys())}")
    session_id = h.get("mcp-session-id", "")
    st, txt, _ = req("POST", "/mcp", {"jsonrpc": "2.0", "method": "notifications/initialized"}, {"Mcp-Session-Id": session_id})
    check("POST /mcp notifications/initialized -> 202", st == 202 and txt == "", f"{st}")
    st, txt, _ = req("POST", "/mcp", {"jsonrpc": "2.0", "id": 2, "method": "ping"}, {"Mcp-Session-Id": session_id})
    check("POST /mcp ping", st == 200 and json.loads(txt).get("result") == {})
    st, txt, _ = req("POST", "/mcp", {"jsonrpc": "2.0", "id": 3, "method": "tools/list"}, {"Mcp-Session-Id": session_id})
    keep(txt)
    tl = json.loads(txt)["result"]["tools"]
    check("POST /mcp tools/list (6 tools)", st == 200 and len(tl) == 6 and all("inputSchema" in t for t in tl))

    for p in presets:
        body = {"jsonrpc": "2.0", "id": 10, "method": "tools/call", "params": {"name": p["tool"], "arguments": p["args"]}}
        t0 = time.time()
        st, txt, h = req("POST", "/mcp", body, {"Mcp-Session-Id": session_id})
        keep(txt)
        j = json.loads(txt)
        r = j.get("result", {})
        sc = r.get("structuredContent", {})
        m = sc.get("meta", {})
        ok = st == 200 and r.get("isError") is False and len(r.get("content", [])) == 2 and "출처: GenRank.com" in r["content"][0].get("text", "") and sc.get("meta", {}).get("source") == "출처: GenRank.com" and "x-grk-cached" in h
        check(f"POST /mcp tools/call {p['tool']} ({p['id']})", ok, f"{int((time.time()-t0)*1000)}ms cached={h.get('x-grk-cached')} fallback={h.get('x-grk-fallback')} quota={h.get('x-genrank-quota-remaining')}")

    # MCP unknown tool -> -32602
    st, txt, _ = req("POST", "/mcp", {"jsonrpc": "2.0", "id": 11, "method": "tools/call", "params": {"name": "nope", "arguments": {}}})
    check("POST /mcp unknown tool -> -32602", json.loads(txt).get("error", {}).get("code") == -32602)
    # MCP invalid auth format -> 401
    st, txt, _ = req("POST", "/mcp", init, {"Authorization": "Basic abc"})
    check("POST /mcp bad Authorization -> 401", st == 401 and "Bearer" in txt)
    # MCP GET info
    st, txt, _ = req("GET", "/mcp", headers={"Accept": "application/json"})
    keep(txt)
    j = json.loads(txt)
    check("GET /mcp info (json)", st == 200 and j.get("name") == "grk-mcp" and len(j.get("tools", [])) == 6 and j.get("endpoint", "").endswith("/mcp"))
    # MCP GET with text/event-stream only -> 405
    st, txt, h = req("GET", "/mcp", headers={"Accept": "text/event-stream"})
    check("GET /mcp SSE accept -> 405 with Allow", st == 405 and "POST" in h.get("allow", ""))
    # CORS preflight
    st, txt, h = req("OPTIONS", "/mcp", headers={"Origin": "https://example.com", "Access-Control-Request-Method": "POST"})
    check("OPTIONS /mcp CORS", st == 204 and h.get("access-control-allow-origin") == "*" and "Mcp-Session-Id" in h.get("access-control-allow-headers", ""))
    # batch
    st, txt, _ = req("POST", "/mcp", [{"jsonrpc": "2.0", "id": 21, "method": "ping"}, {"jsonrpc": "2.0", "id": 22, "method": "tools/list"}])
    j = json.loads(txt)
    check("POST /mcp batch", isinstance(j, list) and len(j) == 2)
    # DELETE session
    st, txt, _ = req("DELETE", "/mcp", headers={"Mcp-Session-Id": session_id})
    check("DELETE /mcp", st == 200)

    # ---- secret leak scan over every recorded response ----
    if SECRET:
        joined = "\n".join(responses_text)
        check("SECRET leak scan (all responses)", SECRET not in joined, f"scanned {len(joined)} chars across {len(responses_text)} responses")
        check("no Bearer token in responses", ("Bearer " + SECRET) not in joined)
    else:
        check("SECRET leak scan skipped (no GENRANK_API_KEY in env)", True)

    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} passed")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
