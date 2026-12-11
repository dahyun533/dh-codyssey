# 7단계 · 인스타 캡션 → 스토리보드 → 3D 릴스 → Notion

**MOA LAB**: 하얀 미니어처 섬 위에서 연구원 캐릭터 '모아'(콩 모양 몸, 머리 위 두 잎 새싹)가 개념을 사물로 바꿔 보여 주는 15~35초 세로 3D 숏폼. 아기자기하지만 유아적이지 않게, **미니멀하고 깔끔한 화면에 빛·반짝임 한 점의 화려함**.

## 진행 순서 (갈아엎기 요청 1~6)

| # | 요청 | 결과 |
|---|---|---|
| 1 | 심층 자료조사(출처, 검증/추론 구분) | [자료조사.md](자료조사.md) |
| 2 | Notion 캡션 분석 | [skill/examples.md](skill/examples.md) 예시 1(1단계 실제 캡션 분석) |
| 3 | Visual Bible | [skill/design.md](skill/design.md) |
| 4 | SKILL.md + 세부 MD + Few-shot | [skill/](skill) — SKILL · storytelling · design · narration · direction · technical · quality · examples |
| 5 | 프로토타입: 후보 3개 → 선택 → 스토리보드 → 장면 미리보기 → 전체 영상 | [결과/](결과) |
| 6 | 품질 평가와 개선 | [품질평가.md](품질평가.md) |

## 자동 흐름

```text
Notion 행(Reels=대기)  ← 인스타그램을 만든 글만
  → studio '🎬 릴스 만들기' 버튼 → n8n ③ 웹훅(누를 때만)
  → 렌더러 /skill: skill/*.md 묶음을 지침으로
  → Apps Script storyboard: Gemini가 후보 3개·선택·장면 5~8개(JSON, 값은 목록에서만) → Storyboard 열, Reels=제작 중
  → 렌더러 /render: Three.js 장면을 Playwright로 프레임마다 그림 + edge-tts 한국어 내레이션 + 배경음 → FFmpeg mp4(720×1280, 5MiB 미만) + 자동 품질 검사 9항목
  → Apps Script attachVideo: Video 열과 본문에 영상, 품질 검사 결과, Reels=완료 (실패 시 '실패'와 사유)
```

- 렌더러 코드: [app/renderer](../app/renderer) (Docker, Playwright 1.64 이미지 + FFmpeg + edge-tts + 한글 글꼴). 추가로 설치할 스킬은 없다.
- Remotion·R3F·Blender를 검토한 이유와 보류 판단: [skill/technical.md](skill/technical.md)

## 영상에 들어가는 것

| 항목 | 내용 |
|---|---|
| 내레이션 | edge-tts 한국어 음성(+12% 속도), 장면마다 |
| 자막 | 위 큰 키워드 자막(줄마다 튀어나옴) + 내레이션 자막 + 마지막 '📌 저장해 두기' |
| 모션그래픽 | 캐릭터 동작, 소품 등장(pop·float·spin·stack·burst), 반짝임, 카메라 이동, 진행 막대 |
| 장면 전환 | 들어오는 장면의 역할로 자동 선택: hook·setup=원형 와이프, point=휙 넘기기(밀기+흐림), twist=줌(확대+흐림+섬광), payoff·cta=색 페이드 |
| 효과음 | 자막 '톡', 전환 '휙', 줌 '쿵', 페이드 '차임', 항목 장면 '체크', 마무리 '띵' — 모두 코드로 합성(저작권 없음) |
| 배경음악 | [app/renderer/music](../app/renderer/music)에 넣은 파일, 없으면 자체 생성 곡. 말할 때 자동으로 줄어듦(사이드체인 더킹) |

시험 결과: [효과추가_전환·효과음·배경음악.mp4](결과/효과추가_전환·효과음·배경음악.mp4) — 26.8초, 품질 검사 9/9.
