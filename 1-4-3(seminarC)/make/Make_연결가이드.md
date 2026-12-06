# Make.com 자동화 연결 가이드 (v1 / v2)

세미나 C의 두 가지 버전을 Make.com 시나리오로 바로 불러와(Import Blueprint) 구성할 수 있도록 Blueprint JSON 2종을 제공합니다.

## 1. 파일 구성

| 버전 | Blueprint 파일 | 흐름 |
| --- | --- | --- |
| **통합 (전체 연결)** | [Make_통합워크플로우.blueprint.json](Make_통합워크플로우.blueprint.json) ([노드 캔버스 보기](Make_노드캔버스.html)) | HTML Webhook → Router(시연 암호 검증) → GeekNews RSS → Gemini → JSON Parse → Cloudflare(대표 이미지) → Iterator(소제목) → Cloudflare(문단 이미지) → Aggregator → Google Docs → Notion → Webhook Response |
| **v1** | [Make_워크플로우(v1).blueprint.json](Make_워크플로우%28v1%29.blueprint.json) | Google Forms → Gemini → JSON Parse → Cloudflare(대표 이미지) → Iterator → Cloudflare(문단 이미지) → Aggregator → Google Docs |
| **v2** | [Make_워크플로우(v2).blueprint.json](Make_워크플로우%28v2%29.blueprint.json) | Custom Webhook(HTML) → Router(암호 검증) → GeekNews RSS → Gemini → JSON Parse → Cloudflare(대표+문단 이미지) → Google Docs → Notion → Webhook Response |

## 2. Make.com에서 가져오기 (Import)

1. Make.com 대시보드에서 **Scenarios → Create a new scenario**를 클릭합니다.
2. 하단 툴바의 **`⋯` (More) → Import Blueprint**를 누르고 위 JSON 파일 중 하나를 선택합니다.
3. 각 모듈의 연결(Connection) 및 키 값을 본인 계정 값으로 교체합니다.

## 3. 모듈별 설정 값

- **모듈 1**
  - `v1`: **Google Forms - Watch Responses**에서 연결할 구글 폼을 선택합니다.
  - `v2`: **Webhooks - Custom webhook**을 새로 생성하고, 발급된 Webhook URL을 `studio(v2).html`에서 호출하거나 테스트 도구로 전송합니다.
- **모듈 2 (HTTP - Gemini API)**
  - `{{YOUR_GEMINI_API_KEY}}` 자리에 Gemini API 키를 입력합니다.
- **모듈 4 (HTTP - Cloudflare Workers AI)**
  - `{{YOUR_CLOUDFLARE_ACCOUNT_ID}}`에 Cloudflare 계정 ID, `{{YOUR_CLOUDFLARE_API_TOKEN}}`에 Workers AI 권한 토큰을 입력합니다.
- **모듈 5 (Google Docs - Create a Document)**
  - Google 계정을 연결하고 저장할 폴더를 지정합니다.
- **모듈 6 (`v2` 전용 · Notion - Create a Page)**
  - Notion 계정을 연결하고 `{{YOUR_NOTION_DATABASE_ID}}`에 저장할 Notion 데이터베이스를 선택합니다.
- **모듈 7 (`v2` 전용 · Webhooks - Webhook response)**
  - HTML 화면으로 `result`, `docUrl`, `notionUrl` JSON을 돌려줍니다.
