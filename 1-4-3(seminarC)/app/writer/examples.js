// 릴스·블로그 첫머리의 일상 예시(2026-12-11 사용자 결정: 피자만 나오지 않게, 다양하게 또는 뉴스와 잘 어울리게).
// 무작위 후보를 프롬프트에 주고, 최근에 쓴 소재(recent_examples.json)는 다시 쓰지 않는다.
const fs = require('node:fs');
const path = require('node:path');
const FILE = path.join(__dirname, 'recent_examples.json');
const KEEP = 12; // 최근 몇 편의 소재를 피할지
// [소재, 상황, 어울리는 뉴스 성격, 화면 소품]
const POOL = [
  ['알람', '알람을 여러 개 맞추고도 다 끄고 다시 잔다', '자동화·실패·경고 무시', 'clock, phone'],
  ['택배', '주문한 걸 잊고 택배를 받고 놀란다', '결과가 예상과 다름·자동 실행', 'gift, house'],
  ['비밀번호', '비밀번호를 또 잊어서 새로 만든다', '보안·로그인·개인정보', 'shield, phone'],
  ['사진 정리', '사진 정리하려다 옛날 사진만 구경한다', '데이터 정리·용량·집중', 'phone, heart'],
  ['화분', '화분에 물을 너무 많이 준다', '과잉·관리·자원', 'plant, cup'],
  ['커피', '잠 깨려고 커피를 마셨는데 밤에 잠이 안 온다', '부작용·대가', 'cup, clock'],
  ['게임', '한 판만 하려던 게임을 계속한다', '사용 시간·중독·경쟁', 'controller, clock'],
  ['책', '책을 사 놓고 첫 장만 읽는다', '읽기·학습·저작권', 'book, clock'],
  ['숙제', '숙제를 미루다 전날 밤에 몰아서 한다', '마감·일정·AI 대필', 'document, clock'],
  ['할인', '할인한다는 말에 필요 없는 것까지 산다', '가격·광고·홍보', 'coin, gift'],
  ['용돈', '용돈을 받자마자 다 써 버린다', '투자·비용·예산', 'coin, gift'],
  ['무료 체험', '무료 체험 끄는 걸 잊어서 돈이 나간다', '구독·요금·약관', 'coin, phone'],
  ['리모컨', '손에 든 리모컨을 한참 찾는다', '검색·눈앞의 답', 'magnifier, house'],
  ['단톡방', '안 읽은 단톡방 글이 수백 개 쌓인다', '요약·정보 과잉', 'phone, question'],
  ['답장', '답장을 머리로만 하고 안 보낸다', '소통·챗봇·응답', 'phone, heart'],
  ['맛집 후기', '후기만 믿고 갔다가 실망한다', '평가·신뢰·벤치마크', 'star, phone'],
  ['일기예보', '비 온다는 말을 안 믿다가 쫄딱 젖는다', '예측·경고·확률', 'cloud, question'],
  ['방 청소', '물건을 옷장에 밀어 넣고 청소 끝이라고 한다', '숨은 비용·겉과 속', 'house, gift'],
  ['설명서', '설명서를 안 읽고 조립하다 나사가 남는다', '개발·코딩·절차', 'document, question'],
  ['길 찾기', '지도를 보면서도 반대로 걷는다', '내비게이션·오류·판단', 'phone, question'],
  ['충전', '밤새 충전한 줄 알았는데 선이 빠져 있다', '전력·인프라·확인', 'bolt, phone'],
  ['오타', '급하게 보낸 글에 오타가 있다', '검수·실수·번역', 'phone, document'],
  ['심부름', '부탁받은 것 말고 다른 걸 사 온다', '지시 이해·에이전트', 'gift, question'],
  ['운동', '운동을 등록하고 첫날만 간다', '꾸준함·구독·계획', 'trophy, clock'],
  ['달리기', '처음부터 전속력으로 달려 금방 지친다', '속도·효율·경쟁', 'bolt, trophy'],
  ['비밀', '비밀이라던 말이 금세 다 퍼진다', '유출·프라이버시·공개', 'shield, heart'],
  ['간식', '한 입만 먹겠다고 하고 다 먹는다', '사용량·작은 것이 쌓임', 'cup, heart'],
  ['새 폰', '새 폰을 사고 옛날 기능만 쓴다', '신제품·업데이트', 'phone, rocket'],
];
const read = () => { try { const v = JSON.parse(fs.readFileSync(FILE, 'utf8')); return Array.isArray(v) ? v : []; } catch { return []; } };
const recent = () => read().slice(-KEEP).map(x => String(x.thing || '').trim()).filter(Boolean);
function remember(thing, scene = '') {
  const t = String(thing || '').trim(); if (!t) return;
  fs.writeFileSync(FILE, JSON.stringify([...read(), { thing: t, scene, at: new Date().toISOString().slice(0, 10) }].slice(-60), null, 1));
}
function candidates(n = 8) {
  const used = recent(); const left = POOL.filter(p => !used.some(u => u.includes(p[0]) || p[0].includes(u)));
  for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
  return left.slice(0, n);
}
const list = (n = 8) => candidates(n).map(([t, s, fit, props]) => `- ${t}: ${s} (어울리는 뉴스: ${fit} / 소품: ${props})`).join('\n');
// 최근에 쓴 소재가 글에 또 나오면 그 낱말을 돌려준다
const reused = text => recent().find(t => String(text || '').replace(/\s/g, '').includes(t.replace(/\s/g, ''))) || '';
module.exports = { POOL, recent, remember, candidates, list, reused };
