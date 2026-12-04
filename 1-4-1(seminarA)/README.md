# 세미나 A · AI 기반 UI/UX 디자인 시안 제작

**선택한 주제**는 여러 게임을 둘러보고 내 아바타를 꾸밀 수 있는 게임 플랫폼 ‘PlayHub’입니다. 게임을 발견하는 홈, 게임을 고르는 목록, 아이템을 확인하는 내 아바타를 데스크톱 웹 화면 세 장으로 만들었습니다.

## Figma 프로토타입 결과

홈에서 ‘Play Now’나 ‘View More’를 누르면 게임 목록으로, 프로필을 누르면 내 아바타로 이동합니다. 상단 메뉴와 로고로도 화면을 오갈 수 있습니다. 홈을 시작 화면으로 지정하고 클릭 영역 12개를 연결했습니다. [프로토타입 열기](https://www.figma.com/proto/x3suDwV8hS8B4xMWeB1wvH?node-id=1-8&starting-point-node-id=1-8&scaling=scale-down-width) · [Figma 디자인 파일](https://www.figma.com/design/x3suDwV8hS8B4xMWeB1wvH) · [화면 흐름과 클릭 영역 캡처](figma/화면흐름_Hotspot.png)

## 결과물

```text
.
├── README.md                Figma 링크와 최종 시안 안내
├── figma/                   화면 흐름과 클릭 영역 캡처
├── ui/                      최종 화면 3장
├── 대화 캡처/                초안과 수정 시안의 생성 결과
├── 수정사항/                수정 기록과 전후 비교
├── 기획서.md                서비스 기획서
├── 작업로그.md              프롬프트 작업로그 (Markdown)
├── 작업로그.pdf             프롬프트 작업로그 (이미지 포함 PDF)
├── playhub_v1.html          보너스 v1: 순수 HTML/CSS/SVG/JSON 코드 변환본
├── playhub_v2.html          보너스 v2: 최종 시안 아트워크 결합 HTML/CSS/JSON 변환본
└── 세미나리포트.md           작업 회고와 조원 작업 비교
```

| 미션 항목 | 바로가기 |
| --- | --- |
| 서비스 기획 | [기획서](기획서.md) |
| 최종 UI 화면 | [홈](ui/화면1_홈.png) · [게임 목록](ui/화면2_목록.png) · [내 아바타](ui/화면3_아바타.png) |
| 작업로그 및 프롬프트 | [작업로그 (MD)](작업로그.md) · [작업로그 (PDF)](작업로그.pdf) |
| 수정사항 | [수정사항](수정사항/수정사항.md) · [아바타 수정 전](수정사항/아바타_수정전.png) · [수정 후](수정사항/아바타_수정후.png) · [상단 메뉴 전후 비교](수정사항/메뉴_전후비교.png) |
| 세미나 리포트 | [세미나 리포트](세미나리포트.md) |
| 보너스 (코드 변환) | [playhub_v1.html](playhub_v1.html) (순수 SVG/CSS) · [playhub_v2.html](playhub_v2.html) (시안 아트워크 결합) |

## 사용 도구와 구현 상태

ChatGPT로 16:9 화면 이미지를 만들고, 홈 시안을 게임 목록과 내 아바타 화면의 참고 이미지로 사용했습니다. Claude Code는 기획 질문, 프롬프트 작성, 후가공 코드와 Figma 배치를 보조했습니다. Python의 Pillow로 세 화면의 상단 메뉴 위치와 활성 표시를 맞추고, 아바타 화면의 ‘Hat’ 탭에 섞인 옷과 신발을 모자 이미지로 바꿨습니다.

세 화면을 확대해 글자를 확인했고, Figma에서는 클릭 영역을 연결해 화면 사이를 이동할 수 있도록 구성했습니다. 보너스 과제인 HTML/CSS 변환도 순수 코드 기반 [playhub_v1.html](playhub_v1.html)과 시안 아트워크 결합 기반 [playhub_v2.html](playhub_v2.html) 두 버전으로 구현했습니다. [세미나 리포트](세미나리포트.md)
