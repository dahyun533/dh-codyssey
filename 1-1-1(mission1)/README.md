# 1-1-1 AI Agent에게 일 제대로 시키는 법 배우기 — 스승

미션지 전문을 넣으면 따라 하기 쉬운 워크플로우 매뉴얼로 정리해 주는 AI 페르소나 "스승".

<details>
<summary><b>결과 요약</b></summary>

<blockquote>

| 항목 | 내용 |
|---|---|
| 과업 | 코디세이 미션지를 워크플로우 매뉴얼(한 줄 요약, 핵심 용어 풀이, 진행 순서, 산출물 체크리스트, 놓치기 쉬운 제약)로 정리 |
| 타겟 사용자 | 코디세이 AI 네이티브 수강생 |
| 선정 모델 | Claude Opus 5.5 (합계 18점. ChatGPT 10점, Gemini 13점) |
| 최종 프롬프트 | v3 (v1 → v2 → v3로 고침) |
| 대화 검증 | 24턴. 환각 검증 질문 5개 모두 Pass (A 4개, B 1개), 문맥 끊김 없음 |
| 미해결 | 2건. 출처로 적은 문서가 실제로 있는지, 미션지에 정의가 없는 용어의 뜻이 맞는지 |
| 보너스 | 3개 모두 함. 1 스승을 Claude Code 에이전트로 배포 / 2 응답 하나를 인포그래픽으로 / 3 Apps Script에서 Gemini API 호출 (1차 404, 2차 200) |

</blockquote>

</details>

<details>
<summary><b>사용한 도구</b></summary>

<blockquote>

| 도구 | 쓴 곳 |
|---|---|
| Claude Opus 5.5 (유료) | 모델 비교, 24턴 대화, Few-shot·v2·v3 실행 |
| ChatGPT 6 luna (무료) | 모델 비교 |
| Gemini 자동 모드 (무료) | 모델 비교 |
| Claude Code | 문서 정리 보조, 보너스 1 에이전트 배포 |
| ChatGPT 이미지 생성 (무료) | 보너스 2 |
| Google Apps Script + Gemini API (gemini-3.8-flash, 무료 키) | 보너스 3 |

</blockquote>

</details>

<details>
<summary><b>스승 쓰는 법</b></summary>

<blockquote>

1. [system-design.md](docs/system-design.md) 2장의 시스템 프롬프트 v3 전문을 지침 입력란이나 대화 첫 메시지에 넣음
2. 그 아래에 유저 프롬프트 "아래 미션지를 양식대로 정리해 줘."를 씀
3. 바로 아래에 3장의 입력 템플릿 v3 전문을 붙임
4. 3-1의 [미션지], [가상 마리너 과업], [출력 범위] 칸을 채워 보냄

Claude Code를 쓰면 1번은 건너뜀. 이 폴더를 열고 `seuseung` 에이전트에 2~4번 글을 보냄 ([.claude/agents/seuseung.md](.claude/agents/seuseung.md))

</blockquote>

</details>

<details>
<summary><b>문서</b></summary>

<blockquote>

| 순서 | 문서 | 한 줄 소개 |
|---|---|---|
| 1 | [model-comparison.md](docs/model-comparison.md) | 모델 3종에 같은 프롬프트를 넣고 같은 기준으로 비교해 하나를 고른 보고서 |
| 2 | [system-design.md](docs/system-design.md) | 과업 정의, 페르소나, 프롬프트, 예시, 검증, 개선 이력을 모은 설계 문서 |
| 3 | [run-log.md](docs/run-log.md) | 작업 기록과 10턴 이상 대화 전문, 환각·문맥 끊김 표시 |
| 4 | [unresolved.md](docs/unresolved.md) | 프롬프트를 고쳐도 원하는 결과가 안 나온 과업 기록 |
| 5 | [bonus.md](docs/bonus.md) | 보너스 과제 1~3 기록 (배포와 다시 부르기, 시각 자료, API 호출) |

</blockquote>

</details>

<details>
<summary><b>폴더 구조</b></summary>

<blockquote>

```
1-1-1(mission1)/
├── README.md
├── .claude/
│   └── agents/
│       └── seuseung.md
├── 대화 캡처/
│   ├── chatgpt_대화캡처1.jpg
│   ├── chatgpt_보너스2_결과.png
│   ├── claude_대화캡처1.png
│   ├── claude_대화캡처2.png
│   ├── gemini_대화캡처1.png
│   ├── gemini_대화캡처2.webp
│   └── gemini_대화캡처3.webp
└── docs/
    ├── model-comparison.md
    ├── system-design.md
    ├── run-log.md
    ├── unresolved.md
    └── bonus.md
```

</blockquote>

</details>
