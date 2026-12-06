# Make.com 자동화 연결 가이드 (v.코랩 전 / v.코랩 후)

세미나 C의 두 가지 버전을 Make.com 시나리오로 바로 불러와(Import Blueprint) 구성할 수 있도록 Blueprint JSON 2종을 제공합니다.

## 1. 파일 구성

| 버전 | Blueprint 파일 | 흐름 |
| --- | --- | --- |
| **통합 (전체 연결)** | [Make_통합워크플로우.blueprint.json](Make_통합워크플로우.blueprint.json) ([노드 캔버스 보기](Make_노드캔버스.html)) | HTML Webhook + Google Forms → Gemini → JSON Parse → Cloudflare FLUX.1 schnell → Router → Google Docs + Notion + Webhook Response |
| **v.코랩 전** | [Make_워크플로우(v.코랩 전).blueprint.json](Make_워크플로우%28v.코랩%20전%29.blueprint.json) | Google Forms → HTTP(Gemini) → JSON Parse → HTTP(Cloudflare FLUX.1 schnell) → Google Docs |
| **v.코랩 후** | [Make_워크플로우(v.코랩 후).blueprint.json](Make_워크플로우%28v.코랩%20후%29.blueprint.json) | Custom Webhook(HTML 스튜디오) → HTTP(Gemini) → JSON Parse → HTTP(Cloudflare FLUX.1 schnell) → Google Docs → Notion → Webhook Response |

## 2. Make.com에서 가져오기 (Import)

1. Make.com 대시보드에서 **Scenarios → Create a new scenario**를 클릭합니다.
2. 하단 툴바의 **`⋯` (More) → Import Blueprint**를 누르고 위 JSON 파일 중 하나를 선택합니다.
3. 각 모듈의 연결(Connection) 및 키 값을 본인 계정 값으로 교체합니다.

## 3. 모듈별 설정 값

- **모듈 1**
  - `v.코랩 전`: **Google Forms - Watch Responses**에서 연결할 구글 폼을 선택합니다.
  - `v.코랩 후`: **Webhooks - Custom webhook**을 새로 생성하고, 발급된 Webhook URL을 `studio(v.코랩 후).html`에서 호출하거나 테스트 도구로 전송합니다.
- **모듈 2 (HTTP - Gemini API)**
  - `{{YOUR_GEMINI_API_KEY}}` 자리에 Gemini API 키를 입력합니다.
- **모듈 4 (HTTP - Cloudflare Workers AI)**
  - `{{YOUR_CLOUDFLARE_ACCOUNT_ID}}`에 Cloudflare 계정 ID, `{{YOUR_CLOUDFLARE_API_TOKEN}}`에 Workers AI 권한 토큰을 입력합니다.
- **모듈 5 (Google Docs - Create a Document)**
  - Google 계정을 연결하고 저장할 폴더를 지정합니다.
- **모듈 6 (`v.코랩 후` 전용 · Notion - Create a Page)**
  - Notion 계정을 연결하고 `{{YOUR_NOTION_DATABASE_ID}}`에 저장할 Notion 데이터베이스를 선택합니다.
- **모듈 7 (`v.코랩 후` 전용 · Webhooks - Webhook response)**
  - HTML 화면으로 `result`, `docUrl`, `notionUrl` JSON을 돌려줍니다.
