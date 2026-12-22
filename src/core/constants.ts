// Shared constants for grk-mcp (worker + stdio).

export const VERSION = "1.0.0";
export const SERVER_NAME = "grk-mcp";
export const SERVER_TITLE = "젠랭크 에이전트 허브";

export const SOURCE = "출처: GenRank.com";
export const DISCLAIMER =
  "AI 추천 순위는 품질·판매 순위가 아닌 주요 AI(웹 검색 활성화)의 추천 합의 결과입니다.";

export const API_BASE = "https://www.genrank.com/api/v2";
export const SITE_BASE = "https://grk-mcp.helpaboutflux.workers.dev";
export const MCP_ENDPOINT = `${SITE_BASE}/mcp`;
export const GITHUB_URL = "https://github.com/helpaboutflux-cpu/grk-mcp";
export const GENRANK_HOME = "https://www.genrank.com/ko-kr";
export const GENRANK_API_KEY_PAGE = "https://www.genrank.com/api-key";
export const GENRANK_DOCS = "https://www.genrank.com/api/v2/docs.md";
export const GENRANK_DATA_PAGE = "https://www.genrank.com/data/api";

export const CACHE_TTL_SECONDS = 300; // 5 minutes — matches GenRank's own server cache
export const PERSISTENT_TTL_SECONDS = 86400; // keep for stale fallback for a day
export const FETCH_TIMEOUT_MS = 12000;

export const SUPPORTED_LANGUAGES = ["ko", "en"] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

export const LANGUAGE_LABEL: Record<Language, string> = {
  ko: "한국",
  en: "북미",
};

export const LANGUAGE_CADENCE: Record<Language, string> = {
  ko: "주간 에디션",
  en: "월간 에디션",
};

export const SITE_PREFIX: Record<Language, string> = {
  ko: "https://www.genrank.com/ko-kr",
  en: "https://www.genrank.com/en-us",
};

export const sourceUrl = {
  home(lang: Language = "ko") {
    return SITE_PREFIX[lang];
  },
  category(lang: Language, key: string) {
    return `${SITE_PREFIX[lang]}/c/${encodeURIComponent(key)}`;
  },
  entity(lang: Language, slug: string) {
    return `${SITE_PREFIX[lang]}/e/${encodeURIComponent(slug)}`;
  },
  question(lang: Language, slug: string) {
    return `${SITE_PREFIX[lang]}/q/${encodeURIComponent(slug)}`;
  },
  dataApi() {
    return GENRANK_DATA_PAGE;
  },
};

// API v2 rate limits (documented at https://www.genrank.com/api/v2/docs.md#limits-and-quotas)
export const LIMITS = {
  default: { perMinute: 10, perDay: 100, perMonth: 1000 },
  hackathonDevTrack: { perMinute: 30, perDay: 1000, perMonth: 10000, until: "2027-01-19" },
  sundayNote:
    "공모전 개발 트랙 키도 일요일(KST, 주간 측정일)에는 분당·일 한도가 기본 한도(10/분·100/일)로 축소됩니다(월 한도는 유지).",
};

export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const MCP_DEFAULT_PROTOCOL_VERSION = "2025-06-18";

export const TOOL_NAMES = [
  "get_category_rankings",
  "compare_brand_consensus",
  "get_brand_history_trends",
  "get_citation_evidence",
  "explore_comention_graph",
  "compare_regions",
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export const SERVER_INSTRUCTIONS = [
  "grk-mcp(젠랭크 에이전트 허브)는 GenRank.com API v2의 AI 추천 합의 데이터를 조회하는 MCP 서버입니다.",
  "6개 툴: get_category_rankings, compare_brand_consensus, get_brand_history_trends, get_citation_evidence, explore_comention_graph, compare_regions.",
  "모든 결과에는 출처 표기(출처: GenRank.com)와 안내 문구가 포함됩니다. 답변에서 데이터를 인용할 때는 반드시 '출처: GenRank.com'을 밝히고, AI 추천 순위는 품질·판매 순위가 아닌 주요 AI(웹 검색 활성화)의 추천 합의 결과임을 함께 알려 주세요.",
  "language는 'ko'(한국 주간) 또는 'en'(북미 월간)이며 한 응답에 섞이지 않습니다. 먼저 get_category_rankings로 카테고리 키를 확인하면 정확합니다.",
].join(" ");
