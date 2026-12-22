// MCP tool catalog (definitions, JSON schemas, presets) + executeTool orchestrator.

import type { GenRankClient, ApiResult } from "./client";
import { GenRankApiError, quotaFromHeaders } from "./client";
import {
  DISCLAIMER,
  GENRANK_HOME,
  SOURCE,
  SUPPORTED_LANGUAGES,
  type Language,
  type ToolName,
} from "./constants";
import { HANDLERS, ToolInputError } from "./handlers";
import { formatSummary } from "./format";
import type { FormField, ToolDef, ToolExecution, ToolMeta } from "./types";

const LANG_FIELD: FormField = {
  name: "language",
  label: "language (인덱스)",
  type: "select",
  options: [
    { value: "ko", label: "ko · 한국 (주간 에디션)" },
    { value: "en", label: "en · 북미 (월간 에디션)" },
  ],
  defaultValue: "ko",
  help: "한국(주간)과 북미(월간) 인덱스는 섞이지 않습니다.",
};

export const TOOLS: ToolDef[] = [
  {
    name: "get_category_rankings",
    title: "카테고리 AI 추천 순위",
    summary: "카테고리를 검색하고 AI 추천 합의 순위(Top N)를 조회합니다.",
    description:
      "GenRank.com AI 추천 합의 순위를 카테고리 단위로 조회합니다. key(카테고리 키, 예: products-food-instant) 또는 q(카테고리 검색어, 예: 라면·커피·스트리밍)로 카테고리를 찾으면 최신 에디션의 Top N 브랜드(순위·점수·전주 대비 변동)를 돌려줍니다. key와 q가 모두 없으면 카테고리 목록을 돌려줍니다. language='ko'는 한국 주간, 'en'은 북미 월간 에디션입니다. 예: '이번 주 한국 라면·간편식 AI 추천 합의 1~5위 알려줘'.",
    endpoints: ["GET /categories", "GET /categories/{key}/rankings"],
    example: "이번 주 한국 라면·간편식 AI 추천 합의 1~5위 알려줘",
    icon: "rank",
    inputSchema: {
      type: "object",
      properties: {
        key: { type: "string", description: "카테고리 키 (예: products-food-instant). 생략하고 q로 검색할 수 있습니다." },
        q: { type: "string", description: "카테고리 이름·키·질문 텍스트 검색어 (예: 라면, 커피, 스트리밍). key가 없을 때 사용" },
        language: { type: "string", enum: ["ko", "en"], default: "ko", description: "ko=한국(주간), en=북미(월간). 기본 ko" },
        week: { type: "string", description: "에디션 주 시작일 YYYY-MM-DD (일요일). 생략 시 최신 에디션" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 10, description: "순위 개수 1~100 (기본 10)" },
      },
    },
    formFields: [
      { name: "key", label: "key · 카테고리 키", type: "text", placeholder: "products-food-instant", help: "비우고 q로 검색하거나 둘 다 비우면 카테고리 목록을 봅니다." },
      { name: "q", label: "q · 카테고리 검색어", type: "text", placeholder: "라면" },
      LANG_FIELD,
      { name: "limit", label: "limit · 순위 개수", type: "number", defaultValue: "5", help: "1~100 (기본 10)" },
      { name: "week", label: "week · 에디션 (선택)", type: "text", placeholder: "YYYY-MM-DD", advanced: true, help: "예: 2026-12-13. 생략 시 최신 에디션" },
    ],
  },
  {
    name: "compare_brand_consensus",
    title: "브랜드 6개 AI 합의 매트릭스",
    summary: "한 브랜드가 6개 AI에서 얼마나 언급·추천되는지 비교합니다.",
    description:
      "브랜드명(또는 도메인)으로 엔티티를 찾아 6개 AI 서비스별 언급(mentions)·시도(trials) 매트릭스와 합의도(몇 개 AI가 언급했는지, 1순위권 편중 여부)를 분석합니다. category_key를 주면 그 카테고리의 4주 매트릭스에 브랜드를 고정(pin)해 상위 경쟁 브랜드와 나란히 비교합니다(생략 시 가장 순위가 높은 카테고리 자동 선택). region_id를 주면 지역 인덱스로 스코프합니다(매트릭스는 국가 단위 전용). 예: '컴포즈커피는 6개 AI 중 몇 곳이 1순위로 추천하고 있어?'.",
    endpoints: ["GET /entities/search", "GET /entities/{id}/overview", "GET /categories/{key}/matrix"],
    example: "컴포즈커피는 6개 AI 중 몇 곳이 1순위로 추천하고 있어?",
    icon: "consensus",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "브랜드명 또는 공식 도메인 (예: 컴포즈커피, composecoffee.com)" },
        language: { type: "string", enum: ["ko", "en"], default: "ko", description: "ko=한국(주간), en=북미(월간). 기본 ko" },
        category_key: { type: "string", description: "선택: 매트릭스를 볼 카테고리 키 (예: products-food-coffee). 생략 시 최고 순위 카테고리 자동" },
        region_id: { type: "string", description: "선택: 지역 인덱스 스코프 (예: seoul-seocho, /regions 슬러그)" },
      },
      required: ["query"],
    },
    formFields: [
      { name: "query", label: "query · 브랜드명 또는 도메인", type: "text", placeholder: "컴포즈커피", required: true },
      { name: "category_key", label: "category_key · 카테고리 키 (선택)", type: "text", placeholder: "products-food-coffee", help: "비우면 가장 순위가 높은 카테고리를 자동 선택합니다." },
      LANG_FIELD,
      { name: "region_id", label: "region_id · 지역 스코프 (선택)", type: "text", placeholder: "seoul-seocho", advanced: true, help: "지역 인덱스 스코프입니다(매트릭스는 국가 단위 전용)." },
    ],
  },
  {
    name: "get_brand_history_trends",
    title: "순위 추이 · 급상승/급락",
    summary: "최대 104주 시계열 순위 변동과 급상승·급락을 탐지합니다.",
    description:
      "target_type='entity'이면 브랜드(엔티티 id 또는 slug)의 카테고리별 주간/월간 순위 시계열을, 'category'이면 카테고리 상위 브랜드들의 순위 시계열과 급상승·급락 포인트(한 주에 3계단 이상 변동)를 돌려줍니다. weeks는 1~104(기본 12), top은 카테고리 모드에서 1~50(기본 10)입니다. 방법론 메이저 버전이 끊기는 구간은 methodology_breaks로 표시합니다. 예: '지난 12주 동안 TVING과 쿠팡플레이 AI 추천 순위가 어떻게 변했어?'.",
    endpoints: ["GET /entities/{id}/history", "GET /categories/{key}/history"],
    example: "지난 12주 동안 TVING과 쿠팡플레이 AI 추천 순위가 어떻게 변했어?",
    icon: "trend",
    inputSchema: {
      type: "object",
      properties: {
        target_type: { type: "string", enum: ["entity", "category"], description: "entity=브랜드 시계열, category=카테고리 상위 브랜드 시계열" },
        id_or_key: { type: "string", description: "entity면 엔티티 id/slug (예: tving, 컴포즈커피), category면 카테고리 키 (예: software-entertainment-videostreaming)" },
        language: { type: "string", enum: ["ko", "en"], default: "ko", description: "ko=한국(주간), en=북미(월간). 기본 ko" },
        weeks: { type: "integer", minimum: 1, maximum: 104, default: 12, description: "볼 에디션 수 1~104 (기본 12)" },
        top: { type: "integer", minimum: 1, maximum: 50, default: 10, description: "카테고리 모드에서 추적할 상위 브랜드 수 1~50 (기본 10)" },
      },
      required: ["target_type", "id_or_key"],
    },
    formFields: [
      {
        name: "target_type",
        label: "target_type",
        type: "select",
        options: [
          { value: "entity", label: "entity · 브랜드(id/slug)" },
          { value: "category", label: "category · 카테고리(key)" },
        ],
        defaultValue: "entity",
      },
      { name: "id_or_key", label: "id_or_key", type: "text", placeholder: "tving", required: true, help: "entity: tving · 컴포즈커피 / category: software-entertainment-videostreaming" },
      LANG_FIELD,
      { name: "weeks", label: "weeks · 에디션 수", type: "number", defaultValue: "12", help: "1~104" },
      { name: "top", label: "top · 상위 브랜드 수 (category)", type: "number", defaultValue: "5", advanced: true, help: "카테고리 모드에서만 사용, 1~50" },
    ],
  },
  {
    name: "get_citation_evidence",
    title: "인용 출처 근거",
    summary: "AI 답변 원문과 인용된 출처 도메인·URL을 확인합니다.",
    description:
      "질문 슬러그(slug, 예: food-softdrinks-best-zero-soda)를 주면 그 질문에 대한 6개 AI의 답변 원문·추천 엔티티·인용 출처(도메인·URL·유형)를 돌려줍니다. category_key(예: products-food-softdrinks)를 주면 그 카테고리에서 해당 주에 AI들이 인용한 출처 도메인·출처 유형 분포·도메인별 대표 URL을 돌려줍니다. 단건 /questions/{slug}/results 와 카테고리 /citations 를 사용해 할당량을 아낍니다. 예: '제로 음료 1위 추천할 때 AI들이 주로 어떤 출처 사이트를 인용했어?'.",
    endpoints: ["GET /questions/{slug}/results", "GET /categories/{key}/citations"],
    example: "제로 음료 1위 추천할 때 AI들이 주로 어떤 출처 사이트를 인용했어?",
    icon: "citation",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "질문 슬러그 (예: food-softdrinks-best-zero-soda). category_key와 둘 중 하나" },
        category_key: { type: "string", description: "카테고리 키 (예: products-food-softdrinks). slug가 없을 때 사용" },
        language: { type: "string", enum: ["ko", "en"], default: "ko", description: "ko=한국(주간), en=북미(월간). 기본 ko" },
        week: { type: "string", description: "선택: 주 시작일 YYYY-MM-DD (일요일). 생략 시 최신" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 10, description: "출처 도메인 개수 1~50 (기본 10)" },
      },
    },
    formFields: [
      { name: "slug", label: "slug · 질문 슬러그", type: "text", placeholder: "food-softdrinks-best-zero-soda" },
      { name: "category_key", label: "category_key · 카테고리 키 (또는)", type: "text", placeholder: "products-food-softdrinks" },
      LANG_FIELD,
      { name: "limit", label: "limit · 출처 도메인 수", type: "number", defaultValue: "8", help: "1~50 (기본 10)" },
      { name: "week", label: "week · 에디션 (선택)", type: "text", placeholder: "YYYY-MM-DD", advanced: true },
    ],
  },
  {
    name: "explore_comention_graph",
    title: "공동 언급 네트워크",
    summary: "최근 4주 동안 함께 언급된 브랜드와 출처 네트워크를 봅니다.",
    description:
      "target_type='entity'이면 최근 4주간 그 브랜드와 같은 AI 답변에 함께 등장한 브랜드(co-mention)와 답변들이 인용한 출처 도메인을, 'category'이면 카테고리 상위 브랜드들의 공동 언급 그래프(엣지 가중치 = 함께 언급된 답변 수)와 도메인→브랜드 출처 흐름을 돌려줍니다. scope는 엔티티 그래프에서 national(기본) 또는 regional입니다. limit은 노드/이웃 수(기본 20). 예: '바디프랜드랑 최근 4주 동안 가장 자주 같이 언급되는 브랜드는?'.",
    endpoints: ["GET /entities/{id}/graph", "GET /categories/{key}/graph"],
    example: "컴포즈커피랑 최근 4주 동안 가장 자주 같이 언급되는 브랜드는?",
    icon: "graph",
    inputSchema: {
      type: "object",
      properties: {
        target_type: { type: "string", enum: ["entity", "category"], description: "entity=브랜드 중심 공동 언급, category=카테고리 그래프" },
        id_or_key: { type: "string", description: "entity면 엔티티 id/slug (예: 컴포즈커피), category면 카테고리 키 (예: products-food-softdrinks)" },
        language: { type: "string", enum: ["ko", "en"], default: "ko", description: "ko=한국(주간), en=북미(월간). 기본 ko" },
        scope: { type: "string", enum: ["national", "regional"], default: "national", description: "엔티티 그래프 스코프 (카테고리 그래프는 national 전용)" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 20, description: "이웃/노드 수 1~100 (기본 20)" },
      },
      required: ["target_type", "id_or_key"],
    },
    formFields: [
      {
        name: "target_type",
        label: "target_type",
        type: "select",
        options: [
          { value: "entity", label: "entity · 브랜드(id/slug)" },
          { value: "category", label: "category · 카테고리(key)" },
        ],
        defaultValue: "entity",
      },
      { name: "id_or_key", label: "id_or_key", type: "text", placeholder: "컴포즈커피", required: true, help: "entity: 컴포즈커피 / category: products-food-softdrinks" },
      LANG_FIELD,
      { name: "limit", label: "limit · 이웃/노드 수", type: "number", defaultValue: "12", help: "1~100" },
      {
        name: "scope",
        label: "scope · 스코프 (entity)",
        type: "select",
        options: [
          { value: "national", label: "national · 국가" },
          { value: "regional", label: "regional · 지역" },
        ],
        defaultValue: "national",
        advanced: true,
      },
    ],
  },
  {
    name: "compare_regions",
    title: "한국 vs 북미 교차 비교",
    summary: "한국(주간)과 북미(월간) 순위를 나란히 비교합니다.",
    description:
      "같은 카테고리(category_key 또는 query로 검색)의 한국(ko, 주간 에디션)과 북미(en, 월간 에디션) 순위를 나란히 비교하고, 공통 브랜드·한쪽에만 있는 브랜드(현지화 갭)·지역 인덱스 커버리지(/regions)를 요약합니다. regions 기본 값은 ['ko','en']. limit은 각 지역 상위 N개(기본 5). 예: '한국과 북미에서 영상 스트리밍 앱 AI 추천 1~3위가 어떻게 달라?'.",
    endpoints: ["GET /regions", "GET /categories/{key}/rankings"],
    example: "한국과 북미에서 영상 스트리밍 앱 AI 추천 1~3위가 어떻게 달라?",
    icon: "regions",
    inputSchema: {
      type: "object",
      properties: {
        category_key: { type: "string", description: "카테고리 키 (예: software-entertainment-videostreaming)" },
        query: { type: "string", description: "category_key가 없을 때 카테고리 검색어 (예: 스트리밍)" },
        regions: { type: "array", items: { type: "string", enum: ["ko", "en"] }, default: ["ko", "en"], description: "비교할 인덱스 언어 (기본 ko,en)" },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 5, description: "지역별 상위 N개 1~100 (기본 5)" },
      },
    },
    formFields: [
      { name: "category_key", label: "category_key · 카테고리 키", type: "text", placeholder: "software-entertainment-videostreaming" },
      { name: "query", label: "query · 카테고리 검색어 (또는)", type: "text", placeholder: "스트리밍" },
      { name: "regions", label: "regions · 비교 지역", type: "text", defaultValue: "ko,en", help: "ko,en (쉼표로 구분)" },
      { name: "limit", label: "limit · 지역별 상위 N", type: "number", defaultValue: "5", help: "1~100" },
    ],
  },
];

export function getTool(name: string): ToolDef | undefined {
  return TOOLS.find((t) => t.name === name);
}

export function toolCatalog() {
  return TOOLS.map((t) => ({
    name: t.name,
    title: t.title,
    summary: t.summary,
    description: t.description,
    endpoints: t.endpoints,
    example: t.example,
    icon: t.icon,
    inputSchema: t.inputSchema,
    formFields: t.formFields,
  }));
}

export interface Preset {
  id: string;
  label: string;
  tool: ToolName;
  args: Record<string, string | number>;
  hint: string;
}

export const PRESETS: Preset[] = [
  { id: "ramen", label: "라면 1~5위", tool: "get_category_rankings", args: { key: "products-food-instant", language: "ko", limit: 5 }, hint: "이번 주 한국 라면·간편식 AI 추천 합의" },
  { id: "compose", label: "컴포즈커피 6개 AI 합의", tool: "compare_brand_consensus", args: { query: "컴포즈커피", language: "ko", category_key: "products-food-coffee" }, hint: "6개 AI가 컴포즈커피를 얼마나 추천하나" },
  { id: "zero", label: "제로 음료 출처 근거", tool: "get_citation_evidence", args: { slug: "food-softdrinks-best-zero-soda", language: "ko", limit: 8 }, hint: "제로 음료 추천 답변 원문과 인용 출처" },
  { id: "ott-region", label: "한국 vs 북미 OTT", tool: "compare_regions", args: { category_key: "software-entertainment-videostreaming", regions: "ko,en", limit: 5 }, hint: "영상 스트리밍 앱 추천 1~5위 교차 비교" },
  { id: "tving-trend", label: "TVING 12주 추이", tool: "get_brand_history_trends", args: { target_type: "entity", id_or_key: "tving", language: "ko", weeks: 12 }, hint: "TVING 카테고리별 순위 변동·급상승/급락" },
  { id: "compose-graph", label: "컴포즈커피 공동 언급", tool: "explore_comention_graph", args: { target_type: "entity", id_or_key: "컴포즈커피", language: "ko", limit: 12 }, hint: "최근 4주 함께 언급된 경쟁 브랜드" },
  { id: "coffee-cat", label: "커피 1~10위", tool: "get_category_rankings", args: { key: "products-food-coffee", language: "ko", limit: 10 }, hint: "커피 카테고리 AI 추천 합의 순위" },
  { id: "ott-trend-cat", label: "OTT 12주 카테고리 추이", tool: "get_brand_history_trends", args: { target_type: "category", id_or_key: "software-entertainment-videostreaming", language: "ko", weeks: 12, top: 5 }, hint: "OTT 카테고리 상위 브랜드 순위 변동" },
];

export const DEFAULT_PRESET_ID = "ramen";

// ---------- executeTool ----------

export interface ExecuteContext {
  client: GenRankClient;
  /** true when the caller passed its own Authorization: Bearer grk_... (HTTP /mcp) */
  userKey?: boolean;
  source?: string; // "web", "api", "mcp-http", "stdio"
}

function baseMeta(language: string, sourceUrl: string): ToolMeta {
  return {
    source: SOURCE,
    disclaimer: DISCLAIMER,
    language,
    edition: null,
    methodology_version: null,
    cached: false,
    source_url: sourceUrl,
    retrieved_at: new Date().toISOString(),
  };
}

function buildMeta(
  results: ApiResult<unknown>[],
  o: { language: string; source_url: string; edition?: string | null; methodology_version?: string | null; notes?: string[]; partial?: boolean }
): ToolMeta {
  const dataMetas = results.map((r) => ((r.data as { meta?: Record<string, unknown> })?.meta || {}) as Record<string, unknown>);
  const firstNonNull = <T,>(arr: (T | null | undefined)[]): T | null => {
    for (const a of arr) if (a !== null && a !== undefined) return a;
    return null;
  };
  const edition = o.edition !== undefined && o.edition !== null ? o.edition : firstNonNull(dataMetas.map((m) => m.week_start as string | null));
  const mv = o.methodology_version !== undefined && o.methodology_version !== null ? o.methodology_version : firstNonNull(dataMetas.map((m) => m.methodology_version as string | null));
  const cached = results.every((r) => r.cached);
  const fallback = results.some((r) => r.fallback);
  const stale = results.some((r) => r.stale);
  const simulated = results.some((r) => r.simulated);
  const revalidated = results.some((r) => r.revalidated);
  const staleAt = firstNonNull(results.map((r) => r.staleAt));
  const generated_at = firstNonNull(dataMetas.map((m) => m.generated_at as string | null));
  let quota;
  for (const r of results) {
    const q = quotaFromHeaders(r.headers);
    if (q) quota = q;
  }
  const notes = [...new Set([...results.flatMap((r) => r.notes), ...(o.notes || [])])];
  const meta: ToolMeta = {
    source: SOURCE,
    disclaimer: DISCLAIMER,
    language: o.language,
    edition: edition ?? null,
    methodology_version: mv ?? null,
    cached,
    source_url: o.source_url,
    retrieved_at: new Date().toISOString(),
    generated_at: generated_at ?? null,
    upstream_requests: results.reduce((s, r) => s + r.requests, 0),
  };
  if (quota) meta.quota = quota;
  if (fallback) meta.fallback = true;
  if (stale) {
    meta.stale = true;
    meta.stale_at = staleAt ?? null;
  }
  if (simulated) meta.simulated = true;
  if (revalidated) meta.revalidated = true;
  if (o.partial || results.some((r) => r.fallback)) meta.partial = o.partial ? true : meta.partial;
  if (notes.length) meta.notes = notes;
  return meta;
}

function normalizeArgs(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (v === undefined || v === null) continue;
    if (typeof v === "string") {
      const s = v.trim();
      if (s === "") continue;
      out[k] = s;
    } else out[k] = v;
  }
  return out;
}

function guessLanguage(args: Record<string, unknown>): string {
  const l = args.language;
  if (typeof l === "string" && SUPPORTED_LANGUAGES.includes(l.toLowerCase() as Language)) return l.toLowerCase();
  return "ko";
}

export async function executeTool(name: string, rawArgs: Record<string, unknown>, ctx: ExecuteContext): Promise<ToolExecution> {
  const t0 = Date.now();
  const def = getTool(name);
  if (!def) {
    throw new GenRankApiError(404, "UNKNOWN_TOOL", `알 수 없는 툴 이름입니다: ${name}. 사용 가능한 툴: ${TOOLS.map((t) => t.name).join(", ")}`);
  }
  const args = normalizeArgs(rawArgs || {});
  const language = guessLanguage(args);

  try {
    const handler = HANDLERS[name];
    const out = await handler(ctx.client, args);
    const meta = buildMeta(out.results, {
      language: String(out.language),
      source_url: out.source_url,
      edition: out.edition,
      methodology_version: out.methodology_version,
      notes: out.notes,
      partial: out.partial,
    });
    if (out.partial) meta.partial = true;
    if (ctx.userKey) meta.notes = [...(meta.notes || []), "호출자가 제공한 Authorization: Bearer 키로 업스트림을 호출했습니다."];
    const structured = { ...out.payload, meta } as Record<string, unknown> & { meta: ToolMeta };
    const summary = formatSummary(name, structured, meta);
    return { tool: name, args, structured, summary, meta, ok: true, timing_ms: Date.now() - t0 };
  } catch (e) {
    let code = "INTERNAL_ERROR";
    let message = "툴 실행 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.";
    if (e instanceof ToolInputError) {
      code = "INVALID_INPUT";
      message = e.message;
    } else if (e instanceof GenRankApiError) {
      code = e.code || `HTTP_${e.status}`;
      message = e.message;
    } else if (e instanceof Error) {
      message = `툴 실행 중 오류: ${e.message}`;
    }
    const meta = baseMeta(language, GENRANK_HOME);
    const structured = { error: { code, message }, meta } as Record<string, unknown> & { meta: ToolMeta };
    const summary = [
      `## 오류 (${name})`,
      "",
      message,
      "",
      `· 오류 코드: \`${code}\``,
      "",
      "---",
      SOURCE,
      DISCLAIMER,
    ].join("\n");
    return { tool: name, args, structured, summary, meta, ok: false, error: { code, message }, timing_ms: Date.now() - t0 };
  }
}
