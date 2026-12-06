# 세미나 C · AI 기반 소셜 미디어 콘텐츠 자동 생성

**선택한 주제**는 ‘AI 답변을 그대로 믿기 전에 확인할 3가지’입니다. 과제나 공부에 AI를 쓰는 독자가 출처 원문, 날짜와 적용 조건, 독립된 자료를 차례로 확인할 수 있도록 채널별 콘텐츠를 만들었습니다.

## 웹 시연 (코랩 세션 후 수정·추가)

> 원래는 Google Forms + Apps Script + Cloudflare Workers AI + Google Docs만으로 구성했으나, 코랩 세션에서 조원(김용희님)의 Docker·4-2 뉴스 연동·HTML 시연 방식을 참고해 세션 이후 아래 웹 시연·뉴스 연동·Docker 실행을 추가했습니다.

[index.html](index.html) 허브에서 두 버전을 선택할 수 있습니다.
- **v.코랩 전 (실행 기록 시연):** [index(v.코랩 전).html](index%28v.코랩%20전%29.html) — 입력부터 Google Docs 저장까지의 실행 기록과 채널별 결과를 시연합니다.
- **v.코랩 후 (실시간 생성):** [studio(v.코랩 후).html](studio%28v.코랩%20후%29.html) 또는 [실시간 생성 웹 앱](https://script.google.com/macros/s/AKfycbzsHfV_a0glWVzjzPcNZxJdJn83V7BJJQAte2B5r_AZvhX6VfbZ74KCTILCpu8BpsqE7g/exec)을 엽니다(시연 암호 필요). 구성 방법은 [웹 시연 설정](워크플로우설명%28v.코랩%20후%29.md#웹-시연-코랩-세션-후-수정추가)에 있습니다.

## 어디서든 실행하기 (코랩 세션 후 추가)

- **설치 없이:** 웹 앱 주소를 휴대폰이나 다른 PC에서 엽니다. 주제를 직접 넣거나 AI 뉴스(세미나 B와 같은 GeekNews)를 골라 생성합니다.
- **콘텐츠 스튜디오:** [인터넷에서 바로 열기](https://dahyun533.github.io/dh-codyssey/1-4-3%28seminarC%29/studio%28v.코랩%20후%29.html) · [v.코랩 전 시연 페이지](https://dahyun533.github.io/dh-codyssey/1-4-3%28seminarC%29/index%28v.코랩%20전%29.html) · [허브 페이지](https://dahyun533.github.io/dh-codyssey/1-4-3%28seminarC%29/index.html). [studio(v.코랩 후).html](studio%28v.코랩%20후%29.html)은 내려받아 브라우저로 열거나 Docker로도 실행합니다. 생성에는 시연 암호가 필요합니다.
- **Docker:** `docker compose up -d --build` 후 `http://localhost:8080`. [Docker 실행 안내](워크플로우설명%28v.코랩%20후%29.md#docker로-실행)

## Google Docs 결과

Google Forms에 주제를 제출하면 Apps Script가 Gemini의 글 세 편과 Cloudflare Workers AI의 대표 이미지를 한 문서에 정리합니다. 링크가 있는 사용자는 읽기 권한으로 열 수 있습니다. [협업 문서 보기](https://docs.google.com/document/d/17HxyX8WYCViOM6MifYgwlGeda-TDyoBOa0-aR393CeQ/preview) · [프로젝트 개요와 작업 과정 화면](결과물/협업도구페이지.png)

## 결과물

```text
.
├── README.md                              Google Docs 보기 링크와 사용 도구
├── index.html                             버전 선택 허브 (v.코랩 전 / v.코랩 후)
├── index(v.코랩 전).html                   웹 시연 페이지 (v.코랩 전 실행 기록 재생)
├── studio(v.코랩 후).html                  콘텐츠 생성 스튜디오 (v.코랩 후 · Docker·GitHub Pages · Notion)
├── 워크플로우(v.코랩 전).gs                 Apps Script 소스 코드 (v.코랩 전 · Google Forms → Docs)
├── 워크플로우(v.코랩 후).gs                 Apps Script 소스 코드 (v.코랩 후 · Google Docs + Notion)
├── 워크플로우설명(v.코랩 전).md / .pdf      단계별 역할과 연결 구조 (v.코랩 전)
├── 워크플로우설명(v.코랩 후).md             단계별 역할과 연결 구조 (v.코랩 후 · 웹시연·Docker·Notion)
├── 워크플로우실행(v.코랩 전).png            실제 Apps Script 실행 화면 (v.코랩 전)
├── 워크플로우 구조/
│   ├── 워크플로우구조(v.코랩 전).png / .html 자동화 구조도 (v.코랩 전)
│   └── 워크플로우구조(v.코랩 후).html       자동화 구조도 (v.코랩 후)
├── 웹시연.gs                               실시간 생성 웹 앱 코드 (v.코랩 후)
├── 웹시연화면.html                         실시간 생성 웹 앱 화면 (v.코랩 후)
├── Dockerfile · compose.yaml · docker/    Docker 실행 설정 (v.코랩 후)
├── make/                                  Make.com 블루프린트 2종 (v.코랩 전 / v.코랩 후) 및 연결 가이드
├── 세미나리포트.md                         세미나 리포트 (조원 비교 및 세션 후 수정 반영)
├── 평가용_요약보고서_4-3.pdf               요약 보고서
├── 진행기록.md                             버전 1~11 개발 및 고도화 이력
├── 프롬프트템플릿.md / .pdf               플랫폼별 프롬프트와 수정 과정
└── 결과물/
    ├── 인스타그램.md · 인스타그램.html
    ├── 블로그.md · 블로그.html
    ├── X_트위터.md · X_트위터.html
    ├── 대표이미지.png
    ├── 협업도구페이지.png
    └── A_B_톤비교.md
```

| 미션 항목 | 바로가기 |
| --- | --- |
| 자동화 워크플로우 (v.코랩 전) | [설명(MD)](워크플로우설명%28v.코랩%20전%29.md) ([PDF](워크플로우설명%28v.코랩%20전%29.pdf)) · [구조도(PNG)](워크플로우%20구조/워크플로우구조%28v.코랩%20전%29.png) · [구조도(HTML)](워크플로우%20구조/워크플로우구조%28v.코랩%20전%29.html) · [실행 화면](워크플로우실행%28v.코랩%20전%29.png) · [Apps Script](워크플로우%28v.코랩%20전%29.gs) |
| 자동화 워크플로우 (v.코랩 후) | [설명(MD)](워크플로우설명%28v.코랩%20후%29.md) · [구조도(HTML)](워크플로우%20구조/워크플로우구조%28v.코랩%20후%29.html) · [Apps Script](워크플로우%28v.코랩%20후%29.gs) · [스튜디오](studio%28v.코랩%20후%29.html) |
| Make.com 블루프린트 | [노드 캔버스(HTML)](make/Make_노드캔버스.html) · [통합 Blueprint](make/Make_통합워크플로우.blueprint.json) · [연결 가이드](make/Make_연결가이드.md) · [v.코랩 전 Blueprint](make/Make_워크플로우(v.코랩%20전).blueprint.json) · [v.코랩 후 Blueprint](make/Make_워크플로우(v.코랩%20후).blueprint.json) |
| 플랫폼별 콘텐츠 | [인스타그램](결과물/인스타그램.md) ([HTML](결과물/인스타그램.html)) · [블로그](결과물/블로그.md) ([HTML](결과물/블로그.html)) · [X](결과물/X_트위터.md) ([HTML](결과물/X_트위터.html)) · [대표 이미지](결과물/대표이미지.png) |
| 협업 도구 | [Google Docs 보기](https://docs.google.com/document/d/17HxyX8WYCViOM6MifYgwlGeda-TDyoBOa0-aR393CeQ/preview) · [협업 페이지 캡처](결과물/협업도구페이지.png) |
| 프롬프트 설계 | [템플릿과 초안·수정·최종 기록](프롬프트템플릿.md) ([PDF](프롬프트템플릿.pdf)) |
| 개발 및 버전 기록 | [버전 1~11 진행 기록](진행기록.md) |
| 세미나 리포트 | [세미나리포트.md](세미나리포트.md) · 조원(김용희님) 비교 및 세션 후 수정 반영 완료 |
| 보너스 | [인스타그램·X 말투 A/B 비교](결과물/A_B_톤비교.md) |

## 사용 도구와 실행 상태

자동화 구성은 Google Forms, Apps Script, Gemini API, Cloudflare Workers AI, Google Docs와 Google Drive를 사용합니다. Gemini는 플랫폼별 글과 이미지 지시문을 만들고, Cloudflare Workers AI의 FLUX.1 schnell이 대표 이미지를 생성합니다. 두 서비스의 무료 등급에서 실행하도록 구성했습니다.

2026년 12월 2일 폼 제출을 기준으로 전체 자동화가 10.807초 만에 완료됐습니다. 결과 문서에서 옮긴 글은 인스타그램 해시태그 10개, 블로그 본문 580자, X 본문 129자이며, 대표 이미지는 1024×1024입니다.
