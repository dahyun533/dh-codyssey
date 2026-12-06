# 자동화 워크플로우

세미나 C에서는 한 가지 주제로 인스타그램 캡션, 블로그 글, X 게시물과 대표 이미지를 생성합니다. 제출자가 Google Forms에 주제를 입력하면 Apps Script가 실행되며, 결과는 Google Docs 한 문서에 플랫폼별로 정리됩니다.

| 단계 | 역할 | 다음 단계에 전달하는 값 |
| --- | --- | --- |
| Google Forms 제출 | 주제를 필수로 받아 제출 이벤트를 발생시킵니다. 대상 독자와 참고 정보는 선택 입력입니다. | 주제, 대상 독자, 참고 정보 |
| Gemini 텍스트 생성 | 주제를 채널별로 쓰고, 필드를 정해 JSON으로 받습니다. 주제에 'N가지'가 있으면 응답 스키마(`responseJsonSchema`)에서부터 블로그 소제목 수와 X 트윗 수를 맞추며, 서버 오류가 나면 대기(`2초 → 6초`) 후 예비 모델(`gemini-3.5-flash-lite`)로 넘어갑니다. | 플랫폼별 텍스트(`xThread` 포함), 대표 이미지 지시문(`imagePrompts`), 블로그 문단별 이미지 지시문 |
| 형식 검사 | 인스타그램 이모지 정리형 캡션(400~700자 목표, 300자·8줄 미만 시 재생성), 고유 해시태그(9~11개), 블로그 본문(1500자 이상 목표·1200자 미만 시 재생성·소제목 2~7개·`(가상 사례)` 금지), X 스레드(3~8트윗·90~120자 권장·70~145자 검사·링크 금지)를 검사합니다. 세 채널 중 어디든 'N가지'를 예고하면 N개 항목이 모두 있는지도 확인합니다. 마지막 시도에서는 완화된 최소 길이를 허용하고 140자를 넘긴 트윗은 문장 단위로 자동 축약하며, 초과한 해시태그·이미지 지시문은 코드가 정리합니다. | 검사한 텍스트와 이미지 지시문 배열 |
| Cloudflare Workers AI 이미지 생성 | FLUX.1 schnell에 `UrlFetchApp.fetchAll`로 대표 이미지(최대 2장)와 블로그 문단별 이미지를 **3장씩 묶어(`fetchInBatches`)** 병렬 요청합니다. 연결 실패·429·5xx 오류는 `0초 → 3초 → 8초` 간격으로 최대 3회 재시도하고, 모든 이미지에 단일 장면·분할 화면/콜라주/로고 배제 조건을 적용합니다. | PNG 또는 JPEG 이미지 데이터 목록 |
| Google Docs 저장 | 프로젝트 개요, 작업 과정, 대표 이미지들, 채널별 텍스트(블로그 각 소제목 아래 문단별 이미지 포함, X 스레드 `[1/N]` 형식)를 문서로 저장합니다. | Google Drive 폴더 안의 Google Docs 문서 |

X는 한글 글자당 가중치 2를 적용합니다. 이 워크플로우는 짧은 한국어 게시물을 만들기 위해 길이를 보수적으로 제한합니다. [X 글자 수 규칙](https://docs.x.com/fundamentals/counting-characters)

## 무료 등급으로 연결하는 방법

Gemini 3.1 Flash-Lite는 글과 이미지 지시문을 만들고, Cloudflare Workers AI의 FLUX.1 schnell이 이미지를 생성합니다. Cloudflare Workers Free에는 하루 10,000 뉴런의 무료 한도가 있습니다. 한도를 넘으면 해당 등급의 API 요청이 실패합니다. [Gemini API 요금표](https://ai.google.dev/gemini-api/docs/pricing/#gemini-3.1-flash-lite) · [Cloudflare Workers AI 요금표](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [FLUX.1 schnell 모델 안내](https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/)

1. Google Drive에 결과를 저장할 폴더를 만들고 Google Forms에 빈 양식을 하나 만듭니다.
2. 폼에서 연결된 Apps Script 프로젝트를 열고 `워크플로우.gs`의 내용을 붙여 넣습니다.
3. Cloudflare 대시보드에서 **Workers AI → Use REST API**로 이동해 계정 ID를 확인하고 Workers AI 읽기 권한이 있는 토큰을 만듭니다. [Cloudflare REST API 설정](https://developers.cloudflare.com/workers-ai/get-started/rest-api/)
4. Apps Script의 **프로젝트 설정 → 스크립트 속성**에서 아래 값을 설정합니다. 키와 토큰은 이 화면에만 입력합니다.

   | 속성 | 값 |
   | --- | --- |
   | `OUTPUT_FOLDER_ID` | 결과를 저장할 Google Drive 폴더 ID |
   | `GEMINI_API_KEY` | 기존 Gemini 무료 프로젝트의 API 키 |
   | `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 계정 ID |
   | `CLOUDFLARE_API_TOKEN` | Workers AI 읽기 권한이 있는 Cloudflare API 토큰 |

5. `installWorkflow`를 한 번 실행해 사용 권한을 승인합니다. 이 함수는 입력 항목과 폼 제출 트리거를 설치합니다. [Apps Script 설치형 트리거](https://developers.google.com/apps-script/guides/triggers/installable)
6. 폼을 게시하고 실제 응답 링크에서 주제를 제출합니다. Apps Script의 실행 화면에서 트리거 결과를 확인하고 Drive 폴더에서 문서를 엽니다.
7. 제출에 사용할 결과 문서를 뷰어 권한으로 공유하고, 프로젝트 개요와 작업 과정이 보이는 화면을 캡처합니다.

