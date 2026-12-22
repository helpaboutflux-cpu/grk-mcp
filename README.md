# grk-mcp · 젠랭크 에이전트 허브

**AI 대화창에 꽂는 GenRank.com 데이터 플러그인** — GenRank API v2의 AI 추천 합의 데이터를 꺼내오는 **MCP 서버**(원격 Streamable HTTP + 로컬 stdio)와 로그인·설치 없이 체험하는 **무설치 라이브 플레이그라운드**.

- 라이브 사이트: <https://grk-mcp.helpaboutflux.workers.dev>
- 원격 MCP 엔드포인트: `https://grk-mcp.helpaboutflux.workers.dev/mcp`
- GitHub: <https://github.com/helpaboutflux-cpu/grk-mcp>
- 라이선스: MIT (코드) · 데이터는 GenRank.com 약관 제3조에 따라 출처 표기와 함께 사용
- 비용: **0원** (Cloudflare Workers 무료 플랜 + GenRank API v2 무료 키 + 외부 LLM 호출 없음)
- 출품: GenRank.com 개발·영상 공모전 2027 — 개발 트랙

> **출처: GenRank.com**
> AI 추천 순위는 품질·판매 순위가 아닌 주요 AI(웹 검색 활성화)의 추천 합의 결과입니다.

모든 MCP 툴 응답과 웹 화면에는 위 `출처: GenRank.com` 표기와 안내 문구가 자동으로 붙습니다.

---

## 1. 무엇인가

`grk-mcp`는 **“AI에게 꽂는 전용 USB 플러그인(MCP 서버)”**입니다. 브랜드 추천 순위를 확인하려고 브라우저에서 `genrank.com`에 직접 들어갈 필요 없이, Claude Desktop · Cursor · Gemini CLI처럼 MCP를 지원하는 AI 도구에 한 번 연결해 두면 **대화창에서 질문하는 순간 AI가 직접 GenRank API v2의 검증된 순위·매트릭스·추이·인용 출처·공동 언급·지역 비교 데이터를 꺼내와 근거 있게 답변**합니다.

| 비교 항목 | 일반 GenRank 대시보드 | `grk-mcp` (젠랭크 에이전트 허브) |
| :--- | :--- | :--- |
| 제품 형태 | 개별 주제 웹 대시보드·리포트 | AI 에이전트용 **표준 MCP 서버 + 체험 웹앱** |
| 재사용성 | 해당 사이트 안에서만 조회 | Claude·Cursor·Gemini 등 **모든 MCP 지원 AI에서 호출** |
| 비용 | — | **0원** (GenRank API 무료 + Cloudflare Workers 무료) |
| 체험 난이도 | — | 원격 `/mcp` URL 하나로 무설치, 또는 웹 샌드박스 버튼 클릭 |
| 출처·신뢰 | — | 모든 응답에 `meta.source = "출처: GenRank.com"`, 면책 문구, 에디션·방법론 버전, 원문 링크 |

---

## 2. 아키텍처

```
┌─────────────────────────────┐        ┌─────────────────────────────┐
│  AI MCP 클라이언트           │        │  브라우저 (무설치 샌드박스)   │
│  Claude Desktop / Cursor /  │        │  https://grk-mcp.helpabout- │
│  Gemini CLI                 │        │  flux.workers.dev           │
└──────────────┬──────────────┘        └──────────────┬──────────────┘
               │  POST /mcp (Streamable HTTP, JSON-RPC 2.0)
               │  또는 로컬 stdio: npx github:helpaboutflux-cpu/grk-mcp
               ▼                                        ▼
┌────────────────────────────────────────────────────────────────────────┐
│  Cloudflare Worker `grk-mcp`  (TypeScript, 무료 플랜)                    │
│  ── SSR 홈 (시맨틱 소개·샘플 결과·SEO·JSON-LD)        GET  /            │
│  ── REST API   /api/health · /api/tools · /api/tool/{name}?…&sim=error │
│  ── MCP HTTP   POST /mcp (initialize·tools/list·tools/call) · GET info  │
│  ── 공유 코어   src/core/  (stdio 와 동일 코드)                          │
│     · 6개 툴   · 5분 메모리+Cache API 캐시 · ETag If-None-Match(304)     │
│     · 429/503 Retry-After → 직전 캐시 → 검증 스냅샷 폴백                 │
│     · X-GenRank-Stale 감지 · X-Quota-* 헤더 기록 · in-flight 중복 제거    │
│     · GENRANK_API_KEY 는 Worker 시크릿에만 (클라이언트 노출 없음)         │
└───────────────────────────────┬────────────────────────────────────────┘
                                │  Authorization: Bearer <GENRANK_API_KEY>
                                ▼
              https://www.genrank.com/api/v2   (GET 전용, CORS 없음 → 서버 사이드 프록시)
```

- **같은 코어, 두 가지 전송**: 원격 Streamable HTTP(`POST /mcp`, 무설치·권장)와 로컬 stdio(`dist/stdio.js`, `npx github:helpaboutflux-cpu/grk-mcp`)가 `src/core/`의 6개 툴·캐시·포맷터를 그대로 공유합니다.
- **API 키 보호**: 키는 `GET` 홈·`/api/*`·`/mcp` 모두 Worker 안에서만 사용합니다. 브라우저/클라이언트로 키가 나가지 않으며, 원격 `/mcp`에 선택적으로 `Authorization: Bearer grk_...` 헤더를 보내면 **그 요청의 업스트림 호출에만** 사용자의 키를 대신 씁니다.

---

## 3. MCP 툴 6종

| MCP 툴 | 매핑 GenRank API v2 | 핵심 역할 | 자연어 사용 예시 |
| :--- | :--- | :--- | :--- |
| `get_category_rankings` | `GET /categories`, `GET /categories/{key}/rankings` | 카테고리 목록 검색(q) 및 AI 추천 합의 순위(Top N, 전주 변동) | “이번 주 한국 라면·간편식 AI 추천 합의 1~5위 알려줘” |
| `compare_brand_consensus` | `GET /entities/search`, `GET /entities/{id}/overview`, `GET /categories/{key}/matrix` | 브랜드의 6개 AI별 언급/시도 매트릭스, 합의도, 1순위권 편중 | “컴포즈커피는 6개 AI 중 몇 곳이 1순위로 추천하고 있어?” |
| `get_brand_history_trends` | `GET /entities/{id}/history`, `GET /categories/{key}/history` | 최대 104주 시계열 순위 변동, 급상승·급락(한 주 3계단↑) 탐지 | “지난 12주 동안 TVING과 쿠팡플레이 AI 추천 순위가 어떻게 변했어?” |
| `get_citation_evidence` | `GET /questions/{slug}/results`, `GET /categories/{key}/citations` | AI 답변 원문·추천 엔티티 + 인용 출처 도메인·URL·유형 분포 | “제로 음료 1위 추천할 때 AI들이 주로 어떤 출처 사이트를 인용했어?” |
| `explore_comention_graph` | `GET /entities/{id}/graph`, `GET /categories/{key}/graph` | 최근 4주 공동 언급 브랜드·경쟁군, 도메인→브랜드 출처 흐름 | “바디프랜드랑 최근 4주 동안 가장 자주 같이 언급되는 브랜드는?” |
| `compare_regions` | `GET /regions`, `GET /categories/{key}/rankings` (ko/en) | 한국(주간) vs 북미(월간) 순위 교차 비교, 공통 브랜드·현지화 갭·지역 인덱스 커버리지 | “한국과 북미에서 영상 스트리밍 앱 AI 추천 1~3위가 어떻게 달라?” |

### 공통 응답 메타데이터 (모든 툴 응답 하단에 고정 부착)

```json
{
  "meta": {
    "source": "출처: GenRank.com",
    "disclaimer": "AI 추천 순위는 품질·판매 순위가 아닌 주요 AI(웹 검색 활성화)의 추천 합의 결과입니다.",
    "language": "ko",
    "edition": "2026-12-20",
    "methodology_version": "7.2",
    "cached": true,
    "source_url": "https://www.genrank.com/ko-kr/c/products-food-instant",
    "retrieved_at": "2026-12-22T09:10:00.000Z",
    "generated_at": "2026-12-22T08:55:41.456Z",
    "fallback": false,
    "stale": false,
    "simulated": false,
    "quota": { "limit_minute": 30, "remaining_minute": 26, "limit_day": 1000, "remaining_day": 703, "limit_month": 10000, "remaining_month": 9800 },
    "upstream_requests": 1,
    "notes": ["ETag If-None-Match 304: 변경 없음, 캐시 본문 재사용"]
  }
}
```

MCP `tools/call` 결과는 `content: [요약 텍스트, 구조화 JSON 텍스트]`, `structuredContent`, `isError`로 돌아갑니다. 요약 텍스트 끝에는 `출처: GenRank.com`과 면책 문구가 들어갑니다.

- `language`: `ko`(한국 주간 에디션) 또는 `en`(북미 월간 에디션). 두 인덱스는 섞이지 않습니다.
- `edition`: 표시한 에디션의 `week_start`(KST 일요일). `methodology_version`: 방법론 버전(실측 2026-12-22 기준 ko v7.2, en v5.1).
- `fallback: true`는 업스트림 장애·`?sim=error`로 **검증 스냅샷(2026-12-22)** 을 사용했음을, `stale: true`는 직전 캐시 또는 `X-GenRank-Stale` 응답임을 뜻합니다.

---

## 4. 빠른 시작

### A. 원격 Streamable HTTP (`/mcp`) — 설치 0, API 키 입력 0 (권장)

서버가 보관한 키로 대신 호출하므로 URL만 넣으면 바로 연결됩니다.

```json
{
  "mcpServers": {
    "genrank": {
      "type": "http",
      "url": "https://grk-mcp.helpaboutflux.workers.dev/mcp"
    }
  }
}
```

- **Claude Desktop**: 설정 → 커넥터(Connectors)에서 위 URL을 추가하거나, `npx -y mcp-remote https://grk-mcp.helpaboutflux.workers.dev/mcp` 를 로컬 설정의 `command/args`로 쓰세요.
- **Cursor** (`~/.cursor/mcp.json` 또는 프로젝트 `.cursor/mcp.json`): `"url": "https://grk-mcp.helpaboutflux.workers.dev/mcp"`.
- **Gemini CLI** (`~/.gemini/settings.json`): `"httpUrl": "https://grk-mcp.helpaboutflux.workers.dev/mcp"` 또는 `gemini mcp add --transport http genrank https://grk-mcp.helpaboutflux.workers.dev/mcp`.
- 내 GenRank 키로 호출하고 싶다면 헤더에 `Authorization: Bearer grk_...`를 추가하면 됩니다(선택, 그 요청에만 사용).

직접 확인하는 `curl` 예시:

```bash
# 1) initialize (응답 헤더의 Mcp-Session-Id를 이후 요청에 함께 보냅니다 — 무상태 서버라 없어도 동작)
curl -s https://grk-mcp.helpaboutflux.workers.dev/mcp \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'

# 2) tools/list
curl -s https://grk-mcp.helpaboutflux.workers.dev/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

# 3) tools/call
curl -s https://grk-mcp.helpaboutflux.workers.dev/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_category_rankings","arguments":{"key":"products-food-instant","language":"ko","limit":5}}}'

# 4) 서버 정보 (브라우저·API 클라이언트용 GET)
curl -s https://grk-mcp.helpaboutflux.workers.dev/mcp
```

`notifications/initialized` 같은 알림은 `202 Accepted`(본문 없음)로 응답합니다. `Accept: text/event-stream`만 보내는 GET 요청에는 서버가 SSE 스트림을 제공하지 않으므로 MCP 스펙대로 `405 Method Not Allowed`(Allow: POST, GET, DELETE, OPTIONS)를 돌려줍니다.

### B. 로컬 stdio — `npx github:helpaboutflux-cpu/grk-mcp`

```json
{
  "mcpServers": {
    "genrank": {
      "command": "npx",
      "args": ["-y", "github:helpaboutflux-cpu/grk-mcp"],
      "env": {
        "GENRANK_API_KEY": "YOUR_GENRANK_API_KEY"
      }
    }
  }
}
```

- `YOUR_GENRANK_API_KEY` 자리만 본인 키로 바꾸세요. 무료 발급: <https://www.genrank.com/api-key> (가입 후 즉시 발급).
- 파일 위치: macOS `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows `%APPDATA%\Claude\claude_desktop_config.json`. 수정 후 앱을 다시 시작합니다.
- 키가 없어도 서버는 뜨며, 내장된 **검증 스냅샷(2026-12-22)** 으로 응답합니다(`meta.fallback = true`).
- 직접 실행: `GENRANK_API_KEY=grk_... node dist/stdio.js` · 서버 정보: `node dist/stdio.js --info` · 버전: `--version` · 도움말: `--help`.
- 참고: `npx -y grk-mcp`(npm 공개 패키지 이름)는 아직 npm에 게시되지 않아 동작하지 않습니다. 이 저장소는 **원격 `/mcp`** 와 **`npx github:helpaboutflux-cpu/grk-mcp`**(빌드된 `dist/stdio.js` 포함) 두 가지 실제 동작 경로를 제공합니다.

### C. 무설치 웹 라이브 플레이그라운드

<https://grk-mcp.helpaboutflux.workers.dev> — 로그인·설치·키 없이 바로 체험:

- 왼쪽: **MCP 툴 6종** 선택 카드 + 실측 검증된 **추천 프리셋 8개**(라면 1~5위, 컴포즈커피 6개 AI 합의, 제로 음료 출처 근거, 한국 vs 북미 OTT, TVING 12주 추이, 컴포즈커피 공동 언급, 커피 1~10위, OTT 12주 카테고리 추이) + 파라미터 폼.
- 오른쪽: **요약 카드 뷰 / 원본 JSON 뷰** 탭, 응답 시간·캐시·stale·폴백 배지, 에디션·방법론·GenRank API 여유 표시, **결과 요약 복사**(복사문 끝에 `출처: GenRank.com` 자동 포함).
- **장애 시뮬레이션** 체크(`?sim=error`): 업스트림을 호출하지 않고 검증 스냅샷으로 응답해 폴백 경로를 눈으로 확인.
- **원클릭 설정 스니펫 생성기**: 원격 HTTP(/mcp·추천) · Claude Desktop · Cursor · Gemini CLI 탭과 복사 버튼(로컬 설정에는 `YOUR_GENRANK_API_KEY` 플레이스홀더를 정직하게 표시).
- 라이트/다크 모드, Pretendard, 반응형(360·390·480px 모바일까지 가로 스크롤 0).
- REST API: `GET /api/health`, `GET /api/tools`, `GET /api/tool/{name}?key=products-food-instant&language=ko&limit=5` (`&sim=error` 지원). 예: <https://grk-mcp.helpaboutflux.workers.dev/api/tools>

---

## 5. 실측으로 검증한 GenRank API v2

코드를 쓰기 전에 실제 키로 13개 라우트를 모두 호출해 응답 형태와 헤더를 확인했습니다(2026-12-22 KST, `_probe/probe.py`). `?sim=error` 폴백 스냅샷(`src/core/snapshot.json`)도 이 실측 응답에서 만들어졌습니다.

| 엔드포인트 (`https://www.genrank.com/api/v2`) | 사용 툴 | 실측 | 비고 |
| :--- | :--- | :---: | :--- |
| `GET /categories` (`language=ko`·`en`, `q`) | `get_category_rankings` | 200 OK | ko 전체 622개 카테고리, q 검색(라면/커피/스트리밍/제로 확인) |
| `GET /categories/{key}/rankings` (`week`·`limit`·`offset`) | `get_category_rankings`·`compare_regions` | 200 OK | `week=2026-12-13` 과거 에디션 확인. en은 월간(`week_start 2026-11-29`, `previous_week null`, 방법론 v5.1) |
| `GET /categories/{key}/history` (`weeks`·`top`·`entity`) | `get_brand_history_trends` | 200 OK | `weeks=12&top=5`. `weeks[].methodology_version`이 첫 주 `null`인 경우 있음 |
| `GET /categories/{key}/matrix` (`limit`·`pin`) | `compare_brand_consensus` | 200 OK | 6개 AI surface, `pin=슬러그`로 브랜드 고정(상위 밖이면 마지막 행에 추가) |
| `GET /categories/{key}/citations` (`week`·`limit`·`urls`) | `get_citation_evidence` | 200 OK | `week_start`·`weeks`·`answers`(표면별)·`types`(9종)·`domains`(`urls`·`by_model` 포함) |
| `GET /categories/{key}/graph` (`nodes`·`min_answers`·`domains`) | `explore_comention_graph` | 200 OK | `window{from_week,to_week,weeks:4}`·`nodes`·`edges`·`sources{domains,entities,links}` |
| `GET /categories/{key}/questions` (`limit`·`region_id`) | `get_citation_evidence`(슬러그 확인용) | 200 OK | 제로 음료 질문 `food-softdrinks-best-zero-soda` 확인 |
| `GET /entities/search` (`q` 또는 `domain`) | `compare_brand_consensus`·보조 조회 | 200 OK | `match.kind`(exact/name/alias/sound/semantic) |
| `GET /entities/{id}/overview` (`region_id`) | `compare_brand_consensus` | 200 OK | `categories`·`questions`(모델별 `mean_rank`)·`co_mentions`·`sources`·`trend`·`runs`, `partial: []` |
| `GET /entities/{id}/history` (`weeks`·`categories`) | `get_brand_history_trends` | 200 OK | 카테고리별 `points{week_start, methodology_version, rank, total}` |
| `GET /entities/{id}/graph` (`scope`·`limit`) | `explore_comention_graph` | 200 OK | `scope`·`window{to_week, weeks:4}`·`co_mentions`·`sources` |
| `GET /questions/{slug}/results` (`week`·`region_id`) | `get_citation_evidence` | 200 OK | 6개 모델 `response_text`·`entities`·`citations` + `cells_4w`·`entities` |
| `GET /regions` | `compare_regions` | 200 OK | ko 84개(시도/시군구), en 174개 지역 + `leaves{key, published, weeks_measured}` |

### 응답 헤더 · 오류 처리

| 헤더 / 규칙 | 실측·구현 내용 |
| :--- | :--- |
| `ETag` / `If-None-Match` | 실측 **304 Not Modified** 확인(본문 없음) → 5분 캐시 재검증에 사용 |
| `X-RateLimit-Limit/-Remaining/-Reset` | 실측: 30/분 (공모전 개발 트랙 키) |
| `X-Quota-Limit/-Remaining`, `X-Quota-Month-*` | 실측: 1,000/일 · 10,000/월 (개발 트랙 키, 2027-01-19까지) → 응답 `meta.quota`와 UI에 표시 |
| `X-GenRank-Stale` | 인덱스 지연 시 이전 계산 응답에 부착 → `meta.stale`·`meta.stale_at` + UI 배지(코드 대응) |
| `Retry-After` | 429(`RATE_LIMITED`·`QUOTA_EXCEEDED`)·503(`UNAVAILABLE`)에서 대기 시간 반환 → 직전 캐시(stale) → 검증 스냅샷 순 폴백, 없으면 친절한 오류(코드 대응) |
| 오류 본문 | `{ "error": "...", "code": "NOT_FOUND" }` 형태 확인 (예: 없는 카테고리 404 `NOT_FOUND`, 미측정 주 404 `WEEK_NOT_MEASURED`) |

### 호출 한도 (문서 기준, KST)

| 구분 | 분당 | 하루 | 한 달 |
| :--- | ---: | ---: | ---: |
| 사이트에서 발급한 기본 키 | 10 | 100 | 1,000 |
| 공모전 개발 트랙 등록 계정(2027-01-19까지) | 30 | 1,000 | 10,000 |

> **일요일(KST, 주간 측정일)에는 개발 트랙 키도 분당·일 한도가 기본 한도(10/분·100/일)로 축소됩니다(월 한도는 유지).** 그래서 grk-mcp는 GenRank 서버 캐시 주기와 같은 **5분 캐시**와 **ETag 304 재검증**, **in-flight 요청 중복 제거**로 중복 호출을 최소화합니다. `GET /questions/results` 일괄 조회는 질문 수만큼 할당량을 차감하므로 사용하지 않고, 단건 `/questions/{slug}/results` 와 카테고리 `/citations` 만 사용합니다.

---

## 6. 캐싱 · 안정성 설계

| 항목 | 동작 |
| :--- | :--- |
| 5분 캐시 | 메모리 Map(핫) + Cloudflare Cache API(같은 colo의 isolate 재시작을 견딤). 만료 항목도 하루 보관해 stale 폴백에 사용 |
| ETag / 304 | 만료 후 첫 요청은 `If-None-Match`로 재검증 → 304면 본문 재사용 + `meta.revalidated = true` (할당량 0) |
| 429 / 503 | `Retry-After`를 읽고 `meta.notes`에 안내 → ① 직전 캐시(`stale: true`) ② 검증 스냅샷(`fallback: true`) ③ 없으면 친절한 오류 |
| `X-GenRank-Stale` | `meta.stale = true`, `meta.stale_at`, UI 배지 “이전 응답(stale)” |
| `?sim=error` | 업스트림을 호출하지 않고 스냅샷만으로 응답 (`meta.fallback: true, simulated: true`) — 폴백 경로 시연용 |
| 네트워크 오류·타임아웃 | 12초 타임아웃 후 네트워크 오류도 503 경로와 동일하게 폴백 |
| in-flight 중복 제거 | 같은 업스트림 요청이 동시에 오면 하나의 fetch를 공유 |
| 소프트 레이트리밋 | IP당 분당 45회(서버 키 보호) 초과 시 429 + `Retry-After` |
| 스냅샷 | `src/core/snapshot.json` — 2026-12-22 실측 검증 응답(비밀 없음), 프리셋 8개 + 카테고리 인덱스 622개 포함 |

---

## 7. 보안 · 환경변수

- `GENRANK_API_KEY`(GenRank API v2 키)와 `CLOUDFLARE_API_TOKEN`은 저장소·코드·응답·화면 어디에도 값이 들어가지 않습니다.
- 배포: `npx wrangler secret put GENRANK_API_KEY` (표준 입력으로 전달) — Worker 시크릿으로만 보관.
- 로컬: `.dev.vars`(또는 셸 환경변수 `GENRANK_API_KEY`) — `.gitignore`에 포함되어 커밋되지 않음. `.dev.vars.example`에는 빈 값만 둡니다.
- 원격 `/mcp`의 선택적 `Authorization: Bearer grk_...` 헤더는 **그 요청의 업스트림 호출에만** 전달되며 저장·로깅하지 않습니다. 형식이 다르면 401을 돌려줍니다.
- 모든 오류 응답은 스택 트레이스·키 조각을 포함하지 않으며, 전체 라이브 응답 36건에 대한 비밀 유출 스캔(`scripts/local_check.py`)에서 키 문자열이 0건으로 확인했습니다.
- 공개 읽기 전용 API(`/api/*`, `/mcp`)에는 CORS를 열어 두었습니다(쓰기 라우트 없음).

---

## 8. 개발 · 배포 · 테스트

```bash
npm install                 # devDependencies만 (런타임 의존성 0)
npm run typecheck           # tsc --noEmit
npm run build:stdio         # dist/stdio.js (Node 18+ 자체 완결 번들, shebang 포함)
npm run dev                 # wrangler dev (로컬 .dev.vars 또는 스냅샷 모드)
npm run deploy              # wrangler deploy (CLOUDFLARE_API_TOKEN 필요)

# 배포 시 최초 1회 시크릿 주입 (값은 로그·저장소에 남기지 않음)
printf '%s' "$GENRANK_API_KEY" | npx wrangler secret put GENRANK_API_KEY

# 스냅샷·OG 이미지 재생성 (선택)
python3 scripts/build_snapshot.py   # _probe/ 실측 JSON → src/core/snapshot.json
python3 scripts/make_og.py          # public/og/home.png (1200×630)
```

### 테스트

| 스크립트 | 내용 |
| :--- | :--- |
| `node scripts/stdio-smoke.mjs` | 로컬 stdio(`dist/stdio.js`) 를 띄워 `initialize → notifications/initialized → ping → tools/list → tools/call` 6종 + 오류 경로 검증 (16항목). `--no-key`로 스냅샷 모드 검증 |
| `python3 scripts/local_check.py` | SSR/SEO/정적 자산/404/`/api/*`/`/mcp` 67항목 + 전체 응답 비밀 유출 스캔. `LOCAL_BASE=https://grk-mcp.helpaboutflux.workers.dev` 로 배포본 검증 |
| `python3 scripts/e2e.py` | Playwright E2E 87항목: 데스크톱 1280×800 + 모바일 360×800·390×844·480×800, 프리셋 8개, 카드/JSON 탭, 설정 스니펫 4탭, 복사 버튼(클립보드 내용 확인), 다크/라이트, `?sim=error` 폴백 배지, 가로 넘침 0, 콘솔 오류 0, 실패 요청 0 — `E2E_OUT`(기본 `/workspace/downloads/grk-mcp-preview/`)에 스크린샷 저장 |

최신 검증 결과(2026-12-22, 배포본 `https://grk-mcp.helpaboutflux.workers.dev`):

- `local_check.py`: **67/67 통과** (비밀 유출 0건)
- `e2e.py`: **87/87 통과** (콘솔 오류 0, 실패 요청 0)
- `stdio-smoke.mjs`: **16/16 통과** (실제 키 라이브 · `--no-key` 스냅샷 모드 모두)

---

## 9. 프로젝트 구조

```
grk-mcp/
├── src/
│   ├── core/                  # Worker·stdio 공유 코어
│   │   ├── constants.ts       # 출처·면책·URL·한도 상수
│   │   ├── types.ts           # API v2 응답·툴 메타 타입
│   │   ├── cache.ts           # MemoryCache · WorkerCache(Cache API)
│   │   ├── client.ts          # 5분 캐시·ETag 304·429/503 폴백·stale·quota·sim
│   │   ├── fallback.ts        # 검증 스냅샷 조회 함수
│   │   ├── snapshot.json      # 2026-12-22 실측 대체 스냅샷 (비밀 없음)
│   │   ├── tools.ts           # 6개 툴 정의(JSON Schema)·프리셋·executeTool·meta
│   │   ├── handlers.ts        # 툴별 핸들러(실제 API 호출·분석 계산)
│   │   └── format.ts          # 한국어 요약 텍스트 포맷터
│   ├── mcp.ts                 # MCP JSON-RPC 2.0 (initialize·ping·tools/list·tools/call)
│   ├── worker.ts              # Cloudflare Worker: SSR·/api/*·/mcp·robots·sitemap·404
│   ├── render.ts              # 홈 SSR HTML(시맨틱 소개·샘플·JSON-LD·스니펫)
│   └── stdio.ts               # Node stdio 엔트리포인트 → dist/stdio.js
├── public/
│   ├── styles.css · app.js    # 샌드박스 UI (라이트/다크, 요약 카드·JSON 뷰)
│   ├── og/home.png            # 1200×630 OG 카드
│   ├── favicon.svg
│   └── vendor/fonts/PretendardVariable.woff2
├── scripts/
│   ├── build_snapshot.py · make_og.py · build-stdio.mjs
│   ├── stdio-smoke.mjs · local_check.py · e2e.py
├── dist/stdio.js              # npx github:... 실행용 빌드 번들(커밋됨)
├── wrangler.toml · tsconfig.json · package.json · .dev.vars.example · .gitignore
└── README.md · LICENSE (MIT)
```

---

## 10. 라이선스 · 출처 표기

- 코드: **MIT License** (`LICENSE`).
- 데이터: GenRank.com Data — GenRank.com 약관 제3조에 따라 출처를 표기(`출처: GenRank.com` / `Source: GenRank.com`)하고, 변형·부분·구식 데이터를 GenRank.com의 발견인 것처럼 제시하지 않으며, GenRank.com이 특정 브랜드를 보증한다고 암시하지 않습니다. 인덱스 자체를 데이터베이스·사이트·데이터 상품으로 재판매하려면 별도 서면 라이선스가 필요합니다.
- **출처: GenRank.com** — AI 추천 순위는 품질·판매 순위가 아닌 주요 AI(웹 검색 활성화)의 추천 합의 결과입니다.
