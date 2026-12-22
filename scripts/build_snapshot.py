#!/usr/bin/env python3
"""Build src/core/snapshot.json — a small, git-safe, non-secret fallback snapshot of
verified live GenRank API v2 responses (captured 2026-12-22 KST via _probe/probe.py).

Used only when the upstream API fails (429/503/network) or ?sim=error is requested,
so the live playground keeps working during an outage. Nothing secret is stored here.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROBE = os.path.join(ROOT, "_probe")
OUT = os.path.join(ROOT, "src", "core", "snapshot.json")

COMPOSE_ID = "2c441e63-29f9-4098-ad0e-30a228c02e07"
TVING_ID = "0fa0035e-fed2-4857-91a9-d897e7a8c03e"
SNAPSHOT_CATEGORIES = [
    "products-food-instant",
    "products-food-softdrinks",
    "products-food-coffee",
    "software-entertainment-videostreaming",
]


def load(name):
    with open(os.path.join(PROBE, name + ".json"), encoding="utf-8") as f:
        return json.load(f)


def build_at(name):
    h = load(name + ".headers") if False else None
    return None


def capture_date(name):
    hp = os.path.join(PROBE, name + ".headers.json")
    if os.path.exists(hp):
        d = json.load(open(hp, encoding="utf-8"))
        return {"url": d.get("url"), "status": d.get("status")}
    return None


def trim_question_results(q, keep_entities=24, text_cap=1400):
    """Trim a /questions/{slug}/results response for snapshot use.
    Keeps the 6 model responses (text capped), citations, ranked entities, and the
    4-week cells for the top `keep_entities` entities only."""
    out = dict(q)
    out["responses"] = []
    for r in q.get("responses", []):
        rr = dict(r)
        rr["response_text"] = (r.get("response_text") or "")[:text_cap]
        out["responses"].append(rr)
    cells = q.get("cells_4w", {})
    agg = {}
    for c in cells.get("cells", []):
        eid = c["entity_id"]
        a = agg.setdefault(eid, {"mentions": 0, "trials": 0})
        a["mentions"] += c.get("mentions", 0)
        a["trials"] = max(a["trials"], c.get("trials", 0))
    keep = {eid for eid, _ in sorted(agg.items(), key=lambda kv: -kv[1]["mentions"])[:keep_entities]}
    ahead = [c for c in cells.get("cells", []) if c["entity_id"] in keep]
    ahead.sort(key=lambda c: (-agg[c["entity_id"]]["mentions"], c["model_id"]))
    out["cells_4w"] = {"from_week": cells.get("from_week"), "to_week": cells.get("to_week"), "cells": ahead,
                       "trimmed": True, "trimmed_note": f"스냅샷 절약을 위해 언급 상위 {keep_entities}개 엔티티 셀만 포함"}
    keep_ents = [e for e in q.get("entities", []) if e["id"] in keep]
    out["entities"] = keep_ents
    return out


def region_coverage(raw, language, category_key):
    regions = raw.get("regions", [])
    by_level = {"sido": 0, "sigungu": 0, "district": 0}
    for r in regions:
        lv = r.get("level")
        if lv in by_level:
            by_level[lv] += 1
    with_leaf = []
    published = 0
    max_weeks = 0
    for r in regions:
        leaf = next((l for l in r.get("leaves", []) if l.get("key") == category_key), None)
        if leaf:
            with_leaf.append((r, leaf))
            if leaf.get("published"):
                published += 1
            max_weeks = max(max_weeks, leaf.get("weeks_measured", 0))
    with_leaf.sort(key=lambda rl: (-rl[1].get("weeks_measured", 0), rl[0].get("name_en") or rl[0].get("name_ko") or ""))
    top = [{
        "slug": r["slug"],
        "name": (r.get("name_ko") or r.get("name_en")) if language == "ko" else (r.get("name_en") or r.get("name_ko")),
        "level": r.get("level"),
        "weeks_measured": l.get("weeks_measured", 0),
        "published": bool(l.get("published")),
    } for r, l in with_leaf[:6]]
    return {
        "language": language,
        "regions_total": len(regions),
        "by_level": by_level,
        "category_key": category_key,
        "regions_with_category_leaf": len(with_leaf),
        "published_leaves": published,
        "max_weeks_measured": max_weeks,
        "top_regions": top,
    }


def main():
    snap = {
        "built_at": "2026-12-22",
        "source": "Live-verified GenRank API v2 responses (probed 2026-12-22 KST). Non-secret public data used only as outage fallback.",
        "rankings": {},
        "matrix": {},
        "category_history": {},
        "entity_history": {},
        "entity_overview": {},
        "entity_search": {},
        "entity_graph": {},
        "category_graph": {},
        "citations": {},
        "question_results": {},
        "categories_search": {},
        "category_index": [],
        "regions_summary": {},
    }

    # --- rankings (ko/en) ---
    for name, key, lang in [
        ("rank_instant_ko10", "products-food-instant", "ko"),
        ("rank_softdrinks10", "products-food-softdrinks", "ko"),
        ("rank_coffee", "products-food-coffee", "ko"),
        ("rank_ott_ko10", "software-entertainment-videostreaming", "ko"),
        ("rank_ott_en10", "software-entertainment-videostreaming", "en"),
    ]:
        snap["rankings"][f"{key}|{lang}"] = load(name)

    # --- matrix ---
    snap["matrix"]["products-food-coffee|ko|pin=컴포즈커피"] = load("matrix_coffee_pin10")
    snap["matrix"]["products-food-instant|ko"] = load("matrix_instant_ko")

    # --- category history ---
    snap["category_history"]["products-food-instant|ko"] = load("hist_instant_ko")
    snap["category_history"]["software-entertainment-videostreaming|ko"] = load("hist_ott_ko")

    # --- entity history / overview / graph / search ---
    snap["entity_history"][f"{COMPOSE_ID}|ko"] = load("hist_compose")
    snap["entity_history"][f"{TVING_ID}|ko"] = load("hist_tving")
    snap["entity_overview"][f"{COMPOSE_ID}|ko"] = load("overview_compose")
    snap["entity_search"]["컴포즈커피|ko"] = load("esearch_compose")
    snap["entity_search"]["TVING|ko"] = load("esearch_tving")
    snap["entity_graph"][f"{COMPOSE_ID}|ko"] = load("graph_compose")

    # --- category graph ---
    snap["category_graph"]["products-food-softdrinks|ko|nodes=20"] = load("graph_softdrinks")
    snap["category_graph"]["products-food-instant|ko|nodes=20"] = load("graph_instant_ko")

    # --- citations ---
    snap["citations"]["products-food-softdrinks|ko"] = load("cit_softdrinks")
    snap["citations"]["products-food-instant|ko"] = load("cit_instant_ko")

    # --- question results (trimmed) ---
    snap["question_results"]["food-softdrinks-best-zero-soda|ko"] = trim_question_results(load("qres_zero_soda"))
    snap["question_results"]["food-instant-best-spicy-ramen|ko"] = trim_question_results(load("qres_spicy_ramen"))

    # --- category search results ---
    for q, name in [("라면", "cat_q_라면"), ("편의점", "cat_q_편의점"), ("커피", "cat_q_커피"),
                    ("스트리밍", "cat_q_스트리밍"), ("제로", "cat_q_제로")]:
        snap["categories_search"][f"{q}|ko"] = load(name)

    # --- compact category index (all 622 categories, no leaders) ---
    cats_all = load("cats_all_ko")
    snap["category_index"] = [{
        "key": c["key"], "name_ko": c.get("name_ko"), "name_en": c.get("name_en"),
        "level": c.get("level"), "parent_key": c.get("parent_key"),
        "questions": c.get("questions", 0), "brands": c.get("brands", 0),
    } for c in cats_all.get("categories", [])]

    # --- regions coverage summary ---
    for lang, name in [("ko", "regions_ko"), ("en", "regions_en")]:
        raw = load(name)
        snap["regions_summary"][lang] = {
            "total": len(raw.get("regions", [])),
            "coverage": {k: region_coverage(raw, lang, k) for k in SNAPSHOT_CATEGORIES},
        }

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(snap, f, ensure_ascii=False, separators=(",", ":"))
    size = os.path.getsize(OUT)
    print(f"snapshot written: {OUT} ({size/1024:.1f} KB)")
    for k in ["rankings", "matrix", "category_history", "entity_history", "entity_overview",
              "entity_search", "entity_graph", "category_graph", "citations", "question_results",
              "categories_search"]:
        print(f"  {k}: {len(snap[k])}")
    print("  category_index:", len(snap["category_index"]))

    # Also record the verified probe table for README / reports
    manifest = {}
    for fn in sorted(os.listdir(PROBE)):
        if fn.endswith(".headers.json"):
            d = json.load(open(os.path.join(PROBE, fn), encoding="utf-8"))
            manifest[fn.replace(".headers.json", "")] = {
                "status": d.get("status"), "ms": d.get("ms"), "url": d.get("url"),
                "etag": d.get("headers", {}).get("etag"),
            }
    with open(os.path.join(PROBE, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
