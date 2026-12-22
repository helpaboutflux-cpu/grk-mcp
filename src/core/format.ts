// Human-readable Korean summaries for each MCP tool result (shown as the first
// text content block in MCP tools/call and as the summary line on the web UI).

import { DISCLAIMER, SOURCE, LANGUAGE_LABEL } from "./constants";
import type { ToolMeta } from "./types";

type Obj = Record<string, unknown>;

function arr<T = Obj>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}
function obj(v: unknown): Obj {
  return v && typeof v === "object" ? (v as Obj) : {};
}
function s(v: unknown, fallback = ""): string {
  return v === null || v === undefined ? fallback : String(v);
}
function n(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function modeLabel(lang: string): string {
  return (LANGUAGE_LABEL as Record<string, string>)[lang] || lang;
}

function changeGlyph(change: unknown, delta: unknown): string {
  if (change === "new") return "신규";
  const d = n(delta);
  if (d === null || change === "same" || d === 0) return "변동 없음";
  return d > 0 ? `▲${d}` : `▼${-d}`;
}

function footer(meta: ToolMeta): string {
  const lines = ["", "—", meta.source, meta.disclaimer];
  const extras: string[] = [];
  if (meta.edition) extras.push(`에디션 ${meta.edition}`);
  if (meta.methodology_version) extras.push(`방법론 v${meta.methodology_version}`);
  if (meta.source_url) extras.push(`원문 ${meta.source_url}`);
  if (extras.length) lines.push("· " + extras.join(" · "));
  const flags: string[] = [];
  if (meta.cached) flags.push(meta.revalidated ? "캐시(ETag 304 재검증)" : "캐시");
  if (meta.fallback) flags.push("검증 스냅샷 대체 응답(2026-12-22)");
  if (meta.stale) flags.push(`stale${meta.stale_at ? ` (${meta.stale_at})` : ""}`);
  if (meta.simulated) flags.push("?sim=error 시뮬레이션");
  if (flags.length) lines.push("· 상태: " + flags.join(" · "));
  const q = meta.quota;
  if (q && (q.remaining_day !== undefined || q.remaining_minute !== undefined)) {
    const parts: string[] = [];
    if (q.remaining_day !== undefined) parts.push(`오늘 ${q.remaining_day}/${q.limit_day ?? "?"}`);
    if (q.remaining_minute !== undefined) parts.push(`이번 분 ${q.remaining_minute}/${q.limit_minute ?? "?"}`);
    if (q.remaining_month !== undefined) parts.push(`이번 달 ${q.remaining_month}/${q.limit_month ?? "?"}`);
    lines.push("· API 여유: " + parts.join(" · "));
  }
  if (meta.notes?.length) {
    for (const note of meta.notes) lines.push("· " + note);
  }
  return lines.join("\n");
}

function fmtRankings(st: Obj, meta: ToolMeta): string {
  const mode = s(st.mode, "ranking");
  const language = s(obj(st.query).language, meta.language);
  if (mode === "category_list") {
    const lines = [`## GenRank 카테고리 목록 (${modeLabel(language)})`, "", s(st.message), ""];
    for (const c of arr<Obj>(st.categories).slice(0, 20)) {
      lines.push(`- \`${s(c.key)}\` ${s(c.name_ko) || s(c.name_en)} — 질문 ${s(c.questions, "?")} · 브랜드 ${s(c.brands, "?")}`);
    }
    return lines.join("\n") + footer(meta);
  }
  if (mode === "no_match" || mode === "category_search") {
    const lines = [mode === "no_match" ? `## 카테고리 검색 결과 없음` : `## 카테고리 후보 (${s(obj(st.query).q)} 검색)`, "", s(st.message), ""];
    for (const c of arr<Obj>(st.candidates)) {
      lines.push(`- \`${s(c.key)}\` ${s(c.name_ko) || s(c.name_en)} (브랜드 ${s(c.brands, "0")})`);
    }
    return lines.join("\n") + footer(meta);
  }
  const cat = obj(st.category);
  const catName = s(cat.name_ko) || s(cat.name_en) || s(cat.key);
  const lines: string[] = [];
  lines.push(`## ${catName} — AI 추천 합의 순위 (${modeLabel(language)} · ${s(st.week_start)} 에디션)`);
  if (st.matched_via) lines.push(`· 검색어 '${s(obj(st.matched_via).query)}' → 카테고리 \`${s(cat.key)}\``);
  lines.push("");
  for (const r of arr<Obj>(st.rankings)) {
    const prev = n(r.previous_rank);
    lines.push(`${s(r.rank)}. ${s(r.name)} — ${s(r.score)}점 (${prev === null ? "신규/비교 없음" : `전주 ${prev}위 → ${s(r.rank)}위 ${changeGlyph(r.change, r.delta)}`})`);
  }
  lines.push("");
  lines.push(`· 전체 ${s(st.total, "?")}개 브랜드 중 상위 ${arr(st.rankings).length}개 · 방법론 v${s(st.methodology_version, "?")}`);
  if (st.previous_week) lines.push(`· 이전 에디션: ${s(st.previous_week)}`);
  if (meta.partial) lines.push("· 일부 데이터는 대체 스냅샷에서 채웠습니다.");
  return lines.join("\n") + footer(meta);
}

function fmtConsensus(st: Obj, meta: ToolMeta): string {
  const mode = s(st.mode, "consensus");
  const q = obj(st.query);
  if (mode === "not_found") {
    return [`## 브랜드를 찾지 못했습니다`, "", s(st.message), "", `· 검색어: ${s(q.query)} (${s(q.language, meta.language)})`].join("\n") + footer(meta);
  }
  const ent = obj(st.entity);
  const cat = obj(st.category);
  const matrix = obj(st.matrix);
  const consensus = obj(matrix.consensus);
  const lines: string[] = [];
  lines.push(`## ${s(ent.name)} — 6개 AI 추천 합의 (${modeLabel(s(q.language, meta.language))})`);
  lines.push("");
  const ss = obj(ent.score_summary);
  if (ss.trials_4w !== undefined) {
    lines.push(`· 4주 포함률 ${Math.round((n(ss.inclusion_rate_4w) ?? 0) * 1000) / 10}% — ${s(ss.mentions_4w)}/${s(ss.trials_4w)}회 언급, 질문 ${s(ss.questions)}개`);
  }
  if (cat.key) {
    lines.push(`· 카테고리: ${s(cat.name_ko) || s(cat.name_en) || s(cat.key)}${cat.rank ? ` ${s(cat.rank)}위 / ${s(cat.total)}개${s(q.category_selection) === "auto" ? " (자동 선택)" : ""}` : ""}`);
  }
  if (consensus.surfaces_total) {
    lines.push(`· 합의도: 6개 중 ${s(consensus.surfaces_mentioning)}개 AI 언급${consensus.unanimous ? " (전원 언급)" : ""} · 언급률 ${((n(consensus.mention_rate) ?? 0) * 100).toFixed(1)}% (${s(consensus.total_mentions)}/${s(consensus.total_trials)}) · ${s(consensus.basis)}`);
    if (consensus.strongest) lines.push(`· 가장 많이 언급한 AI: ${s(obj(consensus.strongest).name)} (${s(obj(consensus.strongest).mentions)}회)`);
    const silent = arr<string>(consensus.silent_models);
    if (silent.length) lines.push(`· 언급 없음: ${silent.join(", ")}`);
  }
  lines.push("");
  const row = obj(matrix.entity_row);
  const cells = arr<Obj>(row.cells);
  if (cells.length) {
    lines.push("| AI | 언급/시도 | 언급률 |");
    lines.push("| --- | ---: | ---: |");
    for (const c of cells) {
      lines.push(`| ${s(c.name)} | ${s(c.mentions)}/${s(c.trials)} | ${((n(c.mention_rate) ?? 0) * 100).toFixed(1)}% |`);
    }
    lines.push("");
    const peers = arr<Obj>(consensus.peers);
    if (peers.length) {
      lines.push(`· 이 카테고리 상위 경쟁: ${peers.slice(0, 4).map((p) => `${s(p.name)}(${s(p.mentions)}회)`).join(", ")} · 언급 수 순위 ${s(consensus.mention_rank_among_peers)}위`);
    }
  }
  const qe = arr<Obj>(st.question_evidence);
  if (qe.length) {
    lines.push("");
    lines.push("**주요 질문 근거**");
    for (const item of qe.slice(0, 3)) {
      lines.push(`- "${s(item.text)}" — 4주 포함률 ${Math.round((n(item.inclusion_rate_4w) ?? 0) * 1000) / 10}%${item.mean_rank ? `, 평균 ${s(item.mean_rank)}위` : ""}`);
    }
  }
  const fpb = obj(st.first_place_bias);
  if (fpb.models_ranked) {
    lines.push(`· 1순위권 편중: 상위 질문 기준 가중 평균 순위가 2위 이내인 AI ${s(fpb.models_with_weighted_mean_rank_le_2)}/${s(fpb.models_ranked)}곳`);
  }
  return lines.join("\n") + footer(meta);
}

function fmtTrends(st: Obj, meta: ToolMeta): string {
  const mode = s(st.mode, "entity_history");
  const lines: string[] = [];
  if (mode === "entity_history") {
    const ent = obj(st.entity);
    lines.push(`## ${s(ent.name)} — 순위 추이 (${modeLabel(s(obj(st.query).language, meta.language))}, 최근 ${s(st.weeks_requested)}개 에디션)`);
    lines.push("");
    for (const c of arr<Obj>(st.categories)) {
      const cat = obj(c.category);
      const latest = obj(c.latest);
      const first = obj(c.first);
      const bm = obj(c.biggest_move);
      const dp = n(c.delta_period);
      const glyph = dp === null ? "변동 비교 없음" : dp > 0 ? `▲${dp}` : dp < 0 ? `▼${-dp}` : "변동 없음";
      const bmDelta = n(bm.delta);
      lines.push(`- **${s(cat.name_ko) || s(cat.name_en) || s(cat.key)}**: ${first.rank !== undefined ? s(first.rank) : "?"}위 → ${latest.rank !== undefined ? s(latest.rank) : "?"}위 (${glyph}) · 최고 ${s(c.best_rank)}위 / 최저 ${s(c.worst_rank)}위${bm.week_start ? ` · 최대 변동 ${s(bm.week_start)} ${s(bm.from_rank)}→${s(bm.to_rank)}위 (${bmDelta !== null && bmDelta > 0 ? "+" : ""}${s(bm.delta)})` : ""}`);
      const series = arr<Obj>(c.series);
      if (series.length) lines.push(`  - 흐름: ${series.map((p) => `${s(p.rank)}`).join(" → ")} (${s(series[0].week_start)} ~ ${s(series[series.length - 1].week_start)})`);
    }
    const movers = obj(st.movers);
    if (arr(movers.risers).length) lines.push("", `· 기간 내 상승: ${arr<Obj>(movers.risers).map((m) => `${s(m.category_name)} +${s(m.delta_period)}`).join(", ")}`);
    if (arr(movers.fallers).length) lines.push(`· 기간 내 하락: ${arr<Obj>(movers.fallers).map((m) => `${s(m.category_name)} ${s(m.delta_period)}`).join(", ")}`);
    return lines.join("\n") + footer(meta);
  }
  // category history
  const cat = obj(st.category);
  lines.push(`## ${s(cat.name_ko) || s(cat.name_en) || s(cat.key)} — 상위 브랜드 순위 추이 (최근 ${arr(st.weeks).length}개 에디션)`);
  lines.push("");
  const movers = obj(st.movers);
  if (arr(movers.risers).length) lines.push(`· 기간 내 상승: ${arr<Obj>(movers.risers).map((m) => `${s(m.name)} ${s(m.from_rank)}→${s(m.to_rank)}위 (+${s(m.delta_period)})`).join(", ")}`);
  if (arr(movers.fallers).length) lines.push(`· 기간 내 하락: ${arr<Obj>(movers.fallers).map((m) => `${s(m.name)} ${s(m.from_rank)}→${s(m.to_rank)}위 (${s(m.delta_period)})`).join(", ")}`);
  if (arr(movers.spikes).length) lines.push(`· 급변동(한 주 3계단 이상): ${arr<Obj>(movers.spikes).slice(0, 5).map((sp) => `${s(sp.name)} ${s(sp.week_start)} ${s(sp.from_rank)}→${s(sp.to_rank)}위`).join(" · ")}`);
  lines.push("");
  lines.push("| 순위 | 브랜드 | 최근 순위 | 기간 변동 | 흐름 |");
  lines.push("| ---: | --- | ---: | ---: | --- |");
  for (const e of arr<Obj>(st.entities).slice(0, 15)) {
    const series = arr<Obj>(e.series).map((p) => (p.rank === null ? "–" : s(p.rank))).join(" → ");
    const latestRank = obj(e.latest).rank ?? e.current_rank;
    const dp = n(e.delta_period);
    lines.push(`| ${s(latestRank)} | ${s(e.name)} | ${s(latestRank)} | ${dp === null ? "–" : (dp > 0 ? "+" : "") + dp} | ${series} |`);
  }
  if (arr(st.methodology_breaks).length) lines.push("", `· 방법론 비교 단절 구간: ${arr<string>(st.methodology_breaks).join(", ")}`);
  return lines.join("\n") + footer(meta);
}

function fmtCitations(st: Obj, meta: ToolMeta): string {
  const mode = s(st.mode, "question");
  const lines: string[] = [];
  if (mode === "question") {
    const q = obj(st.question);
    lines.push(`## "${s(q.text)}" — AI 답변·인용 출처 근거 (${modeLabel(s(obj(st.query).language, meta.language))} · ${s(st.week_start)} 에디션)`);
    lines.push("");
    lines.push(`· 질문 슬러그 \`${s(q.slug)}\` · 의도 ${s(q.intent, "-")} · 토픽 ${s(q.topic, "-")}`);
    const top = arr<Obj>(st.top_entities).slice(0, 5);
    if (top.length) lines.push(`· 6개 AI 공통 언급 상위: ${top.map((e) => `${s(e.name)}(${s(e.mentions)}개 AI)`).join(", ")}`);
    lines.push("");
    lines.push("**모델별 답변 요약**");
    for (const a of arr<Obj>(st.answers)) {
      const ents = arr<Obj>(a.ranked_entities).slice(0, 3).map((e) => `${s(e.rank)}. ${s(e.name)}`).join(", ");
      lines.push(`- **${s(a.model_name)}** (${s(a.status)} · 인용 ${s(a.citation_count)}개/${s(a.domain_count)}개 도메인): ${ents || "추천 엔티티 없음"}`);
    }
    lines.push("");
    lines.push("**많이 인용된 출처 도메인**");
    for (const d of arr<Obj>(st.domains).slice(0, 8)) {
      lines.push(`- ${s(d.domain)} (${s(d.type, "기타")}) — ${s(d.responses)}개 모델 답변에서 ${s(d.citations)}회 인용`);
    }
    const types = arr<Obj>(st.types);
    if (types.length) lines.push("", `· 출처 유형 분포: ${types.slice(0, 5).map((t) => `${s(t.type)} ${Math.round((n(t.share) ?? 0) * 100)}%`).join(" · ")}`);
    return lines.join("\n") + footer(meta);
  }
  const cat = obj(st.category);
  lines.push(`## ${s(cat.name_ko) || s(cat.name_en) || s(cat.key)} — 주간 인용 출처 (${modeLabel(s(obj(st.query).language, meta.language))} · ${s(st.week_start)} 주)`);
  lines.push("");
  const totals = obj(st.totals);
  lines.push(`· 답변 ${s(totals.answers)}개 중 ${s(totals.cited_answers)}개가 출처를 인용 (${Math.round((n(totals.citation_rate) ?? 0) * 1000) / 10}%)`);
  lines.push("");
  lines.push("**출처 도메인 Top " + arr(st.domains).length + "**");
  for (const d of arr<Obj>(st.domains)) {
    lines.push(`- ${s(d.domain)} (${s(d.type)}) — 답변 ${s(d.responses)}개(점유 ${Math.round((n(d.share_of_answers) ?? 0) * 1000) / 10}%) · ${s(d.models)}개 AI · 질문 ${s(d.questions)}개`);
    const u = arr<Obj>(d.urls)[0];
    if (u && u.url) lines.push(`  - 대표: ${s(u.title).slice(0, 60)} — ${s(u.url)}`);
  }
  const types = arr<Obj>(st.types);
  if (types.length) lines.push("", `· 출처 유형 분포: ${types.filter((t) => (n(t.responses) ?? 0) > 0).map((t) => `${s(t.type)} ${Math.round((n(t.share) ?? 0) * 100)}%`).join(" · ")}`);
  return lines.join("\n") + footer(meta);
}

function fmtGraph(st: Obj, meta: ToolMeta): string {
  const mode = s(st.mode, "entity_graph");
  const lines: string[] = [];
  if (mode === "entity_graph") {
    const ent = obj(st.entity);
    const win = obj(st.window);
    lines.push(`## ${s(ent.name)} — 공동 언급 브랜드 (최근 ${s(win.weeks, "4")}주 · ${s(st.scope)}${win.to_week ? ` ~ ${s(win.to_week)}` : ""})`);
    lines.push("");
    const comps = arr<Obj>(st.key_competitors);
    comps.forEach((c) => {
      lines.push(`${s(c.rank)}. ${s(c.name)} — 함께 언급된 답변 ${s(c.answers)}개 (질문 ${s(c.questions)}개 · AI 표면 ${s(c.surfaces)}곳)`);
    });
    if (!comps.length) lines.push("공동 언급 데이터가 없습니다.");
    const srcs = arr<Obj>(st.sources).slice(0, 6);
    if (srcs.length) lines.push("", `· 주요 출처 도메인: ${srcs.map((x) => `${s(x.domain)}(${s(x.type)}, ${s(x.answers)})`).join(", ")}`);
    return lines.join("\n") + footer(meta);
  }
  const cat = obj(st.category);
  const win = obj(st.window);
  lines.push(`## ${s(cat.name_ko) || s(cat.name_en) || s(cat.key)} — 공동 언급 네트워크 (최근 ${s(win.weeks, "4")}주 · ${s(win.from_week, "?")} ~ ${s(win.to_week, "?")})`);
  lines.push("");
  lines.push(`· 노드 ${arr(st.nodes).length}개 · 엣지 ${arr(st.edges).length}개`);
  lines.push("");
  lines.push("**핵심 경쟁군 (함께 언급된 쌍)**");
  for (const c of arr<Obj>(st.key_competitors).slice(0, 8)) {
    lines.push(`${s(c.rank)}. ${s(c.a)} ↔ ${s(c.b)} — 답변 ${s(c.answers)}개 (질문 ${s(c.questions)}개 · AI 표면 ${s(c.surfaces)}곳)`);
  }
  const sd = arr<Obj>(obj(st.sources).domains).slice(0, 6);
  if (sd.length) lines.push("", `· 주요 출처 도메인: ${sd.map((x) => `${s(x.domain)}(${s(x.type)}, ${s(x.answers)})`).join(", ")}`);
  const links = arr<Obj>(obj(st.sources).links).slice(0, 4);
  if (links.length) lines.push(`· 도메인→브랜드 흐름: ${links.map((l) => `${s(l.domain)} → ${s(l.entity)}(${s(l.answers)})`).join(", ")}`);
  return lines.join("\n") + footer(meta);
}

function fmtRegions(st: Obj, meta: ToolMeta): string {
  const cat = obj(st.category);
  const lines: string[] = [];
  lines.push(`## ${s(cat.name_ko) || s(cat.name_en) || s(cat.key)} — 한국 vs 북미 AI 추천 비교`);
  lines.push("");
  for (const comp of arr<Obj>(st.comparisons)) {
    lines.push(`### ${s(comp.label)} (${s(comp.region)} · ${s(comp.cadence_label)} · ${s(comp.week_start)}${comp.region === "en" ? " 월간 에디션" : ""}, 방법론 v${s(comp.methodology_version)})`);
    for (const r of arr<Obj>(comp.rankings)) {
      lines.push(`${s(r.rank)}. ${s(r.name)} — ${s(r.score)}점${r.previous_rank !== null && r.previous_rank !== undefined ? ` (전주 ${s(r.previous_rank)}위)` : ""}`);
    }
    lines.push("");
  }
  const common = arr<Obj>(st.common_brands);
  const only = obj(st.only_in);
  lines.push(`· 이름이 같은 공통 브랜드: ${common.length ? common.map((c) => `${s(c.name)}(ko ${s(c.ko_rank)}위 / en ${s(c.en_rank)}위)`).join(", ") : "없음"}`);
  if (arr<string>(only.ko).length) lines.push(`· 한국에만: ${arr<string>(only.ko).join(", ")}`);
  if (arr<string>(only.en).length) lines.push(`· 북미에만: ${arr<string>(only.en).join(", ")}`);
  const cov = obj(st.regional_coverage);
  for (const [lang, c] of Object.entries(cov)) {
    const cc = obj(c);
    if (cc.category_key) lines.push(`· ${lang} 지역 인덱스: 지역 ${s(cc.regions_total)}곳 중 이 카테고리 측정 지역 ${s(cc.regions_with_category_leaf)}곳(공개 ${s(cc.published_leaves)}곳, 최대 ${s(cc.max_weeks_measured)}주 측정)`);
  }
  return lines.join("\n") + footer(meta);
}

export function formatSummary(tool: string, st: Obj, meta: ToolMeta): string {
  switch (tool) {
    case "get_category_rankings":
      return fmtRankings(st, meta);
    case "compare_brand_consensus":
      return fmtConsensus(st, meta);
    case "get_brand_history_trends":
      return fmtTrends(st, meta);
    case "get_citation_evidence":
      return fmtCitations(st, meta);
    case "explore_comention_graph":
      return fmtGraph(st, meta);
    case "compare_regions":
      return fmtRegions(st, meta);
    default:
      return JSON.stringify(st, null, 2) + footer(meta);
  }
}

export { SOURCE, DISCLAIMER };
