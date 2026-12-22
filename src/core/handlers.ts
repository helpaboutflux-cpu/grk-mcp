// The 6 MCP tool handlers — each maps to verified GenRank API v2 endpoints and
// returns a structured payload + the raw ApiResult[] used to build `meta`.

import type { GenRankClient, ApiResult } from "./client";
import { GenRankApiError } from "./client";
import { LANGUAGE_CADENCE, LANGUAGE_LABEL, sourceUrl, type Language } from "./constants";
import type {
  CategoriesResponse,
  CategoryCitationsResponse,
  CategoryGraphResponse,
  CategoryHistoryResponse,
  CategoryListRow,
  CategoryMatrixResponse,
  CategoryRankingsResponse,
  CategoryRef,
  EntityGraphResponse,
  EntityHistoryResponse,
  EntityOverviewResponse,
  EntitySearchResponse,
  QuestionResultsResponse,
  RegionCoverage,
  RegionsResponse,
} from "./types";
import {
  fallbackCategories,
  fallbackCategoryGraph,
  fallbackCategoryHistory,
  fallbackCategoryMatrix,
  fallbackCategoryRankings,
  fallbackCategorySearch,
  fallbackCitations,
  fallbackEntityGraph,
  fallbackEntityHistory,
  fallbackEntityOverview,
  fallbackEntitySearch,
  fallbackQuestionResults,
  fallbackRegionCoverage,
} from "./fallback";

export class ToolInputError extends Error {
  code = "INVALID_INPUT";
  constructor(message: string) {
    super(message);
    this.name = "ToolInputError";
  }
}

export interface HandlerOutput {
  language: Language;
  source_url: string;
  payload: Record<string, unknown>;
  results: ApiResult<unknown>[];
  edition?: string | null;
  methodology_version?: string | null;
  notes?: string[];
  partial?: boolean;
}

// Model display names verified live on 2026-12-22 (ko panel, methodology 7.2).
const MODEL_NAMES: Record<string, string> = {
  "openai/gpt-6-luna": "GPT-6 Luna",
  "serpapi/naver-ai-overview": "Naver AI Briefing",
  "anthropic/claude-haiku-5.5": "Claude Haiku 5.5",
  "google/gemini-3.5-flash-lite": "Gemini 3.5 Flash-Lite",
  "serpapi/google-ai-overview": "Google AI Overviews",
  "serpapi/naver-ai-mode": "Naver AI Tab",
};

const MODEL_WORDS: Record<string, string> = {
  gpt: "GPT", ai: "AI", claude: "Claude", gemini: "Gemini", copilot: "Copilot", bing: "Bing", sonnet: "Sonnet", haiku: "Haiku",
  opus: "Opus", luna: "Luna", flash: "Flash", lite: "Lite", pro: "Pro", mini: "Mini", nano: "Nano", naver: "Naver", google: "Google",
  openai: "OpenAI", anthropic: "Anthropic", perplexity: "Perplexity", grok: "Grok", meta: "Meta", llama: "Llama", mistral: "Mistral",
  search: "Search", preview: "Preview", chat: "Chat", overview: "Overview", mode: "Mode", deepseek: "DeepSeek", qwen: "Qwen",
};

/** Friendly model name for ids not in the verified ko panel map (e.g. anthopic/claude-sonnet-5 → Claude Sonnet 5). */
export function modelDisplayName(modelId: string): string {
  if (MODEL_NAMES[modelId]) return MODEL_NAMES[modelId];
  const tail = modelId.includes("/") ? modelId.split("/").pop() || modelId : modelId;
  const parts = tail.split(/[-_]/).filter(Boolean);
  const out = parts.map((p, i) => {
    const lower = p.toLowerCase();
    if (MODEL_WORDS[lower]) return MODEL_WORDS[lower];
    if (/^\d/.test(p)) return p;
    return p.charAt(0).toUpperCase() + p.slice(1);
  });
  return out.join(" ") || modelId;
}

const SPIKE_MIN = 3;

// ---------- arg helpers ----------

function getStr(args: Record<string, unknown>, key: string): string | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v === "string") {
    const s = v.trim();
    return s ? s : undefined;
  }
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return undefined;
}

function requireStr(args: Record<string, unknown>, key: string, hint = ""): string {
  const v = getStr(args, key);
  if (!v) throw new ToolInputError(`${key} 파라미터가 필요합니다.${hint ? " " + hint : ""}`);
  return v;
}

function getLang(args: Record<string, unknown>, key = "language", def: Language = "ko"): Language {
  const v = getStr(args, key);
  if (!v) return def;
  const l = v.toLowerCase();
  if (l === "ko" || l === "en") return l;
  throw new ToolInputError(`language는 'ko'(한국) 또는 'en'(북미)만 지원합니다. (받은 값: ${v})`);
}

function getEnum<T extends string>(args: Record<string, unknown>, key: string, allowed: readonly T[], def?: T): T {
  const v = getStr(args, key);
  if (!v) {
    if (def !== undefined) return def;
    throw new ToolInputError(`${key} 파라미터가 필요합니다. (${allowed.join(" | ")})`);
  }
  const l = v.toLowerCase() as T;
  if (!allowed.includes(l)) throw new ToolInputError(`${key}는 ${allowed.join(" | ")} 중 하나여야 합니다. (받은 값: ${v})`);
  return l;
}

function getInt(args: Record<string, unknown>, key: string, def: number, min: number, max: number): number {
  const v = args[key];
  if (v === undefined || v === null || v === "") return def;
  const n = typeof v === "number" ? v : Number(String(v).trim());
  if (!Number.isFinite(n)) throw new ToolInputError(`${key}는 숫자여야 합니다. (받은 값: ${String(v)})`);
  return Math.max(min, Math.min(max, Math.round(n)));
}

function getList(args: Record<string, unknown>, key: string): string[] {
  const v = args[key];
  if (v === undefined || v === null) return [];
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return String(v)
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function weekDate(v: string | undefined, name = "week"): string | undefined {
  if (!v) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ToolInputError(`${name}는 YYYY-MM-DD(주 시작 일요일) 형식이어야 합니다.`);
  return v;
}

function slimCategory(c: CategoryListRow) {
  return {
    key: c.key,
    name_ko: c.name_ko ?? null,
    name_en: c.name_en ?? null,
    level: c.level ?? null,
    questions: c.questions ?? null,
    brands: c.brands ?? null,
    match: c.match ?? null,
    leaders: c.leaders ?? null,
  };
}

function slimCategoryRef(c: CategoryRef) {
  return { key: c.key, name_ko: c.name_ko ?? null, name_en: c.name_en ?? null, name_ja: c.name_ja ?? null, level: c.level ?? null, geo_mode: c.geo_mode ?? null };
}

/** Pick the most relevant measured category for a search term. */
function pickBestCategory(cats: CategoryListRow[], q: string, opts: { requireBrands?: boolean } = {}): CategoryListRow | null {
  const needle = q.trim().toLowerCase();
  const measured = cats.filter((c) => (c.brands ?? 0) > 0 || (c.questions ?? 0) > 0);
  const pool = opts.requireBrands ? cats.filter((c) => (c.brands ?? 0) > 0) : measured;
  if (!pool.length) return null;
  const score = (c: CategoryListRow) => {
    const kind = c.match?.kind;
    const nameKo = (c.name_ko || "").toLowerCase();
    const nameEn = (c.name_en || "").toLowerCase();
    let s = 0;
    if (kind === "exact") s += 100;
    else if (kind === "name") s += 60;
    else if (kind === "question") s += 20;
    if (nameKo === needle || nameEn === needle) s += 30;
    // Prefer categories whose own name contains the query (e.g. '스트리밍' → '영상 스트리밍 앱')
    if (nameKo.includes(needle) || nameEn.includes(needle)) s += 25;
    // Among name matches, leaf categories are the specific ranking the user usually wants.
    if (kind !== "question" && (c.level ?? 0) >= 3) s += 20;
    s += Math.min(20, Math.log10((c.brands ?? 0) + 1) * 7);
    return s;
  };
  return [...pool].sort((a, b) => score(b) - score(a))[0];
}

function changeDir(previous: number | null | undefined, rank: number): "up" | "down" | "same" | "new" {
  if (previous === null || previous === undefined) return "new";
  if (previous === rank) return "same";
  return previous > rank ? "up" : "down";
}

function majorGroup(v: string | null | undefined): string {
  if (!v) return "?";
  const m = Number(String(v).split(".")[0]);
  // methodology 4.x, 5.x, 6.x continue into 7.x (no comparison break).
  if (m >= 4 && m <= 7) return "g4-7";
  return `g${m}`;
}

// =====================================================================
// 1. get_category_rankings
// =====================================================================

async function buildRankingsOutput(
  r: ApiResult<CategoryRankingsResponse>,
  opts: { language: Language; q?: string | null; week?: string; limit: number; search?: ApiResult<CategoriesResponse> | null }
): Promise<HandlerOutput> {
  const d = r.data;
  const editions = d.week_start;
  const results: ApiResult<unknown>[] = [];
  if (opts.search) results.push(opts.search as ApiResult<unknown>);
  results.push(r as ApiResult<unknown>);
  const rankings = d.rankings.map((x) => ({
    rank: x.rank,
    id: x.id,
    slug: x.slug,
    name: x.name,
    score: round4(x.score),
    previous_rank: x.previous_rank ?? null,
    delta: x.previous_rank === null || x.previous_rank === undefined ? null : x.previous_rank - x.rank,
    change: changeDir(x.previous_rank, x.rank),
    source_url: sourceUrl.entity(opts.language, x.slug),
  }));
  const payload: Record<string, unknown> = {
    mode: "ranking",
    query: { key: d.category.key, q: opts.q ?? null, week: opts.week ?? null, language: opts.language, limit: opts.limit },
    category: slimCategoryRef(d.category),
    matched_via: opts.q && opts.search
      ? { query: opts.q, best_match: opts.search.data.categories.find((c) => c.key === d.category.key)?.match ?? null, candidates: opts.search.data.categories.slice(0, 6).map(slimCategory) }
      : null,
    week_start: d.week_start,
    previous_week: d.previous_week ?? null,
    methodology_version: d.methodology_version,
    total: d.total,
    offset: d.offset,
    rankings,
  };
  return {
    language: opts.language,
    source_url: sourceUrl.category(opts.language, d.category.key),
    payload,
    results,
    edition: editions,
    methodology_version: d.methodology_version,
  };
}

export async function hCategoryRankings(client: GenRankClient, args: Record<string, unknown>): Promise<HandlerOutput> {
  const language = getLang(args);
  const limit = getInt(args, "limit", 10, 1, 100);
  const key = getStr(args, "key");
  const q = getStr(args, "q");
  const week = weekDate(getStr(args, "week"));

  if (key) {
    const r = await client.get<CategoryRankingsResponse>(
      `/categories/${encodeURIComponent(key)}/rankings`,
      { language, limit, ...(week ? { week } : {}) },
      { fallback: () => fallbackCategoryRankings(key, language, limit) }
    );
    return buildRankingsOutput(r, { language, week, limit });
  }

  if (q) {
    if (q.length < 2) throw new ToolInputError("q(검색어)는 2자 이상이어야 합니다.");
    const sr = await client.get<CategoriesResponse>(
      `/categories`,
      { language, q, limit: 10 },
      { fallback: () => fallbackCategorySearch(q, language, 10) }
    );
    const candidates = sr.data.categories.filter((c) => (c.brands ?? 0) > 0 || (c.questions ?? 0) > 0);
    const exact = sr.data.categories.find((c) => c.match?.kind === "exact");
    if (exact && (exact.brands ?? 0) === 0) {
      return {
        language,
        source_url: sourceUrl.home(language),
        results: [sr as ApiResult<unknown>],
        payload: {
          mode: "category_search",
          query: { key: null, q, language, limit },
          message: `'${q}' 카테고리(${exact.key})는 아직 측정된 질문·브랜드가 없습니다. 질문 텍스트에 '${q}'이(가) 걸린 아래 후보를 확인해 주세요.`,
          candidates: sr.data.categories.slice(0, 8).map(slimCategory),
        },
      };
    }
    const best = exact ?? pickBestCategory(sr.data.categories, q);
    if (!best || candidates.length === 0) {
      return {
        language,
        source_url: sourceUrl.home(language),
        results: [sr as ApiResult<unknown>],
        payload: {
          mode: "no_match",
          query: { key: null, q, language, limit },
          message: `'${q}'에 맞는 측정된 카테고리를 찾지 못했습니다. 후보 키워드(예: 라면, 커피, 스트리밍, 제로)로 검색해 보세요.`,
          candidates: sr.data.categories.slice(0, 8).map(slimCategory),
        },
      };
    }
    const rr = await client.get<CategoryRankingsResponse>(
      `/categories/${encodeURIComponent(best.key)}/rankings`,
      { language, limit, ...(week ? { week } : {}) },
      { fallback: () => fallbackCategoryRankings(best.key, language, limit) }
    );
    return buildRankingsOutput(rr, { language, q, week, limit, search: sr });
  }

  // No key / q: browse the category list
  const lr = await client.get<CategoriesResponse>(
    `/categories`,
    { language, limit: 40 },
    { fallback: () => fallbackCategories(language, 40) }
  );
  const categories = [...lr.data.categories]
    .sort((a, b) => (a.level ?? 99) - (b.level ?? 99) || (b.questions ?? 0) - (a.questions ?? 0))
    .slice(0, 30)
    .map(slimCategory);
  return {
    language,
    source_url: sourceUrl.home(language),
    results: [lr as ApiResult<unknown>],
    payload: {
      mode: "category_list",
      query: { key: null, q: null, language, limit },
      message: "key(카테고리 키) 또는 q(검색어)를 지정하면 해당 카테고리의 AI 추천 합의 순위를 조회합니다. 아래는 주요 카테고리 목록입니다.",
      categories,
    },
  };
}

// =====================================================================
// 2. compare_brand_consensus
// =====================================================================

function computeModelAggregate(overview: EntityOverviewResponse, nameMap: Map<string, string>) {
  const agg = new Map<string, { trials: number; mentions: number; rankSum: number; rankWeight: number }>();
  for (const q of overview.questions || []) {
    for (const m of q.models || []) {
      const a = agg.get(m.model_id) || { trials: 0, mentions: 0, rankSum: 0, rankWeight: 0 };
      a.trials += m.trials;
      a.mentions += m.mentions;
      if (m.mean_rank !== null && m.mean_rank !== undefined && m.mentions > 0) {
        a.rankSum += m.mean_rank * m.mentions;
        a.rankWeight += m.mentions;
      }
      agg.set(m.model_id, a);
    }
  }
  return [...agg.entries()]
    .map(([model_id, a]) => ({
      model_id,
      name: nameMap.get(model_id) || modelDisplayName(model_id),
      trials: a.trials,
      mentions: a.mentions,
      mention_rate: a.trials ? round4(a.mentions / a.trials) : null,
      weighted_mean_rank: a.rankWeight ? round2(a.rankSum / a.rankWeight) : null,
    }))
    .sort((x, y) => y.mentions - x.mentions || (x.weighted_mean_rank ?? 99) - (y.weighted_mean_rank ?? 99));
}

export async function hCompareBrandConsensus(client: GenRankClient, args: Record<string, unknown>): Promise<HandlerOutput> {
  const language = getLang(args);
  const query = requireStr(args, "query", "브랜드명(예: 컴포즈커피) 또는 도메인(예: composecoffee.com)을 주세요.");
  if (query.length < 2) throw new ToolInputError("query는 2자 이상이어야 합니다.");
  const categoryKeyArg = getStr(args, "category_key");
  const regionId = getStr(args, "region_id");
  const isDomain = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(query);

  const results: ApiResult<unknown>[] = [];
  const notes: string[] = [];
  let partial = false;

  const search = await client.get<EntitySearchResponse>(
    `/entities/search`,
    { ...(isDomain ? { domain: query } : { q: query }), language, limit: 5, ...(regionId ? { region_id: regionId } : {}) },
    { fallback: () => fallbackEntitySearch(query, language, 5) }
  );
  results.push(search as ApiResult<unknown>);

  const entities = search.data.entities || [];
  if (!entities.length) {
    return {
      language,
      source_url: sourceUrl.home(language),
      results,
      payload: {
        mode: "not_found",
        query: { query, language, category_key: categoryKeyArg ?? null, region_id: regionId ?? null },
        message: `'${query}'에 해당하는 브랜드를 찾지 못했습니다. 정확한 브랜드명이나 공식 도메인으로 다시 시도해 주세요.`,
        candidates: [],
      },
    };
  }
  const ranked = [...entities].sort((a, b) => {
    const rankKind = (k?: string) => (k === "exact" ? 4 : k === "website" || k === "domain" ? 3 : k === "name" ? 2 : k === "alias" ? 1 : 0);
    return rankKind(b.match?.kind) - rankKind(a.match?.kind) || (b.match?.score ?? 0) - (a.match?.score ?? 0);
  });
  const ent = ranked[0];

  const overview = await client.get<EntityOverviewResponse>(
    `/entities/${encodeURIComponent(ent.id)}/overview`,
    { language, ...(regionId ? { region_id: regionId } : {}) },
    { fallback: () => fallbackEntityOverview(ent.id, language) ?? fallbackEntityOverview(ent.slug, language) }
  );
  results.push(overview as ApiResult<unknown>);
  const ov = overview.data;

  // choose category
  let catKey: string | null = categoryKeyArg || null;
  let selection: "explicit" | "auto" = categoryKeyArg ? "explicit" : "auto";
  if (!catKey) {
    const rankedCats = (ov.categories || []).filter((c) => c.rank && (c.level ?? 9) >= 2);
    const best = rankedCats.length ? rankedCats[0] : (ov.categories || [])[0];
    if (best) catKey = best.key;
  }
  const catInfo = catKey ? (ov.categories || []).find((c) => c.key === catKey) ?? null : null;

  // matrix (national only — refused for region_id scopes)
  let matrix: CategoryMatrixResponse | null = null;
  if (catKey) {
    if (regionId) {
      partial = true;
      notes.push("region_id 스코프에서는 카테고리 매트릭스(국가 단위 전용)를 생략하고 overview의 질문별 모델 집계로 합의도를 계산했습니다.");
    } else {
      try {
        const mr = await client.get<CategoryMatrixResponse>(
          `/categories/${encodeURIComponent(catKey)}/matrix`,
          { language, limit: 10, pin: ent.slug },
          { fallback: () => fallbackCategoryMatrix(catKey, language, ent.slug) }
        );
        matrix = mr.data;
        results.push(mr as ApiResult<unknown>);
      } catch (e) {
        if (e instanceof ToolInputError) throw e;
        partial = true;
        notes.push(`카테고리 매트릭스를 불러오지 못해 overview 질문 집계로 대신했습니다(${(e as Error).message.slice(0, 120)}).`);
      }
    }
  }

  const nameMap = new Map<string, string>();
  for (const s of matrix?.surfaces || []) nameMap.set(s.model_id, s.name);
  const model_aggregate = computeModelAggregate(ov, nameMap);
  const first_place_bias = {
    models_with_weighted_mean_rank_le_2: model_aggregate.filter((m) => m.weighted_mean_rank !== null && m.weighted_mean_rank <= 2).length,
    models_ranked: model_aggregate.filter((m) => m.weighted_mean_rank !== null).length,
    note: "overview의 상위 질문별 모델 평균 순위(mean_rank)를 언급 수로 가중 평균한 값입니다. 값이 1~2에 가까울수록 그 AI가 이 브랜드를 1순위권으로 추천하는 편입니다.",
  };

  let matrixPayload: Record<string, unknown> | null = null;
  if (matrix) {
    const row = matrix.rows.find((r) => r.id === ent.id || r.slug === ent.slug || r.slug === ov.entity.slug) ?? null;
    if (row) {
      const per_model = matrix.surfaces.map((s, i) => {
        const cell = row.cells[i] ?? row.cells.find((c) => c.model_id === s.model_id);
        const trials = cell?.trials ?? 0;
        const mentions = cell?.mentions ?? 0;
        return {
          model_id: s.model_id,
          name: s.name,
          role: s.role,
          weight: s.weight,
          trials,
          mentions,
          mention_rate: trials ? round4(mentions / trials) : null,
          mentioned: mentions > 0,
        };
      });
      const mentioning = per_model.filter((m) => m.mentioned);
      const total_trials = per_model.reduce((s, m) => s + m.trials, 0);
      const total_mentions = per_model.reduce((s, m) => s + m.mentions, 0);
      const strongest = [...per_model].sort((a, b) => b.mentions - a.mentions || (b.mention_rate ?? 0) - (a.mention_rate ?? 0))[0] ?? null;
      const peers = matrix.rows
        .filter((r) => r.id !== row.id)
        .map((r) => ({
          name: r.name,
          slug: r.slug,
          rank: r.rank ?? null,
          mentions: r.total.mentions,
          trials: r.total.trials,
          mention_rate: r.total.trials ? round4(r.total.mentions / r.total.trials) : null,
          pinned: !!r.pinned,
        }))
        .sort((a, b) => b.mentions - a.mentions);
      const mention_rank_among_rows = 1 + peers.filter((p) => p.mentions > row.total.mentions).length;
      matrixPayload = {
        category: slimCategoryRef(matrix.category),
        window: matrix.window,
        surfaces: matrix.surfaces,
        entity_row: {
          rank: row.rank ?? null,
          pinned: !!row.pinned,
          into_top: row.rank !== null,
          total: row.total,
          mention_rate: row.total.trials ? round4(row.total.mentions / row.total.trials) : null,
          cells: per_model,
        },
        consensus: {
          basis: "4주 언급/시도 매트릭스",
          surfaces_total: matrix.surfaces.length,
          surfaces_mentioning: mentioning.length,
          unanimous: mentioning.length === matrix.surfaces.length,
          consensus_rate: matrix.surfaces.length ? round4(mentioning.length / matrix.surfaces.length) : null,
          total_trials,
          total_mentions,
          mention_rate: total_trials ? round4(total_mentions / total_trials) : null,
          strongest: strongest ? { model_id: strongest.model_id, name: strongest.name, mentions: strongest.mentions, mention_rate: strongest.mention_rate } : null,
          silent_models: per_model.filter((m) => !m.mentioned).map((m) => m.name),
          mention_rank_among_peers: mention_rank_among_rows,
          peers: peers.slice(0, 10),
        },
      };
    }
  }

  if (!matrixPayload) {
    // consensus from overview questions (also used for region_id scopes)
    const mentioning = model_aggregate.filter((m) => m.mentions > 0);
    const total_trials = model_aggregate.reduce((s, m) => s + m.trials, 0);
    const total_mentions = model_aggregate.reduce((s, m) => s + m.mentions, 0);
    const strongest = [...model_aggregate].sort((a, b) => b.mentions - a.mentions)[0] ?? null;
    matrixPayload = {
      category: catKey ? { key: catKey, name_ko: catInfo?.name_ko ?? null, name_en: catInfo?.name_en ?? null } : null,
      window: null,
      surfaces: model_aggregate.map((m) => ({ model_id: m.model_id, name: m.name, weight: null, role: null })),
      entity_row: null,
      consensus: {
        basis: "overview.questions 모델별 4주 집계(매트릭스 대체)",
        surfaces_total: model_aggregate.length,
        surfaces_mentioning: mentioning.length,
        unanimous: model_aggregate.length > 0 && mentioning.length === model_aggregate.length,
        consensus_rate: model_aggregate.length ? round4(mentioning.length / model_aggregate.length) : null,
        total_trials,
        total_mentions,
        mention_rate: total_trials ? round4(total_mentions / total_trials) : null,
        strongest: strongest ? { model_id: strongest.model_id, name: strongest.name, mentions: strongest.mentions, mention_rate: strongest.mention_rate } : null,
        silent_models: model_aggregate.filter((m) => m.mentions === 0).map((m) => m.name),
        mention_rank_among_peers: null,
        peers: [],
      },
    };
  }

  const question_evidence = (ov.questions || []).slice(0, 5).map((q) => ({
    slug: q.slug,
    text: q.text,
    status: q.status,
    inclusion_rate_4w: round4(q.inclusion_rate_4w),
    mean_rank: q.mean_rank !== null && q.mean_rank !== undefined ? round2(q.mean_rank) : null,
    models: (q.models || []).map((m) => ({
      model_id: m.model_id,
      name: nameMap.get(m.model_id) || modelDisplayName(m.model_id),
      trials: m.trials,
      mentions: m.mentions,
      mean_rank: m.mean_rank !== null && m.mean_rank !== undefined ? round2(m.mean_rank) : null,
      mention_rate: m.trials ? round4(m.mentions / m.trials) : null,
    })),
    source_url: sourceUrl.question(language, q.slug),
  }));

  const payload: Record<string, unknown> = {
    mode: "consensus",
    query: { query, language, category_key: catKey, category_selection: selection, region_id: regionId ?? null },
    entity: {
      id: ov.entity.id,
      slug: ov.entity.slug,
      name: ov.entity.name,
      type: ov.entity.type ?? null,
      website: ov.entity.website ?? null,
      description: ov.entity.description ?? null,
      aliases: ov.entity.aliases ?? [],
      score_summary: ov.entity.score_summary ?? null,
      source_url: sourceUrl.entity(language, ov.entity.slug),
    },
    matched: { entity_id: ent.id, match: ent.match ?? null, candidates: ranked.slice(0, 5).map((e) => ({ id: e.id, slug: e.slug, name: e.name, match: e.match ?? null })) },
    category: catKey
      ? {
          key: catKey,
          name_ko: catInfo?.name_ko ?? null,
          name_en: catInfo?.name_en ?? null,
          rank: catInfo?.rank ?? null,
          total: catInfo?.total ?? null,
          mentions_4w: catInfo?.mentions_4w ?? null,
          questions: catInfo?.questions ?? null,
          selection,
        }
      : null,
    categories_ranked: (ov.categories || []).map((c) => ({
      key: c.key,
      name_ko: c.name_ko ?? null,
      name_en: c.name_en ?? null,
      level: c.level ?? null,
      rank: c.rank,
      total: c.total,
      score: round2(c.score),
      mentions_4w: c.mentions_4w,
      questions: c.questions,
    })),
    matrix: matrixPayload,
    question_evidence,
    model_aggregate,
    first_place_bias,
    co_mentions: (ov.co_mentions || []).slice(0, 8).map((c) => ({ name: c.name, slug: c.slug, answers: c.answers, questions: c.questions, surfaces: c.surfaces })),
    sources: (ov.sources || []).slice(0, 8).map((s) => ({ domain: s.domain, type: s.type, answers: s.answers, questions: s.questions, surfaces: s.surfaces })),
    trend: (ov.trend || []).map((t) => ({
      category: slimCategoryRef(t.category),
      points: t.points.map((p) => ({ week_start: p.week_start, rank: p.rank, total: p.total, methodology_version: p.methodology_version })),
    })),
  };

  return {
    language,
    source_url: sourceUrl.entity(language, ov.entity.slug),
    payload,
    results,
    edition: ov.meta?.week_start ?? null,
    methodology_version: ov.meta?.methodology_version ?? null,
    notes,
    partial,
  };
}

// =====================================================================
// 3. get_brand_history_trends
// =====================================================================

async function resolveEntityId(client: GenRankClient, idOrKey: string, language: Language): Promise<{ id: string; note?: string } | null> {
  try {
    const sr = await client.get<EntitySearchResponse>(
      `/entities/search`,
      { q: idOrKey, language, limit: 1 },
      { fallback: () => fallbackEntitySearch(idOrKey, language, 1) }
    );
    const best = (sr.data.entities || [])[0];
    return best ? { id: best.id, note: `'${idOrKey}'를 엔티티 검색으로 확인했습니다(${best.name}).` } : null;
  } catch {
    return null;
  }
}

async function resolveCategoryKey(client: GenRankClient, q: string, language: Language): Promise<{ key: string; note?: string } | null> {
  try {
    const sr = await client.get<CategoriesResponse>(
      `/categories`,
      { language, q, limit: 10 },
      { fallback: () => fallbackCategorySearch(q, language, 10) }
    );
    const best = pickBestCategory(sr.data.categories, q, { requireBrands: true });
    return best ? { key: best.key, note: `'${q}'를 카테고리 검색으로 확인했습니다(${best.key}).` } : null;
  } catch {
    return null;
  }
}

export async function hBrandHistoryTrends(client: GenRankClient, args: Record<string, unknown>): Promise<HandlerOutput> {
  const language = getLang(args);
  const target_type = getEnum(args, "target_type", ["entity", "category"] as const);
  const idOrKey = requireStr(args, "id_or_key", "entity면 엔티티 id/slug(예: tving), category면 카테고리 키(예: software-entertainment-videostreaming)입니다.");
  const weeks = getInt(args, "weeks", 12, 1, 104);
  const top = getInt(args, "top", 10, 1, 50);
  const notes: string[] = [];

  if (target_type === "entity") {
    let id = idOrKey;
    let r: ApiResult<EntityHistoryResponse>;
    try {
      r = await client.get<EntityHistoryResponse>(
        `/entities/${encodeURIComponent(id)}/history`,
        { language, weeks },
        { fallback: () => fallbackEntityHistory(id, language, weeks) }
      );
    } catch (e) {
      if (e instanceof GenRankApiError && (e.status === 404 || e.code === "NOT_FOUND")) {
        const found = await resolveEntityId(client, idOrKey, language);
        if (!found) throw new ToolInputError(`'${idOrKey}'에 해당하는 엔티티를 찾지 못했습니다. compare_brand_consensus로 브랜드명을 먼저 확인해 보세요.`);
        id = found.id;
        if (found.note) notes.push(found.note);
        r = await client.get<EntityHistoryResponse>(
          `/entities/${encodeURIComponent(id)}/history`,
          { language, weeks },
          { fallback: () => fallbackEntityHistory(id, language, weeks) }
        );
      } else throw e;
    }
    const d = r.data;
    const categories = (d.categories || []).map((c) => {
      const pts = [...c.points].sort((a, b) => a.week_start.localeCompare(b.week_start)).slice(-weeks);
      const latest = pts[pts.length - 1] ?? null;
      const prev = pts[pts.length - 2] ?? null;
      const first = pts[0] ?? null;
      const ranks = pts.map((p) => p.rank);
      let biggest_move: { week_start: string; from_rank: number; to_rank: number; delta: number } | null = null;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        if (majorGroup(a.methodology_version) !== majorGroup(b.methodology_version)) continue;
        const delta = a.rank - b.rank;
        if (!biggest_move || Math.abs(delta) > Math.abs(biggest_move.delta)) {
          biggest_move = { week_start: b.week_start, from_rank: a.rank, to_rank: b.rank, delta };
        }
      }
      const breaks: string[] = [];
      for (let i = 1; i < pts.length; i++) {
        if (majorGroup(pts[i - 1].methodology_version) !== majorGroup(pts[i].methodology_version)) breaks.push(pts[i].week_start);
      }
      const delta_period = first && latest ? first.rank - latest.rank : null;
      return {
        category: slimCategoryRef(c.category),
        latest: latest ? { week_start: latest.week_start, rank: latest.rank, total: latest.total, methodology_version: latest.methodology_version } : null,
        previous: prev ? { week_start: prev.week_start, rank: prev.rank, total: prev.total } : null,
        first: first ? { week_start: first.week_start, rank: first.rank, total: first.total } : null,
        delta_last_week: prev && latest ? prev.rank - latest.rank : null,
        delta_period,
        best_rank: ranks.length ? Math.min(...ranks) : null,
        worst_rank: ranks.length ? Math.max(...ranks) : null,
        measured_weeks: pts.length,
        trend: delta_period === null ? "flat" : delta_period > 0 ? "up" : delta_period < 0 ? "down" : "flat",
        biggest_move,
        methodology_breaks: breaks,
        series: pts.map((p) => ({ week_start: p.week_start, rank: p.rank, total: p.total })),
      };
    });
    const withDelta = categories.filter((c) => c.delta_period !== null);
    const risers = [...withDelta].filter((c) => (c.delta_period ?? 0) > 0).sort((a, b) => (b.delta_period ?? 0) - (a.delta_period ?? 0)).slice(0, 3)
      .map((c) => ({ category_key: c.category.key, category_name: c.category.name_ko || c.category.name_en, from: c.first?.rank ?? null, to: c.latest?.rank ?? null, delta_period: c.delta_period }));
    const fallers = [...withDelta].filter((c) => (c.delta_period ?? 0) < 0).sort((a, b) => (a.delta_period ?? 0) - (b.delta_period ?? 0)).slice(0, 3)
      .map((c) => ({ category_key: c.category.key, category_name: c.category.name_ko || c.category.name_en, from: c.first?.rank ?? null, to: c.latest?.rank ?? null, delta_period: c.delta_period }));

    const latestWeek = categories.map((c) => c.latest?.week_start).filter(Boolean).sort().pop() ?? null;
    const latestMv = categories.map((c) => c.latest?.methodology_version).filter(Boolean).pop() ?? null;
    return {
      language,
      source_url: sourceUrl.entity(language, d.entity.slug),
      results: [r as ApiResult<unknown>],
      edition: latestWeek,
      methodology_version: latestMv,
      notes,
      payload: {
        mode: "entity_history",
        query: { target_type, id_or_key: idOrKey, resolved_entity_id: d.entity.id, language, weeks },
        entity: { id: d.entity.id, slug: d.entity.slug, name: d.entity.name },
        weeks_requested: weeks,
        categories,
        movers: { risers, fallers },
      },
    };
  }

  // category mode
  let key = idOrKey;
  let r: ApiResult<CategoryHistoryResponse>;
  try {
    r = await client.get<CategoryHistoryResponse>(
      `/categories/${encodeURIComponent(key)}/history`,
      { language, weeks, top },
      { fallback: () => fallbackCategoryHistory(key, language) }
    );
  } catch (e) {
    if (e instanceof GenRankApiError && (e.status === 404 || e.code === "NOT_FOUND")) {
      const found = await resolveCategoryKey(client, idOrKey, language);
      if (!found) throw new ToolInputError(`'${idOrKey}'에 해당하는 카테고리를 찾지 못했습니다. get_category_rankings로 카테고리 키를 확인해 보세요.`);
      key = found.key;
      if (found.note) notes.push(found.note);
      r = await client.get<CategoryHistoryResponse>(
        `/categories/${encodeURIComponent(key)}/history`,
        { language, weeks, top },
        { fallback: () => fallbackCategoryHistory(key, language) }
      );
    } else throw e;
  }
  const d = r.data;
  const weekList = [...d.weeks].sort((a, b) => a.week_start.localeCompare(b.week_start));
  const weekStarts = weekList.map((w) => w.week_start);
  const entityMap = new Map(d.entities.map((e) => [e.id, e]));
  const pointsByEntity = new Map<string, Map<string, { rank: number; score: number }>>();
  for (const p of d.points) {
    let m = pointsByEntity.get(p.entity_id);
    if (!m) {
      m = new Map();
      pointsByEntity.set(p.entity_id, m);
    }
    m.set(p.week_start, { rank: p.rank, score: p.score });
  }
  const entities = d.entities.map((e) => {
    const m = pointsByEntity.get(e.id) || new Map();
    const series = weekStarts.map((w) => {
      const pt = m.get(w);
      return pt ? { week_start: w, rank: pt.rank, score: round4(pt.score) } : { week_start: w, rank: null as number | null, score: null as number | null };
    });
    const measured = series.filter((s) => s.rank !== null);
    const first = measured[0] ?? null;
    const latest = measured[measured.length - 1] ?? null;
    const prevWeekIdx = latest ? weekStarts.indexOf((latest as { week_start: string }).week_start) - 1 : -1;
    const prevPt = prevWeekIdx >= 0 ? m.get(weekStarts[prevWeekIdx]) : undefined;
    const spikes: { week_start: string; from_rank: number | null; to_rank: number | null; delta: number | null; kind: "rise" | "fall" | "new" | "out" }[] = [];
    for (let i = 1; i < series.length; i++) {
      const a = series[i - 1];
      const b = series[i];
      if (a.rank !== null && b.rank !== null) {
        const delta = a.rank - b.rank;
        if (Math.abs(delta) >= SPIKE_MIN) spikes.push({ week_start: b.week_start, from_rank: a.rank, to_rank: b.rank, delta, kind: delta > 0 ? "rise" : "fall" });
      }
    }
    const delta_period = first && latest ? (first.rank as number) - (latest.rank as number) : null;
    return {
      id: e.id,
      slug: e.slug,
      name: e.name,
      current_rank: e.current_rank,
      latest: latest ? { week_start: latest.week_start, rank: latest.rank } : null,
      first: first ? { week_start: first.week_start, rank: first.rank } : null,
      delta_period,
      delta_last_week: prevPt && latest ? prevPt.rank - (latest.rank as number) : null,
      best_rank: measured.length ? Math.min(...measured.map((x) => x.rank as number)) : null,
      worst_rank: measured.length ? Math.max(...measured.map((x) => x.rank as number)) : null,
      measured_weeks: measured.length,
      trend: delta_period === null ? "flat" : delta_period > 0 ? "up" : delta_period < 0 ? "down" : "flat",
      spikes,
      series,
    };
  });
  entities.sort((a, b) => (a.latest?.rank ?? 999) - (b.latest?.rank ?? 999));

  const moversBase = entities.filter((e) => e.delta_period !== null);
  const risers = [...moversBase].filter((e) => (e.delta_period ?? 0) > 0).sort((a, b) => (b.delta_period ?? 0) - (a.delta_period ?? 0)).slice(0, 5)
    .map((e) => ({ name: e.name, slug: e.slug, from_rank: e.first?.rank ?? null, to_rank: e.latest?.rank ?? null, delta_period: e.delta_period }));
  const fallers = [...moversBase].filter((e) => (e.delta_period ?? 0) < 0).sort((a, b) => (a.delta_period ?? 0) - (b.delta_period ?? 0)).slice(0, 5)
    .map((e) => ({ name: e.name, slug: e.slug, from_rank: e.first?.rank ?? null, to_rank: e.latest?.rank ?? null, delta_period: e.delta_period }));
  const spikes = entities
    .flatMap((e) => e.spikes.map((s) => ({ name: e.name, slug: e.slug, week_start: s.week_start, from_rank: s.from_rank, to_rank: s.to_rank, delta: s.delta, kind: s.kind })))
    .sort((a, b) => Math.abs(b.delta ?? 0) - Math.abs(a.delta ?? 0))
    .slice(0, 10);

  const breaks: string[] = [];
  for (let i = 1; i < weekList.length; i++) {
    if (majorGroup(weekList[i - 1].methodology_version) !== majorGroup(weekList[i].methodology_version)) breaks.push(weekList[i].week_start);
  }
  const latestWeek = weekList[weekList.length - 1];
  return {
    language,
    source_url: sourceUrl.category(language, d.category.key),
    results: [r as ApiResult<unknown>],
    edition: latestWeek?.week_start ?? null,
    methodology_version: latestWeek?.methodology_version ?? null,
    notes,
    payload: {
      mode: "category_history",
      query: { target_type, id_or_key: idOrKey, resolved_category_key: d.category.key, language, weeks, top },
      category: slimCategoryRef(d.category),
      weeks: weekList,
      methodology_breaks: breaks,
      entities,
      movers: { risers, fallers, spikes },
    },
  };
}

// =====================================================================
// 4. get_citation_evidence
// =====================================================================

export async function hCitationEvidence(client: GenRankClient, args: Record<string, unknown>): Promise<HandlerOutput> {
  const language = getLang(args);
  const slug = getStr(args, "slug");
  const categoryKey = getStr(args, "category_key");
  const week = weekDate(getStr(args, "week"));
  const limit = getInt(args, "limit", 10, 1, 50);
  if (!slug && !categoryKey) throw new ToolInputError("slug(질문 슬러그, 예: food-softdrinks-best-zero-soda) 또는 category_key(예: products-food-softdrinks) 중 하나가 필요합니다.");

  if (slug) {
    const r = await client.get<QuestionResultsResponse>(
      `/questions/${encodeURIComponent(slug)}/results`,
      { language, ...(week ? { week } : {}) },
      { fallback: () => fallbackQuestionResults(slug, language) }
    );
    const d = r.data;
    const modelMap = new Map(d.models.map((m) => [m.model_id, m]));
    const answers = (d.responses || []).map((resp) => {
      const m = modelMap.get(resp.model_id);
      const text = resp.response_text || "";
      const excerpt = text.replace(/\s+/g, " ").trim().slice(0, 420);
      const cits = (resp.citations || []).map((c) => ({ url: c.url, domain: c.domain, title: c.title || "", type: c.type ?? null }));
      return {
        model_id: resp.model_id,
        model_name: m?.name || modelDisplayName(resp.model_id),
        provider: m?.provider ?? null,
        weight: m?.weight ?? null,
        status: resp.status,
        measured_at: resp.measured_at,
        route: resp.route,
        excerpt,
        response_text: text,
        ranked_entities: (resp.entities || []).slice(0, 6).map((e) => ({ rank: e.rank, name: e.name, slug: e.slug })),
        citations: cits,
        citation_count: cits.length,
        domain_count: new Set(cits.map((c) => c.domain)).size,
      };
    });

    // aggregate domains across models
    const domainAgg = new Map<string, { domain: string; models: string[]; responses: number; citations: number; types: Set<string>; urls: { url: string; title: string; models: string[] }[] }>();
    const typeCount = new Map<string, number>();
    for (const a of answers) {
      const seenInModel = new Set<string>();
      for (const c of a.citations) {
        let e = domainAgg.get(c.domain);
        if (!e) {
          e = { domain: c.domain, models: [], responses: 0, citations: 0, types: new Set(), urls: [] };
          domainAgg.set(c.domain, e);
        }
        e.citations += 1;
        if (c.type) {
          e.types.add(c.type);
          typeCount.set(c.type, (typeCount.get(c.type) ?? 0) + 1);
        }
        if (!seenInModel.has(c.domain)) {
          seenInModel.add(c.domain);
          e.responses += 1;
          if (!e.models.includes(a.model_name)) e.models.push(a.model_name);
        }
        const u = e.urls.find((x) => x.url === c.url);
        if (u) {
          if (!u.models.includes(a.model_name)) u.models.push(a.model_name);
        } else if (e.urls.length < 3) {
          e.urls.push({ url: c.url, title: c.title, models: [a.model_name] });
        }
      }
    }
    const domains = [...domainAgg.values()]
      .map((e) => ({ domain: e.domain, type: [...e.types][0] ?? null, citations: e.citations, responses: e.responses, models: e.models, model_count: e.models.length, urls: e.urls }))
      .sort((a, b) => b.responses - a.responses || b.citations - a.citations)
      .slice(0, Math.max(limit, 1));
    const totalTyped = [...typeCount.values()].reduce((s, n) => s + n, 0);
    const types = [...typeCount.entries()].map(([type, count]) => ({ type, citations: count, share: totalTyped ? round4(count / totalTyped) : null })).sort((a, b) => b.citations - a.citations);

    // top entities across the 6 model answers (that week)
    const entAgg = new Map<string, { name: string; slug: string; mentions: number; rankSum: number; best_rank: number }>();
    for (const resp of d.responses || []) {
      for (const e of resp.entities || []) {
        const a = entAgg.get(e.id) || { name: e.name, slug: e.slug, mentions: 0, rankSum: 0, best_rank: 999 };
        a.mentions += 1;
        a.rankSum += e.rank;
        a.best_rank = Math.min(a.best_rank, e.rank);
        entAgg.set(e.id, a);
      }
    }
    const top_entities = [...entAgg.values()]
      .map((a) => ({ name: a.name, slug: a.slug, mentions: a.mentions, best_rank: a.best_rank, mean_rank: round2(a.rankSum / a.mentions) }))
      .sort((x, y) => y.mentions - x.mentions || x.mean_rank - y.mean_rank)
      .slice(0, 10);

    // 4-week inclusion from cells_4w (trimmed in fallback snapshot)
    const entNames = new Map((d.entities || []).map((e) => [e.id, e]));
    const inc = new Map<string, { mentions: number; trials: number }>();
    if (d.cells_4w?.cells?.length) {
      // trials repeat per model; take max trials per model then sum across the models present
      const trialsByModel = new Map<string, number>();
      for (const c of d.cells_4w.cells) trialsByModel.set(c.model_id, Math.max(trialsByModel.get(c.model_id) ?? 0, c.trials));
      const totalTrials = [...trialsByModel.values()].reduce((s, n) => s + n, 0);
      for (const c of d.cells_4w.cells) {
        const a = inc.get(c.entity_id) || { mentions: 0, trials: totalTrials };
        a.mentions += c.mentions;
        inc.set(c.entity_id, a);
      }
    }
    const inclusion_top = [...inc.entries()]
      .map(([eid, a]) => ({ id: eid, name: entNames.get(eid)?.name ?? eid, slug: entNames.get(eid)?.slug ?? null, mentions_4w: a.mentions, trials_4w: a.trials, inclusion_rate_4w: a.trials ? round4(a.mentions / a.trials) : null }))
      .sort((x, y) => y.mentions_4w - x.mentions_4w)
      .slice(0, 12);

    return {
      language,
      source_url: sourceUrl.question(language, d.question.slug),
      results: [r as ApiResult<unknown>],
      edition: d.week_start ?? d.meta?.week_start ?? null,
      methodology_version: d.methodology_version ?? d.meta?.methodology_version ?? null,
      payload: {
        mode: "question",
        query: { slug, category_key: null, language, week: week ?? null, limit },
        question: {
          id: d.question.id,
          slug: d.question.slug,
          text: d.question.text,
          status: d.question.status,
          intent: d.question.intent ?? null,
          topic: d.question.topic ?? null,
          categories: d.question.categories ?? [],
          source_url: sourceUrl.question(language, d.question.slug),
        },
        week_start: d.week_start,
        methodology_version: d.methodology_version,
        models: d.models.map((m) => ({ model_id: m.model_id, name: m.name, provider: m.provider, weight: m.weight, web_search: m.web_search, collection: m.collection })),
        answers,
        domains,
        types,
        top_entities,
        inclusion_top,
        cells_4w_window: d.cells_4w ? { from_week: d.cells_4w.from_week, to_week: d.cells_4w.to_week, trimmed: !!d.cells_4w.trimmed } : null,
      },
    };
  }

  // category citations
  const r = await client.get<CategoryCitationsResponse>(
    `/categories/${encodeURIComponent(categoryKey!)}/citations`,
    { language, limit, urls: 3, ...(week ? { week } : {}) },
    { fallback: () => fallbackCitations(categoryKey!, language, limit) }
  );
  const d = r.data;
  const totalAnswers = (d.answers || []).reduce((s, a) => s + (a.answers || 0), 0);
  const totalCited = (d.answers || []).reduce((s, a) => s + (a.cited_answers || 0), 0);
  const answers = (d.answers || []).map((a) => ({
    model_id: a.model_id,
    name: modelDisplayName(a.model_id),
    asked: a.asked,
    answers: a.answers,
    cited_answers: a.cited_answers,
    citation_rate: a.answers ? round4(a.cited_answers / a.answers) : null,
  }));
  const domains = (d.domains || []).map((dom) => ({
    domain: dom.domain,
    type: dom.type,
    responses: dom.responses,
    questions: dom.questions,
    models: dom.models,
    share_of_answers: totalAnswers ? round4(dom.responses / totalAnswers) : null,
    urls: (dom.urls || []).map((u) => ({ url: u.url, title: u.title, responses: u.responses })),
  }));
  const typeRows = (d.types || []).map((t) => ({
    type: t.type,
    responses: (t.by_model || []).reduce((s, m) => s + (m.responses || 0), 0),
  }));
  const typeTotal = typeRows.reduce((s, t) => s + t.responses, 0);
  const types = typeRows.map((t) => ({ type: t.type, responses: t.responses, share: typeTotal ? round4(t.responses / typeTotal) : null })).sort((a, b) => b.responses - a.responses);

  return {
    language,
    source_url: sourceUrl.category(language, d.category.key),
    results: [r as ApiResult<unknown>],
    edition: d.week_start ?? d.meta?.week_start ?? null,
    methodology_version: d.meta?.methodology_version ?? null,
    payload: {
      mode: "category",
      query: { slug: null, category_key: d.category.key, language, week: week ?? null, limit },
      category: slimCategoryRef(d.category),
      week_start: d.week_start,
      weeks: (d.weeks || []).slice(0, 6),
      totals: { answers: totalAnswers, cited_answers: totalCited, citation_rate: totalAnswers ? round4(totalCited / totalAnswers) : null, domains_listed: d.domains?.length ?? 0 },
      answers,
      domains,
      types,
    },
  };
}

// =====================================================================
// 5. explore_comention_graph
// =====================================================================

export async function hComentionGraph(client: GenRankClient, args: Record<string, unknown>): Promise<HandlerOutput> {
  const language = getLang(args);
  const target_type = getEnum(args, "target_type", ["entity", "category"] as const);
  const idOrKey = requireStr(args, "id_or_key", "entity면 엔티티 id/slug(예: 컴포즈커피), category면 카테고리 키(예: products-food-softdrinks)입니다.");
  const scope = getEnum(args, "scope", ["national", "regional"] as const, "national");
  const limit = getInt(args, "limit", 20, 1, 100);
  const notes: string[] = [];

  if (target_type === "entity") {
    let id = idOrKey;
    let r: ApiResult<EntityGraphResponse>;
    try {
      r = await client.get<EntityGraphResponse>(
        `/entities/${encodeURIComponent(id)}/graph`,
        { language, scope, limit },
        { fallback: () => fallbackEntityGraph(id, language, limit) }
      );
    } catch (e) {
      if (e instanceof GenRankApiError && (e.status === 404 || e.code === "NOT_FOUND")) {
        const found = await resolveEntityId(client, idOrKey, language);
        if (!found) throw new ToolInputError(`'${idOrKey}'에 해당하는 엔티티를 찾지 못했습니다. compare_brand_consensus로 브랜드명을 먼저 확인해 보세요.`);
        id = found.id;
        if (found.note) notes.push(found.note);
        r = await client.get<EntityGraphResponse>(
          `/entities/${encodeURIComponent(id)}/graph`,
          { language, scope, limit },
          { fallback: () => fallbackEntityGraph(id, language, limit) }
        );
      } else throw e;
    }
    const d = r.data;
    const co = (d.co_mentions || []).slice(0, limit);
    const topAnswers = co.length ? co[0].answers : 1;
    const nodes = [
      { id: d.entity.id, slug: d.entity.slug, name: d.entity.name, relation: "self" },
      ...co.map((c) => ({ id: c.id, slug: c.slug, name: c.name, relation: "co_mention", answers: c.answers, questions: c.questions, surfaces: c.surfaces, relative_strength: round4(c.answers / Math.max(1, topAnswers)) })),
    ];
    const edges = co.map((c) => ({ source: d.entity.id, source_name: d.entity.name, target: c.id, target_name: c.name, weight: c.answers, questions: c.questions, surfaces: c.surfaces }));
    const sources = (d.sources || []).slice(0, 12);
    const typeAgg = new Map<string, number>();
    for (const s of sources) typeAgg.set(s.type, (typeAgg.get(s.type) ?? 0) + s.answers);
    const source_types = [...typeAgg.entries()].map(([type, answers]) => ({ type, answers })).sort((a, b) => b.answers - a.answers);
    return {
      language,
      source_url: sourceUrl.entity(language, d.entity.slug),
      results: [r as ApiResult<unknown>],
      edition: d.meta?.week_start ?? null,
      methodology_version: d.meta?.methodology_version ?? null,
      notes,
      payload: {
        mode: "entity_graph",
        query: { target_type, id_or_key: idOrKey, resolved_entity_id: d.entity.id, language, scope: d.scope || scope, limit },
        entity: { id: d.entity.id, slug: d.entity.slug, name: d.entity.name, source_url: sourceUrl.entity(language, d.entity.slug) },
        scope: d.scope || scope,
        window: d.window,
        nodes,
        edges,
        key_competitors: co.slice(0, 8).map((c, i) => ({ rank: i + 1, name: c.name, slug: c.slug, answers: c.answers, questions: c.questions, surfaces: c.surfaces })),
        sources,
        source_types,
      },
    };
  }

  // category graph
  let key = idOrKey;
  let r: ApiResult<CategoryGraphResponse>;
  const nodeCount = Math.max(5, Math.min(100, limit));
  try {
    r = await client.get<CategoryGraphResponse>(
      `/categories/${encodeURIComponent(key)}/graph`,
      { language, nodes: nodeCount, domains: 10 },
      { fallback: () => fallbackCategoryGraph(key, language) }
    );
  } catch (e) {
    if (e instanceof GenRankApiError && (e.status === 404 || e.code === "NOT_FOUND")) {
      const found = await resolveCategoryKey(client, idOrKey, language);
      if (!found) throw new ToolInputError(`'${idOrKey}'에 해당하는 카테고리를 찾지 못했습니다. get_category_rankings로 카테고리 키를 확인해 보세요.`);
      key = found.key;
      if (found.note) notes.push(found.note);
      r = await client.get<CategoryGraphResponse>(
        `/categories/${encodeURIComponent(key)}/graph`,
        { language, nodes: nodeCount, domains: 10 },
        { fallback: () => fallbackCategoryGraph(key, language) }
      );
    } else throw e;
  }
  const d = r.data;
  const nameById = new Map(d.nodes.map((n) => [n.id, n.name]));
  const edges = [...(d.edges || [])]
    .sort((a, b) => b.answers - a.answers)
    .map((e) => ({ a: e.a, b: e.b, a_name: nameById.get(e.a) ?? e.a, b_name: nameById.get(e.b) ?? e.b, answers: e.answers, questions: e.questions, surfaces: e.surfaces }));
  const nodes = [...(d.nodes || [])].sort((a, b) => a.rank - b.rank);
  const domainTypes = new Map<string, number>();
  for (const s of d.sources?.domains || []) domainTypes.set(s.type, (domainTypes.get(s.type) ?? 0) + s.answers);
  const source_types = [...domainTypes.entries()].map(([type, answers]) => ({ type, answers })).sort((a, b) => b.answers - a.answers);
  return {
    language,
    source_url: sourceUrl.category(language, d.category.key),
    results: [r as ApiResult<unknown>],
    edition: d.window?.to_week ?? d.meta?.week_start ?? null,
    methodology_version: d.meta?.methodology_version ?? null,
    notes,
    payload: {
      mode: "category_graph",
      query: { target_type, id_or_key: idOrKey, resolved_category_key: d.category.key, language, limit: nodeCount },
      category: slimCategoryRef(d.category),
      window: d.window,
      nodes,
      edges: edges.slice(0, 40),
      key_competitors: edges.slice(0, 8).map((e, i) => ({ rank: i + 1, a: e.a_name, b: e.b_name, answers: e.answers, questions: e.questions, surfaces: e.surfaces })),
      sources: {
        domains: (d.sources?.domains || []).slice(0, 10),
        entities: (d.sources?.entities || []).slice(0, 10),
        links: [...(d.sources?.links || [])].sort((x, y) => y.answers - x.answers).slice(0, 10).map((l) => ({ domain: l.domain, entity: nameById.get(l.entity_id) ?? l.entity_id, answers: l.answers })),
      },
      source_types,
    },
  };
}

// =====================================================================
// 6. compare_regions
// =====================================================================

function summarizeRegionCoverage(raw: RegionsResponse, language: Language, categoryKey: string): RegionCoverage {
  const by_level = { sido: 0, sigungu: 0, district: 0 } as Record<string, number>;
  const withLeaf: { r: RegionsResponse["regions"][number]; l: { key: string; published: boolean; weeks_measured: number } }[] = [];
  for (const r of raw.regions || []) {
    if (r.level in by_level) by_level[r.level] += 1;
    const leaf = (r.leaves || []).find((l) => l.key === categoryKey);
    if (leaf) withLeaf.push({ r, l: leaf });
  }
  withLeaf.sort((a, b) => b.l.weeks_measured - a.l.weeks_measured || String(a.r.name_en || a.r.name_ko || "").localeCompare(String(b.r.name_en || b.r.name_ko || "")));
  const nameOf = (r: RegionsResponse["regions"][number]) => (language === "ko" ? r.name_ko || r.name_en : r.name_en || r.name_ko) || r.slug;
  return {
    language,
    regions_total: (raw.regions || []).length,
    by_level: { sido: by_level.sido, sigungu: by_level.sigungu, district: by_level.district },
    category_key: categoryKey,
    regions_with_category_leaf: withLeaf.length,
    published_leaves: withLeaf.filter((x) => x.l.published).length,
    max_weeks_measured: withLeaf.reduce((m, x) => Math.max(m, x.l.weeks_measured || 0), 0),
    top_regions: withLeaf.slice(0, 6).map((x) => ({ slug: x.r.slug, name: nameOf(x.r), level: x.r.level, weeks_measured: x.l.weeks_measured, published: !!x.l.published })),
  };
}

export async function hCompareRegions(client: GenRankClient, args: Record<string, unknown>): Promise<HandlerOutput> {
  const categoryKeyArg = getStr(args, "category_key");
  const query = getStr(args, "query");
  const limit = getInt(args, "limit", 5, 1, 100);
  const rawRegions = getList(args, "regions");
  const regions: Language[] = [];
  for (const r of rawRegions.length ? rawRegions : ["ko", "en"]) {
    const l = r.toLowerCase();
    if (l !== "ko" && l !== "en") throw new ToolInputError("regions는 'ko'와 'en'만 지원합니다. (예: regions=ko,en)");
    if (!regions.includes(l)) regions.push(l);
  }
  if (!categoryKeyArg && !query) throw new ToolInputError("category_key(예: software-entertainment-videostreaming) 또는 query(카테고리 검색어, 예: 스트리밍)가 필요합니다.");

  const results: ApiResult<unknown>[] = [];
  const notes: string[] = [];
  let partial = false;
  let catKey = categoryKeyArg || "";
  let categoryFromQuery: string | null = null;

  if (!catKey) {
    const sr = await client.get<CategoriesResponse>(
      `/categories`,
      { language: "ko", q: query, limit: 10 },
      { fallback: () => fallbackCategorySearch(query!, "ko", 10) }
    );
    results.push(sr as ApiResult<unknown>);
    const best = pickBestCategory(sr.data.categories, query!, { requireBrands: true });
    if (!best) throw new ToolInputError(`'${query}'에 맞는 측정된 카테고리를 찾지 못했습니다. get_category_rankings로 카테고리를 먼저 검색해 보세요.`);
    catKey = best.key;
    categoryFromQuery = query!;
  }

  const comparisons: {
    region: Language;
    label: string;
    cadence: string;
    cadence_label: string;
    week_start: string;
    previous_week: string | null;
    methodology_version: string;
    total: number;
    source_url: string;
    rankings: { rank: number; id: string; slug: string; name: string; score: number; previous_rank: number | null; delta: number | null; change: string; source_url: string }[];
  }[] = [];
  let categoryRef: CategoryRef | null = null;

  for (const lang of regions) {
    const rr = await client.get<CategoryRankingsResponse>(
      `/categories/${encodeURIComponent(catKey)}/rankings`,
      { language: lang, limit },
      { fallback: () => fallbackCategoryRankings(catKey, lang, limit) }
    );
    results.push(rr as ApiResult<unknown>);
    const d = rr.data;
    categoryRef = categoryRef || d.category;
    comparisons.push({
      region: lang,
      label: LANGUAGE_LABEL[lang],
      cadence: lang === "ko" ? "weekly" : "monthly",
      cadence_label: LANGUAGE_CADENCE[lang],
      week_start: d.week_start,
      previous_week: d.previous_week ?? null,
      methodology_version: d.methodology_version,
      total: d.total,
      source_url: sourceUrl.category(lang, d.category.key),
      rankings: d.rankings.slice(0, limit).map((x) => ({
        rank: x.rank,
        id: x.id,
        slug: x.slug,
        name: x.name,
        score: round4(x.score),
        previous_rank: x.previous_rank ?? null,
        delta: x.previous_rank === null || x.previous_rank === undefined ? null : x.previous_rank - x.rank,
        change: changeDir(x.previous_rank, x.rank),
        source_url: sourceUrl.entity(lang, x.slug),
      })),
    });
  }

  // ---- regional index coverage from GET /regions (cached 5 min) ----
  const coverage: Record<string, RegionCoverage | null> = {};
  for (const lang of regions) {
    try {
      const reg = await client.get<RegionsResponse>(
        `/regions`,
        { language: lang },
        { fallback: () => ({ meta: {}, regions: [] }) as RegionsResponse }
      );
      if (reg.fallback) {
        coverage[lang] = fallbackRegionCoverage(lang, catKey);
      } else {
        coverage[lang] = summarizeRegionCoverage(reg.data, lang, catKey);
        results.push(reg as ApiResult<unknown>);
      }
    } catch {
      partial = true;
      coverage[lang] = fallbackRegionCoverage(lang, catKey);
      notes.push(`지역 인덱스(/regions, ${lang})를 불러오지 못해 커버리지를 생략했습니다.`);
    }
  }

  // ---- ko vs en comparison ----
  const normName = (s: string) => (s || "").toLowerCase().replace(/[\s+·._\-()]/g, "");
  const ko = comparisons.find((c) => c.region === "ko") ?? null;
  const en = comparisons.find((c) => c.region === "en") ?? null;
  let common_brands: { name: string; ko_name: string; en_name: string; ko_rank: number; en_rank: number; rank_gap: number }[] = [];
  let only_in: { ko: string[]; en: string[] } = { ko: [], en: [] };
  if (ko && en) {
    const enByNorm = new Map(en.rankings.map((r) => [normName(r.name), r]));
    const matchedEn = new Set<string>();
    for (const k of ko.rankings) {
      const e = enByNorm.get(normName(k.name));
      if (e) {
        matchedEn.add(normName(k.name));
        common_brands.push({ name: k.name, ko_name: k.name, en_name: e.name, ko_rank: k.rank, en_rank: e.rank, rank_gap: k.rank - e.rank });
      }
    }
    common_brands.sort((a, b) => a.ko_rank - b.ko_rank);
    only_in = {
      ko: ko.rankings.filter((r) => !enByNorm.has(normName(r.name))).map((r) => r.name),
      en: en.rankings.filter((r) => !matchedEn.has(normName(r.name))).map((r) => r.name),
    };
  }
  const mvKo = ko?.methodology_version ?? null;
  const mvEn = en?.methodology_version ?? null;
  if (mvKo && mvEn && mvKo !== mvEn) {
    notes.push(`지역별 방법론 버전이 다릅니다(ko v${mvKo} · ${ko?.week_start}, en v${mvEn} · ${en?.week_start}). en은 월간 에디션이라 주기가 달라 순위 차이를 읽을 때 참고하세요.`);
  }

  const top = { ko: ko?.rankings[0]?.name ?? null, en: en?.rankings[0]?.name ?? null };
  return {
    language: (regions[0] ?? "ko") as Language,
    source_url: sourceUrl.category((regions[0] ?? "ko") as Language, catKey),
    results,
    edition: ko?.week_start ?? comparisons[0]?.week_start ?? null,
    methodology_version: mvKo ?? comparisons[0]?.methodology_version ?? null,
    notes,
    partial,
    payload: {
      mode: "region_comparison",
      query: { category_key: catKey, category_from_query: categoryFromQuery, regions, limit },
      category: categoryRef ? slimCategoryRef(categoryRef) : { key: catKey },
      comparisons,
      common_brands,
      only_in,
      regional_coverage: coverage,
      summary: {
        top,
        same_top: !!(top.ko && top.en && normName(top.ko) === normName(top.en)),
        overlap_count: common_brands.length,
        note: "이름이 같은 브랜드만 공통 브랜드로 매칭합니다(한국어명과 영어명은 별개로 표시).",
      },
    },
  };
}

export const HANDLERS: Record<string, (client: GenRankClient, args: Record<string, unknown>) => Promise<HandlerOutput>> = {
  get_category_rankings: hCategoryRankings,
  compare_brand_consensus: hCompareBrandConsensus,
  get_brand_history_trends: hBrandHistoryTrends,
  get_citation_evidence: hCitationEvidence,
  explore_comention_graph: hComentionGraph,
  compare_regions: hCompareRegions,
};

export { MODEL_NAMES };
