# 2단계 · 웹 화면 + AI 뉴스 → Google Docs

코랩 세션 뒤에 폼 대신 **웹 화면(studio)** 을 붙였다. 주제를 직접 쓰거나, 1-4-2(세미나 B) 뉴스 요약 자동화와 **같은 GeekNews RSS**에서 AI 기사를 골라 세 채널 글을 만든다.

- 화면: [app/studio.html](../app/studio.html) — Docker(`localhost:8080`)에서는 `/api`로, GitHub Pages에서는 Apps Script 웹 앱으로 직접 요청
- 서버 쪽: `웹시연.gs`의 `listNews`(AI 키워드 필터, 10분 캐시) → `demoJob` → `createContent`
- 뉴스 글은 소개글에 있는 사실만 쓰고, 마지막에 출처(GeekNews 링크)를 붙인다. 출처 칸에는 이미지를 만들지 않는다.
- 설명: [워크플로우설명(2~4단계).md](워크플로우설명%282~4단계%29.md)

예전 Apps Script 자체 시연 화면(`웹시연화면.html`, `doGet`)은 studio로 대체되어 배포에서 지웠다.
