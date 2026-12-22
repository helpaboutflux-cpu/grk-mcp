// Pre-verified fallback snapshot (non-secret, built from live probes on 2026-12-22 KST).
// Used only when the upstream GenRank API fails (429/503/network) or ?sim=error is requested.

import snapshot from "./snapshot.json";
import type { Language } from "./constants";
import type {
  CategoriesResponse,
  CategoryCitationsResponse,
  CategoryGraphResponse,
  CategoryHistoryResponse,
  CategoryMatrixResponse,
  CategoryRankingsResponse,
  EntityGraphResponse,
  EntityHistoryResponse,
  EntityOverviewResponse,
  EntitySearchResponse,
  QuestionResultsResponse,
  RegionCoverage,
} from "./types";

interface SnapshotData {
  built_at: string;
  source: string;
  rankings: Record<string, CategoryRankingsResponse>;
  matrix: Record<string, CategoryMatrixResponse>;
  category_history: Record<string, CategoryHistoryResponse>;
  entity_history: Record<string, EntityHistoryResponse>;
  entity_overview: Record<string, EntityOverviewResponse>;
  entity_search: Record<string, EntitySearchResponse>;
  entity_graph: Record<string, EntityGraphResponse>;
  category_graph: Record<string, CategoryGraphResponse>;
  citations: Record<string, CategoryCitationsResponse>;
  question_results: Record<string, QuestionResultsResponse>;
  categories_search: Record<string, CategoriesResponse>;
  category_index: {
    key: string;
    name_ko: string;
    name_en: string;
    level: number;
    parent_key: string | null;
    questions: number;
    brands: number;
  }[];
  regions_summary: Record<
    string,
    { total: number; coverage: Record<string, RegionCoverage> }
  >;
}

const SNAP = snapshot as unknown as SnapshotData;

export const SNAPSHOT_BUILT_AT: string = SNAP.built_at;

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

function norm(s: string): string {
  return (s || "").trim().toLowerCase();
}

export function fallbackCategoryRankings(key: string, lang: Language, limit: number): CategoryRankingsResponse | null {
  const r = SNAP.rankings[`${key}|${lang}`];
  if (!r) return null;
  const out = clone(r);
  out.rankings = out.rankings.slice(0, limit);
  return out;
}

export function fallbackCategorySearch(q: string, lang: Language, limit: number): CategoriesResponse | null {
  const exact = SNAP.categories_search[`${q}|${lang}`];
  if (exact) {
    const out = clone(exact);
    out.categories = out.categories.slice(0, limit);
    return out;
  }
  // Fall back to the compact category index (ko names; en names where available)
  const needle = norm(q);
  if (!needle) return null;
  const hits = SNAP.category_index
    .filter((c) => {
      const ko = norm(c.name_ko);
      const en = norm(c.name_en);
      return ko.includes(needle) || en.includes(needle) || norm(c.key).includes(needle);
    })
    .map((c) => ({
      key: c.key,
      name_ko: c.name_ko,
      name_en: c.name_en,
      name_ja: null,
      level: c.level,
      geo_mode: null,
      parent_key: c.parent_key,
      questions: c.questions,
      regional_questions: 0,
      brands: c.brands,
      leaders: null,
      match: { kind: norm(c.name_ko) === needle || norm(c.name_en) === needle ? "exact" : "name", score: 0.5 },
    }))
    .filter((c) => (c.questions || 0) > 0 || (c.brands || 0) > 0)
    .sort((a, b) => (b.brands || 0) - (a.brands || 0))
    .slice(0, limit);
  if (!hits.length) return null;
  return {
    meta: { api_version: "v2", language: lang, methodology_version: null, week_start: null },
    total: hits.length,
    categories: hits,
  };
}

export function fallbackCategories(lang: Language, limit: number): CategoriesResponse | null {
  if (lang !== "ko" || !SNAP.category_index.length) return null;
  const rows = SNAP.category_index
    .filter((c) => c.level <= 2 && (c.questions || 0) > 0)
    .sort((a, b) => (b.questions || 0) - (a.questions || 0))
    .slice(0, limit)
    .map((c) => ({
      key: c.key,
      name_ko: c.name_ko,
      name_en: c.name_en,
      name_ja: null,
      level: c.level,
      geo_mode: null,
      parent_key: c.parent_key,
      questions: c.questions,
      regional_questions: 0,
      brands: c.brands,
      leaders: null,
      match: null,
    }));
  return {
    meta: { api_version: "v2", language: lang, methodology_version: null, week_start: null },
    total: rows.length,
    categories: rows,
  };
}

export function fallbackEntitySearch(q: string, lang: Language, limit: number): EntitySearchResponse | null {
  const exact = SNAP.entity_search[`${q}|${lang}`];
  if (exact) {
    const out = clone(exact);
    out.entities = out.entities.slice(0, limit);
    return out;
  }
  const needle = norm(q);
  const hits: EntitySearchResponse["entities"] = [];
  for (const resp of Object.values(SNAP.entity_search)) {
    for (const e of resp.entities) {
      const hay = [e.name, e.slug, ...(e.aliases || []), e.website || ""].map(norm);
      if (hay.some((h) => h && (h === needle || h.includes(needle) || needle.includes(h)))) {
        if (!hits.find((x) => x.id === e.id)) hits.push(clone(e));
      }
    }
  }
  if (!hits.length) return null;
  return {
    meta: { api_version: "v2", language: lang, methodology_version: null },
    entities: hits.slice(0, limit),
  };
}

export function fallbackEntityOverview(idOrSlug: string, lang: Language): EntityOverviewResponse | null {
  for (const [k, v] of Object.entries(SNAP.entity_overview)) {
    const [id, l] = k.split("|");
    if (l !== lang) continue;
    if (id === idOrSlug || v.entity.slug === idOrSlug || norm(v.entity.name) === norm(idOrSlug)) {
      return clone(v);
    }
  }
  return null;
}

export function fallbackEntityHistory(idOrSlug: string, lang: Language, weeks: number): EntityHistoryResponse | null {
  for (const [k, v] of Object.entries(SNAP.entity_history)) {
    const [id, l] = k.split("|");
    if (l !== lang) continue;
    if (id === idOrSlug || v.entity.slug === idOrSlug || norm(v.entity.name) === norm(idOrSlug)) {
      const out = clone(v);
      const weeksSorted = Array.from(new Set(out.categories.flatMap((c) => c.points.map((p) => p.week_start)))).sort();
      const keep = new Set(weeksSorted.slice(-weeks));
      for (const c of out.categories) c.points = c.points.filter((p) => keep.has(p.week_start));
      return out;
    }
  }
  return null;
}

export function fallbackEntityGraph(idOrSlug: string, lang: Language, limit: number): EntityGraphResponse | null {
  for (const [k, v] of Object.entries(SNAP.entity_graph)) {
    const [id, l] = k.split("|");
    if (l !== lang) continue;
    if (id === idOrSlug || v.entity.slug === idOrSlug || norm(v.entity.name) === norm(idOrSlug)) {
      const out = clone(v);
      out.co_mentions = out.co_mentions.slice(0, limit);
      out.sources = out.sources.slice(0, 10);
      return out;
    }
  }
  return null;
}

export function fallbackCategoryMatrix(key: string, lang: Language, pin?: string): CategoryMatrixResponse | null {
  const direct = SNAP.matrix[`${key}|${lang}|pin=${pin}`];
  if (direct) return clone(direct);
  if (pin) {
    // Only use a snapshot matrix when its pinned row IS the requested entity.
    for (const [k, v] of Object.entries(SNAP.matrix)) {
      const [mk, ml] = k.split("|");
      if (mk !== key || ml !== lang) continue;
      const pinnedRow = v.rows.find((r) => r.pinned);
      if (pinnedRow && (pinnedRow.slug === pin || norm(pinnedRow.name) === norm(pin))) return clone(v);
    }
    return null;
  }
  const plain = SNAP.matrix[`${key}|${lang}`];
  return plain ? clone(plain) : null;
}

export function fallbackCategoryHistory(key: string, lang: Language): CategoryHistoryResponse | null {
  const v = SNAP.category_history[`${key}|${lang}`];
  return v ? clone(v) : null;
}

export function fallbackCategoryGraph(key: string, lang: Language): CategoryGraphResponse | null {
  for (const [k, v] of Object.entries(SNAP.category_graph)) {
    const [mk, ml] = k.split("|");
    if (mk === key && ml === lang) return clone(v);
  }
  return null;
}

export function fallbackCitations(key: string, lang: Language, limit: number): CategoryCitationsResponse | null {
  const v = SNAP.citations[`${key}|${lang}`];
  if (!v) return null;
  const out = clone(v);
  out.domains = out.domains.slice(0, limit);
  return out;
}

export function fallbackQuestionResults(slug: string, lang: Language): QuestionResultsResponse | null {
  const v = SNAP.question_results[`${slug}|${lang}`];
  return v ? clone(v) : null;
}

export function fallbackRegionCoverage(lang: Language, categoryKey: string): RegionCoverage | null {
  const rs = SNAP.regions_summary[lang];
  if (!rs) return null;
  const cov = rs.coverage[categoryKey];
  if (cov) return clone(cov);
  // Category not in the saved coverage subset: return a coverage row without leaf details.
  return {
    language: lang,
    regions_total: rs.total,
    by_level: { sido: 0, sigungu: 0, district: 0 },
    category_key: categoryKey,
    regions_with_category_leaf: 0,
    published_leaves: 0,
    max_weeks_measured: 0,
    top_regions: [],
  };
}
