# 미션 1-1-1 · AI Agent에게 일 제대로 시키는 법 배우기

**선택한 과업**은 코디세이 미션지를 처음 읽는 수강생이 따라 할 수 있도록 작업 매뉴얼로 바꾸는 일입니다. AI 페르소나 ‘스승’이 미션지 전문을 읽고 한 줄 요약, 핵심 용어 풀이, 진행 순서, 산출물 체크리스트, 놓치기 쉬운 제약을 정리합니다.

## 스승 프롬프트 결과

최종 프롬프트 v3는 같은 설명이나 예시가 여러 항목에 반복되는 문제를 줄이고, 용어 풀이에 그 용어와 직접 관련된 행동을 쓰도록 규칙을 다듬었습니다. [v3 실행 결과 원문](docs/run-log.md#v3-실행-원문) · [프롬프트 개선 이력](docs/system-design.md#4-유저-프롬프트와-개선-이력)

대화에서 사용하려면 시스템 프롬프트 v3를 지침 입력란이나 첫 메시지에 넣습니다. 이어서 ‘아래 미션지를 양식대로 정리해 줘.’라는 문장 아래에 입력 템플릿을 붙이고, 미션지·가상 마리너 과업·출력 범위를 채워 보냅니다. Claude Code에서는 이 폴더를 열고 `seuseung` 에이전트에 요청 문장과 채운 입력 템플릿을 보내면 됩니다. [시스템 프롬프트 v3](docs/system-design.md#2-2-시스템-프롬프트-v3-전문-그대로-복사함) · [입력 템플릿 v3](docs/system-design.md#입력-템플릿-v3-전문-그대로-복사함) · [Claude Code 에이전트](.claude/agents/seuseung.md)

## 결과물

```text
.
├── README.md                스승 소개와 사용 방법
├── .claude/agents/
│   └── seuseung.md          Claude Code 에이전트 설정
├── docs/
│   ├── model-comparison.md  모델 3종 비교와 선정 근거
│   ├── system-design.md     페르소나, 프롬프트와 수정 과정
│   ├── run-log.md           작업 기록, 24턴 대화와 개선판 실행 원문
│   ├── unresolved.md        출처와 용어 확인이 남은 항목
│   └── bonus.md             에이전트 배포, 인포그래픽, API 호출 기록
└── 대화 캡처/                에이전트와 보너스 과제 실행 화면
```

| 미션 항목 | 바로가기 |
| --- | --- |
| 모델 3종 비교 | [비교 점수와 Claude 선정 근거](docs/model-comparison.md) |
| 페르소나와 프롬프트 설계 | [시스템 설계 문서](docs/system-design.md) · [Few-shot 예시](docs/system-design.md#5-1-few-shot-예시) |
| 대화 검증과 실행 기록 | [24턴 대화와 검증 표시](docs/run-log.md#대화-전문) · [작업 기록](docs/run-log.md#작업-기록) |
| 미해결 과업 | [출처의 실제 존재와 미션지에 정의가 없는 용어 점검](docs/unresolved.md) |
| 보너스 | [에이전트 배포와 다시 실행](docs/bonus.md#보너스-1-프롬프트-배포) · [인포그래픽](대화%20캡처/chatgpt_보너스2_결과.png) · [Apps Script API 호출 결과](docs/bonus.md#3-3-호출-결과) |

## 사용 도구와 검증 결과

Claude, ChatGPT, Gemini에 같은 프롬프트를 넣고 사실 정확성, 누락, 양식 준수, 쉬운 말 사용을 비교했습니다. Claude Opus 5.5가 18점으로 가장 높아 대화 검증에 선택했습니다. ChatGPT는 10점, Gemini는 13점이었습니다. Claude와 나눈 24턴 대화에서 환각 검증 질문 5개가 모두 통과했고, 문맥이 끊긴 지점은 기록되지 않았습니다. 답변이 제시한 출처가 실제로 있는지와 미션지가 정의하지 않은 용어의 뜻은 확인 과제로 남았습니다. [비교 보고서](docs/model-comparison.md) · [미해결 기록](docs/unresolved.md)

보너스로 Claude Code에 ‘스승’을 배포해 다시 불러 쓰고, ChatGPT 이미지 생성으로 응답 한 편을 인포그래픽으로 만들었습니다. Apps Script에서 Gemini API를 호출해 첫 시도의 HTTP 404 응답과 모델을 바꾼 두 번째 시도의 HTTP 200 응답을 기록했습니다. [보너스 작업 기록](docs/bonus.md)
