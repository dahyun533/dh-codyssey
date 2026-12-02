# 세미나 C · AI 기반 소셜 미디어 콘텐츠 자동 생성

**선택한 주제**는 ‘AI 답변을 그대로 믿기 전에 확인할 3가지’입니다. 과제나 공부에 AI를 쓰는 독자가 출처 원문, 날짜와 적용 조건, 독립된 자료를 차례로 확인할 수 있도록 채널별 콘텐츠를 만들었습니다.

## Google Docs 결과

Google Forms에 주제를 제출하면 Apps Script가 Gemini의 글 세 편과 Cloudflare Workers AI의 대표 이미지를 한 문서에 정리합니다. 링크가 있는 사용자는 읽기 권한으로 열 수 있습니다. [협업 문서 보기](https://docs.google.com/document/d/17HxyX8WYCViOM6MifYgwlGeda-TDyoBOa0-aR393CeQ/preview) · [프로젝트 개요와 작업 과정 화면](결과물/협업도구페이지.png)

## 결과물

```text
.
├── README.md                Google Docs 보기 링크와 사용 도구
├── 워크플로우설명.md         단계별 역할과 연결 구조
├── 워크플로우구조.png         자동화 구조도
├── 워크플로우실행.png         실제 Apps Script 실행 화면
├── 워크플로우.gs             Apps Script 소스 코드
├── 프롬프트템플릿.md         플랫폼별 프롬프트와 수정 과정
├── 코랩세션리포트.md         코랩 세션 사전 작성본
└── 결과물/
    ├── 인스타그램.md         인스타그램 캡션과 해시태그
    ├── 블로그.md             블로그 본문
    ├── X_트위터.md           X 게시물
    ├── 대표이미지.png         자동 생성한 대표 이미지
    ├── 협업도구페이지.png     Google Docs의 프로젝트 개요와 작업 과정 캡처
    └── A_B_톤비교.md         보너스 · 말투별 문안 비교
```

| 미션 항목 | 바로가기 |
| --- | --- |
| 자동화 워크플로우 | [단계별 설명](워크플로우설명.md) · [구조도](워크플로우구조.png) · [실제 실행 화면](워크플로우실행.png) · [Apps Script 코드](워크플로우.gs) |
| 플랫폼별 콘텐츠 | [인스타그램](결과물/인스타그램.md) · [블로그](결과물/블로그.md) · [X](결과물/X_트위터.md) · [대표 이미지](결과물/대표이미지.png) |
| 협업 도구 | [Google Docs 보기](https://docs.google.com/document/d/17HxyX8WYCViOM6MifYgwlGeda-TDyoBOa0-aR393CeQ/preview) · [협업 페이지 캡처](결과물/협업도구페이지.png) |
| 프롬프트 설계 | [템플릿과 초안·수정·최종 기록](프롬프트템플릿.md) |
| 코랩 세션 | [코랩 세션 리포트](코랩세션리포트.md) · 사전 작성본, 세션 내용 추후 보완 |
| 보너스 | [인스타그램·X 말투 A/B 비교](결과물/A_B_톤비교.md) |

## 사용 도구와 실행 상태

자동화 구성은 Google Forms, Apps Script, Gemini API, Cloudflare Workers AI, Google Docs와 Google Drive를 사용합니다. Gemini는 플랫폼별 글과 이미지 지시문을 만들고, Cloudflare Workers AI의 FLUX.1 schnell이 대표 이미지를 생성합니다. 두 서비스의 무료 등급에서 실행하도록 구성했습니다.

2026년 12월 2일 폼 제출을 기준으로 전체 자동화가 10.807초 만에 완료됐습니다. 결과 문서에서 옮긴 글은 인스타그램 해시태그 10개, 블로그 본문 580자, X 본문 129자이며, 대표 이미지는 1024×1024입니다.
