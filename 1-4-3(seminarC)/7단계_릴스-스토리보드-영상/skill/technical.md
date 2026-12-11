# 기술 규격 — 렌더러 계약

렌더러: `app/renderer` (Three.js 장면을 Playwright로 한 프레임씩 그리고, edge-tts 내레이션과 FFmpeg로 합친다). 값 목록은 `app/apps-script/릴스.gs`의 `REELS`, `app/renderer/server.js`의 `ENUMS`와 같아야 한다.

## 스토리보드 JSON

```json
{
  "candidates": [{ "idea": "", "hook": "", "why": "", "score": 8 }],
  "chosen": 0,
  "title": "24자 이내",
  "logline": "한 문장",
  "palette": "peach | mint | lavender | sky | lemon",
  "voice": "female",  // 렌더러가 항상 SunHi(여성)로 읽는다
  "scenes": [{
    "beat": "hook | setup | point | twist | payoff | cta",
    "narration": "70자 이내",
    "caption": "1~2줄, 줄당 14자 이내(줄바꿈은 \\n)",
    "badge": "6자 이내 또는 빈 문자열",
    "setting": "desk | room | city | island | space | stage | lab | shop | park | game",
    "props": ["최대 3개: phone laptop book magnifier check question clock coin chart lightbulb shield gift house controller cup plant star heart rocket document"],
    "character": "wave | think | surprised | point | jump | nod | walk | celebrate",
    "camera": "push_in | pull_out | orbit | pan_left | pan_right | rise | static_wobble",
    "motion": "pop | float | spin | stack | burst | none",
    "visual": "화면 설명 한 문장"
  }]
}
```

## 출력 규격

| 항목 | 값 | 이유 |
|---|---|---|
| 해상도 | 720×1280(9:16), 30fps | 무료 Notion 파일 한도 5MiB 안에 30초 영상을 넣기 위해 1080p 대신 720p |
| 길이 | 내레이션 길이에 맞춤(장면당 최소 2.2초), 목표 15~35초 | 교육·정보형 릴스 권장 15~30초(실무) |
| 코덱 | H.264 yuv420p + AAC 96k, faststart | 인스타그램·Notion 재생 호환 |
| 비트레이트 | 4.6MB ÷ 길이로 자동 계산(450~2400kbps) | 파일 크기 상한 |
| 렌더 | Chromium SwiftShader(WebGL CPU) | GPU 없는 Docker에서도 같은 결과 |

## 검토한 대안

| 도구 | 판단 |
|---|---|
| Three.js + Playwright 프레임 캡처 | **채택.** 2-1 광고 영상에서 이미 검증한 방식. 시간을 직접 넣어 그려 매번 같은 결과 |
| React Three Fiber | Three.js를 React로 감싼 것. 템플릿 한 장에는 이점이 작고 빌드가 필요해 보류 |
| Remotion | 프레임 단위 렌더링이 강점. 개인·3인 이하 무료지만 회사 규모가 커지면 유료 라이선스가 필요해, 과제 산출물에는 의존성을 늘리지 않기로 보류 |
| Blender | 품질은 가장 높지만 Docker 이미지와 렌더 시간이 커서 자동화 1회분에 과함. 캐릭터 원형 제작용으로만 고려 |
| TTS | edge-tts(무료, 키 없음) 채택. 유료 TTS는 비용 때문에 보류 |
