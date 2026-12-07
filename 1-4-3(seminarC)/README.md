# 세미나 C · AI 기반 소셜 미디어 콘텐츠 자동 생성 (1-4-3)

주제 하나로 **인스타그램·블로그·X** 글과 이미지를 만들어 Google Docs와 Notion에 저장하고, 인스타그램 캡션은 **3D 릴스 영상**까지 만든다. 전 과정은 **n8n(Docker)** 이 일정에 맞춰 돌린다. Make.com 구성은 모두 걷어 냈다.

전체 과정 기록(스크린샷 포함): 전체과정기록.pdf (작성 예정)

## 8단계 한눈에

| 단계 | 무엇을 | 폴더 | 핵심 파일 |
|---|---|---|---|
| 1 | Google Forms 제출 → Gemini 글 3편 + FLUX 이미지 → Google Docs | [1단계_구글폼-구글독스](1단계_구글폼-구글독스) | [실행기록시연.html](1단계_구글폼-구글독스/실행기록시연.html), [워크플로우(1단계).gs](1단계_구글폼-구글독스/워크플로우%281단계%29.gs) |
| 2 | 웹 화면(studio) → 주제 입력 또는 **GeekNews AI 뉴스**(1-4-2와 같은 출처) → Google Docs | [2단계_웹화면-뉴스-구글독스](2단계_웹화면-뉴스-구글독스) | [app/studio.html](app/studio.html) |
| 3 | 같은 결과를 **Notion** 표·페이지로(이미지 칸 배치, 출처 정리) | [3단계_웹화면-노션](3단계_웹화면-노션) | `워크플로우.gs`의 `saveToNotion` |
| 4 | **카테고리** + 주제 추천 3종(파생·관련·새 관점), 기존 주제와 겹침 방지 | [4단계_카테고리-주제추천](4단계_카테고리-주제추천) | `웹시연.gs`의 `suggestTopics` |
| 5 | **제로샷/퓨샷**으로 상업성 높이기: 예시 선택 + 별도 모델 채점 + 최대 2회 재작성 | [5단계_퓨샷-상업성](5단계_퓨샷-상업성) | [퓨샷_통합실행계획.md](5단계_퓨샷-상업성/퓨샷_통합실행계획.md) |
| 6 | 1-3-1 **로블록스 추천**(가게 운영·꾸미기 / 탐색·수집 / 힐링, 후보 [신규 상승] + [기존]) → 게임 정보글 3채널 + Notion '로블록스 추천' | [6단계_로블록스-추천콘텐츠](6단계_로블록스-추천콘텐츠) | `로블록스.gs` |
| 7 | 인스타 캡션 → **스토리보드** → **3D 릴스**(Three.js + 한국어 TTS) → Notion 첨부 | [7단계_릴스-스토리보드-영상](7단계_릴스-스토리보드-영상) | [skill/SKILL.md](7단계_릴스-스토리보드-영상/skill/SKILL.md), [app/renderer](app/renderer) |
| 8 | Make 삭제, **n8n + Docker**로 전 단계 자동화(워크플로 1개) | [8단계_n8n-도커-자동화](8단계_n8n-도커-자동화) | [compose.yaml](compose.yaml), [n8n-내계정.yaml](n8n-내계정.yaml), [workflows](8단계_n8n-도커-자동화/workflows) |

## 실행

```bash
# 1) .env 준비(커밋하지 않음): DEMO_PASSCODE, N8N_ENCRYPTION_KEY, N8N_OWNER_EMAIL/PASSWORD, (선택) DISCORD_WEBHOOK_URL
docker compose up -d --build        # studio :8080 · 릴스 렌더러 :8090
# 내 n8n 계정(1-3-1, :5678)에 1-4-3 환경 변수를 더해 다시 띄우기
docker compose -p roblox-n8n -f "../1-3-1(mission3)/compose.yaml" -f n8n-내계정.yaml --env-file "../1-3-1(mission3)/.env" --env-file .env up -d n8n
node app/writer/writer.js           # (선택) 구독 CLI 작성 서비스 :8095
```

- **웹 화면:** http://localhost:8080 — 주제 직접 입력 / 오늘의 AI 뉴스 / 로블록스 추천 탭, 카테고리·주제 추천, **만들 채널 선택(기본 셋 다)**, 작성 엔진·모델·이미지·퓨샷 방식 선택.
- **인터넷에서:** [GitHub Pages의 studio.html](https://dahyun533.github.io/dh-codyssey/1-4-3%28seminarC%29/app/studio.html) (Gemini 기본 엔진만. 구독 CLI는 내 PC에서만)
- **n8n:** http://localhost:5678 (내 계정) — 워크플로 **하나**(`1-4-3 전체 자동화`): 매일 16시 ① AI 뉴스 → ② 로블록스 추천 2개([신규 상승] 1 + [기존] 1). ③ 릴스는 studio의 **🎬 릴스 만들기** 버튼을 누를 때만 만든다.

## 작성 엔진과 이미지

| 선택 | 기본값 | 고를 수 있는 것 |
|---|---|---|
| 글 작성 | **Gemini 무료 API** (gemini-3.1-flash-lite) | Claude Code CLI(haiku·sonnet·opus), Codex CLI(gpt-6-luna 외), Antigravity CLI(gemini-4-neon-low 외) — 내 구독 사용량으로 작성 |
| 이미지 | **Cloudflare FLUX.1 schnell** | Codex 이미지 생성, Claude SVG 일러스트 |
| 퓨샷 | 주제에 맞춰 고르기(dynamic) | 고정 3개(static), 예시 없음(zero) |
| 채널 | 인스타그램·블로그·X 모두 | 끈 채널은 프롬프트·검사·저장에서 빠짐 |

실측(같은 실제 프롬프트, 2026-12-07, [benchmark.json](app/writer/benchmark.json)): Antigravity 20,470 토큰·77초, Codex 21,520 토큰·40초, Claude Code(haiku) 31,553 토큰·100초. 셋 다 채점 통과.

## 폴더 안내 (무엇이 어디 있나)

```text
1-4-3(seminarC)/
├── README.md                    ← 지금 이 문서(전체 안내)
├── compose.yaml                 Docker: studio 웹 화면(:8080) + 릴스 렌더러(:8090)
├── n8n-내계정.yaml              내 n8n(1-3-1, :5678)에 1-4-3 설정을 덧붙이는 파일
├── .env                         비밀값(시연 암호 등) — 올리지 않음
│
├── app/                         ★ 실제로 돌아가는 코드
│   ├── studio.html              웹 화면(글 만들기 · AI 뉴스 · 로블록스 · 🎬 릴스 만들기)
│   ├── server.js · Dockerfile   웹 화면 서버(Apps Script·n8n·작성 서비스로 중계)
│   ├── apps-script/             Google Apps Script 프로젝트 '1-4-3' 원본 (웹 앱 버전 24)
│   │   ├── 워크플로우.gs        글 생성·이미지·Google Docs·Notion 저장 (1~3단계)
│   │   ├── 웹시연.gs            웹 앱 요청 처리·AI 뉴스·카테고리·주제 추천 (2~4단계)
│   │   ├── 퓨샷.gs · 퓨샷예시.gs 예시 고르기·채점·재작성·실험 (5단계)
│   │   ├── 로블록스.gs          로블록스 추천 (6단계)
│   │   ├── 릴스.gs              릴스 스토리보드·영상 첨부 (7단계)
│   │   └── 작성엔진.gs          구독 CLI(Claude·Codex·Antigravity)로 쓸 때 쓰는 부분
│   ├── renderer/                릴스 영상 만드는 서버(Three.js + 한국어 음성 + FFmpeg)
│   ├── writer/                  구독 CLI 작성 서비스(내 PC에서 `node app/writer/writer.js`)
│   └── tools/                   보조 스크립트(퓨샷 예시 변환, n8n 워크플로 생성, 실험, 화면 캡처)
│
├── 1단계_구글폼-구글독스/       Forms → Docs (실행기록시연.html, 결과물, 구조도)
├── 2단계_웹화면-뉴스-구글독스/  studio + AI 뉴스 → Docs (캡처/)
├── 3단계_웹화면-노션/           Notion 저장 (캡처/)
├── 4단계_카테고리-주제추천/     카테고리·주제 추천 설명
├── 5단계_퓨샷-상업성/           통합 실행 계획, 레퍼런스, 예시, 실험 결과, 참고자료/
├── 6단계_로블록스-추천콘텐츠/   추천 기준 설명, 결과/(실행 기록 JSON)
├── 7단계_릴스-스토리보드-영상/  skill/(SKILL.md 등), 자료조사, 품질평가, 결과/(영상·장면)
├── 8단계_n8n-도커-자동화/       n8n 설명, workflows/(가져올 워크플로 JSON)
│
├── 문서/                        미션, 갈아엎기(요청 원문), 세미나리포트, 진행기록, 평가용 요약 PDF
└── _정리대상(삭제예정)/          더 이상 안 쓰는 파일(지우기 전 확인용)
```

API 키(Gemini, Cloudflare, Notion)는 Apps Script 스크립트 속성에만 있다. 화면·n8n·작성 서비스는 시연 암호로 Apps Script 웹 앱을 부른다.

## 사용 도구

| 구분 | 도구 / 서비스 | 용도 |
|---|---|---|
| 오케스트레이션 | **n8n (Docker)** | 매일 16시 AI 뉴스·로블록스 추천 자동 실행, 릴스 제작 웹훅 처리 |
| 백엔드 / 파이프라인 | **Google Apps Script** | 프롬프트 조립, 형식 검사, 채점·재작성 루프, 이미지 병렬 요청, Notion 저장 |
| 글 생성 / 채점 AI | **Gemini API** (`gemini-3.1-flash-lite` / `gemini-3.5-flash-lite`) | 채널별 글 생성 및 별도 모델 품질 채점 (선택: Claude Code / Codex / Antigravity CLI) |
| 이미지 생성 AI | **Cloudflare Workers AI** (`FLUX.1 schnell`) | 대표 이미지 및 블로그 소제목별 이미지 1024×1024 병렬 생성 |
| 협업 · 결과 저장 | **Notion** | 채널별 글·이미지·카테고리·채점·톤·릴스 영상 데이터베이스 저장 |
| 웹 화면 · 릴스 렌더러 | **Docker · Node.js · Playwright · Three.js · edge-tts · FFmpeg** | `studio` 웹 UI(:8080), 3D 릴스 영상 렌더링(:8090), 화면 캡처 및 PDF 생성 |
| 알림 | **Discord Webhook** | 16시 AI 뉴스·로블록스 추천 결과 카드 알림 |

## 산출물 목록

- **워크플로우 설명**: [워크플로우설명.md](워크플로우설명.md) · [워크플로우설명.pdf](워크플로우설명.pdf)
- **워크플로우 구조 및 내보내기**: [워크플로우구조.png](워크플로우구조.png) · [워크플로우내보내기.json](워크플로우내보내기.json)
- **프롬프트 템플릿**: [프롬프트템플릿.md](프롬프트템플릿.md) · [프롬프트템플릿.pdf](프롬프트템플릿.pdf)
- **세미나 / 세션 리포트**: [코랩세션리포트.md](코랩세션리포트.md) · [문서/세미나리포트.md](문서/세미나리포트.md) · [문서/평가용_요약보고서_4-3.pdf](문서/평가용_요약보고서_4-3.pdf)
- **생성 결과물 및 화면 캡처** ([결과물/](결과물)):
  - 채널별 원문 & 톤 비교: [인스타그램.md](결과물/인스타그램.md), [블로그.md](결과물/블로그.md), [X_트위터.md](결과물/X_트위터.md), [A_B_친근톤_원문.md](결과물/A_B_친근톤_원문.md), [A_B_톤비교.md](결과물/A_B_톤비교.md)
  - 생성 이미지: [대표이미지.png](결과물/대표이미지.png), [대표이미지_친근톤.png](결과물/대표이미지_친근톤.png), [블로그이미지_1.png](결과물/블로그이미지_1.png), [블로그이미지_2.png](결과물/블로그이미지_2.png), [블로그이미지_3.png](결과물/블로그이미지_3.png)
  - 실행 화면 캡처: [studio_입력화면.png](결과물/studio_입력화면.png), [studio_진행단계.png](결과물/studio_진행단계.png), [studio_결과화면_전문적.png](결과물/studio_결과화면_전문적.png), [studio_결과화면_친근.png](결과물/studio_결과화면_친근.png), [협업도구_Notion표.png](결과물/협업도구_Notion표.png), [협업도구페이지.png](결과물/협업도구페이지.png)

## Notion 공유 링크 (보기 전용)

- **Notion 결과 페이지**: _(Notion에서 '공유 → 웹에 게시(보기 전용)' 설정 후 링크 추가 필요)_
