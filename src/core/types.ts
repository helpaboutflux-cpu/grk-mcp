// Shared TypeScript types for grk-mcp.

import type { Language } from "./constants";

// ---------- upstream (GenRank API v2) shapes — pragmatic partial types ----------

export interface ApiMeta {
  api_version?: string;
  language?: string;
  scope?: string;
  region_id?: string | null;
  methodology_version?: string | null;
  week_start?: string | null;
  measured_at?: string | null;
  generated_at?: string | null;
}

export interface CategoryRef {
  key: string;
  name_ko?: string;
  name_en?: string;
  name_ja?: string | null;
  level?: number;
  geo_mode?: string | null;
}

export interface RankingRow {
  id: string;
  slug: string;
  name: string;
  rank: number;
  score: number;
  previous_rank: number | null;
}

export interface CategoryRankingsResponse {
  meta: ApiMeta;
  category: CategoryRef;
  week_start: string;
  previous_week: string | null;
  methodology_version: string;
  total: number;
  offset: number;
  rankings: RankingRow[];
}

export interface CategoryListRow extends CategoryRef {
  parent_key?: string | null;
  questions?: number;
  regional_questions?: number;
  brands?: number;
  leaders?: { id: string; slug: string; name: string; score: number }[] | null;
  match?: { kind: string; score: number } | null;
}

export interface CategoriesResponse {
  meta: ApiMeta;
  total: number;
  categories: CategoryListRow[];
}

export interface CategoryHistoryResponse {
  meta: ApiMeta;
  category: CategoryRef;
  weeks: { week_start: string; methodology_version: string | null }[];
  entities: { id: string; slug: string; name: string; current_rank: number }[];
  points: { week_start: string; entity_id: string; rank: number; score: number }[];
}

export interface MatrixSurface {
  model_id: string;
  name: string;
  role: string;
  weight: number;
}

export interface MatrixCell {
  model_id: string;
  trials: number;
  mentions: number;
}

export interface MatrixRow {
  id: string;
  slug: string;
  name: string;
  rank: number | null;
  pinned?: boolean;
  cells: MatrixCell[];
  total: { trials: number; mentions: number };
}

export interface CategoryMatrixResponse {
  meta: ApiMeta;
  category: CategoryRef;
  window: { from_week: string; to_week: string };
  surfaces: MatrixSurface[];
  rows: MatrixRow[];
}

export interface CategoryCitationsResponse {
  meta: ApiMeta;
  category: CategoryRef;
  week_start: string | null;
  weeks: string[];
  answers: { model_id: string; asked: number; answers: number; cited_answers: number }[];
  types: {
    type: string;
    by_model: { model_id: string; responses: number; questions: number; answers: number }[];
  }[];
  domains: {
    domain: string;
    type: string;
    responses: number;
    questions: number;
    models: number;
    by_model?: { model_id: string; responses: number; questions: number; answers: number }[];
    urls: { url: string; title: string; responses: number }[];
  }[];
}

export interface EntitySearchEntity {
  id: string;
  slug: string;
  name: string;
  type?: string;
  aliases?: string[];
  website?: string | null;
  region_id?: string | null;
  parent_entity_id?: string | null;
  categories?: CategoryRef[];
  score_summary?: {
    inclusion_rate_4w: number;
    trials_4w: number;
    mentions_4w: number;
    questions: number;
  };
  match?: { kind: string; score: number };
}

export interface EntitySearchResponse {
  meta: ApiMeta;
  entities: EntitySearchEntity[];
}

export interface EntityOverviewResponse {
  meta: ApiMeta;
  entity: EntitySearchEntity & { description?: string };
  categories: (CategoryRef & { rank: number; total: number; score: number; mentions_4w: number; questions: number })[];
  questions: {
    slug: string;
    text: string;
    status: string;
    inclusion_rate_4w: number;
    mean_rank: number | null;
    models: { model_id: string; trials: number; mentions: number; mean_rank: number | null; cited: number | null }[];
  }[];
  co_mentions: { id: string; slug: string; name: string; answers: number; questions: number; surfaces: number }[];
  sources: { domain: string; type: string; answers: number; questions: number; surfaces: number }[];
  regions: { region_id: string; region_slug?: string; category_key: string; rank: number; score: number; week_start: string }[];
  trend: {
    category: CategoryRef;
    points: { week_start: string; methodology_version: string; rank: number; total: number }[];
  }[];
  runs: { week_start: string; scope: string; status: string }[];
  partial?: string[];
}

export interface EntityHistoryResponse {
  meta: ApiMeta;
  entity: { id: string; slug: string; name: string };
  categories: {
    category: CategoryRef;
    points: { week_start: string; methodology_version: string; rank: number; total: number }[];
  }[];
}

export interface EntityGraphResponse {
  meta: ApiMeta;
  entity: { id: string; slug: string; name: string };
  scope: string;
  window: { to_week: string; weeks: number };
  co_mentions: { id: string; slug: string; name: string; answers: number; questions: number; surfaces: number }[];
  sources: { domain: string; type: string; answers: number; questions: number; surfaces: number }[];
}

export interface CategoryGraphResponse {
  meta: ApiMeta;
  category: CategoryRef;
  window: { from_week: string; to_week: string; weeks: number };
  nodes: { id: string; slug: string; name: string; rank: number; answers: number }[];
  edges: { a: string; b: string; answers: number; questions: number; surfaces: number }[];
  sources: {
    domains: { domain: string; type: string; answers: number }[];
    entities: { id: string; slug: string; name: string; rank: number }[];
    links: { domain: string; entity_id: string; answers: number }[];
  };
}

export interface QuestionResultsResponse {
  meta: ApiMeta;
  question: {
    id: string;
    slug: string;
    text: string;
    status: string;
    replaced_by?: string | null;
    region_id?: string | null;
    intent?: string | null;
    topic?: string | null;
    categories?: string[];
  };
  week_start: string;
  methodology_version: string;
  models: { model_id: string; name: string; provider: string; weight: number; web_search: boolean; collection: string }[];
  responses: {
    model_id: string;
    measured_at: string;
    week_start: string;
    route: string;
    response_text: string;
    entities: { id: string; slug: string; name: string; rank: number; role: string }[];
    citations: { url: string; domain: string; title: string; type?: string | null }[];
    status: string;
  }[];
  cells_4w: {
    from_week: string;
    to_week: string;
    cells: { model_id: string; trials: number; mentions: number; mean_rank: number | null; cited: number | null; entity_id: string }[];
    trimmed?: boolean;
    trimmed_note?: string;
  };
  entities: { id: string; slug: string; name: string }[];
}

export interface RegionsResponse {
  meta: ApiMeta;
  regions: {
    id: string;
    slug: string;
    level: string;
    parent_id: string | null;
    name_ko: string | null;
    name_en: string | null;
    name_ja?: string | null;
    aliases?: string[];
    leaves: { key: string; published: boolean; weeks_measured: number }[];
  }[];
}

export interface RegionCoverage {
  language: string;
  regions_total: number;
  by_level: { sido: number; sigungu: number; district: number };
  category_key: string;
  regions_with_category_leaf: number;
  published_leaves: number;
  max_weeks_measured: number;
  top_regions: { slug: string; name: string; level: string; weeks_measured: number; published: boolean }[];
}

// ---------- MCP tool result envelope ----------

export interface QuotaInfo {
  limit_minute?: number;
  remaining_minute?: number;
  limit_day?: number;
  remaining_day?: number;
  limit_month?: number;
  remaining_month?: number;
}

export interface ToolMeta {
  source: string; // "출처: GenRank.com"
  disclaimer: string;
  language: Language | string;
  edition: string | null; // week_start of the edition shown (YYYY-MM-DD)
  methodology_version: string | null;
  cached: boolean;
  source_url: string;
  retrieved_at: string; // ISO
  generated_at?: string | null;
  fallback?: boolean; // verified snapshot used (upstream outage / ?sim=error)
  stale?: boolean; // X-GenRank-Stale or stale cache
  stale_at?: string | null;
  simulated?: boolean; // ?sim=error
  revalidated?: boolean; // 304 If-None-Match refresh
  partial?: boolean; // some sub-requests failed
  quota?: QuotaInfo;
  upstream_requests?: number;
  notes?: string[];
}

export interface ToolExecution {
  tool: string;
  args: Record<string, unknown>;
  structured: Record<string, unknown> & { meta: ToolMeta };
  summary: string;
  meta: ToolMeta;
  ok: boolean;
  error?: { code: string; message: string };
  timing_ms?: number;
}

export interface FormField {
  name: string;
  label: string;
  type: "text" | "select" | "number" | "checkbox";
  placeholder?: string;
  options?: { value: string; label: string }[];
  defaultValue?: string;
  required?: boolean;
  help?: string;
  advanced?: boolean;
}

export interface ToolDef {
  name: string;
  title: string;
  summary: string;
  description: string;
  endpoints: string[];
  example: string;
  icon: string;
  inputSchema: Record<string, unknown>;
  formFields: FormField[];
}
