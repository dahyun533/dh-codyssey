# 세미나 C · AI 기반 소셜 미디어 콘텐츠 자동 생성 (1-4-3)

주제 하나로 **인스타그램·블로그·X** 글과 대표 이미지를 만들어 **Notion**에 채널별로 저장하고, **카드뉴스(8~10장)**와 **3D 릴스 영상(720p)**까지 한 번에 만든다. **n8n(Docker)**이 매일 새벽 **2시~5시**(Hacker News 자동 선별·밤 예약 대기열)와 **2시 10분**(로블록스 추천)에 자동 실행하며, **Instagram API(Facebook Login)** 게시와 **내 PC 폴더 저장(`/export`)**까지 지원한다.

## 3개 버전 발전 과정 (v1 → v2 → v3)

| 버전 | 핵심 흐름 | 구성 요소 · 폴더 |
|---|---|---|
| **v1 · 코랩 전** | Google Forms 제출 → Apps Script + Gemini 글 3편 + Cloudflare FLUX 이미지 → Google Docs 저장 | [1단계_구글폼-구글독스](1단계_구글폼-구글독스) ([실행기록시연.html](1단계_구글폼-구글독스/실행기록시연.html), [워크플로우(1단계).gs](1단계_구글폼-구글독스/워크플로우%281단계%29.gs)) |
| **v2 · 코랩 직후** | 웹 화면(`studio.html`) + **4-2 AI 뉴스** 연동 + **Notion** 저장 + 카테고리·주제 추천 + **dynamic 퓨샷·별도 모델 채점·A/B 테스트** + 로블록스 추천 | `2단계` ~ `6단계`, [app/studio.html](app/studio.html) |
| **v3 · 영상·카드뉴스** | **n8n(Docker)** 새벽 2~5시 자동화 + **Three.js 3D 릴스(모아, 720p)** + **카드뉴스·릴스 동시 생성**(Codex `POST /cardnews` → 렌더러 `POST /cards`) + **Instagram API(Facebook Login)** · **내 PC 저장(`/export`)** | `7단계` ~ `8단계`, [결과물/카드뉴스_시연/](결과물/카드뉴스_시연) |

## 제출물 및 링크

| 미션 산출물 | 파일 / 링크 |
|---|---|
| 협업 도구(Notion) 페이지 보기 링크 | [Notion 콘텐츠 데이터베이스 보기](https://app.notion.com/p/42eb87d82e1380f58038fe82495a59d8?v=42eb87d82e13809c8d6f000c6e8ba028&source=copy_link) |
| 인스타그램 링크 (릴스·카드뉴스 게시 계정) | [@moa_lab0](https://www.instagram.com/moa_lab0/) |
| 협업 도구 페이지 캡처(프로젝트 개요·작업 과정 요약) | [결과물/협업도구페이지.png](결과물/협업도구페이지.png), Notion 표 [결과물/협업도구_Notion표.png](결과물/협업도구_Notion표.png) |
| 1 · 워크플로우 설명 문서 (v1~v3) | [워크플로우설명.pdf](워크플로우설명.pdf) |
| 1 · 워크플로우 구조 스크린샷 | [워크플로우구조.png](워크플로우구조.png) (n8n 캔버스) |
| 1 · 워크플로우 내보내기 | [워크플로우내보내기.json](워크플로우내보내기.json) (n8n) |
| 2 · 플랫폼별 텍스트 | [결과물/인스타그램.md](결과물/인스타그램.md), [결과물/블로그.md](결과물/블로그.md), [결과물/X_트위터.md](결과물/X_트위터.md) |
| 2 · 대표 이미지 | [결과물/대표이미지.png](결과물/대표이미지.png) (+ 블로그 소제목 이미지 3장) |
| 2 · 생성 화면(최종 studio) | [입력](결과물/studio_입력화면.png), [진행](결과물/studio_진행단계.png), [결과(전문적)](결과물/studio_결과화면_전문적.png), [결과(친근)](결과물/studio_결과화면_친근.png) |
| 2 · 카드뉴스 · 릴스 시연 (v3) | [결과물/카드뉴스_시연/index.html](결과물/카드뉴스_시연/index.html) · [결과물/릴스_시험/](결과물/릴스_시험), 요약은 [평가용_요약보고서.pdf](평가용_요약보고서.pdf)·[작업기록.pdf](작업기록.pdf) |
| 3 · 프롬프트 템플릿 (v1~v3, 초안 → 수정 → 최종) | [프롬프트템플릿.pdf](프롬프트템플릿.pdf) |
| 보너스 1 · A/B 테스트 | [결과물/A_B_톤비교.md](결과물/A_B_톤비교.md) ([친근톤 원문](결과물/A_B_친근톤_원문.md)) |
| 세미나 리포트 (A-2팀 강다현·김용희) | [세미나리포트.md](세미나리포트.md) |
| 작업기록 (v1~v3 전체 진행 기록) | [작업기록.pdf](작업기록.pdf) |
| 평가용 요약보고서 (1페이지) | [평가용_요약보고서.pdf](평가용_요약보고서.pdf) |

## 사용한 도구

| 역할 | 도구 |
|---|---|
| 입력 화면 | 직접 만든 웹 화면 `studio.html` (만들기·보관함·상세 미리보기, Node 서버, Docker), v1은 Google Forms |
| 생성 로직 | Google Apps Script 웹 앱 |
| 글 생성 / 편집·채점 | Google Gemini API (`gemini-3.1-flash-lite` / `gemini-3.5-flash-lite`) · 구독 CLI(Antigravity 기본 · 편집자 `claude-sonnet-5-5-low` · Codex · Claude Code) |
| 이미지 생성 | Cloudflare Workers AI · FLUX.1 schnell (선택: Codex · Antigravity · Claude SVG) |
| 저장(협업 도구) | Notion (데이터베이스 + API, HN 글 `해커뉴스` 분류) + 내 PC 폴더 저장(`POST /export`), v1은 Google Docs |
| 자동화 | n8n (Docker, 새벽 2~5시·2시 10분 · 웹훅 2개), Discord 웹훅 알림 |
| 게시 | Instagram API with Facebook Login (Facebook 페이지 토큰 · 릴스·캐러셀, 원문·HN 링크·발행 일시 포함) |
| 릴스 · 카드뉴스 | Three.js, Playwright, edge-tts(`READ_AS` 발음 보정), FFmpeg (`app/renderer`, 720p) · Codex CLI (`POST /cardnews`, 카드+릴스 동시 작성 · `matchBubbles` · `pairScenes` · `polishReel`) |
| 뉴스 출처 | **Hacker News** (`app/writer/hn.js` · `news_source.js` · `rankNovel` 생소한 글 우선 선별, 토큰 0원) + GeekNews 참고 링크 |

## 실행

```bash
# 1) .env 준비(커밋하지 않음): DEMO_PASSCODE, N8N_ENCRYPTION_KEY, N8N_OWNER_EMAIL/PASSWORD, DISCORD_WEBHOOK_*, IG_ACCESS_TOKEN
docker compose up -d --build        # studio :8080 · 릴스/카드뉴스 렌더러 :8090
# 내 n8n 계정(1-3-1, :5678)에 1-4-3 환경 변수를 더해 다시 띄우기
docker compose -p roblox-n8n -f "../1-3-1(mission3)/compose.yaml" -f n8n-내계정.yaml --env-file "../1-3-1(mission3)/.env" --env-file .env up -d n8n
node app/writer/writer.js           # (선택) 구독 CLI 작성 서비스 :8095
```

- **웹 화면:** http://localhost:8080 — **만들기 / 보관함 / 상세 미리보기**(인스타 캐러셀·릴스 폰·글 탭), Hacker News 링크 확인(`/news/check`)·지금 수집(`/news/run`)·밤 예약 대기열(`/news/queue`), 카테고리·주제 추천, 작성 엔진·이미지·퓨샷 방식 선택.
- **인터넷에서:** [GitHub Pages의 studio.html](https://dahyun533.github.io/dh-codyssey/1-4-3%28seminarC%29/app/studio.html) (Gemini 기본 엔진만. 구독 CLI는 내 PC에서만)
- **내려받아 열기:** 저장소를 내려받으면 `1단계_구글폼-구글독스/실행기록시연.html`(실행 기록 재생)과 `결과물/카드뉴스_시연/index.html`(카드뉴스·릴스 시연)은 더블클릭으로 바로 열린다. `app/studio.html`은 열면 Google 웹 앱으로 글을 만들며 시연 암호가 필요하다(카드뉴스·릴스 만들기는 Docker 화면 `localhost:8080`에서만).
- **n8n:** http://localhost:5678 — 워크플로 **하나**(`1-4-3 전체 자동화`): 새벽 **2시~5시** ① Hacker News 생소한 글 자동 선별 또는 밤 예약 대기열(블로그·인스타·X → 카드뉴스·릴스 동시 생성 → 인스타 게시 + 내 PC 저장 `/export`), **2시 10분** ② 로블록스 추천 2개([신규 상승] 1 + [기존] 1), ③ 웹훅 2개(`143-news-now` 지금 수집 · `143-reels` studio 릴스 버튼). 자세히: [워크플로우설명.pdf](워크플로우설명.pdf).

## 작성 엔진과 이미지

| 선택 | 기본값 | 고를 수 있는 것 |
|---|---|---|
| 글 작성·릴스 대본 | **Antigravity CLI** (`gemini-4-neon-low`, 2026-12-08부터) · 편집자 `claude-sonnet-5-5-low` | Gemini 무료 API(`gemini-3.1-flash-lite`), Claude Code CLI(haiku·sonnet·opus), Codex CLI(`gpt-6-luna` 외) |
| 카드뉴스·릴스 동시 구성 | **Codex CLI** (`gpt-6-luna`, `POST /cardnews`) | — |
| 로블록스 추천 | **Gemini 무료 API** (Apps Script 안에서 바로) | — |
| 이미지 | **Cloudflare FLUX.1 schnell** | Codex CLI, Antigravity CLI, Claude SVG 일러스트 |
| 퓨샷 | 주제에 맞춰 고르기(`dynamic`) | 고정 3개(`static`), 예시 없음(`zero`) |

**구독 CLI 세 개 비교** (같은 실제 프롬프트·퓨샷, 주제 1개, 2026-12-07, [benchmark.json](app/writer/benchmark.json))

| CLI (모델) | 걸린 시간 | 토큰 | 채점(5점) |
|---|---|---|---|
| Claude Code (haiku) | 100초 | 31,553 | 4.25 |
| Codex (gpt-6-luna) | 40초 | 21,520 | 3.75 |
| Antigravity (gemini-4-neon-low) | 77초 | 20,470 | 4.08 |

## 폴더 안내

```text
1-4-3(seminarC)/
├── README.md                    ← 전체 안내
├── 워크플로우설명.pdf           ← 산출물 1 (v1~v3 구조)
├── 워크플로우구조.png           ← 산출물 1 (n8n 캔버스)
├── 워크플로우내보내기.json      ← 산출물 1 (n8n 내보내기)
├── 프롬프트템플릿.pdf           ← 산출물 3 (v1~v3 프롬프트)
├── 세미나리포트.md              ← 세미나/코랩 리포트 (A-2팀 강다현·김용희)
├── 작업기록.pdf                 ← v1~v3 전체 작업기록
├── 평가용_요약보고서.pdf        ← 1페이지 요약보고서
├── compose.yaml · n8n-내계정.yaml
├── app/                         ← 실제 실행 코드 (studio.html, apps-script, renderer, writer, tools)
├── 결과물/                      ← 채널별 텍스트, 이미지, studio 캡처, A/B 비교, 릴스, 카드뉴스 시연
└── 1단계_구글폼-구글독스/ ~ 8단계_n8n-도커-자동화/  ← 단계별 기록·캡처
```

API 키(Gemini, Cloudflare, Notion)는 Apps Script 스크립트 속성에만 저장하며, 시연 암호·Discord 웹훅·n8n 키·인스타 토큰은 `.env`에만 두고 저장소에 올리지 않는다.
