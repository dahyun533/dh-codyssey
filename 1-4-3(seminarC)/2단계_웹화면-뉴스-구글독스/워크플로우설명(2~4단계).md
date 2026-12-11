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

## 웹 시연 (코랩 세션 후 수정·추가)

> 초기 구현은 Google Forms + Apps Script + Cloudflare Workers AI + Google Docs 구조이며, 아래 웹 시연 HTML·4-2(세미나 B) AI 뉴스 선택·Docker 실행은 코랩 세션 이후 김용희님의 방식을 참고해 추가로 반영한 확장 기능입니다.

| 방식 | 파일 | 설명 |
| --- | --- | --- |
| 실행 기록 시연 | [index.html](index.html) | 브라우저로 열면 12월 2일 실행의 입력, 단계, 결과를 다시 보여 줍니다. API를 호출하지 않습니다. |
| 실시간 생성 (선택) | [웹시연.gs](웹시연.gs) · [웹시연화면.html](웹시연화면.html) | 웹 화면에서 주제를 입력하면 같은 함수로 글과 이미지를 새로 생성하고 Docs에 저장합니다. |

[실시간 생성 웹 앱](https://script.google.com/macros/s/AKfycbzsHfV_a0glWVzjzPcNZxJdJn83V7BJJQAte2B5r_AZvhX6VfbZ74KCTILCpu8BpsqE7g/exec)은 2026년 12월 3일 버전 2로 배포했습니다. 다시 구성할 때는 다음 순서를 따릅니다.

1. Apps Script 프로젝트의 `워크플로우.gs`를 최신 내용으로 바꿉니다.
2. 스크립트 파일 `웹시연`과 HTML 파일 `웹시연화면`을 추가해 내용을 붙여 넣습니다.
3. 스크립트 속성 `DEMO_PASSCODE`에 12자 이상의 시연용 암호를 저장합니다.
4. (선택) Notion에도 함께 저장하려면 스크립트 속성에 `NOTION_TOKEN`(Notion 통합 시크릿)과 `NOTION_PARENT_ID`(저장할 Notion 페이지 또는 데이터베이스 ID·URL)를 추가하고, 해당 페이지·데이터베이스에 통합을 연결(Connect)합니다.
5. **배포 → 새 배포 → 웹 앱**에서 실행 계정은 ‘나’, 액세스는 ‘모든 사용자’로 배포합니다. 암호를 아는 사람만 생성할 수 있습니다. 시연이 끝나면 배포를 보관처리합니다.

### AI 뉴스에서 만들기 (코랩 세션 후 추가)

웹 화면에서 **AI 뉴스에서 선택**을 고르면 [세미나 B 뉴스 요약 자동화](../1-4-2%28seminarB%29/README.md)와 같은 GeekNews RSS를 같은 AI 키워드로 걸러 최신 기사를 최대 10건 보여 줍니다. 기사를 고르면 그 소개글만 참고 정보로 써서 세 채널의 글과 이미지를 만들고, 인스타그램과 블로그에 출처를 붙입니다. 세미나 B의 Make 시나리오나 노션 데이터베이스를 호출하지는 않습니다.

### Docker로 실행 (코랩 세션 후 추가)

Docker가 설치된 PC에서 이 폴더를 받아 실행합니다. API 키는 Apps Script에만 있어 컨테이너에 넣을 값이 없습니다. 인터넷 연결과 시연 암호가 필요합니다.

```text
docker compose up -d --build     실행 후 http://localhost:8080 접속
docker compose down              종료
```

다른 Apps Script 배포를 쓰려면 환경 변수 `APPS_SCRIPT_URL`에 웹 앱 주소를 넣고 실행합니다. 컨테이너는 화면을 띄우고 요청을 웹 앱에 전달하는 역할만 합니다. 같은 네트워크의 다른 기기는 `http://<실행한 PC의 IP>:8080`으로 접속할 수 있고, 외부 어디에서나 접속할 때는 위의 웹 앱 주소를 씁니다.

## 실제 실행 확인

2026년 12월 1일 첫 폼 제출은 Gemini HTTP 503으로 실패했습니다. 일시적인 서버 오류에 재시도하도록 구현한 뒤 두 번째 제출에서 19.525초 만에 이미지와 글이 저장됐습니다. 12월 2일에는 참고 정보를 구체화해 같은 주제로 다시 제출했고 10.807초 만에 새 문서가 생성됐습니다. 두 기록은 [Apps Script 실행 화면](워크플로우실행.png)에서 확인할 수 있습니다. 이후에도 503이 반복되어, 지금 코드는 `gemini-3.1-flash-lite`를 대기 시간을 늘려 가며(2초·6초) 다시 호출하고 혼잡이 이어지면 예비 모델 `gemini-3.5-flash-lite`로 넘어갑니다.

최종 문서는 [README](README.md)의 링크에서 뷰어 권한으로 열립니다. [협업 도구 화면](결과물/협업도구페이지.png)에는 프로젝트 개요, 작업 과정, 대표 이미지가 보입니다. 폼은 제한된 응답자 설정에서 테스트했습니다.
