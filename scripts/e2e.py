#!/usr/bin/env python3
"""Playwright E2E for grk-mcp live playground.
Env: E2E_BASE (default https://grk-mcp.helpaboutflux.workers.dev)
     E2E_OUT  (default /workspace/downloads/grk-mcp-preview)
     E2E_SHOTS=1 to capture the 6 preview screenshots (default on)
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

BASE = os.environ.get("E2E_BASE", "https://grk-mcp.helpaboutflux.workers.dev").rstrip("/")
OUT = os.environ.get("E2E_OUT", "/workspace/downloads/grk-mcp-preview")
SHOTS = os.environ.get("E2E_SHOTS", "1") == "1"
os.makedirs(OUT, exist_ok=True)

results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), str(detail)[:300]))
    print(("PASS " if ok else "FAIL ") + name + ((" — " + str(detail)[:200]) if detail else ""), flush=True)


def overflow(page):
    return page.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0) - window.innerWidth")


def attach_error_collectors(page, cons, failed):
    page.on("console", lambda m: cons.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: cons.append("pageerror: " + str(e)))
    page.on("requestfailed", lambda r: failed.append("requestfailed: " + r.url + " " + str(r.failure)))
    page.on("response", lambda r: failed.append(f"HTTP {r.status}: {r.url}") if r.status >= 400 else None)


def run_desktop(browser):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="ko-KR")
    ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE)
    ctx.add_init_script("try{localStorage.setItem('grk-theme','light')}catch(e){}")
    page = ctx.new_page()
    cons, failed = [], []
    attach_error_collectors(page, cons, failed)
    page.goto(BASE + "/", wait_until="networkidle")
    page.evaluate("() => document.fonts.ready")
    check("desktop title", "grk-mcp" in page.title() and "젠랭크 에이전트 허브" in page.title(), page.title())
    check("desktop h1", page.locator("h1").first.inner_text().find("GenRank 데이터 플러그인") >= 0)
    check("desktop theme light", page.evaluate("document.documentElement.getAttribute('data-theme')") == "light")
    check("desktop disclaimer visible", page.locator(".disclaimer-bar").is_visible() and "AI 추천 순위는 품질·판매 순위가 아닌" in page.locator(".disclaimer-bar").inner_text())
    check("desktop header source badge", page.locator(".source-badge").is_visible() and "출처: GenRank.com" in page.locator(".source-badge").inner_text())
    check("desktop no horizontal overflow", overflow(page) <= 1, f"overflow={overflow(page)}px")
    check("desktop 6 tool cards", page.locator(".tool-card").count() == 6)
    check("desktop 8 presets", page.locator(".preset").count() == 8)
    # initial result (SSR + hydrated)
    page.wait_for_timeout(300)
    check("initial result label", page.locator("#result-tool-label").inner_text().strip() == "get_category_rankings")
    check("initial result cards rendered", "농심 신라면" in page.locator("#result-live").inner_text() and page.locator("#result-live .rank-row").count() >= 3)
    check("status badges present", page.locator("#result-status .badge").count() >= 2, page.locator("#result-status").inner_text().replace("\n", " ")[:120])
    check("result footer source", "출처: GenRank.com" in page.locator("#result-live .result-footer").inner_text())

    if SHOTS:
        page.screenshot(path=os.path.join(OUT, "01-home-desktop-light.png"))

    # JSON view tab
    page.click("#tab-json")
    check("json tab visible", page.locator("#result-json").is_visible() and not page.locator("#result-live").is_visible())
    jtxt = page.locator("#result-json-code").inner_text()
    check("json contains meta.source", '"source": "출처: GenRank.com"' in jtxt and '"disclaimer"' in jtxt and '"week_start": "2026-12-20"' in jtxt, f"{len(jtxt)} chars")
    check("json highlighted", page.locator("#result-json-code .j-key").count() > 5)
    page.click("#tab-cards")
    check("cards tab back", page.locator("#result-live").is_visible() and not page.locator("#result-json").is_visible())

    # ---- presets ----
    def run_preset(pid, expect_text, wait_tool=None):
        with page.expect_response(lambda r: "/api/tool/" in r.url and r.status < 400, timeout=30000) as ri:
            page.click(f'[data-preset="{pid}"]')
        d = ri.value.json()
        page.wait_for_timeout(150)
        body = page.locator("#result-live").inner_text()
        ok = d.get("ok") is True and d["meta"]["source"] == "출처: GenRank.com" and expect_text in body
        check(f"preset {pid} runs + renders", ok, f"{d.get('tool')} {d.get('timing_ms')}ms fallback={d['meta'].get('fallback')} cached={d['meta'].get('cached')}")
        return d

    d = run_preset("compose", "컴포즈커피")
    check("compose consensus matrix 6 AI rows", page.locator("#result-live .data-table tbody tr").count() >= 5 and "6개 AI 중 언급" in page.locator("#result-live").inner_text())
    check("compose active preset style", "is-active" in (page.locator('[data-preset="compose"]').get_attribute("class") or ""))
    check("form reflects preset args", page.locator("#f-query").input_value() == "컴포즈커피" and page.locator("#f-category_key").input_value() == "products-food-coffee")
    check("no overflow after compose", overflow(page) <= 1, f"overflow={overflow(page)}px")

    # screenshot 04: card view section after compose
    if SHOTS:
        page.locator("#sandbox").scroll_into_view_if_needed()
        page.wait_for_timeout(200)
        page.locator("#sandbox").screenshot(path=os.path.join(OUT, "04-tool-card-view.png"))

    # json view screenshot 05
    page.click("#tab-json")
    check("compose json view structuredContent", '"consensus"' in page.locator("#result-json-code").inner_text() and '"surfaces_mentioning"' in page.locator("#result-json-code").inner_text())
    if SHOTS:
        page.locator("#result-panel").screenshot(path=os.path.join(OUT, "05-tool-json-view.png"))
    page.click("#tab-cards")

    d = run_preset("zero", "제로 음료")
    check("zero citations: 6 model answers", page.locator("#result-live .answer-card").count() == 6)
    check("zero citations: domains listed", page.locator("#result-live .domain-list .domain-row").count() >= 5)

    d = run_preset("ott-region", "한국 vs 북미")
    check("regions: two region columns", page.locator("#result-live .region-col").count() == 2 and "북미" in page.locator("#result-live").inner_text())
    check("regions: coverage rendered", page.locator("#result-live .cov-row").count() >= 1)

    d = run_preset("tving-trend", "TVING")
    check("trends: sparkline svg rendered", page.locator("#result-live svg.spark").count() >= 1 and page.locator("#result-live .trend-card").count() >= 1)

    d = run_preset("compose-graph", "컴포즈커피")
    check("graph: competitor rows", page.locator("#result-live .comp-row").count() >= 5)

    d = run_preset("coffee-cat", "커피")
    d = run_preset("ott-trend-cat", "OTT" if False else "영상 스트리밍 앱")
    check("category trend table rows", page.locator("#result-live .data-table tbody tr").count() >= 3)

    # ---- tool card selection + form + validation error ----
    page.click('[data-tool="compare_regions"]')
    check("tool card select updates form", page.locator("#form-tool-title").inner_text().strip() == "compare_regions" and page.locator("#f-category_key").count() == 1)
    check("tool card active state", "is-active" in (page.locator('[data-tool="compare_regions"]').get_attribute("class") or ""))
    failed.clear()
    with page.expect_response(lambda r: "/api/tool/compare_regions" in r.url, timeout=20000) as ri:
        page.click("#run-btn")
    page.wait_for_timeout(200)
    check("empty form -> 400 INVALID_INPUT notice", ri.value.status == 400 and page.locator("#result-meta-row .notice-error").count() == 1 and "INVALID_INPUT" in page.locator("#result-meta-row").inner_text())
    failed.clear()  # expected 400 from validation test
    cons.clear()  # expected browser console line for the intentional 400 response

    # fill form manually (query search path) -> runs
    page.fill("#f-query", "스트리밍")
    with page.expect_response(lambda r: "/api/tool/compare_regions" in r.url and r.status == 200, timeout=30000) as ri:
        page.click("#run-btn")
    page.wait_for_timeout(200)
    check("manual form submit (query=스트리밍)", "영상 스트리밍 앱" in page.locator("#result-live").inner_text())

    # ---- sim=error fallback ----
    page.click('[data-preset="ramen"]') if False else None
    page.check("#sim-error")
    with page.expect_response(lambda r: "/api/tool/" in r.url and "sim=error" in r.url, timeout=30000) as ri:
        page.click('[data-preset="ramen"]')
    page.wait_for_timeout(200)
    status_txt = page.locator("#result-status").inner_text()
    meta_txt = page.locator("#result-meta-row").inner_text()
    check("sim=error -> fallback badge + notice", "폴백 스냅샷" in status_txt and "시뮬레이션" in status_txt and "폴백 응답" in meta_txt, status_txt.replace("\n", " ")[:120])
    check("sim=error still renders cards", "농심 신라면" in page.locator("#result-live").inner_text())
    page.uncheck("#sim-error")

    # ---- copy summary -> clipboard includes source ----
    page.click("#copy-summary")
    page.wait_for_timeout(250)
    clip = page.evaluate("() => navigator.clipboard.readText()")
    check("copy summary -> clipboard has 출처: GenRank.com", "출처: GenRank.com" in clip and "AI 추천 순위는 품질·판매 순위가 아닌" in clip and "농심 신라면" in clip, f"{len(clip)} chars")
    check("copy summary button feedback", "복사됨" in page.locator("#copy-summary").inner_text())

    # ---- snippets ----
    page.locator("#connect").scroll_into_view_if_needed()
    tabs = ["remote", "claude", "cursor", "gemini"]
    ok_tabs = True
    for t in tabs:
        page.click(f'[data-snippet-tab="{t}"]')
        vis = page.locator(f'[data-snippet-panel="{t}"]').is_visible()
        others_hidden = all(not page.locator(f'[data-snippet-panel="{o}"]').is_visible() for o in tabs if o != t)
        ok_tabs = ok_tabs and vis and others_hidden
    check("snippet tabs switch panels", ok_tabs)
    txt_remote = page.locator('[data-snippet-panel="remote"]').inner_text()
    check("remote snippet has /mcp url", "https://grk-mcp.helpaboutflux.workers.dev/mcp" in txt_remote and '"type": "http"' in txt_remote)
    page.click('[data-snippet-tab="claude"]')
    txt_claude = page.locator('[data-snippet-panel="claude"]').inner_text()
    check("claude snippet has npx github + placeholder", "github:helpaboutflux-cpu/grk-mcp" in txt_claude and "YOUR_GENRANK_API_KEY" in txt_claude and "npx -y grk-mcp" not in txt_claude)
    page.click('[data-snippet-tab="cursor"]')
    check("cursor snippet has url", '"url": "https://grk-mcp.helpaboutflux.workers.dev/mcp"' in page.locator('[data-snippet-panel="cursor"]').inner_text())
    page.click('[data-snippet-tab="gemini"]')
    check("gemini snippet has httpUrl", '"httpUrl": "https://grk-mcp.helpaboutflux.workers.dev/mcp"' in page.locator('[data-snippet-panel="gemini"]').inner_text())
    page.click('[data-snippet-tab="remote"]')
    page.click('[data-copy-snippet="remote"]')
    page.wait_for_timeout(250)
    clip2 = page.evaluate("() => navigator.clipboard.readText()")
    check("copy snippet -> clipboard json", '"url": "https://grk-mcp.helpaboutflux.workers.dev/mcp"' in clip2 and "복사됨" in page.locator('[data-copy-snippet="remote"]').inner_text())
    if SHOTS:
        page.locator("#connect").screenshot(path=os.path.join(OUT, "06-snippets.png"))

    # ---- header copy endpoint ----
    page.evaluate("window.scrollTo(0,0)")
    page.click('.hero .copy-btn')
    page.wait_for_timeout(200)
    clip3 = page.evaluate("() => navigator.clipboard.readText()")
    check("copy endpoint button", clip3.strip() == "https://grk-mcp.helpaboutflux.workers.dev/mcp")

    # ---- dark theme toggle + screenshot 02 ----
    page.click("#theme-toggle")
    page.wait_for_timeout(350)
    check("theme toggles to dark", page.evaluate("document.documentElement.getAttribute('data-theme')") == "dark")
    bg = page.evaluate("getComputedStyle(document.body).backgroundColor")
    check("dark background applied", bg in ("rgb(15, 17, 21)",), bg)
    check("dark persisted in localStorage", page.evaluate("localStorage.getItem('grk-theme')") == "dark")
    if SHOTS:
        page.screenshot(path=os.path.join(OUT, "02-home-desktop-dark.png"))
        page.locator("#sandbox").scroll_into_view_if_needed()
        page.wait_for_timeout(200)
        page.screenshot(path=os.path.join(OUT, "02b-sandbox-desktop-dark.png"))
    page.click("#theme-toggle")
    page.wait_for_timeout(200)
    check("theme toggles back to light", page.evaluate("document.documentElement.getAttribute('data-theme')") == "light")

    # ---- FAQ details toggle ----
    page.locator("#faq").scroll_into_view_if_needed()
    first_faq = page.locator(".faq-item").first
    first_faq.locator("summary").click()
    check("FAQ details opens", first_faq.get_attribute("open") is not None and len(first_faq.inner_text()) > 80)

    # ---- JS disabled: SSR still shows result ----
    check("desktop console errors = 0", len(cons) == 0, "; ".join(cons)[:200])
    check("desktop failed requests = 0", len(failed) == 0, "; ".join(failed)[:200])
    ctx.close()


def run_mobile(browser, width, height, name, shot=False):
    ctx = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=2, locale="ko-KR", is_mobile=True, has_touch=True)
    ctx.add_init_script("try{localStorage.setItem('grk-theme','light')}catch(e){}")
    page = ctx.new_page()
    cons, failed = [], []
    attach_error_collectors(page, cons, failed)
    page.goto(BASE + "/", wait_until="networkidle")
    page.evaluate("() => document.fonts.ready")
    check(f"{name} no horizontal overflow (top)", overflow(page) <= 1, f"overflow={overflow(page)}px")
    check(f"{name} header + brand visible", page.locator(".brand").is_visible() and page.locator("#theme-toggle").is_visible())
    check(f"{name} disclaimer visible", page.locator(".disclaimer-bar").is_visible())
    check(f"{name} tool cards 2-col grid", page.locator(".tool-card").count() == 6)
    # run a preset
    page.locator("#sandbox").scroll_into_view_if_needed()
    with page.expect_response(lambda r: "/api/tool/" in r.url and r.status < 400, timeout=30000):
        page.click('[data-preset="compose"]')
    page.wait_for_timeout(250)
    check(f"{name} result visible after preset", "컴포즈커피" in page.locator("#result-live").inner_text())
    check(f"{name} no horizontal overflow (result)", overflow(page) <= 1, f"overflow={overflow(page)}px")
    # json tab
    page.click("#tab-json")
    check(f"{name} json view no overflow", overflow(page) <= 1, f"overflow={overflow(page)}px")
    page.click("#tab-cards")
    # scroll through sections checking overflow
    for sel in ["#sandbox", "#connect", "#tools", "#api", "#faq", ".site-footer"]:
        page.locator(sel).scroll_into_view_if_needed()
        page.wait_for_timeout(60)
        if overflow(page) > 1:
            check(f"{name} no overflow at {sel}", False, f"overflow={overflow(page)}px")
    check(f"{name} no overflow across all sections", overflow(page) <= 1, f"overflow={overflow(page)}px")
    if shot and SHOTS:
        page.evaluate("window.scrollTo(0,0)")
        page.wait_for_timeout(200)
        page.screenshot(path=os.path.join(OUT, "03-home-mobile.png"))
        # also full page (for review)
        page.screenshot(path=os.path.join(OUT, "03b-home-mobile-full.png"), full_page=True)
    check(f"{name} console errors = 0", len(cons) == 0, "; ".join(cons)[:200])
    check(f"{name} failed requests = 0", len(failed) == 0, "; ".join(failed)[:200])
    ctx.close()


def launch(p):
    chrome = "/workspace/.cache/chrome/chrome-linux64/chrome"
    env = dict(os.environ)
    env.setdefault("LD_LIBRARY_PATH", "/workspace/.cache/libdeps/usr/lib/x86_64-linux-gnu:/workspace/.cache/chromedeps/usr/lib/x86_64-linux-gnu:/workspace/work/.libs/usr/lib/x86_64-linux-gnu")
    if os.path.exists("/workspace/.fonts/fonts.conf"):
        env.setdefault("FONTCONFIG_FILE", "/workspace/.fonts/fonts.conf")
    args = ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]
    if os.path.exists(chrome):
        return p.chromium.launch(executable_path=chrome, headless=True, args=args, env=env)
    return p.chromium.launch(headless=True, args=args, env=env)


def main():
    with sync_playwright() as p:
        browser = launch(p)
        if os.environ.get("E2E_MOBILE_ONLY") != "1":
            run_desktop(browser)
        if os.environ.get("E2E_DESKTOP_ONLY") != "1":
            run_mobile(browser, 390, 844, "mobile-390", shot=True)
            run_mobile(browser, 360, 800, "mobile-360")
            run_mobile(browser, 480, 800, "mobile-480")
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} passed")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
