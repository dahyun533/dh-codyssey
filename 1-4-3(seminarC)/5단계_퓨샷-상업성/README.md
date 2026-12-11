# 5단계 · 제로샷/퓨샷으로 상업성 높이기

기준 문서: **[퓨샷_통합실행계획.md](퓨샷_통합실행계획.md)** — 참고자료 3개(조사 브리프 v1·v2, Claude 2차 검증)를 모두 읽고 하나로 합친 실행 계획.

| 산출물 | 파일 |
|---|---|
| 레퍼런스 22건(원문 URL·지표·증거 등급·의존도) | [reference_catalog.csv](reference_catalog.csv) |
| 플랫폼별 문체 DNA | [style_guides.md](style_guides.md) |
| Few-shot 8건(스키마 0.3) | [few_shot_examples.jsonl](few_shot_examples.jsonl) → `app/apps-script/퓨샷예시.gs` |
| 프롬프트 구조 | [generation_prompts.md](generation_prompts.md) |
| 비교 실험 설계와 결과 | [evaluation_plan.md](evaluation_plan.md), [실험결과.json](실험결과.json) |
| 원본 자료 | [참고자료/](참고자료) |

실제 생성 흐름: 유형 태그 → 예시 선택(기본 dynamic) → 생성 → 형식 검사 → **별도 모델 채점**(통과 조건 + 구조 점수) → 실패 시 지적 반영해 최대 2회 재작성 → Notion `Review` 열에 결과.
