# 미션 1-3-1 · 로블록스 게임 추천 자동화

**선택한 주제**는 ‘로블록스에서 내 취향에 맞는 새 게임 찾기’입니다. 가게를 운영하거나 꾸미는 게임, 숨은 물건을 탐색하고 모으는 게임을 공개 설명에서 골라 링크와 함께 정리합니다.

매일 오전 9시에 Roblox 신규 상승 목록을 읽고, AI가 취향에 맞는 힐링 게임이라고 분류한 것을 **썸네일과 함께 Discord**로 알려 줍니다.

![로컬 n8n 실행 화면](캡처/n8n-로컬-힐링필터-실행.jpg)

| 미션 항목 | 바로가기 |
| --- | --- |
| 프로젝트 1 · Make ↔ n8n Cloud 비교 (같은 자동 수집 구조) | [비교분석보고서](비교분석보고서.md) ([PDF](비교분석보고서.pdf)) |
| 프로젝트 2 · 자동 수집 추천 알림 (로컬 n8n) | [설계문서](설계문서.md) ([PDF](설계문서.pdf)) · [n8n JSON](참고자료/n8n_로블록스추천.json) · [Make blueprint](참고자료/make_로블록스추천.json) |
| 노코드 한계와 코드 시도 | [한계기록서](한계기록서.md) ([PDF](한계기록서.pdf)) |
| 보너스 · 프롬프트 비교 | [두 판 비교](설계문서.md#보너스-과제--프롬프트-두-판-비교) |

## Docker로 실행하기

1. 이 폴더에 `.env` 파일을 만들고 `DISCORD_WEBHOOK_URL=` 뒤에 내 웹후크 URL을 넣습니다. (`.env`는 저장소에 올리지 않습니다.)
2. `docker compose up -d` 후 <http://localhost:5678>에서 로컬 계정을 만듭니다.
3. `Gemini 모델` 노드에 [AI Studio](https://aistudio.google.com/apikey) API 키를 등록하고 게시합니다.

중지는 `docker compose down`입니다. 자동 실행은 PC와 컨테이너가 켜져 있을 때만 동작합니다.

Make blueprint는 뼈대만 담습니다. 가져온 뒤 AI Toolkit 모듈을 추가해 `Answer`를 Parse JSON에 연결하고, Discord URL과 `content` 필드, 두 번째 경로의 `fallback`을 설정합니다.

로컬 워크플로우는 `Remove Duplicates` 블록으로 이미 알린 게임을 다시 보내지 않습니다.
