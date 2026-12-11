# 1단계 · Google Forms → Google Docs

Google Forms에 주제·대상 독자·참고 정보를 제출하면 Apps Script 트리거(`generateOnSubmit`)가 Gemini로 세 채널 글을, Cloudflare FLUX.1 schnell로 대표 이미지를 만들어 Google Docs 한 문서에 정리한다.

| 파일 | 내용 |
|---|---|
| [실행기록시연.html](실행기록시연.html) | 입력부터 Docs 저장까지의 실행 기록과 결과를 보여 주는 시연 페이지 (남겨 둔 유일한 1단계 화면) |
| [워크플로우(1단계).gs](워크플로우%281단계%29.gs) | 1단계 당시 Apps Script 원본 |
| [워크플로우설명.md](워크플로우설명.md) · [PDF](워크플로우설명.pdf) | 단계별 역할과 연결 구조 |
| [구조도.png](구조도.png) · [실행화면.png](실행화면.png) | 구조도와 실제 실행 화면 |
| [프롬프트템플릿.md](프롬프트템플릿.md) · [PDF](프롬프트템플릿.pdf) | 플랫폼별 프롬프트와 수정 과정 |
| [결과물/](결과물) | 채널별 결과(md), 대표 이미지, A/B 톤 비교 |

지금의 코드는 [app/apps-script/워크플로우.gs](../app/apps-script/워크플로우.gs)가 이어받았다. 폼 제출도 5단계 퓨샷·채점과 Notion 저장을 거친다.
