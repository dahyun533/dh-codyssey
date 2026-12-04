# 이전 코드 시도 · 게임 ID 중복 검사

이 기능은 이후 n8n의 `Remove Duplicates` 블록으로 해결해 한계 목록에서 뺐다.

## 코드 시도

### 요청한 내용

n8n Assistant로 아래 요청을 보냈다.

```text
워크플로우는 변경하지 말고 코드만 답변해 줘. n8n Code 노드의 Run Once for All Items에서 쓸 JavaScript를 작성해 줘. 입력은 후보 행이고, Roblox 공식 플레이 URL의 /games/ 뒤 숫자를 게임 ID로 추출해서 동일 실행 안에서 같은 게임의 다른 링크를 한 건으로 묶어 줘. 대소문자·언어 경로·제목·쿼리는 ID 비교에 영향을 주지 않게 하고 ID를 구할 수 없는 TEST 입력이나 외부 도메인 행은 그대로 통과시켜 줘. 각 원본 행의 값과 순서를 유지하고, 실행을 넘나드는 중복에 대해서는 코드의 범위도 설명해 줘.
```

### 받은 코드

```javascript
// ===== 설정 =====
// 후보 행에서 URL이 들어 있을 수 있는 필드명. 앞에 있는 필드부터 확인합니다. 실제 컬럼명에 맞게 바꾸세요.
const URL_FIELDS = ['url', 'URL', 'link', 'gameUrl', '링크', '게임 링크'];
// 위 필드에서 ID를 못 찾으면 행의 모든 문자열 값을 검사할지 정합니다.
const SCAN_ALL_STRING_FIELDS = true;

// roblox.com과 그 하위 도메인만 허용합니다 (www., web., m. 등).
const ROBLOX_HOST = /^(?:[a-z0-9-]+\.)*roblox\.com$/;
// 언어 경로(선택) + /games/<숫자> 다음에는 '/' 또는 경로 끝만 허용합니다.
// 예: /games/123, /ko/games/123/Title, /en-us/games/123?x=1
const PATH_RE = /^\/(?:[a-z]{2}(?:[-_][a-z]{2,4})?\/)?games\/(\d+)(?:\/|$)/;

/** 문자열에서 Roblox 공식 플레이 URL을 찾아 { id, url }을 반환합니다. 없으면 null입니다. */
function extractGameId(raw) {
  if (typeof raw !== 'string') return null;

  for (let token of raw.trim().split(/\s+/)) {
    // 앞뒤에 붙은 괄호, 따옴표, 문장부호를 뗍니다.
    token = token.replace(/^[<(\["']+/, '').replace(/[>)\]"',.;!?]+$/, '');
    if (!token) continue;

    // 스킴이 없는 roblox.com 링크에는 https://를 붙입니다.
    if (!/^https?:\/\//i.test(token)) {
      if (!/^(?:[a-z0-9-]+\.)*roblox\.com(?:[\/?#]|$)/i.test(token)) continue;
      token = 'https://' + token;
    }

    let u;
    try { u = new URL(token); } catch { continue; }

    if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
    if (u.username || u.password) continue;           // roblox.com@evil.com 같은 형태는 막습니다.
    if (!ROBLOX_HOST.test(u.hostname)) continue;       // URL 파서가 hostname을 이미 소문자로 바꿔 줍니다.

    let path = u.pathname;                             // 쿼리와 해시는 여기에 들어오지 않습니다.
    try { path = decodeURIComponent(path); } catch { /* 디코딩에 실패하면 원문을 그대로 씁니다 */ }
    path = path.toLowerCase().replace(/\/{2,}/g, '/');

    const m = path.match(PATH_RE);
    if (!m) continue;

    const id = m[1].replace(/^0+/, '');                // 0123과 123을 같은 ID로 봅니다.
    if (!id) continue;                                 // ID가 0뿐이면 무효입니다.

    return { id, url: token };
  }
  return null;
}

/** 한 행에서 게임 ID를 찾습니다. 지정 필드를 먼저 보고, 설정에 따라 나머지 문자열 필드를 봅니다. */
function findGameId(json) {
  for (const f of URL_FIELDS) {
    const r = extractGameId(json[f]);
    if (r) return r;
  }
  if (SCAN_ALL_STRING_FIELDS) {
    for (const [k, v] of Object.entries(json)) {
      if (URL_FIELDS.includes(k)) continue;
      const r = extractGameId(v);
      if (r) return r;
    }
  }
  return null;
}

// ===== 본 처리 =====
const items = $input.all();
const groups = new Map(); // gameId -> 출력 항목 (첫 등장 행)
const out = [];

items.forEach((item, index) => {
  const json = item.json ?? {};
  const found = findGameId(json);

  // ID를 구할 수 없는 행(TEST 입력, 외부 도메인 등)은 원래 자리에서 그대로 통과시킵니다.
  if (!found) {
    const passthrough = { json, pairedItem: { item: index } };
    if (item.binary) passthrough.binary = item.binary;
    out.push(passthrough);
    return;
  }

  const { id, url } = found;
  const existing = groups.get(id);

  // 처음 나온 게임: 원본 값은 그대로 두고 메타 필드만 덧붙입니다.
  if (!existing) {
    const entry = {
      json: {
        ...json,
        _gameId: id,
        _canonicalUrl: `https://www.roblox.com/games/${id}`,
        _mergedCount: 1,
        _mergedUrls: [url],
        _mergedRows: [],          // 같은 게임으로 합쳐진 뒤쪽 행의 원본 값
      },
      pairedItem: [{ item: index }],
    };
    if (item.binary) entry.binary = item.binary;
    groups.set(id, entry);
    out.push(entry);
    return;
  }

  // 이미 나온 게임: 첫 행에 합치고 이 행의 원본 값은 _mergedRows에 보존합니다.
  existing.json._mergedCount += 1;
  if (!existing.json._mergedUrls.includes(url)) existing.json._mergedUrls.push(url);
  existing.json._mergedRows.push({ _sourceIndex: index, ...json });
  existing.pairedItem.push({ item: index });
});

return out;
```

### 코드를 넣은 위치

n8n Cloud에서 별도 수동 테스트 워크플로우를 만들었다. 수동 트리거 뒤에서 가상 후보 4행을 만든 다음, 마지막 `Code` 노드의 `JavaScript` 필드에 받은 코드를 그대로 넣었다. 실행 모드는 `Run Once for All Items`로 설정했다. 테스트에는 시트 쓰기 단계가 없다.

### 붙여 본 결과

`D01`과 `D02`는 같은 게임 ID가 들어간 링크다. 두 번째 링크는 대소문자, 언어 경로, 제목, 쿼리를 바꿨다. `D03`은 `TEST`, `D04`는 외부 도메인이다. 기대 출력은 3행이었지만 n8n 실행은 4행을 그대로 반환했고, `D01`과 `D02`가 각각 남았다. 코드가 URL 파싱 실패를 건너뛰도록 작성돼 있어 현재 결과만으로 원인을 특정하기 어렵다. 또한 이 코드의 Map은 매번 새로 만들어지므로, 정상적으로 합쳐지더라도 서로 다른 실행에서 같은 게임을 막으려면 이전 결과를 조회하는 단계가 더 필요하다.

![같은 게임을 포함한 4행이 n8n Code 실행 뒤에도 각각 남은 화면](../캡처/n8n-중복-코드-시도.png)
