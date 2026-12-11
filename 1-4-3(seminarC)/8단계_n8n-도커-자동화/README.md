# 8단계 · Make 삭제, n8n + Docker로 전체 자동화

Make.com 블루프린트·노드 캔버스(`make/`)는 저장소에서 지웠다(Make.com 계정 안의 시나리오는 직접 정리 필요).

자동 실행은 **내 n8n 계정**(1-3-1에서 쓰는 localhost:5678)에서 한다. 1-3-1 compose는 고치지 않고 [n8n-내계정.yaml](../n8n-내계정.yaml)로 환경 변수(Apps Script 주소, 시연 암호, 렌더러·작성 서비스 주소)와 워크플로 폴더만 덧붙인다.

```bash
docker compose up -d --build   # studio + 렌더러
docker compose -p roblox-n8n -f "../1-3-1(mission3)/compose.yaml" -f n8n-내계정.yaml   --env-file "../1-3-1(mission3)/.env" --env-file .env up -d n8n
docker exec roblox-n8n-n8n-1 n8n import:workflow --separate --input=/workflows143
docker exec roblox-n8n-n8n-1 n8n publish:workflow --id=143allinone0001
```

| 서비스 | 주소 | 역할 |
|---|---|---|
| studio | 127.0.0.1:8080 | 웹 화면, Apps Script·작성 서비스 중계 |
| n8n (내 계정, 1-3-1) | 127.0.0.1:5678 | 일정 실행. 1-3-1 로블록스 알림 워크플로와 함께 있음 |
| renderer | 127.0.0.1:8090 | 7단계 릴스 렌더링 |
| writer(선택, 내 PC) | 127.0.0.1:8095 | 구독 CLI 작성 서비스 `node app/writer/writer.js` |

## 워크플로 1개: `1-4-3 전체 자동화` ([workflows/](workflows), 생성 스크립트 [build_workflows.py](../app/tools/build_workflows.py))

| 갈래 | 언제 | 흐름 |
|---|---|---|
| ① AI 뉴스 | 매일 16시 | GeekNews AI 기사 → 안 쓴 기사 하나 → 인스타그램 글만(블로그·X 없음)·이미지·Notion → (Discord) → **같은 캡션으로 릴스 → Notion 첨부 → 인스타그램 게시 → Discord** (`IG_ACCESS_TOKEN` 있을 때만) |
| ② 로블록스 추천 2개 | 매일 16시, ① 다음 | [신규 상승]에서 1개 → [기존](출시 180일+·평가 좋은 숨은 명작)에서 1개 → 각각 (Discord) |
| ③ 릴스 만들기 | **버튼을 누를 때만** | studio '🎬 릴스 만들기'(결과 화면 또는 '릴스 안 만든 글' 목록) → 웹훅 `/webhook/143-reels`(시연 암호 확인) → 스킬 지침 → 스토리보드 → 렌더 → Notion 첨부, 실패 시 '실패'와 사유 |

- `수동 실행(①②)`으로 ①·②를 바로 시험할 수 있다.
- Notion Reels 열: '대기'는 아직 안 만든 글(인스타그램을 만든 글만), 버튼을 누르면 '제작 중' → '완료' 또는 '실패'.
- 작성 엔진: 기본 Gemini. n8n 환경 변수 `WRITER_ENGINE=claude|codex|antigravity`(+`WRITER_MODEL`)이면 내 PC 작성 서비스로 보낸다.
- 버튼(③)에서 '인스타그램에 바로 올리기'를 켜면 릴스 완성 후 캡션과 함께 게시한다.
- 인스타그램 연결: Meta 개발자 앱(Instagram API with Instagram Login)에서 발급한 장기 토큰을 `.env`의 `IG_ACCESS_TOKEN`에 넣고 `docker compose up -d renderer`. 렌더러가 7일마다 토큰을 갱신한다. 확인: `curl http://127.0.0.1:8090/instagram/status`
- 비밀값(시연 암호, Discord 웹훅, 인스타그램 토큰)은 `.env`에만 있고 커밋하지 않는다.
