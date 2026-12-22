/* grk-mcp live playground client */
(function () {
  "use strict";

  var $ = function (sel, el) { return (el || document).querySelector(sel); };
  var $$ = function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); };

  function parseJsonScript(id) {
    var el = document.getElementById(id);
    if (!el) return null;
    try { return JSON.parse(el.textContent); } catch (e) { return null; }
  }

  var catalog = parseJsonScript("grk-catalog") || [];
  var presets = parseJsonScript("grk-presets") || [];
  var snippets = parseJsonScript("grk-snippets") || [];
  var initial = parseJsonScript("grk-initial") || {};
  var toolMap = {};
  catalog.forEach(function (t) { toolMap[t.name] = t; });

  var state = {
    tool: initial.tool || "get_category_rankings",
    view: "cards",
    sim: !!initial.sim,
    result: initial,
    activePreset: null,
    loading: false
  };

  // ---------- tiny helpers ----------
  function esc(v) {
    return String(v === null || v === undefined ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function fixed(v, n) { return isNum(v) ? v.toFixed(n) : "–"; }
  function pct(v, digits) { return isNum(v) ? (v * 100).toFixed(digits === undefined ? 1 : digits) + "%" : "–"; }
  function signed(v) { return isNum(v) ? (v > 0 ? "+" + v : String(v)) : "–"; }
  function langLabel(l) { return l === "en" ? "북미 (월간)" : l === "ko" ? "한국 (주간)" : (l || ""); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function obj(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }

  var IC = {
    external: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/></svg>',
    copy: '<svg class="ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>',
    check: '<svg class="ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 12.5 5 5L20 6.5"/></svg>',
    play: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4.5v15l13-7.5-13-7.5Z"/></svg>'
  };

  function deltaBadge(change, delta) {
    if (change === "new") return '<span class="delta delta-new">신규/비교없음</span>';
    if (!isNum(delta) || change === "same" || delta === 0) return '<span class="delta delta-flat">변동 없음</span>';
    return delta > 0 ? '<span class="delta delta-up">▲' + delta + "</span>" : '<span class="delta delta-down">▼' + Math.abs(delta) + "</span>";
  }

  function sparkline(series, opts) {
    opts = opts || {};
    var w = opts.w || 132, h = opts.h || 34, pad = 5;
    var vals = arr(series).map(function (p) { return p && isNum(p.rank) ? p.rank : null; });
    var nums = vals.filter(function (v) { return v !== null; });
    if (nums.length < 2) return '<span class="muted">데이터 부족</span>';
    var min = Math.min.apply(null, nums), max = Math.max.apply(null, nums);
    var span = Math.max(1, max - min);
    var n = vals.length;
    var d = "", pen = false;
    for (var i = 0; i < n; i++) {
      var v = vals[i];
      if (v === null) { pen = false; continue; }
      var x = pad + (i * (w - pad * 2)) / Math.max(1, n - 1);
      var y = pad + ((v - min) / span) * (h - pad * 2);
      d += (pen ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1) + " ";
      pen = true;
    }
    var lastIdx = -1;
    for (var j = vals.length - 1; j >= 0; j--) { if (vals[j] !== null) { lastIdx = j; break; } }
    var lx = pad + (lastIdx * (w - pad * 2)) / Math.max(1, n - 1);
    var ly = pad + ((vals[lastIdx] - min) / span) * (h - pad * 2);
    return '<svg class="spark" viewBox="0 0 ' + w + " " + h + '" width="' + w + '" height="' + h + '" role="img" aria-label="순위 추이 그래프">' +
      '<path d="' + d.trim() + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="3" fill="currentColor"/></svg>';
  }

  function statTile(label, value, sub) {
    return '<div class="stat"><span class="stat-label">' + esc(label) + '</span><span class="stat-value">' + esc(value) + "</span>" + (sub ? '<span class="stat-sub">' + esc(sub) + "</span>" : "") + "</div>";
  }

  function bar(rate) {
    var p = Math.max(0, Math.min(1, isNum(rate) ? rate : 0));
    return '<span class="bar" aria-hidden="true"><span class="bar-fill" style="width:' + (p * 100).toFixed(1) + '%"></span></span>';
  }

  // =====================================================================
  // Card renderers per tool
  // =====================================================================

  function renderRankList(rows, compact) {
    return '<ol class="rank-list' + (compact ? " compact" : "") + '">' + arr(rows).map(function (r, i) {
      var prev = r.previous_rank;
      var sub = '<code>' + esc(r.slug) + "</code>" + (prev !== null && prev !== undefined ? " · 전주 " + esc(prev) + "위" : " · 전주 비교 없음");
      return '<li class="rank-row">' +
        '<span class="rank-num">' + esc(r.rank !== undefined ? r.rank : i + 1) + "</span>" +
        '<div class="rank-main"><a class="rank-name" href="' + esc(r.source_url || "#") + '" target="_blank" rel="noopener">' + esc(r.name) + " " + IC.external + "</a>" +
        '<span class="rank-sub">' + sub + "</span></div>" +
        '<span class="rank-score">' + fixed(r.score, 2) + "<small>점</small></span>" +
        deltaBadge(r.change, r.delta) + "</li>";
    }).join("") + "</ol>";
  }

  function cardsCategoryRankings(st) {
    var q = obj(st.query);
    var lang = q.language || "ko";
    if (st.mode === "category_list") {
      return '<div class="rc-head"><div><p class="rc-kicker">카테고리 목록 · ' + esc(langLabel(lang)) + '</p><h3 class="rc-title">GenRank 카테고리</h3></div><span class="rc-count">' + arr(st.categories).length + "개 표시</span></div>" +
        '<p class="rc-note">' + esc(st.message || "") + "</p>" +
        '<div class="chip-cloud">' + arr(st.categories).map(function (c) {
          return '<button type="button" class="chip chip-btn" data-fill-key="' + esc(c.key) + '" title="이 카테고리로 순위 조회"><strong>' + esc(c.name_ko || c.name_en) + "</strong> <code>" + esc(c.key) + "</code> <span>질문 " + esc(c.questions) + " · 브랜드 " + esc(c.brands) + "</span></button>";
        }).join("") + "</div>";
    }
    if (st.mode === "no_match" || st.mode === "category_search") {
      return '<div class="empty-state"><p class="empty-title">' + (st.mode === "category_search" ? "측정 데이터가 없는 카테고리입니다" : "카테고리를 찾지 못했습니다") + '</p><p class="rc-note">' + esc(st.message || "") + "</p>" +
        (arr(st.candidates).length ? '<div class="chip-cloud">' + arr(st.candidates).map(function (c) {
          return '<button type="button" class="chip chip-btn" data-fill-key="' + esc(c.key) + '"><strong>' + esc(c.name_ko || c.name_en) + "</strong> <code>" + esc(c.key) + "</code> <span>브랜드 " + esc(c.brands || 0) + "</span></button>";
        }).join("") + "</div>" : "") + "</div>";
    }
    var cat = obj(st.category);
    return '<div class="rc-head"><div><p class="rc-kicker">' + esc(langLabel(lang)) + " · " + esc(st.week_start) + " 에디션 · 방법론 v" + esc(st.methodology_version) + "</p>" +
      '<h3 class="rc-title">' + esc(cat.name_ko || cat.name_en || cat.key) + "</h3>" +
      (st.matched_via ? '<p class="rc-note">검색어 \'' + esc(obj(st.matched_via).query) + "' → <code>" + esc(cat.key) + "</code></p>" : "") +
      "</div>" +
      '<span class="rc-count">전체 ' + esc(st.total) + "개 브랜드</span></div>" +
      renderRankList(st.rankings) +
      '<p class="rc-foot-note">' + (st.previous_week ? "이전 에디션 " + esc(st.previous_week) + " 대비 변동 · " : "") + "방법론 v" + esc(st.methodology_version) + " · 점수는 같은 카테고리·같은 주 안에서만 비교하세요.</p>";
  }

  function cardsConsensus(st) {
    if (st.mode === "not_found") {
      return '<div class="empty-state"><p class="empty-title">브랜드를 찾지 못했습니다</p><p class="rc-note">' + esc(st.message || "") + "</p></div>";
    }
    var ent = obj(st.entity), cat = obj(st.category), mat = obj(st.matrix), con = obj(mat.consensus), row = obj(mat.entity_row), ss = obj(ent.score_summary);
    var q = obj(st.query);
    var tiles = [
      statTile("6개 AI 중 언급", con.surfaces_total ? con.surfaces_mentioning + " / " + con.surfaces_total + (con.unanimous ? " (전원)" : "") : "–", con.consensus_rate !== null ? "합의도 " + pct(con.consensus_rate, 0) : ""),
      statTile("4주 언급률", pct(con.mention_rate), con.total_trials ? con.total_mentions + " / " + con.total_trials + "회" : ""),
      statTile("4주 포함률", ss.inclusion_rate_4w !== undefined ? pct(ss.inclusion_rate_4w) : "–", ss.trials_4w !== undefined ? ss.mentions_4w + " / " + ss.trials_4w + "회 · 질문 " + ss.questions + "개" : ""),
      statTile("가장 강한 AI", con.strongest ? con.strongest.name : "–", con.strongest ? con.strongest.mentions + "회 언급" : "")
    ].join("");

    var cells = arr(row.cells);
    var matrixHtml = "";
    if (cells.length) {
      matrixHtml = '<div class="table-wrap"><table class="data-table compact-table"><thead><tr><th>AI 서비스</th><th>언급 / 시도</th><th>언급률</th><th></th></tr></thead><tbody>' +
        cells.map(function (c) {
          return "<tr><td>" + esc(c.name) + (c.role === "observed" ? ' <span class="tag">관측</span>' : "") + "</td><td>" + esc(c.mentions) + " / " + esc(c.trials) + "</td><td>" + pct(c.mention_rate) + "</td><td>" + bar(c.mention_rate) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
      var peers = arr(con.peers);
      if (peers.length) {
        matrixHtml += '<div class="peer-row"><span class="peer-label">이 카테고리 경쟁</span>' + peers.slice(0, 6).map(function (p) {
          return '<span class="chip chip-sm">' + esc(p.name) + " <span>" + esc(p.mentions) + "회" + (p.pinned ? " · 기준" : "") + "</span></span>";
        }).join("") + '<span class="peer-rank">언급 수 ' + esc(con.mention_rank_among_peers) + "위</span></div>";
      }
    }

    var qe = arr(st.question_evidence).slice(0, 3).map(function (item) {
      var models = arr(item.models).map(function (m) {
        return '<span class="chip chip-sm">' + esc(m.name) + " <span>" + esc(m.mentions) + "/" + esc(m.trials) + (m.mean_rank !== null && m.mean_rank !== undefined ? " · 평균 " + esc(m.mean_rank) + "위" : "") + "</span></span>";
      }).join("");
      return '<div class="evidence-item"><div class="evidence-head"><a href="' + esc(item.source_url) + '" target="_blank" rel="noopener">' + esc(item.text) + " " + IC.external + "</a>" +
        '<span class="evidence-meta">4주 포함률 ' + pct(item.inclusion_rate_4w) + (item.mean_rank !== null && item.mean_rank !== undefined ? " · 평균 " + esc(item.mean_rank) + "위" : "") + "</span></div>" +
        '<div class="chip-cloud">' + models + "</div></div>";
    }).join("");

    var cats = arr(st.categories_ranked).filter(function (c) { return c.level >= 2 && c.rank; }).slice(0, 6).map(function (c) {
      return '<span class="chip chip-sm">' + esc(c.name_ko || c.name_en) + " <span>" + esc(c.rank) + "위 / " + esc(c.total) + "</span></span>";
    }).join("");

    return '<div class="rc-head"><div><p class="rc-kicker">' + esc(langLabel(q.language)) + " · 브랜드 6개 AI 합의" + (q.category_key ? " · <code>" + esc(q.category_key) + "</code>" : "") + "</p>" +
      '<h3 class="rc-title">' + esc(ent.name) + (ent.website ? ' <a class="title-link" href="https://' + esc(ent.website) + '" target="_blank" rel="noopener">' + esc(ent.website) + " " + IC.external + "</a>" : "") + "</h3>" +
      (ent.description ? '<p class="rc-note">' + esc(ent.description) + "</p>" : "") + "</div>" +
      (cat.key ? '<span class="rc-count">' + esc(cat.name_ko || cat.name_en || cat.key) + (cat.rank ? " · " + cat.rank + "위 / " + cat.total + "개" : "") + "</span>" : "") + "</div>" +
      '<div class="stat-row">' + tiles + "</div>" +
      (con.basis ? '<p class="rc-foot-note">합의도 근거: ' + esc(con.basis) + (mat.window ? " (" + esc(mat.window.from_week) + " ~ " + esc(mat.window.to_week) + ")" : "") + (arr(con.silent_models).length ? " · 언급 없음: " + esc(arr(con.silent_models).join(", ")) : "") + "</p>" : "") +
      matrixHtml +
      (qe ? '<h4 class="rc-sub">질문별 근거 (overview)</h4>' + qe : "") +
      (cats ? '<h4 class="rc-sub">순위가 있는 카테고리</h4><div class="chip-cloud">' + cats + "</div>" : "");
  }

  function cardsTrends(st) {
    var q = obj(st.query);
    if (st.mode === "entity_history") {
      var ent = obj(st.entity);
      var cats = arr(st.categories).map(function (c) {
        var cat = obj(c.category), latest = obj(c.latest), first = obj(c.first), bm = obj(c.biggest_move);
        return '<div class="trend-card"><div class="trend-head"><div><h4>' + esc(cat.name_ko || cat.name_en || cat.key) + '</h4><span class="rc-sub mono">' + esc(cat.key) + "</span></div>" +
          deltaBadge(c.delta_period > 0 ? "up" : c.delta_period < 0 ? "down" : "same", Math.abs(isNum(c.delta_period) ? c.delta_period : 0)) + "</div>" +
          '<div class="trend-body"><div class="trend-spark">' + sparkline(c.series, { w: 168, h: 44 }) + "</div>" +
          '<div class="trend-stats">' +
          '<span><strong>' + esc(first.rank !== undefined ? first.rank : "–") + "위</strong> → <strong>" + esc(latest.rank !== undefined ? latest.rank : "–") + "위</strong></span>" +
          "<span>최고 " + esc(c.best_rank) + "위 · 최저 " + esc(c.worst_rank) + "위</span>" +
          (bm.week_start ? "<span>최대 변동 " + esc(bm.week_start) + " " + esc(bm.from_rank) + "→" + esc(bm.to_rank) + "위</span>" : "") +
          "</div></div>" +
          '<div class="series-line">' + arr(c.series).map(function (p) { return '<span class="series-pt"><i>' + esc(String(p.week_start).slice(5)) + "</i><b>" + esc(p.rank) + "위</b></span>"; }).join("") + "</div>" +
          "</div>";
      }).join("");
      var movers = obj(st.movers);
      return '<div class="rc-head"><div><p class="rc-kicker">' + esc(langLabel(q.language)) + " · 최근 " + esc(st.weeks_requested) + "개 에디션 · " + esc(ent.slug) + '</p><h3 class="rc-title">' + esc(ent.name) + " 순위 추이</h3></div>" +
        '<span class="rc-count">' + arr(st.categories).length + "개 카테고리</span></div>" + cats +
        ((arr(movers.risers).length || arr(movers.fallers).length) ? '<div class="movers">' +
          (arr(movers.risers).length ? '<div class="mover-col"><span class="mover-h up">기간 내 상승</span>' + arr(movers.risers).map(function (m) { return '<span class="chip chip-sm">' + esc(m.category_name) + " <span>" + signed(m.delta_period) + "</span></span>"; }).join("") + "</div>" : "") +
          (arr(movers.fallers).length ? '<div class="mover-col"><span class="mover-h down">기간 내 하락</span>' + arr(movers.fallers).map(function (m) { return '<span class="chip chip-sm">' + esc(m.category_name) + " <span>" + signed(m.delta_period) + "</span></span>"; }).join("") + "</div>" : "") +
          "</div>" : "");
    }
    // category history
    var cat = obj(st.category);
    var rows = arr(st.entities).map(function (e) {
      var latest = obj(e.latest);
      var spikes = arr(e.spikes).map(function (s) { return '<span class="badge ' + (s.kind === "rise" ? "badge-ok" : "badge-warn") + '">' + esc(String(s.week_start).slice(5)) + " " + esc(s.from_rank) + "→" + esc(s.to_rank) + "</span>"; }).join(" ");
      return "<tr><td>" + esc(latest.rank !== undefined ? latest.rank : e.current_rank) + "</td><td><strong>" + esc(e.name) + "</strong></td><td>" + sparkline(e.series, { w: 120, h: 30 }) + "</td><td>" + signed(e.delta_period) + "</td><td>" + (spikes || '<span class="muted">–</span>') + "</td></tr>";
    }).join("");
    var mv = obj(st.movers);
    return '<div class="rc-head"><div><p class="rc-kicker">' + esc(langLabel(q.language)) + " · 최근 " + arr(st.weeks).length + "개 에디션 · <code>" + esc(cat.key) + '</code></p><h3 class="rc-title">' + esc(cat.name_ko || cat.name_en) + " 상위 브랜드 순위 추이</h3></div></div>" +
      '<div class="table-wrap"><table class="data-table compact-table"><thead><tr><th>최근</th><th>브랜드</th><th>흐름</th><th>기간 변동</th><th>급변동 (한 주 3계단↑)</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
      ((arr(mv.risers).length || arr(mv.fallers).length) ? '<div class="movers">' +
        (arr(mv.risers).length ? '<div class="mover-col"><span class="mover-h up">기간 내 상승</span>' + arr(mv.risers).map(function (m) { return '<span class="chip chip-sm">' + esc(m.name) + " <span>" + esc(m.from_rank) + "→" + esc(m.to_rank) + "위 " + signed(m.delta_period) + "</span></span>"; }).join("") + "</div>" : "") +
        (arr(mv.fallers).length ? '<div class="mover-col"><span class="mover-h down">기간 내 하락</span>' + arr(mv.fallers).map(function (m) { return '<span class="chip chip-sm">' + esc(m.name) + " <span>" + esc(m.from_rank) + "→" + esc(m.to_rank) + "위 " + signed(m.delta_period) + "</span></span>"; }).join("") + "</div>" : "") +
        "</div>" : "") +
      '<p class="rc-foot-note">흐름 그래프는 위가 높은 순위(1위)입니다. ' + (arr(st.methodology_breaks).length ? "방법론 비교 단절: " + esc(arr(st.methodology_breaks).join(", ")) : "기간 내 방법론 비교 단절 없음") + "</p>";
  }

  function cardsCitations(st) {
    var q = obj(st.query);
    if (st.mode === "question") {
      var question = obj(st.question);
      var answers = arr(st.answers).map(function (a) {
        var ents = arr(a.ranked_entities).map(function (e) { return '<span class="chip chip-sm"><b>' + esc(e.rank) + "</b> " + esc(e.name) + "</span>"; }).join("");
        var cits = arr(a.citations).slice(0, 6).map(function (c) {
          return '<li><a href="' + esc(c.url) + '" target="_blank" rel="noopener">' + esc(c.domain) + " " + IC.external + '</a><span class="cite-title">' + esc((c.title || "").slice(0, 70)) + "</span></li>";
        }).join("");
        return '<article class="answer-card"><header class="answer-head"><h4>' + esc(a.model_name) + '</h4><span class="badge ' + (a.status === "ok" ? "badge-ok" : "badge-warn") + '">' + esc(a.status) + "</span><span class=\"badge badge-lg\">인용 " + esc(a.citation_count) + "건 · " + esc(a.domain_count) + "도메인</span></header>" +
          (ents ? '<div class="chip-cloud">' + ents + "</div>" : "") +
          '<p class="answer-excerpt">' + esc(a.excerpt) + "…</p>" +
          '<details class="answer-full"><summary>답변 원문 전체 보기 (' + a.response_text.length + "자)</summary><p>" + esc(a.response_text) + "</p></details>" +
          (cits ? '<ul class="cite-list">' + cits + "</ul>" : '<p class="muted">인용 출처 없음</p>') +
          "</article>";
      }).join("");
      var domains = arr(st.domains).slice(0, 10).map(function (d) {
        return '<li class="domain-row"><div class="domain-main"><strong>' + esc(d.domain) + '</strong> <span class="tag">' + esc(d.type || "기타") + '</span><span class="domain-meta">' + esc(d.responses) + "개 모델 답변 · " + esc(d.citations) + "회 인용</span></div></li>";
      }).join("");
      var types = arr(st.types).map(function (t) { return '<span class="chip chip-sm">' + esc(t.type) + " <span>" + pct(t.share, 0) + "</span></span>"; }).join("");
      var top = arr(st.top_entities).map(function (e) { return '<span class="chip chip-sm">' + esc(e.name) + " <span>" + esc(e.mentions) + "개 AI</span></span>"; }).join("");
      return '<div class="rc-head"><div><p class="rc-kicker">' + esc(langLabel(q.language)) + " · " + esc(st.week_start) + " 에디션 · 질문 <code>" + esc(question.slug) + '</code></p><h3 class="rc-title">“' + esc(question.text) + '”</h3></div><span class="rc-count">' + arr(st.answers).length + "개 모델 답변</span></div>" +
        (top ? '<div class="chip-cloud"><span class="cloud-label">6개 AI 공통 언급 상위</span>' + top + "</div>" : "") +
        '<div class="answer-grid">' + answers + "</div>" +
        '<div class="two-col"><div><h4 class="rc-sub">많이 인용된 출처 도메인</h4><ul class="domain-list">' + domains + "</ul></div>" +
        '<div><h4 class="rc-sub">출처 유형 분포</h4><div class="chip-cloud">' + (types || '<span class="muted">유형 정보 없음</span>') + "</div>" +
        (arr(st.inclusion_top).length ? '<h4 class="rc-sub">4주 포함률 상위 엔티티</h4><div class="chip-cloud">' + arr(st.inclusion_top).slice(0, 6).map(function (e) { return '<span class="chip chip-sm">' + esc(e.name) + " <span>" + pct(e.inclusion_rate_4w) + "</span></span>"; }).join("") + "</div>" : "") +
        "</div></div>";
    }
    // category citations
    var cat = obj(st.category);
    var totals = obj(st.totals);
    var doms = arr(st.domains).map(function (d) {
      var u = arr(d.urls)[0];
      return '<li class="domain-row"><div class="domain-main"><strong>' + esc(d.domain) + '</strong> <span class="tag">' + esc(d.type) + '</span><span class="domain-meta">답변 ' + esc(d.responses) + "개 (" + pct(d.share_of_answers) + ") · " + esc(d.models) + "개 AI · 질문 " + esc(d.questions) + "개</span>" + bar(d.share_of_answers) + "</div>" +
        (u ? '<a class="domain-url" href="' + esc(u.url) + '" target="_blank" rel="noopener">' + esc((u.title || u.url).slice(0, 78)) + " " + IC.external + "</a>" : "") + "</li>";
    }).join("");
    var types2 = arr(st.types).filter(function (t) { return t.responses > 0; }).map(function (t) { return '<span class="chip chip-sm">' + esc(t.type) + " <span>" + pct(t.share, 0) + " · " + esc(t.responses) + "</span></span>"; }).join("");
    var ansRows = arr(st.answers).map(function (a) { return "<tr><td>" + esc(a.name) + "</td><td>" + esc(a.asked) + "</td><td>" + esc(a.answers) + "</td><td>" + esc(a.cited_answers) + "</td><td>" + pct(a.citation_rate) + "</td><td>" + bar(a.citation_rate) + "</td></tr>"; }).join("");
    return '<div class="rc-head"><div><p class="rc-kicker">' + esc(langLabel(q.language)) + " · " + esc(st.week_start) + " 주 · <code>" + esc(cat.key) + '</code></p><h3 class="rc-title">' + esc(cat.name_ko || cat.name_en) + " — 주간 인용 출처</h3></div>" +
      '<span class="rc-count">사용 가능 주: ' + esc(arr(st.weeks).slice(0, 4).join(", ")) + "</span></div>" +
      '<div class="stat-row">' + statTile("답변 수", totals.answers, "표면별 asked 합") + statTile("출처 인용 답변", totals.cited_answers, pct(totals.citation_rate) + " 인용률") + statTile("출처 도메인", totals.domains_listed, "상위 " + arr(st.domains).length + "개 표시") + "</div>" +
      '<h4 class="rc-sub">출처 도메인</h4><ul class="domain-list">' + doms + "</ul>" +
      '<h4 class="rc-sub">출처 유형 분포</h4><div class="chip-cloud">' + types2 + "</div>" +
      '<h4 class="rc-sub">표면(모델)별 인용률</h4><div class="table-wrap"><table class="data-table compact-table"><thead><tr><th>AI 표면</th><th>asked</th><th>답변</th><th>인용 답변</th><th>인용률</th><th></th></tr></thead><tbody>' + ansRows + "</tbody></table></div>";
  }

  function cardsGraph(st) {
    var q = obj(st.query);
    if (st.mode === "entity_graph") {
      var ent = obj(st.entity), win = obj(st.window);
      var comps = arr(st.key_competitors);
      var topAns = comps.length ? comps[0].answers : 1;
      var list = comps.map(function (c) {
        return '<li class="comp-row"><span class="rank-num">' + esc(c.rank) + '</span><div class="comp-main"><span class="rank-name">' + esc(c.name) + "</span>" +
          '<span class="rank-sub">질문 ' + esc(c.questions) + "개 · AI 표면 " + esc(c.surfaces) + "곳</span>" + bar(c.answers / Math.max(1, topAns)) + '</div><span class="comp-num">' + esc(c.answers) + "<small>답변</small></span></li>";
      }).join("");
      var srcs = arr(st.sources).slice(0, 8).map(function (s) { return '<li class="domain-row"><div class="domain-main"><strong>' + esc(s.domain) + '</strong> <span class="tag">' + esc(s.type) + '</span><span class="domain-meta">답변 ' + esc(s.answers) + "개 · 질문 " + esc(s.questions) + "개</span></div></li>"; }).join("");
      return '<div class="rc-head"><div><p class="rc-kicker">' + esc(langLabel(q.language)) + " · 최근 " + esc(win.weeks || 4) + "주 · " + esc(st.scope) + " · " + esc(ent.slug) + '</p><h3 class="rc-title">' + esc(ent.name) + '와 함께 언급된 브랜드</h3></div><span class="rc-count">' + (win.to_week ? "~ " + esc(win.to_week) : "") + "</span></div>" +
        '<ol class="comp-list">' + (list || '<li class="muted">공동 언급 데이터가 없습니다.</li>') + "</ol>" +
        (srcs ? '<h4 class="rc-sub">이 답변들이 인용한 출처 도메인</h4><ul class="domain-list">' + srcs + "</ul>" : "");
    }
    var cat = obj(st.category), win2 = obj(st.window);
    var pairs = arr(st.key_competitors).map(function (c) {
      return '<li class="comp-row"><span class="rank-num">' + esc(c.rank) + '</span><div class="comp-main"><span class="pair"><b>' + esc(c.a) + "</b> ↔ <b>" + esc(c.b) + '</b></span><span class="rank-sub">질문 ' + esc(c.questions) + "개 · AI 표면 " + esc(c.surfaces) + "곳</span></div><span class=\"comp-num\">" + esc(c.answers) + "<small>답변</small></span></li>";
    }).join("");
    var sd = arr(obj(st.sources).domains).slice(0, 8).map(function (s) { return '<span class="chip chip-sm">' + esc(s.domain) + " <span>" + esc(s.answers) + "</span></span>"; }).join("");
    var links = arr(obj(st.sources).links).slice(0, 6).map(function (l) { return '<li class="domain-row"><div class="domain-main"><strong>' + esc(l.domain) + "</strong> → " + esc(l.entity) + ' <span class="domain-meta">답변 ' + esc(l.answers) + "개</span></div></li>"; }).join("");
    return '<div class="rc-head"><div><p class="rc-kicker">' + esc(langLabel(q.language)) + " · " + esc(win2.from_week) + " ~ " + esc(win2.to_week) + " · <code>" + esc(cat.key) + '</code></p><h3 class="rc-title">' + esc(cat.name_ko || cat.name_en) + " 공동 언급 네트워크</h3></div>" +
      '<span class="rc-count">노드 ' + arr(st.nodes).length + " · 엣지 " + arr(st.edges).length + "</span></div>" +
      '<h4 class="rc-sub">핵심 경쟁군 (함께 언급된 쌍)</h4><ol class="comp-list">' + pairs + "</ol>" +
      '<div class="two-col"><div><h4 class="rc-sub">주요 출처 도메인</h4><div class="chip-cloud">' + sd + "</div></div>" +
      '<div><h4 class="rc-sub">도메인 → 브랜드 출처 흐름</h4><ul class="domain-list">' + (links || '<li class="muted">데이터 없음</li>') + "</ul></div></div>";
  }

  function cardsRegions(st) {
    var q = obj(st.query), cat = obj(st.category);
    var cols = arr(st.comparisons).map(function (c) {
      return '<div class="region-col"><div class="region-head"><h4>' + esc(c.label) + ' <span class="tag">' + esc(c.region) + "</span></h4><span class=\"rc-sub mono\">" + esc(c.cadence_label) + " · " + esc(c.week_start) + " · v" + esc(c.methodology_version) + "</span></div>" +
        renderRankList(c.rankings, true) + "</div>";
    }).join("");
    var common = arr(st.common_brands);
    var only = obj(st.only_in);
    var commonRows = common.map(function (c) { return "<tr><td><strong>" + esc(c.name) + "</strong></td><td>" + esc(c.ko_rank) + "위</td><td>" + esc(c.en_rank) + "위</td><td>" + signed(c.rank_gap) + "</td></tr>"; }).join("");
    var cov = obj(st.regional_coverage);
    var covHtml = Object.keys(cov).map(function (lang) {
      var c = obj(cov[lang]);
      if (!c.category_key) return "";
      return '<div class="cov-row"><strong>' + esc(lang) + "</strong> 지역 " + esc(c.regions_total) + "곳(시도 " + esc(obj(c.by_level).sido) + "·시군구 " + esc(obj(c.by_level).sigungu) + ") 중 이 카테고리 측정 지역 " + esc(c.regions_with_category_leaf) + "곳 · 공개 " + esc(c.published_leaves) + "곳 · 최대 " + esc(c.max_weeks_measured) + "주 측정" +
        (arr(c.top_regions).length ? '<div class="chip-cloud">' + arr(c.top_regions).map(function (r) { return '<span class="chip chip-sm">' + esc(r.name) + " <span>" + esc(r.weeks_measured) + "주" + (r.published ? " · 공개" : "") + "</span></span>"; }).join("") + "</div>" : "") + "</div>";
    }).join("");
    return '<div class="rc-head"><div><p class="rc-kicker">한국 vs 북미 교차 비교 · <code>' + esc(cat.key) + '</code></p><h3 class="rc-title">' + esc(cat.name_ko || cat.name_en) + ' — 지역별 AI 추천 비교</h3></div>' +
      '<span class="rc-count">공통 브랜드 ' + common.length + "개</span></div>" +
      '<div class="region-grid">' + cols + "</div>" +
      (common.length ? '<h4 class="rc-sub">공통 브랜드 (이름 일치)</h4><div class="table-wrap"><table class="data-table compact-table"><thead><tr><th>브랜드</th><th>한국</th><th>북미</th><th>순위차 (ko−en)</th></tr></thead><tbody>' + commonRows + "</tbody></table></div>" : "") +
      '<div class="two-col"><div><h4 class="rc-sub">한국에만 Top ' + arr(q.regions).length + " 안에 있는 브랜드</h4><div class=\"chip-cloud\">" + (arr(only.ko).length ? arr(only.ko).map(function (n) { return '<span class="chip chip-sm">' + esc(n) + "</span>"; }).join("") : '<span class="muted">없음</span>') + "</div></div>" +
      '<div><h4 class="rc-sub">북미에만 있는 브랜드</h4><div class="chip-cloud">' + (arr(only.en).length ? arr(only.en).map(function (n) { return '<span class="chip chip-sm">' + esc(n) + "</span>"; }).join("") : '<span class="muted">없음</span>') + "</div></div></div>" +
      (covHtml ? '<h4 class="rc-sub">지역 인덱스 커버리지 (/regions)</h4><div class="cov-list">' + covHtml + "</div>" : "") +
      '<p class="rc-foot-note">' + esc(obj(st.summary).note || "") + " en(북미)은 월간 에디션이라 측정 주기가 다릅니다.</p>";
  }

  function renderCards(tool, st) {
    switch (tool) {
      case "get_category_rankings": return cardsCategoryRankings(st);
      case "compare_brand_consensus": return cardsConsensus(st);
      case "get_brand_history_trends": return cardsTrends(st);
      case "get_citation_evidence": return cardsCitations(st);
      case "explore_comention_graph": return cardsGraph(st);
      case "compare_regions": return cardsRegions(st);
      default: return "<pre>" + esc(JSON.stringify(st, null, 2)) + "</pre>";
    }
  }

  function highlightJson(text) {
    var out = "", last = 0;
    var re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+\-]?\d+)?)/g;
    var m;
    while ((m = re.exec(text))) {
      out += esc(text.slice(last, m.index));
      if (m[1]) {
        var isKey = !!m[2];
        out += '<span class="' + (isKey ? "j-key" : "j-str") + '">' + esc(m[1]) + "</span>" + (m[2] ? '<span class="j-punc">' + esc(m[2]) + "</span>" : "");
      } else if (m[3]) {
        out += '<span class="j-lit">' + esc(m[3]) + "</span>";
      } else {
        out += '<span class="j-num">' + esc(m[0]) + "</span>";
      }
      last = re.lastIndex;
    }
    out += esc(text.slice(last));
    return out;
  }

  // =====================================================================
  // Result rendering
  // =====================================================================

  function statusBadges(data) {
    var meta = obj(data.meta);
    var html = "";
    if (isNum(data.timing_ms)) html += '<span class="badge">' + esc(data.timing_ms) + " ms</span>";
    if (meta.cached) html += '<span class="badge badge-ok">' + (meta.revalidated ? "캐시 · 304 재검증" : "캐시 (5분)") + "</span>";
    else if (data.ok) html += '<span class="badge badge-ok">실시간 응답</span>';
    if (meta.fallback) html += '<span class="badge badge-warn">폴백 스냅샷 (2026-12-22)</span>';
    if (meta.stale && !meta.fallback) html += '<span class="badge badge-warn">이전 응답(stale)' + (meta.stale_at ? " · " + esc(String(meta.stale_at).slice(0, 16).replace("T", " ")) : "") + "</span>";
    if (meta.simulated) html += '<span class="badge badge-warn">?sim=error 시뮬레이션</span>';
    if (meta.edition) html += '<span class="badge badge-lg">에디션 ' + esc(meta.edition) + "</span>";
    if (meta.methodology_version) html += '<span class="badge badge-lg">방법론 v' + esc(meta.methodology_version) + "</span>";
    return html;
  }

  function quotaLine(data) {
    var q = obj(obj(data.meta).quota);
    var parts = [];
    if (isNum(q.remaining_day)) parts.push("오늘 API 여유 " + q.remaining_day + (q.limit_day ? "/" + q.limit_day : ""));
    if (isNum(q.remaining_minute)) parts.push("이번 분 " + q.remaining_minute + (q.limit_minute ? "/" + q.limit_minute : ""));
    if (isNum(q.remaining_month)) parts.push("이번 달 " + q.remaining_month + (q.limit_month ? "/" + q.limit_month : ""));
    return parts.join(" · ");
  }

  function renderResult() {
    var data = state.result || {};
    var meta = obj(data.meta);
    var st = obj(data.structured);
    var toolLabel = $("#result-tool-label");
    if (toolLabel) toolLabel.textContent = data.tool || state.tool;

    var status = $("#result-status");
    if (status) status.innerHTML = statusBadges(data);

    var metaRow = $("#result-meta-row");
    if (metaRow) {
      var ql = quotaLine(data);
      var notes = arr(meta.notes);
      var html = "";
      if (!data.ok && data.error) html += '<div class="notice notice-error"><strong>' + esc(data.error.code) + "</strong> " + esc(data.error.message) + "</div>";
      if (meta.fallback || meta.simulated) html += '<div class="notice notice-warn"><strong>폴백 응답</strong> 업스트림 장애/시뮬레이션으로 2026-12-22 실측 검증 스냅샷에서 응답했습니다. 실시간 값이 아닐 수 있습니다.</div>';
      else if (meta.stale) html += '<div class="notice notice-warn"><strong>Stale 응답</strong> 직전 캐시 본문을 대체 응답으로 표시합니다(Retry-After 대기 안내 포함).</div>';
      if (ql) html += '<div class="quota-line"><span class="quota-dot" aria-hidden="true"></span>GenRank API 여유 — ' + esc(ql) + "</div>";
      if (notes.length && !meta.fallback && !meta.stale) html += '<ul class="notes-list">' + notes.map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("") + "</ul>";
      metaRow.innerHTML = html;
    }

    var live = $("#result-live");
    var jsonPre = $("#result-json");
    var jsonCode = $("#result-json-code");
    if (live) {
      live.innerHTML = (data.ok ? renderCards(data.tool, st) : '<pre class="rc-summary-fallback">' + esc(data.summary || "오류가 발생했습니다.") + "</pre>") +
        '<div class="result-footer"><span class="result-source">' + IC.check + " 출처: GenRank.com</span>" +
        (meta.source_url ? '<a class="text-link" href="' + esc(meta.source_url) + '" target="_blank" rel="noopener">GenRank.com 원문 보기 ' + IC.external + "</a>" : "") + "</div>";
    }
    if (jsonCode) jsonCode.innerHTML = highlightJson(JSON.stringify(st, null, 2));
    if (live && jsonPre) {
      var isJson = state.view === "json";
      live.hidden = isJson;
      jsonPre.hidden = !isJson;
    }
    // active tab visuals
    $$("[data-view]").forEach(function (b) {
      var active = b.getAttribute("data-view") === state.view;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
  }

  // =====================================================================
  // Form + execution
  // =====================================================================

  function fieldHTML(f, value) {
    var id = "f-" + f.name;
    var val = value !== undefined && value !== null ? String(value) : (f.defaultValue !== undefined ? f.defaultValue : "");
    if (f.type === "select") {
      var opts = (f.options || []).map(function (o) {
        return '<option value="' + esc(o.value) + '"' + (String(o.value) === val ? " selected" : "") + ">" + esc(o.label) + "</option>";
      }).join("");
      return '<label class="field" for="' + id + '"><span class="field-label">' + esc(f.label) + '</span><select id="' + id + '" name="' + esc(f.name) + '" class="field-input">' + opts + "</select>" + (f.help ? '<span class="field-help">' + esc(f.help) + "</span>" : "") + "</label>";
    }
    var type = f.type === "number" ? "number" : "text";
    return '<label class="field" for="' + id + '"><span class="field-label">' + esc(f.label) + (f.required ? ' <span class="req">필수</span>' : "") + '</span><input id="' + id + '" name="' + esc(f.name) + '" class="field-input" type="' + type + '" value="' + esc(val) + '" placeholder="' + esc(f.placeholder || "") + '"' + (type === "number" ? ' inputmode="numeric" step="1"' : "") + ">" + (f.help ? '<span class="field-help">' + esc(f.help) + "</span>" : "") + "</label>";
  }

  function buildForm(toolName, presetArgs) {
    var def = toolMap[toolName];
    if (!def) return;
    var args = presetArgs || {};
    var basic = def.formFields.filter(function (f) { return !f.advanced; });
    var advanced = def.formFields.filter(function (f) { return f.advanced; });
    var hasAdvValue = advanced.some(function (f) { return args[f.name] !== undefined && args[f.name] !== ""; });
    var host = $("#form-fields");
    var html = basic.map(function (f) { return fieldHTML(f, args[f.name]); }).join("");
    if (advanced.length) {
      html += '<details class="advanced-fields"' + (hasAdvValue ? " open" : "") + "><summary>고급 옵션 <span class=\"muted\">(" + advanced.length + ")</span></summary>" + advanced.map(function (f) { return fieldHTML(f, args[f.name]); }).join("") + "</details>";
    }
    host.innerHTML = html;
    var title = $("#form-tool-title");
    if (title) title.textContent = toolName;
  }

  function collectArgs() {
    var form = $("#tool-form");
    var out = {};
    $$("input[name], select[name], textarea[name]", form).forEach(function (el) {
      var name = el.getAttribute("name");
      if (!name) return;
      if (el.type === "checkbox") return;
      var v = String(el.value || "").trim();
      if (v === "") return;
      out[name] = v;
    });
    return out;
  }

  function setActiveTool(toolName) {
    state.tool = toolName;
    $$(".tool-card").forEach(function (b) {
      var active = b.getAttribute("data-tool") === toolName;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function setActivePreset(presetId) {
    state.activePreset = presetId;
    $$(".preset").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-preset") === presetId);
    });
  }

  function setLoading(loading) {
    state.loading = loading;
    var btn = $("#run-btn");
    if (btn) {
      btn.disabled = loading;
      btn.classList.toggle("is-loading", loading);
      var span = btn.querySelector("span") || btn;
      btn.innerHTML = loading ? '<span class="spinner" aria-hidden="true"></span> 실행 중…' : IC.play + " 실행";
    }
    var panel = $("#result-panel");
    if (panel) panel.classList.toggle("is-loading", loading);
  }

  function run(toolName, args) {
    if (state.loading) return;
    var params = new URLSearchParams();
    Object.keys(args || {}).forEach(function (k) {
      var v = args[k];
      if (Array.isArray(v)) v.forEach(function (x) { params.append(k, x); });
      else if (v !== undefined && v !== null && v !== "") params.set(k, v);
    });
    state.sim = !!($("#sim-error") && $("#sim-error").checked);
    if (state.sim) params.set("sim", "error");
    setLoading(true);
    var t0 = performance.now();
    fetch("/api/tool/" + encodeURIComponent(toolName) + "?" + params.toString(), { headers: { Accept: "application/json" } })
      .then(function (res) { return res.json().then(function (j) { return { res: res, j: j }; }); })
      .then(function (out) {
        var data = out.j || {};
        if (!data.tool) data.tool = toolName;
        if (data.timing_ms === undefined) data.timing_ms = Math.round(performance.now() - t0);
        state.result = data;
        state.tool = toolName;
        setLoading(false);
        renderResult();
        var panel = $("#result-panel");
        if (panel && window.innerWidth < 960) panel.scrollIntoView({ behavior: "smooth", block: "start" });
      })
      .catch(function (err) {
        setLoading(false);
        state.result = {
          ok: false, tool: toolName, error: { code: "NETWORK_ERROR", message: "요청에 실패했습니다: " + (err && err.message ? err.message : err) },
          summary: "네트워크 오류: " + (err && err.message ? err.message : err) + "\n\n출처: GenRank.com",
          structured: { error: { code: "NETWORK_ERROR", message: String(err) }, meta: { source: "출처: GenRank.com", disclaimer: "AI 추천 순위는 품질·판매 순위가 아닌 주요 AI(웹 검색 활성화)의 추천 합의 결과입니다.", cached: false, language: "ko", edition: null, methodology_version: null, source_url: "https://www.genrank.com/ko-kr" } },
          meta: { source: "출처: GenRank.com", cached: false },
          timing_ms: Math.round(performance.now() - t0)
        };
        renderResult();
      });
  }

  // =====================================================================
  // Copy helpers
  // =====================================================================

  function flashCopied(btn) {
    if (!btn) return;
    var label = btn.querySelector("span");
    var old = label ? label.textContent : null;
    btn.classList.add("is-copied");
    if (label) label.textContent = "복사됨";
    setTimeout(function () {
      btn.classList.remove("is-copied");
      if (label && old !== null) label.textContent = old;
    }, 1600);
  }

  function copyText(text, btn) {
    var done = function () { flashCopied(btn); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text); done(); });
    } else {
      fallbackCopy(text);
      done();
    }
  }
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.pointerEvents = "none";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
  }

  // =====================================================================
  // Wiring
  // =====================================================================

  function init() {
    // theme
    var themeBtn = $("#theme-toggle");
    function syncThemeBtn() {
      if (!themeBtn) return;
      var dark = document.documentElement.getAttribute("data-theme") === "dark";
      themeBtn.setAttribute("aria-pressed", dark ? "true" : "false");
      themeBtn.setAttribute("aria-label", dark ? "라이트 모드로 전환" : "다크 모드로 전환");
    }
    syncThemeBtn();
    if (themeBtn) themeBtn.addEventListener("click", function () {
      var dark = document.documentElement.getAttribute("data-theme") === "dark";
      var next = dark ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem("grk-theme", next); } catch (e) {}
      syncThemeBtn();
    });

    // tool cards
    $$(".tool-card").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var name = btn.getAttribute("data-tool");
        setActiveTool(name);
        setActivePreset(null);
        buildForm(name, null);
      });
    });

    // presets
    $$(".preset").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-preset");
        var p = presets.filter(function (x) { return x.id === id; })[0];
        if (!p) return;
        setActiveTool(p.tool);
        setActivePreset(p.id);
        buildForm(p.tool, p.args);
        run(p.tool, p.args);
      });
    });

    // form submit / reset
    var form = $("#tool-form");
    if (form) form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      run(state.tool, collectArgs());
    });
    var resetBtn = $("#reset-btn");
    if (resetBtn) resetBtn.addEventListener("click", function () { buildForm(state.tool, null); setActivePreset(null); });

    // sim checkbox initial state
    var simEl = $("#sim-error");
    if (simEl) {
      simEl.checked = state.sim;
      simEl.addEventListener("change", function () { state.sim = simEl.checked; });
    }

    // result tabs
    $$("[data-view]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.view = btn.getAttribute("data-view");
        renderResult();
      });
    });

    // copy summary
    var copySummary = $("#copy-summary");
    if (copySummary) copySummary.addEventListener("click", function () {
      var text = (state.result && state.result.summary) || "";
      if (text.indexOf("출처: GenRank.com") === -1) text += "\n\n출처: GenRank.com";
      copyText(text, copySummary);
    });

    // snippet tabs + copy
    $$("[data-snippet-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-snippet-tab");
        $$("[data-snippet-tab]").forEach(function (b) {
          var active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", active ? "true" : "false");
        });
        $$("[data-snippet-panel]").forEach(function (p) { p.hidden = p.getAttribute("data-snippet-panel") !== id; });
      });
    });
    $$("[data-copy-snippet]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-copy-snippet");
        var s = snippets.filter(function (x) { return x.id === id; })[0];
        if (s) copyText(s.code, btn);
      });
    });
    $$("[data-copy-text]").forEach(function (btn) {
      btn.addEventListener("click", function () { copyText(btn.getAttribute("data-copy-text") || "", btn); });
    });

    // chip buttons that fill key field (category list / no_match candidates)
    document.addEventListener("click", function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest("[data-fill-key]") : null;
      if (t) {
        var key = t.getAttribute("data-fill-key");
        buildForm("get_category_rankings", { key: key, language: "ko", limit: 5 });
        setActiveTool("get_category_rankings");
        setActivePreset(null);
        run("get_category_rankings", { key: key, language: "ko", limit: 5 });
      }
    });

    // hydrate form from the SSR initial result (preset 0)
    if (initial && initial.args) buildForm(initial.tool || "get_category_rankings", initial.args);
    if (initial && initial.tool === (presets[0] && presets[0].tool)) setActivePreset(presets[0].id);
    renderResult();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
