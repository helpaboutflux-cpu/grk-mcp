// SSR renderer for the grk-mcp home page (no-install live playground) and 404 page.

import {
  DISCLAIMER,
  GENRANK_API_KEY_PAGE,
  GENRANK_DOCS,
  GENRANK_HOME,
  GITHUB_URL,
  LANGUAGE_LABEL,
  LIMITS,
  MCP_ENDPOINT,
  SITE_BASE,
  SOURCE,
  VERSION,
} from "./core/constants";
import { PRESETS, TOOLS } from "./core/tools";
import type { ToolExecution, ToolMeta } from "./core/types";
import {
  fallbackCategoryRankings,
  fallbackCitations,
  fallbackEntityGraph,
  fallbackEntityHistory,
  fallbackEntityOverview,
  fallbackQuestionResults,
  SNAPSHOT_BUILT_AT,
} from "./core/fallback";

export function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function jsonScript(id: string, value: unknown): string {
  return `<script type="application/json" id="${id}">${JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")}</script>`;
}

// ---------- inline SVG icons (linear, 24x24, no emoji) ----------

const ICON_PATHS: Record<string, string> = {
  plug: '<path d="M9 2v6"/><path d="M15 2v6"/><path d="M6 8h12v5a6 6 0 0 1-12 0V8Z"/><path d="M12 19v3"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  check: '<path d="m4 12.5 5 5L20 6.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a7 7 0 0 0 10.7 10.7Z"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>',
  play: '<path d="M6 4.5v15l13-7.5-13-7.5Z"/>',
  terminal: '<path d="m5 8 4 4-4 4"/><path d="M12 16h7"/>',
  info: '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v5"/><path d="M12 7.5h.01"/>',
  rank: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
  consensus: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  citation: '<path d="M10 14H6a2 2 0 0 1-2-2V8a4 4 0 0 1 4-4"/><path d="M20 14h-4a2 2 0 0 1-2-2V8a4 4 0 0 1 4-4"/>',
  graph: '<circle cx="5" cy="12" r="2.5"/><circle cx="18" cy="5" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m7.4 10.9 8.2-4.7"/><path d="m7.4 13.1 8.2 4.7"/>',
  regions: '<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19"/><path d="M12 2.5c2.7 2.7 4 6 4 9.5s-1.3 6.8-4 9.5c-2.7-2.7-4-6-4-9.5s1.3-6.8 4-9.5Z"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>',
  globe: '<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19"/><path d="M12 2.5c2.7 2.7 4 6 4 9.5s-1.3 6.8-4 9.5c-2.7-2.7-4-6-4-9.5s1.3-6.8 4-9.5Z"/>',
  code: '<path d="m8 7-5 5 5 5"/><path d="m16 7 5 5-5 5"/><path d="m13.5 4-3 16"/>',
  shield: '<path d="M12 3 4.5 6v6c0 4.5 3 7.5 7.5 9 4.5-1.5 7.5-4.5 7.5-9V6L12 3Z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  clock: '<circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3.5 2"/>',
};

const ICON_FILL: Record<string, string> = {
  github:
    '<path d="M12 .6C5.6.6.4 5.8.4 12.2c0 5.1 3.3 9.4 7.9 11 0-.6 0-1.5 0-2.2-3.2.7-3.9-1.4-3.9-1.4-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.4-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.8 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2 0 1.6 0 2.9 0 3.3 4.6-1.6 7.9-5.9 7.9-11C23.6 5.8 18.4.6 12 .6Z"/>',
  copyCheck:
    '<path d="M9 16.2 4.8 12l1.4-1.4L9 13.4l8.8-8.8L19.2 6 9 16.2Z"/>',
};

export function icon(name: string, size = 18, cls = "ic"): string {
  if (ICON_FILL[name]) {
    return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ICON_FILL[name]}</svg>`;
  }
  const body = ICON_PATHS[name] || ICON_PATHS.info;
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

// ---------- snippets ----------

export interface Snippet {
  id: string;
  label: string;
  file: string;
  code: string;
  note: string;
}

export const SNIPPETS: Snippet[] = [
  {
    id: "remote",
    label: "원격 HTTP (/mcp)",
    file: "추천 · 무설치",
    code: JSON.stringify(
      {
        mcpServers: {
          genrank: {
            type: "http",
            url: MCP_ENDPOINT,
          },
        },
      },
      null,
      2
    ),
    note:
      "API 키 없이 바로 연결됩니다. 서버가 5분 캐시와 함께 대신 호출합니다. Claude Desktop은 설정 → 커넥터에 같은 주소를 추가하거나 `npx -y mcp-remote " +
      MCP_ENDPOINT +
      "` 를 쓰세요. 내 GenRank 키로 호출하고 싶다면 HTTP 헤더에 `Authorization: Bearer grk_...`를 추가할 수 있어요(선택).",
  },
  {
    id: "claude",
    label: "Claude Desktop",
    file: "claude_desktop_config.json",
    code: JSON.stringify(
      {
        mcpServers: {
          genrank: {
            command: "npx",
            args: ["-y", "github:helpaboutflux-cpu/grk-mcp"],
            env: { GENRANK_API_KEY: "YOUR_GENRANK_API_KEY" },
          },
        },
      },
      null,
      2
    ),
    note:
      "`YOUR_GENRANK_API_KEY` 자리에 본인 키를 넣으세요(무료 발급: " +
      GENRANK_API_KEY_PAGE +
      "). 파일 위치: macOS `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows `%APPDATA%\\Claude\\claude_desktop_config.json`. 수정 후 Claude Desktop을 다시 시작합니다.",
  },
  {
    id: "cursor",
    label: "Cursor",
    file: "~/.cursor/mcp.json (또는 프로젝트 .cursor/mcp.json)",
    code: JSON.stringify(
      {
        mcpServers: {
          genrank: {
            url: MCP_ENDPOINT,
          },
        },
      },
      null,
      2
    ),
    note:
      "Cursor는 원격 URL(`url`)을 바로 지원합니다. 로컬 stdio로 쓰려면 `\"command\": \"npx\", \"args\": [\"-y\", \"github:helpaboutflux-cpu/grk-mcp\"], \"env\": { \"GENRANK_API_KEY\": \"YOUR_GENRANK_API_KEY\" }` 형태로 바꾸고 `YOUR_GENRANK_API_KEY`를 본인 키로 교체하세요.",
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    file: "~/.gemini/settings.json",
    code: JSON.stringify(
      {
        mcpServers: {
          genrank: {
            httpUrl: MCP_ENDPOINT,
          },
        },
      },
      null,
      2
    ),
    note:
      "또는 CLI 한 줄: `gemini mcp add --transport http genrank " +
      MCP_ENDPOINT +
      "`. 로컬 stdio는 `\"command\": \"npx\", \"args\": [\"-y\", \"github:helpaboutflux-cpu/grk-mcp\"], \"env\": { \"GENRANK_API_KEY\": \"YOUR_GENRANK_API_KEY\" }` (키 자리에는 본인 키를 넣으세요).",
  },
];

// ---------- verified endpoints table (Step 1 live probe, 2026-12-22 KST) ----------

export const VERIFIED_ENDPOINTS: { endpoint: string; tool: string; result: string; note: string }[] = [
  { endpoint: "GET /categories", tool: "get_category_rankings", result: "200 OK", note: "ko·en 조회, q 검색(라면/커피/스트리밍/제로 확인). ko 전체 622개 카테고리" },
  { endpoint: "GET /categories/{key}/rankings", tool: "get_category_rankings · compare_regions", result: "200 OK", note: "week 파라미터(과거 에디션) 확인. en은 월간(week_start 2026-11-29·v7.2 계열 아님 v5.1)" },
  { endpoint: "GET /categories/{key}/history", tool: "get_brand_history_trends", result: "200 OK", note: "weeks=12&top=5. weeks[].methodology_version이 첫 주 null인 경우 있음" },
  { endpoint: "GET /categories/{key}/matrix", tool: "compare_brand_consensus", result: "200 OK", note: "6개 AI surface, pin=슬러그로 브랜드 고정. 핀 엔티티가 상위 밖이면 마지막 행에 추가" },
  { endpoint: "GET /categories/{key}/citations", tool: "get_citation_evidence", result: "200 OK", note: "week_start·weeks·answers(표면별)·types(9종)·domains(urls 포함)" },
  { endpoint: "GET /categories/{key}/graph", tool: "explore_comention_graph", result: "200 OK", note: "nodes·edges(4주 창)·sources{domains, entities, links}" },
  { endpoint: "GET /categories/{key}/questions", tool: "get_citation_evidence (슬러그 확인)", result: "200 OK", note: "질문 슬러그 목록. 제로 음료 질문 food-softdrinks-best-zero-soda 확인" },
  { endpoint: "GET /entities/search", tool: "compare_brand_consensus · 보조 조회", result: "200 OK", note: "q·domain 검색, match.kind(exact/name/alias/sound/semantic)" },
  { endpoint: "GET /entities/{id}/overview", tool: "compare_brand_consensus", result: "200 OK", note: "categories·questions(모델별 mean_rank)·co_mentions·sources·trend·runs, partial=[]" },
  { endpoint: "GET /entities/{id}/history", tool: "get_brand_history_trends", result: "200 OK", note: "카테고리별 points{week_start, methodology_version, rank, total}" },
  { endpoint: "GET /entities/{id}/graph", tool: "explore_comention_graph", result: "200 OK", note: "scope·window{to_week, weeks:4}·co_mentions·sources" },
  { endpoint: "GET /questions/{slug}/results", tool: "get_citation_evidence", result: "200 OK", note: "6개 모델 response_text·entities·citations + cells_4w·entities" },
  { endpoint: "GET /regions", tool: "compare_regions", result: "200 OK", note: "ko 84개(시도/시군구), en 174개 지역 + leaves{key, published, weeks_measured}" },
];

const HEADER_CHECKS: { header: string; behavior: string }[] = [
  { header: "ETag / If-None-Match", behavior: "실측 304 Not Modified 확인 (본문 없음, 5분 캐시 재검증에 사용)" },
  { header: "X-RateLimit-Limit / -Remaining / -Reset", behavior: "실측: 30/분 (공모전 개발 트랙 키)" },
  { header: "X-Quota-Limit / -Remaining", behavior: "실측: 1,000/일 · X-Quota-Month 10,000/월 (개발 트랙, 2027-01-19까지)" },
  { header: "X-GenRank-Stale", behavior: "인덱스 지연 시 이전 계산 응답에 부착. 감지 시 응답 meta.stale + UI 배지로 표시(코드 대응)" },
  { header: "Retry-After", behavior: "429(RATE_LIMITED·QUOTA_EXCEEDED)·503(UNAVAILABLE)에서 대기 시간 반환. 직전 캐시 → 검증 스냅샷 순으로 폴백(코드 대응)" },
];

// ---------- sample outputs (from the verified snapshot) ----------

function sampleSnippets(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const r = fallbackCategoryRankings("products-food-instant", "ko", 3);
    if (r) out.get_category_rankings = r.rankings.map((x) => `${x.rank}. ${x.name} — ${x.score.toFixed(1)}점${x.previous_rank ? ` (전주 ${x.previous_rank}위)` : ""}`).join("\n");
    const ov = fallbackEntityOverview("컴포즈커피", "ko");
    if (ov) {
      out.compare_brand_consensus = [
        `컴포즈커피 · 4주 포함률 ${(ov.entity.score_summary!.inclusion_rate_4w * 100).toFixed(1)}% (${ov.entity.score_summary!.mentions_4w}/${ov.entity.score_summary!.trials_4w})`,
        `최고 순위 카테고리: ${ov.categories[0].name_ko} ${ov.categories[0].rank}위 / ${ov.categories[0].total}`,
        `함께 언급: ${ov.co_mentions.slice(0, 3).map((c) => `${c.name}(${c.answers})`).join(", ")}`,
      ].join("\n");
    }
    const h = fallbackEntityHistory("tving", "ko", 12);
    if (h) {
      const c = h.categories.find((x) => x.category.key === "software-entertainment-videostreaming") || h.categories[0];
      const pts = c.points;
      out.get_brand_history_trends = `${h.entity.name} · ${c.category.name_ko}\n${pts.map((p) => `${p.week_start.slice(5)} ${p.rank}위`).join(" → ")}`;
    }
    const q = fallbackQuestionResults("food-softdrinks-best-zero-soda", "ko");
    if (q) out.get_citation_evidence = `${q.question.text}\n${q.responses.length}개 모델 답변 · 인용 ${q.responses.reduce((s, r) => s + r.citations.length, 0)}건\n1위 추천 예: ${q.responses[0].entities.slice(0, 3).map((e) => e.name).join(", ")}`;
    const g = fallbackEntityGraph("컴포즈커피", "ko", 5);
    if (g) out.explore_comention_graph = `컴포즈커피와 함께 언급(최근 4주)\n${g.co_mentions.slice(0, 5).map((c, i) => `${i + 1}. ${c.name} — 답변 ${c.answers}개`).join("\n")}`;
    const en = fallbackCategoryRankings("software-entertainment-videostreaming", "en", 5);
    if (en) out.compare_regions = `한국(ko): ${en.rankings.slice(0, 3).map((x) => x.name).join(", ")} …\n북미(en): ${en.rankings.slice(0, 3).map((x) => x.name).join(", ")}`;
  } catch {
    // samples are decorative; ignore
  }
  for (const t of TOOLS) if (!out[t.name]) out[t.name] = t.example;
  return out;
}

// ---------- FAQ ----------

const FAQ: { q: string; a: string }[] = [
  {
    q: "MCP가 뭐예요?",
    a: "MCP(Model Context Protocol)는 AI 앱(Claude Desktop·Cursor·Gemini CLI 등)에 외부 데이터·도구를 꽂아 주는 표준 인터페이스입니다. grk-mcp는 AI에게 꽂는 'GenRank.com 전용 USB 플러그인'으로, 대화 중 AI가 직접 GenRank API v2의 검증된 순위·출처·추이 데이터를 꺼내와 근거 있게 답합니다.",
  },
  {
    q: "API 키나 설치가 없어도 쓸 수 있나요?",
    a:
      "네. 이 페이지의 무설치 샌드박스와 원격 Streamable HTTP 엔드포인트 " +
      MCP_ENDPOINT +
      " 는 서버(Cloudflare Worker)에 보관된 키로 대신 호출하므로 방문자는 키를 넣을 필요가 없습니다. 로컬 stdio(`npx github:helpaboutflux-cpu/grk-mcp`)로 쓰려면 " +
      GENRANK_API_KEY_PAGE +
      " 에서 무료 키를 발급해 GENRANK_API_KEY 환경변수에 넣으세요. 키가 없어도 내장된 검증 스냅샷으로 응답합니다.",
  },
  {
    q: "GenRank API 호출 한도는 얼마인가요?",
    a:
      "사이트에서 발급한 기본 키는 분당 10건·하루 100건·한 달 1,000건입니다. 공모전 개발 트랙에 등록한 계정의 키는 2027-01-19까지 분당 30건·하루 1,000건·한 달 10,000건으로 올라갑니다. 단, 일요일(KST, 주간 측정일)에는 분당·일 한도가 기본 한도(10/분·100/일)로 축소됩니다(월 한도는 유지). 그래서 grk-mcp는 GenRank 서버 캐시 주기와 같은 5분 메모리·Cache API 캐시와 ETag 304 재검증을 사용합니다.",
  },
  {
    q: "429·503 오류가 나면 어떻게 되나요?",
    a: "Retry-After 헤더를 읽어 대기 시간을 안내하고, 먼저 직전 캐시 본문을 stale 배지와 함께 보여 줍니다. 캐시도 없으면 2026-12-22에 실측으로 검증한 대체 스냅샷으로 응답해 데모가 끊기지 않습니다. 페이지에서 ?sim=error를 켜면 같은 폴백 경로를 직접 볼 수 있습니다.",
  },
  {
    q: "데이터는 무엇을 집계한 건가요?",
    a: "GenRank.com은 주요 AI(웹 검색 활성화) 6곳의 답변(한국 패널: GPT-6 Luna, Naver AI Briefing, Claude Haiku 5.5, Gemini 3.5 Flash-Lite, Google AI Overviews, Naver AI Tab · 방법론 v7.2)에서 브랜드 언급·순위를 모아 합의 순위를 계산합니다. AI 추천 순위는 품질·판매 순위가 아닌 주요 AI(웹 검색 활성화)의 추천 합의 결과이며, 모든 응답과 화면에 출처: GenRank.com 표기를 포함합니다.",
  },
  {
    q: "서버와 데이터는 안전한가요? 오픈소스인가요?",
    a: "코드는 MIT 라이선스로 " +
      GITHUB_URL +
      " 에 공개되어 있습니다. GenRank API 키는 Worker 시크릿(운영) 또는 로컬 환경변수에만 두고 저장소·응답·화면에 노출하지 않습니다. 원격 /mcp에 Authorization: Bearer grk_... 헤더를 보내면 그 키는 그 요청의 업스트림 호출에만 전달됩니다. GenRank.com 데이터는 약관 제3조에 따라 출처 표기와 함께 사용합니다.",
  },
  {
    q: "직접 배포하려면 어디에 어떤 설정이 필요한가요?",
    a: "Cloudflare 계정에서 `npm install && npx wrangler deploy` 후 `npx wrangler secret put GENRANK_API_KEY` 로 키를 넣으면 이 Worker가 그대로 배포됩니다. 무료 플랜으로 0원에 동작하며, 로컬 stdio는 Node 18+에서 `node dist/stdio.js` 로 실행합니다.",
  },
];

// ---------- SSR blocks ----------

function ssrBadges(exec: ToolExecution): string {
  const meta = exec.meta;
  const badges: string[] = [];
  badges.push(`<span class="badge">${esc(exec.timing_ms ?? 0)} ms</span>`);
  if (meta.cached) badges.push(`<span class="badge badge-ok">${meta.revalidated ? "캐시 · 304 재검증" : "캐시 (5분)"}</span>`);
  else if (exec.ok) badges.push('<span class="badge badge-ok">실시간 응답</span>');
  if (meta.fallback) badges.push('<span class="badge badge-warn">폴백 스냅샷 (2026-12-22)</span>');
  if (meta.stale && !meta.fallback) badges.push('<span class="badge badge-warn">이전 응답(stale)</span>');
  if (meta.simulated) badges.push('<span class="badge badge-warn">?sim=error 시뮬레이션</span>');
  if (meta.edition) badges.push(`<span class="badge badge-lg">에디션 ${esc(meta.edition)}</span>`);
  if (meta.methodology_version) badges.push(`<span class="badge badge-lg">방법론 v${esc(meta.methodology_version)}</span>`);
  return badges.join("");
}

function ssrCardsBody(exec: ToolExecution): string {
  const st = exec.structured as Record<string, unknown>;
  const meta = exec.meta;
  const q = (st.query || {}) as Record<string, unknown>;
  const lang = String(q.language || meta.language || "ko");
  const cat = (st.category || {}) as Record<string, unknown>;
  if (exec.tool === "get_category_rankings" && st.mode === "ranking") {
    const rows = ((st.rankings as Record<string, unknown>[]) || []).slice(0, 5);
    return (
      `<div class="rc-head"><div><p class="rc-kicker">${esc((LANGUAGE_LABEL as Record<string, string>)[lang] || lang)} · ${esc(st.week_start)} 에디션</p><h3 class="rc-title">${esc(cat.name_ko || cat.name_en || cat.key)}</h3></div><span class="rc-count">전체 ${esc(st.total)}개 브랜드</span></div>` +
      `<ol class="rank-list">` +
      rows
        .map((r, i) => {
          const ch = String(r.change || "same");
          const d = Number(r.delta || 0);
          const deltaHtml = ch === "new" ? '<span class="delta delta-new">신규</span>' : d > 0 ? `<span class="delta delta-up">▲${d}</span>` : d < 0 ? `<span class="delta delta-down">▼${-d}</span>` : '<span class="delta delta-flat">–</span>';
          return `<li class="rank-row"><span class="rank-num">${esc(r.rank ?? i + 1)}</span><div class="rank-main"><span class="rank-name">${esc(r.name)}</span><span class="rank-sub"><code>${esc(r.slug)}</code>${r.previous_rank ? ` · 전주 ${esc(r.previous_rank)}위` : ""}</span></div><span class="rank-score">${Number(r.score).toFixed(2)}<small>점</small></span>${deltaHtml}</li>`;
        })
        .join("") +
      `</ol>`
    );
  }
  return `<pre class="rc-summary-fallback">${esc(exec.summary)}</pre>`;
}

function ssrFooter(exec: ToolExecution): string {
  return `<div class="result-footer"><span class="result-source">${icon("check", 14)} ${esc(SOURCE)}</span><a class="text-link" href="${esc(exec.meta.source_url)}" target="_blank" rel="noopener">GenRank.com 원문 보기 ${icon("external", 13)}</a></div>`;
}

function renderToolCardsSSR(): string {
  return TOOLS.map((t, i) => {
    const active = i === 0 ? " is-active" : "";
    return `<button type="button" class="tool-card${active}" data-tool="${esc(t.name)}" aria-pressed="${i === 0}">
      <span class="tool-ic">${icon(t.icon, 18)}</span>
      <span class="tool-text"><span class="tool-name">${esc(t.name).replace(/_/g, "_&#8203;")}</span><span class="tool-title">${esc(t.title)}</span><span class="tool-desc">${esc(t.summary)}</span></span>
    </button>`;
  }).join("");
}

function renderPresetsSSR(): string {
  return PRESETS.map((p, i) => `<button type="button" class="preset${i === 0 ? " is-active" : ""}" data-preset="${esc(p.id)}" title="${esc(p.hint)}"><span class="preset-label">${esc(p.label)}</span><span class="preset-tool">${esc(p.tool)}</span></button>`).join("");
}

function renderSnippetsSSR(): string {
  const tabs = SNIPPETS.map((s, i) => `<button type="button" role="tab" class="tab-btn${i === 0 ? " is-active" : ""}" data-snippet-tab="${esc(s.id)}" aria-selected="${i === 0}">${esc(s.label)}${i === 0 ? ' <span class="tag tag-ok">추천</span>' : ""}</button>`).join("");
  const panels = SNIPPETS.map(
    (s, i) => `<div class="snippet-panel" data-snippet-panel="${esc(s.id)}"${i === 0 ? "" : " hidden"}>
      <div class="snippet-head"><span class="snippet-file"><code>${esc(s.file)}</code></span><button type="button" class="btn btn-small copy-btn" data-copy-snippet="${esc(s.id)}">${icon("copy", 14)}<span>복사</span></button></div>
      <pre class="code-block"><code>${esc(s.code)}</code></pre>
      <p class="snippet-note">${esc(s.note).replace(/`([^`]+)`/g, "<code>$1</code>")}</p>
    </div>`
  ).join("");
  return `<div class="snippet-tabs" role="tablist" aria-label="설치 설정 예시">${tabs}</div>${panels}`;
}

function renderToolsOverviewSSR(): string {
  const samples = sampleSnippets();
  return TOOLS.map((t, i) => {
    const fields = ((t.inputSchema as { properties?: Record<string, { description?: string; enum?: string[]; default?: unknown }> }).properties || {});
    const fieldRows = Object.entries(fields)
      .map(([k, v]) => `<li><code>${esc(k)}</code><span>${esc(v.description || (v.enum ? v.enum.join(" | ") : ""))}${v.default !== undefined ? ` <em>(기본 ${esc(v.default)})</em>` : ""}</span></li>`)
      .join("");
    return `<article class="tool-detail" id="tool-${esc(t.name)}">
      <div class="tool-detail-head">
        <span class="tool-ic">${icon(t.icon, 20)}</span>
        <div><p class="eyebrow">MCP TOOL ${String(i + 1).padStart(2, "0")}</p><h3><code>${esc(t.name)}</code></h3><p class="tool-detail-title">${esc(t.title)}</p></div>
      </div>
      <p class="tool-detail-desc">${esc(t.description)}</p>
      <div class="tool-detail-grid">
        <div>
          <h4>입력 파라미터</h4>
          <ul class="param-list">${fieldRows}</ul>
        </div>
        <div>
          <h4>대표 질문 · 검증된 샘플 출력</h4>
          <blockquote class="example-q">“${esc(t.example)}”</blockquote>
          <pre class="sample-out"><code>${esc(samples[t.name] || "")}</code></pre>
          <div class="endpoint-chips">${t.endpoints.map((e) => `<span class="chip mono">${esc(e)}</span>`).join("")}</div>
        </div>
      </div>
    </article>`;
  }).join("");
}

function renderEndpointTableSSR(): string {
  const rows = VERIFIED_ENDPOINTS.map((r) => `<tr><td><code>${esc(r.endpoint)}</code></td><td>${esc(r.tool)}</td><td><span class="badge badge-ok">${esc(r.result)}</span></td><td>${esc(r.note)}</td></tr>`).join("");
  const hrows = HEADER_CHECKS.map((h) => `<tr><td><code>${esc(h.header)}</code></td><td>${esc(h.behavior)}</td></tr>`).join("");
  return `<div class="table-wrap"><table class="data-table"><thead><tr><th>엔드포인트 (BASE /api/v2)</th><th>사용 MCP 툴</th><th>실측</th><th>비고</th></tr></thead><tbody>${rows}</tbody></table></div>
  <h3 class="sub-h">응답 헤더 · 오류 처리</h3>
  <div class="table-wrap"><table class="data-table"><thead><tr><th>헤더 / 규칙</th><th>확인 내용</th></tr></thead><tbody>${hrows}</tbody></table></div>`;
}

function renderFaqSSR(): string {
  return FAQ.map((f) => `<details class="faq-item"><summary><span>${esc(f.q)}</span>${icon("info", 16)}</summary><p>${esc(f.a).replace(/`([^`]+)`/g, "<code>$1</code>")}</p></details>`).join("");
}

function jsonLd(): string {
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: "grk-mcp · 젠랭크 에이전트 허브",
        alternateName: "grk-mcp",
        description:
          "GenRank.com API v2의 AI 추천 합의 순위·6개 AI 매트릭스·순위 추이·인용 출처·공동 언급·한국/북미 비교를 제공하는 무료 MCP 서버(원격 Streamable HTTP + 로컬 stdio)와 무설치 라이브 플레이그라운드. 출처: GenRank.com.",
        url: SITE_BASE,
        codeRepository: GITHUB_URL,
        license: "https://opensource.org/licenses/MIT",
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Cloudflare Workers, Node.js 18+",
        softwareVersion: VERSION,
        inLanguage: ["ko", "en"],
        offers: { "@type": "Offer", price: "0", priceCurrency: "KRW" },
        featureList: TOOLS.map((t) => `${t.name}: ${t.summary}`),
        publisher: { "@type": "Organization", name: "grk-mcp", url: GITHUB_URL },
      },
      {
        "@type": "FAQPage",
        mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
      },
    ],
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

export interface HomeRenderOptions {
  initial: ToolExecution;
  sim?: boolean;
}

export function renderHome(opts: HomeRenderOptions): string {
  const { initial } = opts;
  const catalog = TOOLS.map((t) => ({ name: t.name, title: t.title, summary: t.summary, icon: t.icon, formFields: t.formFields, example: t.example, endpoints: t.endpoints }));
  const title = "grk-mcp · 젠랭크 에이전트 허브 — GenRank MCP 서버 & 무설치 라이브 플레이그라운드";
  const description =
    "AI 대화창에 꽂는 GenRank.com 데이터 플러그인. grk-mcp는 Claude Desktop·Cursor·Gemini CLI에서 6개 AI 추천 합의 순위·매트릭스·추이·인용 출처·공동 언급·한국 vs 북미 비교를 꺼내오는 무료 MCP 서버입니다. 설치 없이 웹 라이브 플레이그라운드에서 6개 툴을 바로 체험하세요. 출처: GenRank.com";
  const ogImage = `${SITE_BASE}/og/home.png`;

  const initialBadges = ssrBadges(initial);
  const initialCardsBody = ssrCardsBody(initial);
  const initialFooter = ssrFooter(initial);

  return `<!doctype html>
<html lang="ko" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="index,follow">
<link rel="canonical" href="${SITE_BASE}/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="grk-mcp · 젠랭크 에이전트 허브">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE_BASE}/">
<meta property="og:image" content="${esc(ogImage)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:locale" content="ko_KR">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(ogImage)}">
<meta name="theme-color" content="#FAF9F6" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0F1115" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/vendor/fonts/PretendardVariable.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/styles.css">
<script>(function(){try{var s=localStorage.getItem("grk-theme");if(s!=="dark"&&s!=="light"){s=window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";}document.documentElement.setAttribute("data-theme",s);}catch(e){}})();</script>
${jsonLd()}
</head>
<body>
<a class="skip-link" href="#sandbox">샌드박스로 건너뛰기</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/" aria-label="grk-mcp 홈">
      <span class="brand-mark">${icon("plug", 20)}</span>
      <span class="brand-text"><strong>grk-mcp</strong><span class="brand-sep" aria-hidden="true">·</span><span class="brand-sub">젠랭크 에이전트 허브</span></span>
    </a>
    <nav class="header-nav" aria-label="주요 링크">
      <span class="source-badge" title="${esc(DISCLAIMER)}">${icon("check", 13)} ${esc(SOURCE)}</span>
      <a class="nav-link" href="${GITHUB_URL}" target="_blank" rel="noopener">${icon("github", 17)}<span>GitHub</span></a>
      <button type="button" id="theme-toggle" class="icon-btn" aria-label="다크/라이트 모드 전환" aria-pressed="false" title="다크/라이트 모드 전환">
        <span class="theme-ic theme-ic-sun">${icon("sun", 18)}</span><span class="theme-ic theme-ic-moon">${icon("moon", 18)}</span>
      </button>
    </nav>
  </div>
</header>
<div class="disclaimer-bar" role="note" aria-label="출처 및 안내">
  <div class="wrap disclaimer-inner">
    ${icon("info", 15)}
    <p><strong>${esc(DISCLAIMER)}</strong><span class="disclaimer-sep" aria-hidden="true">·</span>순위·점수·출처 데이터: <a href="${GENRANK_HOME}" target="_blank" rel="noopener">GenRank.com</a></p>
  </div>
</div>

<main id="main">
  <section class="hero">
    <div class="wrap hero-inner">
      <div class="hero-copy">
        <p class="eyebrow">GenRank.com 개발·영상 공모전 2027 · 개발 트랙 출품작</p>
        <h1>AI 대화창에 꽂는<br><em>GenRank 데이터 플러그인</em></h1>
        <p class="lede">지금까지 브랜드 추천 순위는 브라우저에서 <strong>genrank.com</strong>에 직접 들어가 확인해야 했습니다. <strong>grk-mcp</strong>를 Claude Desktop·Cursor·Gemini CLI에 한 번 연결해 두면, 대화창에서 질문하는 순간 AI가 직접 GenRank API v2의 <strong>6개 AI 추천 합의 순위·매트릭스·추이·인용 출처·공동 언급·한국 vs 북미 비교</strong>를 꺼내와 근거 있게 답합니다.</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="#sandbox">${icon("play", 15)} 샌드박스에서 체험</a>
          <a class="btn btn-ghost" href="#connect">${icon("plug", 15)} 연결 설정 복사</a>
          <a class="btn btn-ghost" href="/api/tools" target="_blank" rel="noopener">${icon("code", 15)} /api/tools</a>
        </div>
        <ul class="hero-stats" aria-label="핵심 수치">
          <li><strong>6</strong><span>MCP 툴</span></li>
          <li><strong>0원</strong><span>API·서버 비용</span></li>
          <li><strong>5분</strong><span>ETag 캐시</span></li>
          <li><strong>2가지</strong><span>원격 /mcp · 로컬 stdio</span></li>
        </ul>
      </div>
      <aside class="hero-card" aria-label="원격 MCP 엔드포인트">
        <div class="hero-card-head"><span class="pulse-dot" aria-hidden="true"></span><span>원격 Streamable HTTP 엔드포인트</span><span class="tag tag-ok">무설치</span></div>
        <code class="endpoint-url" id="endpoint-url">${esc(MCP_ENDPOINT)}</code>
        <div class="hero-card-row">
          <button type="button" class="btn btn-small btn-primary-soft copy-btn" data-copy-text="${esc(MCP_ENDPOINT)}">${icon("copy", 14)}<span>엔드포인트 복사</span></button>
          <span class="hero-card-hint">MCP 클라이언트에 URL만 넣으면 바로 연결</span>
        </div>
        <pre class="hero-snippet"><code>${esc(`{
  "mcpServers": {
    "genrank": {
      "type": "http",
      "url": "${MCP_ENDPOINT}"
    }
  }
}`)}</code></pre>
        <div class="hero-card-foot"><span>${icon("shield", 14)} 키는 서버에만 · 응답은 5분 캐시</span><span>${icon("clock", 14)} 평균 응답 0.3~0.7초</span></div>
      </aside>
    </div>
  </section>

  <section id="sandbox" class="section sandbox">
    <div class="wrap">
      <header class="section-head">
        <p class="eyebrow">LIVE PLAYGROUND</p>
        <h2>무설치 MCP 샌드박스</h2>
        <p>로그인도, API 키도, 설치도 필요 없습니다. 왼쪽에서 MCP 툴을 고르거나 추천 프리셋을 누르면 서버 프록시가 실제 GenRank API v2 응답을 요약 카드와 원본 JSON으로 보여 줍니다.</p>
      </header>
      <div class="sandbox-grid">
        <div class="sandbox-left">
          <section class="panel" aria-labelledby="tools-h">
            <h3 id="tools-h" class="panel-h">${icon("consensus", 16)} MCP 툴 6종</h3>
            <div class="tool-cards" id="tool-cards">${renderToolCardsSSR()}</div>
          </section>
          <section class="panel" aria-labelledby="presets-h">
            <h3 id="presets-h" class="panel-h">${icon("bolt", 16)} 추천 프리셋 <span class="panel-h-sub">실측 검증된 실제 데이터</span></h3>
            <div class="preset-list" id="preset-list">${renderPresetsSSR()}</div>
          </section>
          <form class="panel" id="tool-form" novalidate>
            <h3 class="panel-h">${icon("terminal", 16)} <span id="form-tool-title">get_category_rankings</span> 파라미터</h3>
            <div id="form-fields" class="form-fields"></div>
            <label class="check-row"><input type="checkbox" id="sim-error" ${opts.sim ? "checked" : ""}><span>장애 상황 시뮬레이션 <code>?sim=error</code> — 업스트림 대신 검증 스냅샷으로 응답</span></label>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary" id="run-btn">${icon("play", 15)} 실행</button>
              <button type="button" class="btn btn-ghost" id="reset-btn">초기화</button>
            </div>
          </form>
        </div>
        <div class="sandbox-right">
          <section class="panel result-panel" id="result-panel" aria-live="polite" aria-label="실행 결과">
            <div class="result-toolbar">
              <div class="result-tool-name"><code id="result-tool-label">${esc(initial.tool)}</code></div>
              <div class="result-tabs" role="tablist" aria-label="결과 보기 방식">
                <button type="button" role="tab" class="tab-btn is-active" data-view="cards" id="tab-cards" aria-selected="true">요약 카드</button>
                <button type="button" role="tab" class="tab-btn" data-view="json" id="tab-json" aria-selected="false">원본 JSON</button>
              </div>
            </div>
            <div class="result-status" id="result-status">${initialBadges}</div>
            <div class="result-meta-row" id="result-meta-row"></div>
            <div id="result-live" class="result-live"><div class="result-cards-inner" id="result-cards-inner">${initialCardsBody}</div>${initialFooter}</div>
            <pre class="result-json" id="result-json" hidden><code id="result-json-code"></code></pre>
            <div class="result-actions">
              <button type="button" class="btn btn-small copy-btn" id="copy-summary">${icon("copy", 14)}<span>결과 요약 복사</span></button>
              <span class="result-copy-hint">복사문 끝에 <code>출처: GenRank.com</code>이 자동으로 붙습니다.</span>
            </div>
          </section>
        </div>
      </div>
    </div>
  </section>

  <section id="connect" class="section connect">
    <div class="wrap">
      <header class="section-head">
        <p class="eyebrow">ONE-CLICK CONFIG</p>
        <h2>원클릭 설정 스니펫 생성기</h2>
        <p>탭을 골라 설정을 복사한 뒤, 쓰는 AI 도구의 MCP 설정 파일에 붙여 넣으세요. 원격 <code>/mcp</code>는 키 없이 바로 연결되고, 로컬 stdio는 <code>YOUR_GENRANK_API_KEY</code> 자리만 본인 키로 바꾸면 됩니다.</p>
      </header>
      <div class="panel snippet-panel" id="snippet-generator">
        ${renderSnippetsSSR()}
      </div>
    </div>
  </section>

  <section id="tools" class="section tools-overview">
    <div class="wrap">
      <header class="section-head">
        <p class="eyebrow">MCP TOOLS · 6</p>
        <h2>MCP 툴 6종 한눈에 보기</h2>
        <p>모든 툴은 GenRank API v2의 GET 라우트만 사용하며, 응답에는 <code>meta.source = "출처: GenRank.com"</code>, 안내 문구, 에디션·방법론 버전, 원문 페이지 링크(<code>source_url</code>)가 자동으로 붙습니다.</p>
      </header>
      <div class="tool-details">${renderToolsOverviewSSR()}</div>
    </div>
  </section>

  <section id="api" class="section api-section">
    <div class="wrap">
      <header class="section-head">
        <p class="eyebrow">VERIFIED LIVE · ${esc(SNAPSHOT_BUILT_AT)} KST</p>
        <h2>실측으로 검증한 GenRank API v2 엔드포인트</h2>
        <p>코드를 쓰기 전에 문서(<a href="${GENRANK_DOCS}" target="_blank" rel="noopener">docs.md</a>)뿐 아니라 실제 키로 13개 라우트를 모두 호출해 응답 형태와 헤더를 확인했습니다. 아래 표는 그 실측 결과입니다.</p>
      </header>
      ${renderEndpointTableSSR()}
    </div>
  </section>

  <section id="faq" class="section faq-section">
    <div class="wrap">
      <header class="section-head">
        <p class="eyebrow">FAQ &amp; ARCHITECTURE</p>
        <h2>자주 묻는 질문 · 아키텍처 요약</h2>
      </header>
      <div class="faq-grid">
        <div class="faq-list">${renderFaqSSR()}</div>
        <aside class="arch-card panel" aria-label="아키텍처 요약">
          <h3 class="panel-h">${icon("code", 16)} 아키텍처 한 장 요약</h3>
          <ol class="arch-steps">
            <li><strong>브라우저 / AI 클라이언트</strong><span>MCP 클라이언트(Claude Desktop·Cursor·Gemini CLI) → 원격 <code>POST /mcp</code> 또는 로컬 <code>npx github:helpaboutflux-cpu/grk-mcp</code></span></li>
            <li><strong>Cloudflare Worker (grk-mcp)</strong><span>SSR 페이지 · <code>/api/tool/{name}</code> · <code>/mcp</code> JSON-RPC · 5분 메모리+Cache API 캐시 · ETag 304 · 429/503 폴백 · 키 은닉</span></li>
            <li><strong>GenRank API v2</strong><span><code>https://www.genrank.com/api/v2</code> — <code>Authorization: Bearer &lt;GENRANK_API_KEY&gt;</code> (서버에서만 사용)</span></li>
            <li><strong>폴백 스냅샷</strong><span>업스트림 장애 시 ${esc(SNAPSHOT_BUILT_AT)} 실측 검증 데이터로 응답 (<code>?sim=error</code>로 체험)</span></li>
          </ol>
          <p class="arch-note">${esc(LIMITS.sundayNote)}</p>
        </aside>
      </div>
    </div>
  </section>
</main>

<footer class="site-footer">
  <div class="wrap footer-inner">
    <div class="footer-brand">
      <span class="brand-mark small">${icon("plug", 16)}</span>
      <div><strong>grk-mcp · 젠랭크 에이전트 허브</strong><p>${esc(SOURCE)} · <a href="${GENRANK_HOME}" target="_blank" rel="noopener">GenRank.com</a> · MIT License · <a href="${GITHUB_URL}" target="_blank" rel="noopener">GitHub</a></p></div>
    </div>
    <p class="footer-disclaimer">${esc(DISCLAIMER)}</p>
    <p class="footer-meta">GenRank.com 개발·영상 공모전 2027 개발 트랙 출품작 · v${esc(VERSION)} · <a href="/api/health">/api/health</a> · <a href="/sitemap.xml">sitemap</a></p>
  </div>
</footer>

${jsonScript("grk-catalog", catalog)}
${jsonScript("grk-presets", PRESETS)}
${jsonScript("grk-initial", { ok: initial.ok, tool: initial.tool, args: initial.args, summary: initial.summary, structured: initial.structured, meta: initial.meta, timing_ms: initial.timing_ms, error: initial.error ?? null, sim: !!opts.sim })}
${jsonScript("grk-snippets", SNIPPETS.map((s) => ({ id: s.id, code: s.code })))}
<script src="/app.js" defer></script>
</body>
</html>`;
}

export function renderNotFound(path: string): string {
  return `<!doctype html>
<html lang="ko" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>404 · 찾을 수 없는 페이지 | grk-mcp</title>
<meta name="robots" content="noindex">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/styles.css">
<script>(function(){try{var s=localStorage.getItem("grk-theme");if(s==="dark")document.documentElement.setAttribute("data-theme","dark");}catch(e){}})();</script>
</head>
<body>
<header class="site-header"><div class="wrap header-inner"><a class="brand" href="/"><span class="brand-mark">${icon("plug", 20)}</span><span class="brand-text"><strong>grk-mcp</strong><span class="brand-sep">·</span><span class="brand-sub">젠랭크 에이전트 허브</span></span></a></div></header>
<main class="wrap notfound">
  <p class="eyebrow">404 · NOT FOUND</p>
  <h1>이 주소에는 페이지가 없습니다</h1>
  <p class="lede"><code>${esc(path)}</code> 경로를 찾을 수 없어요. 홈에서 샌드박스를 체험하거나, 원격 MCP 엔드포인트 <code>${esc(MCP_ENDPOINT)}</code> 를 사용하세요.</p>
  <div class="hero-actions"><a class="btn btn-primary" href="/">${icon("play", 15)} 홈으로</a><a class="btn btn-ghost" href="/api/tools">/api/tools</a></div>
</main>
<footer class="site-footer"><div class="wrap footer-inner"><p class="footer-disclaimer">${esc(SOURCE)} · ${esc(DISCLAIMER)}</p></div></footer>
</body>
</html>`;
}

export function faqData(): { q: string; a: string }[] {
  return FAQ;
}
