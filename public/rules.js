// 주사위 결투 — 카드 규칙 엔진 (서버·브라우저 공용)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DiceRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const VERSION = '2026-12-12c';
  const sm = a => a.reduce((x, y) => x + y, 0);  // 주사위 개수와 상관없이 합계
  const MAXD = 6;  // 한 사람 최대 주사위 수  // index.html과 같은 버전인지 확인용
  const TIER_STARS = [3, 9, 18, 27, 54, 81];

  // th(테마): t0 금, t1 에메랄드, t2 사파이어, t3 자수정, t4 계약, t5 우주, curse 저주, frost 빙결, silver 은빛, d4 정사면체
  const CARDS = [
    // ───── 3성 ─────
    { id: 'gold10', t: 0, name: '황금 눈', fx: 'gold', desc: '낮은 주사위 하나를 10으로 바꾼다.',
      self(c) { c.set(c.me, c.lo(c.me), 10, 't0'); } },
    { id: 'plus3', t: 0, name: '행운의 덧셈', fx: 'sparkle', desc: '두 주사위에 각각 +3.',
      self(c) { c.add(c.me, 0, 3, 't0'); c.add(c.me, 1, 3, 't0'); } },
    { id: 'mirror', t: 0, name: '쌍둥이 거울', fx: 'mirror', desc: '낮은 주사위를 높은 주사위와 같은 눈으로 맞춘다. 무조건 더블이 된다.',
      self(c) { c.set(c.me, c.lo(c.me), c.get(c.me, c.hi(c.me)), 'silver'); } },
    { id: 'flip', t: 0, name: '뒤집기', fx: 'flip', desc: '3 이하가 나온 주사위를 반대 면(7−눈)으로 뒤집는다.',
      self(c) { for (const i of [0, 1]) if (c.get(c.me, i) <= 3) c.set(c.me, i, 7 - c.get(c.me, i), 't0'); } },
    { id: 'spark', t: 0, name: '불꽃 튀기', fx: 'sparkle', desc: '두 주사위에 각각 1~5를 무작위로 더한다.',
      self(c) { c.add(c.me, 0, c.rnd(1, 5), 't0'); c.add(c.me, 1, c.rnd(1, 5), 't0'); } },
    { id: 'sand', t: 0, name: '저주의 모래', fx: 'sand', desc: '상대의 높은 주사위를 3 깎는다. 1 밑으로는 내려가지 않는다.',
      opp(c) { const i = c.hi(c.op); c.set(c.op, i, Math.max(1, c.get(c.op, i) - 3), 'curse'); } },
    { id: 'insure', t: 0, name: '보험 증서', fx: 'shield', desc: '낮은 주사위 +2. 이번 라운드에 지면 받는 별이 2배가 된다.',
      onUse(c) { c.R.flags.insure[c.me] = 1; }, self(c) { c.add(c.me, c.lo(c.me), 2, 't0'); } },
    { id: 'crown', t: 0, name: '무승부 왕관', fx: 'crown', desc: '두 주사위에 각각 +1. 비기면 내가 이긴 것으로 친다.',
      onUse(c) { c.R.flags.tieWin[c.me] = 1; }, self(c) { c.add(c.me, 0, 1, 't0'); c.add(c.me, 1, 1, 't0'); } },
    { id: 'lucky7', t: 0, name: '럭키 세븐', fx: 'slot', desc: '두 주사위 합이 7이면 둘 다 3배! 아니면 낮은 주사위 +3.',
      self(c) { const v = c.R.vals[c.me]; if (v[0] + v[1] === 7) { c.set(c.me, 0, v[0] * 3, 't0'); c.set(c.me, 1, v[1] * 3, 't0'); } else c.add(c.me, c.lo(c.me), 3, 't0'); } },
    { id: 'snail', t: 0, name: '달팽이 저주', fx: 'snail', desc: '상대 두 주사위를 1씩 깎고, 깎은 만큼 내 낮은 주사위에 더한다.',
      opp(c) { for (const i of [0, 1]) c.set(c.op, i, Math.max(1, c.get(c.op, i) - 1), 'curse'); c.give(c.me, 1, 't0'); } },
    { id: 'six', t: 0, name: '여섯의 축복', fx: 'gold', desc: '1이나 2가 나온 주사위를 모두 6으로 바꾼다.',
      self(c) { for (const i of [0, 1]) if (c.get(c.me, i) <= 2) c.set(c.me, i, 6, 't0'); } },
    { id: 'gamble', t: 0, name: '도박사의 동전', fx: 'coin', desc: '동전을 던진다. 앞면이면 두 주사위 4배, 뒷면이면 둘 다 1이 된다.',
      self(c) { if (c.rnd(0, 1)) { for (const i of [0, 1]) c.set(c.me, i, c.get(c.me, i) * 4, 't0'); } else { c.set(c.me, 0, 1, 'curse'); c.set(c.me, 1, 1, 'curse'); } } },
    { id: 'rocket', t: 0, name: '로켓 주사위', fx: 'rocket', desc: '높은 주사위 +8.',
      self(c) { c.add(c.me, c.hi(c.me), 8, 't0'); } },
    { id: 'bigpip', t: 0, name: '왕눈이', fx: 'clone', desc: '낮은 주사위의 눈이 4배가 된다.',
      self(c) { const i = c.lo(c.me); c.set(c.me, i, c.get(c.me, i) * 4, 't0'); } },
    { id: 'jackpot', t: 0, name: '잭팟', fx: 'slot', desc: '더블이면 두 주사위 5배! 아니면 높은 주사위 +4.',
      self(c) { const v = c.R.vals[c.me]; if (v[0] === v[1]) { c.set(c.me, 0, v[0] * 5, 't0'); c.set(c.me, 1, v[1] * 5, 't0'); } else c.add(c.me, c.hi(c.me), 4, 't0'); } },
    { id: 'starburst', t: 0, name: '별똥별', fx: 'sparkle', desc: '낮은 주사위 +2. 이번 라운드는 이기든 지든 받는 별이 2배.',
      onUse(c) { c.R.flags.starx[c.me] = 1; }, self(c) { c.add(c.me, c.lo(c.me), 2, 't0'); } },
    { id: 'piggy', t: 0, name: '별 저금통', fx: 'shield', desc: '이번 라운드에 지면 받는 별이 3배가 된다.',
      onUse(c) { c.R.flags.piggy[c.me] = 1; } },
    { id: 'thief', t: 0, name: '소매치기', fx: 'sand', desc: '상대의 높은 주사위를 4 빼앗아 내 낮은 주사위에 2를 얹는다.',
      opp(c) { const i = c.hi(c.op); c.set(c.op, i, Math.max(0, c.get(c.op, i) - 4), 'curse'); c.give(c.me, 2, 't0'); } },
    { id: 'balloon', t: 0, name: '풍선 부풀리기', fx: 'balloon', desc: '두 주사위에 각각 1~8을 무작위로 더한다.',
      self(c) { c.add(c.me, 0, c.rnd(1, 8), 't0'); c.add(c.me, 1, c.rnd(1, 8), 't0'); } },
    { id: 'hammer', t: 0, name: '뿅망치', fx: 'hammer', desc: '상대의 낮은 주사위를 0으로 찌그러뜨린다.',
      opp(c) { c.set(c.op, c.lo(c.op), 0, 'curse'); } },
    { id: 'copycat', t: 0, name: '따라쟁이', fx: 'mirror', desc: '둘 다 굴린 뒤 상대 합이 더 크면, 상대의 눈을 그대로 베낀다.',
      late(c) { const a = c.R.vals[c.me], b = c.R.vals[c.op]; if (sm(b) > sm(a)) { c.set(c.me, 0, b[0], 'silver'); c.set(c.me, 1, b[1], 'silver'); } } },
    { id: 'dicerain', t: 0, name: '주사위 비', fx: 'rain', desc: '작은 주사위 3개를 더 굴려서 나온 눈(3~18)을 낮은 주사위에 더한다.',
      self(c) { c.add(c.me, c.lo(c.me), c.rnd(1, 6) + c.rnd(1, 6) + c.rnd(1, 6), 't0'); } },
    { id: 'fever', t: 0, name: '피버 타임', fx: 'sparkle', desc: '내 두 주사위에 각각 +5. 대신 상대의 낮은 주사위도 +2.',
      self(c) { c.add(c.me, 0, 5, 't0'); c.add(c.me, 1, 5, 't0'); }, opp(c) { c.add(c.op, c.lo(c.op), 2, 'silver'); } },
    { id: 'strike', t: 0, name: '벼락 행운', fx: 'lightning', desc: '1이 나온 주사위는 20이 된다! 1이 없으면 낮은 주사위 +3.',
      self(c) { let hit = false; for (const i of [0, 1]) if (c.get(c.me, i) === 1) { c.set(c.me, i, 20, 't0'); hit = true; } if (!hit) c.add(c.me, c.lo(c.me), 3, 't0'); } },
    { id: 'mimic', t: 0, name: '흉내쟁이', fx: 'mirror', desc: '이번 라운드에 상대가 마지막으로 쓴 카드 효과를 따라 쓴다. 쓴 카드가 없으면 낮은 주사위 +3.',
      mimic: true },
    { id: 'tax', t: 0, name: '별 세금', fx: 'harvest', desc: '상대의 별을 3개까지 걷어 오고, 낮은 주사위 +1.',
      onUse(c) { const n = Math.min(3, c.m.stars[c.op]); c.m.stars[c.op] -= n; c.m.stars[c.me] += n; }, self(c) { c.add(c.me, c.lo(c.me), 1, 't0'); } },
    { id: 'pebble', t: 0, name: '조약돌', fx: 'sparkle', desc: '낮은 주사위 +2, 높은 주사위 +1.',
      self(c) { c.add(c.me, c.lo(c.me), 2, 't0'); c.add(c.me, c.hi(c.me), 1, 't0'); } },
    { id: 'even', t: 0, name: '짝수 보너스', fx: 'coin', desc: '짝수가 나온 주사위마다 +3.',
      self(c) { for (const i of [0, 1]) if (c.get(c.me, i) % 2 === 0) c.add(c.me, i, 3, 't0'); } },
    { id: 'odd', t: 0, name: '홀수의 행운', fx: 'sparkle', desc: '홀수가 나온 주사위마다 +4.',
      self(c) { for (const i of [0, 1]) if (c.get(c.me, i) % 2 === 1) c.add(c.me, i, 4, 't0'); } },
    { id: 'reroll', t: 0, name: '다시 굴리기', fx: 'flip', desc: '두 주사위를 다시 굴린다. 결과는 운에 맡길 것.',
      self(c) { c.set(c.me, 0, c.rnd(1, 6), 't0'); c.set(c.me, 1, c.rnd(1, 6), 't0'); } },
    { id: 'magnifier', t: 0, name: '돋보기', fx: 'clone', desc: '높은 주사위의 눈이 2배가 된다.',
      self(c) { const i = c.hi(c.me); c.set(c.me, i, c.get(c.me, i) * 2, 't0'); } },
    { id: 'sticky', t: 0, name: '끈끈이', fx: 'sand', desc: '상대의 높은 주사위를 2 깎는다. 1 밑으로는 내려가지 않는다.',
      opp(c) { const i = c.hi(c.op); c.set(c.op, i, Math.max(1, c.get(c.op, i) - 2), 'curse'); } },
    { id: 'sneeze', t: 0, name: '재채기', fx: 'hammer', desc: '상대의 낮은 주사위를 1로 만든다.',
      opp(c) { c.set(c.op, c.lo(c.op), 1, 'curse'); } },
    { id: 'clover', t: 0, name: '네잎클로버', fx: 'gold', desc: '4보다 작은 주사위를 모두 4로 올리고, 각각 +1.',
      self(c) { for (const i of [0, 1]) c.set(c.me, i, Math.max(4, c.get(c.me, i)) + 1, 't0'); } },
    { id: 'boomerang', t: 0, name: '부메랑', fx: 'rocket', desc: '낮은 주사위 +3. 둘 다 굴린 뒤에도 지고 있으면 +3이 한 번 더 돌아온다.',
      self(c) { c.add(c.me, c.lo(c.me), 3, 't0'); }, late(c) { const a = c.R.vals[c.me], b = c.R.vals[c.op]; if (sm(b) > sm(a)) c.add(c.me, c.lo(c.me), 3, 't0'); } },
    { id: 'snowflake', t: 0, name: '눈송이', fx: 'frost', desc: '상대의 높은 주사위가 3보다 크면 3으로 얼린다.',
      opp(c) { const i = c.hi(c.op); if (c.get(c.op, i) > 3) c.set(c.op, i, 3, 'frost'); } },
    { id: 'drum', t: 0, name: '북소리', fx: 'echo', desc: '더블이면 두 주사위에 각각 +6, 아니면 각각 +1.',
      self(c) { const v = c.R.vals[c.me], k = v[0] === v[1] ? 6 : 1; c.add(c.me, 0, k, 't0'); c.add(c.me, 1, k, 't0'); } },
    { id: 'compass', t: 0, name: '나침반', fx: 'mirror', desc: '낮은 주사위를 높은 주사위보다 1 큰 눈으로 맞춘다.',
      self(c) { c.set(c.me, c.lo(c.me), c.get(c.me, c.hi(c.me)) + 1, 't0'); } },
    { id: 'extra1', t: 0, name: '주사위 한 개 더', fx: 'adddice', desc: '이번 굴림에 주사위를 1개 더 던진다. (최대 6개)', add: 1 },
    { id: 'luckyextra', t: 0, name: '행운의 덤', fx: 'adddice', desc: '주사위를 1개 더 던진다. 그 주사위가 5 이상이면 +5를 더 얹는다.', add: 1,
      self(c) { c.extraIdx(c.me).forEach(i => { if (c.get(c.me, i) >= 5) c.add(c.me, i, 5, 't0'); }); } },
    // ───── 9성 ─────
    { id: 'em20', t: 1, name: '에메랄드 눈', fx: 'gold', desc: '낮은 주사위 하나를 20으로 바꾼다.',
      self(c) { c.set(c.me, c.lo(c.me), 20, 't1'); } },
    { id: 'triple', t: 1, name: '삼중 분신', fx: 'clone', desc: '두 주사위의 눈이 각각 3배가 된다.',
      self(c) { for (const i of [0, 1]) c.set(c.me, i, c.get(c.me, i) * 3, 't1'); } },
    { id: 'roulette', t: 1, name: '운명의 룰렛', fx: 'roulette', desc: '룰렛을 돌린다. 낮은 주사위가 1~30 중 무작위 눈이 된다.',
      self(c) { c.set(c.me, c.lo(c.me), c.rnd(1, 30), 't1'); } },
    { id: 'vampire', t: 1, name: '흡혈', fx: 'vampire', desc: '상대의 높은 주사위 눈을 통째로 빨아들여 내 낮은 주사위에 더한다. 상대 주사위는 0이 된다.',
      opp(c) { const i = c.hi(c.op), take = c.get(c.op, i); c.set(c.op, i, 0, 'curse'); c.give(c.me, take, 't1'); } },
    { id: 'thunder', t: 1, name: '연쇄 번개', fx: 'lightning', desc: '내 주사위 중 무작위로 하나에 +4, 이를 네 번 반복한다.',
      self(c) { for (let k = 0; k < 4; k++) c.add(c.me, c.rnd(0, 1), 4, 't1'); } },
    { id: 'frost', t: 1, name: '빙결', fx: 'frost', desc: '상대의 두 주사위를 1로 얼려 버린다.',
      opp(c) { c.set(c.op, 0, 1, 'frost'); c.set(c.op, 1, 1, 'frost'); } },
    { id: 'magnet', t: 1, name: '자석 강탈', fx: 'magnet', desc: '둘 다 굴린 뒤, 상대의 높은 주사위와 내 낮은 주사위를 맞바꾼다.',
      late(c) { const i = c.hi(c.op), j = c.lo(c.me), a = c.get(c.op, i), b = c.get(c.me, j); c.set(c.op, i, b, 'curse'); c.set(c.me, j, a, 't1'); } },
    { id: 'poison', t: 1, name: '맹독', fx: 'poison', desc: '상대 두 주사위의 눈이 절반이 된다. (내림, 최소 1)',
      opp(c) { for (const i of [0, 1]) c.set(c.op, i, Math.max(1, Math.floor(c.get(c.op, i) / 2)), 'curse'); } },
    { id: 'echo', t: 1, name: '메아리', fx: 'echo', desc: '두 주사위의 눈이 각각 2배가 되고, 다시 +2.',
      self(c) { for (const i of [0, 1]) c.set(c.me, i, c.get(c.me, i) * 2 + 2, 't1'); } },
    { id: 'meteorite', t: 1, name: '운석 조각', fx: 'rocket', desc: '높은 주사위 +12.',
      self(c) { c.add(c.me, c.hi(c.me), 12, 't1'); } },
    { id: 'twin', t: 1, name: '쌍둥이 별', fx: 'clone', desc: '두 주사위를 더 큰 쪽 눈으로 맞춘 뒤, 각각 +3.',
      self(c) { const v = Math.max(c.get(c.me, 0), c.get(c.me, 1)); c.set(c.me, 0, v + 3, 't1'); c.set(c.me, 1, v + 3, 't1'); } },
    { id: 'seal', t: 1, name: '봉인의 사슬', fx: 'shield', desc: '상대는 이번 라운드에 더 이상 카드를 쓸 수 없다. 상대의 높은 주사위 −2.',
      onUse(c) { c.R.silenced[c.op] = 1; }, opp(c) { const i = c.hi(c.op); c.set(c.op, i, Math.max(0, c.get(c.op, i) - 2), 'curse'); } },
    { id: 'cannonball', t: 1, name: '대포알', fx: 'hammer', desc: '상대의 높은 주사위를 0으로 날리고, 내 낮은 주사위 +4.',
      opp(c) { c.set(c.op, c.hi(c.op), 0, 'curse'); c.give(c.me, 4, 't1'); } },
    { id: 'eagle', t: 1, name: '독수리의 눈', fx: 'clone', desc: '높은 주사위의 눈이 3배가 된다.',
      self(c) { const i = c.hi(c.me); c.set(c.me, i, c.get(c.me, i) * 3, 't1'); } },
    { id: 'storm', t: 1, name: '폭풍우', fx: 'lightning', desc: '상대 두 주사위를 각각 3 깎고, 내 두 주사위에 각각 +2.',
      opp(c) { for (const i of [0, 1]) c.set(c.op, i, Math.max(0, c.get(c.op, i) - 3), 'curse'); }, self(c) { c.add(c.me, 0, 2, 't1'); c.add(c.me, 1, 2, 't1'); } },
    { id: 'potion', t: 1, name: '거인의 물약', fx: 'gold', desc: '8보다 작은 주사위를 모두 8로 키운다.',
      self(c) { for (const i of [0, 1]) if (c.get(c.me, i) < 8) c.set(c.me, i, 8, 't1'); } },
    { id: 'reaction', t: 1, name: '연쇄 반응', fx: 'lightning', desc: '두 주사위에 각각 1~12를 무작위로 더한다.',
      self(c) { c.add(c.me, 0, c.rnd(1, 12), 't1'); c.add(c.me, 1, c.rnd(1, 12), 't1'); } },
    { id: 'hourglass', t: 1, name: '모래시계', fx: 'clock', desc: '둘 다 굴린 뒤 상대 합이 더 크면, 내 두 주사위에 각각 +7.',
      late(c) { const a = c.R.vals[c.me], b = c.R.vals[c.op]; if (sm(b) > sm(a)) { c.add(c.me, 0, 7, 't1'); c.add(c.me, 1, 7, 't1'); } } },
    { id: 'twister', t: 1, name: '회오리', fx: 'swap', desc: '둘 다 굴린 뒤 서로의 낮은 주사위를 맞바꾼다. 내 높은 주사위 +2.',
      self(c) { c.add(c.me, c.hi(c.me), 2, 't1'); }, late(c) { const i = c.lo(c.me), j = c.lo(c.op), a = c.get(c.me, i), b = c.get(c.op, j); c.set(c.me, i, b, 'silver'); c.set(c.op, j, a, 'silver'); } },
    { id: 'forge', t: 1, name: '대장간', fx: 'giant', desc: '낮은 주사위를 두드려 3배로 만들고, 다시 +2.',
      self(c) { const i = c.lo(c.me); c.set(c.me, i, c.get(c.me, i) * 3 + 2, 't1'); } },
    { id: 'spike', t: 1, name: '가시 함정', fx: 'sand', desc: '상대의 높은 주사위를 8 깎는다.',
      opp(c) { const i = c.hi(c.op); c.set(c.op, i, Math.max(0, c.get(c.op, i) - 8), 'curse'); } },
    { id: 'bet', t: 1, name: '더블 베팅', fx: 'slot', desc: '두 주사위에 각각 +2. 이번 라운드를 이기면 받는 별이 3배.',
      onUse(c) { c.R.flags.bet3[c.me] = 1; }, self(c) { c.add(c.me, 0, 2, 't1'); c.add(c.me, 1, 2, 't1'); } },
    { id: 'extra2', t: 1, name: '쌍둥이 주사위 상자', fx: 'adddice', desc: '이번 굴림에 주사위를 2개 더 던진다.', add: 2 },
    { id: 'loaded', t: 1, name: '무거운 주사위', fx: 'adddice', desc: '주사위를 1개 더 던진다. 그 주사위는 반드시 6이 나온다.', add: 1,
      self(c) { c.extraIdx(c.me).forEach(i => c.set(c.me, i, 6, 't1')); } },
    // ───── 18성 ─────
    { id: 'sap20', t: 2, name: '사파이어 쌍둥이', fx: 'gold', desc: '두 주사위를 모두 20으로 바꾼다.',
      self(c) { c.set(c.me, 0, 20, 't2'); c.set(c.me, 1, 20, 't2'); } },
    { id: 'giant', t: 2, name: '거인의 손', fx: 'giant', desc: '두 주사위의 눈이 각각 5배가 된다.',
      self(c) { for (const i of [0, 1]) c.set(c.me, i, c.get(c.me, i) * 5, 't2'); } },
    { id: 'quake', t: 2, name: '대지진', fx: 'quake', desc: '상대 두 주사위를 1로 무너뜨리고, 내 낮은 주사위 +10.',
      opp(c) { c.set(c.op, 0, 1, 'curse'); c.set(c.op, 1, 1, 'curse'); c.give(c.me, 10, 't2'); } },
    { id: 'harvest', t: 2, name: '별의 수확', fx: 'harvest', desc: '낮은 주사위를 15로 바꾼다. 이기면 상대 카드 1장을 거둬 온다.',
      onUse(c) { c.R.flags.harvest[c.me] = 1; }, self(c) { c.set(c.me, c.lo(c.me), 15, 't2'); } },
    { id: 'reflect', t: 2, name: '거울 반사', fx: 'shield', desc: '상대 카드를 되받아쳐 무효로 하고 봉인한다. 나에게 걸린 저주를 풀고, 두 주사위에 각각 +5.',
      onUse(c) {
        const R = c.R, op = c.op;
        if (R.vals[op]) for (const i of c.idx(op)) if (R.vals[op][i] !== R.raw[op][i]) c.set(op, i, R.raw[op][i], 'silver');
        R.silenced[op] = 1; R.pendOpp[c.me] = []; R.pendAdd[op] = 0; R.d4[c.me] = 0; R.late = R.late.filter(p => p.caster !== op);
        for (const k of Object.keys(R.flags)) R.flags[k][op] = 0;
      },
      self(c) { c.add(c.me, 0, 5, 't2'); c.add(c.me, 1, 5, 't2'); } },
    { id: 'blackhole', t: 2, name: '블랙홀', fx: 'blackhole', desc: '상대의 낮은 주사위는 0, 높은 주사위는 절반이 된다. 내 두 주사위에 각각 +6.',
      opp(c) { const lo = c.lo(c.op), hi = c.hi(c.op); c.set(c.op, hi, Math.floor(c.get(c.op, hi) / 2), 'curse'); c.set(c.op, lo, 0, 'curse'); },
      self(c) { c.add(c.me, 0, 6, 't2'); c.add(c.me, 1, 6, 't2'); } },
    { id: 'mirrorworld', t: 2, name: '거울 세계', fx: 'mirrorworld', desc: '둘 다 굴린 뒤 서로의 높은 주사위를 맞바꾼다. 내 두 주사위에 각각 +3.',
      self(c) { c.add(c.me, 0, 3, 't2'); c.add(c.me, 1, 3, 't2'); },
      late(c) { const a = c.hi(c.me), b = c.hi(c.op), va = c.get(c.me, a), vb = c.get(c.op, b); c.set(c.me, a, vb, 'silver'); c.set(c.op, b, va, 'silver'); } },
    { id: 'tsunami', t: 2, name: '해일', fx: 'tsunami', desc: '상대 두 주사위를 각각 6 깎고, 내 낮은 주사위 +6.',
      opp(c) { for (const i of [0, 1]) c.set(c.op, i, Math.max(0, c.get(c.op, i) - 6), 'frost'); c.give(c.me, 6, 't2'); } },
    { id: 'phoenix', t: 2, name: '불사조의 깃털', fx: 'phoenix', desc: '두 주사위에 각각 +4. 이번 라운드에 지면 받는 별이 5배.',
      onUse(c) { c.R.flags.phoenix[c.me] = 1; }, self(c) { c.add(c.me, 0, 4, 't2'); c.add(c.me, 1, 4, 't2'); } },
    { id: 'cardstorm', t: 2, name: '카드 폭풍', fx: 'cardstorm', desc: '3성 카드 3장을 무작위로 손패에 받는다. 낮은 주사위 +3.',
      onUse(c) { const pool = CARDS.filter(x => x.t === 0); for (let k = 0; k < 3; k++) c.m.cards[c.me].push(pool[c.rnd(0, pool.length - 1)].id); },
      self(c) { c.add(c.me, c.lo(c.me), 3, 't2'); } },
    { id: 'titan', t: 2, name: '거신의 망치', fx: 'giant', desc: '두 주사위를 각각 3배로 내리친 뒤, 다시 +3.',
      self(c) { for (const i of [0, 1]) c.set(c.me, i, c.get(c.me, i) * 3 + 3, 't2'); } },
    { id: 'avalanche', t: 2, name: '눈사태', fx: 'frost', desc: '상대 두 주사위를 눈 속에 파묻어 0으로 만든다.',
      opp(c) { c.set(c.op, 0, 0, 'frost'); c.set(c.op, 1, 0, 'frost'); } },
    { id: 'mirage', t: 2, name: '신기루', fx: 'mirrorworld', desc: '둘 다 굴린 뒤 내 합이 낮으면, 상대 주사위 눈에 2씩 더한 값을 내 것으로 삼는다.',
      late(c) { const a = c.R.vals[c.me], b = c.R.vals[c.op]; if (sm(a) < sm(b)) { c.set(c.me, 0, b[0] + 2, 'silver'); c.set(c.me, 1, b[1] + 2, 'silver'); } } },
    { id: 'thunderlord', t: 2, name: '뇌신의 창', fx: 'lightning', desc: '상대의 높은 주사위를 0으로 꿰뚫고, 내 두 주사위에 각각 +8.',
      opp(c) { c.set(c.op, c.hi(c.op), 0, 'curse'); }, self(c) { c.add(c.me, 0, 8, 't2'); c.add(c.me, 1, 8, 't2'); } },
    { id: 'gemrain', t: 2, name: '보석비', fx: 'sparkle', desc: '두 주사위에 각각 5~15를 무작위로 더한다.',
      self(c) { c.add(c.me, 0, c.rnd(5, 15), 't2'); c.add(c.me, 1, c.rnd(5, 15), 't2'); } },
    { id: 'megajackpot', t: 2, name: '메가 잭팟', fx: 'slot', desc: '더블이면 두 주사위 10배! 아니면 각각 +6.',
      self(c) { const v = c.R.vals[c.me]; if (v[0] === v[1]) { c.set(c.me, 0, v[0] * 10, 't2'); c.set(c.me, 1, v[1] * 10, 't2'); } else { c.add(c.me, 0, 6, 't2'); c.add(c.me, 1, 6, 't2'); } } },
    { id: 'bastion', t: 2, name: '철옹성', fx: 'shield', desc: '이번 라운드 동안 상대의 저주와 빙결이 통하지 않는다. 두 주사위에 각각 +3.',
      onUse(c) { c.R.immune[c.me] = 1; c.R.pendOpp[c.me] = []; c.R.d4[c.me] = 0; }, self(c) { c.add(c.me, 0, 3, 't2'); c.add(c.me, 1, 3, 't2'); } },
    { id: 'hydra', t: 2, name: '히드라', fx: 'dragon', desc: '두 주사위에 각각 +4. 둘 다 굴린 뒤에도 지고 있으면 각각 +4가 더 자라난다.',
      self(c) { c.add(c.me, 0, 4, 't2'); c.add(c.me, 1, 4, 't2'); }, late(c) { const a = c.R.vals[c.me], b = c.R.vals[c.op]; if (sm(a) < sm(b)) { c.add(c.me, 0, 4, 't2'); c.add(c.me, 1, 4, 't2'); } } },
    { id: 'extra3', t: 2, name: '주사위 폭포', fx: 'adddice', desc: '이번 굴림에 주사위를 3개 더 던진다.', add: 3 },
    { id: 'diceparty', t: 2, name: '주사위 파티', fx: 'adddice', desc: '주사위를 2개 더 던지고, 모든 주사위에 +1.', add: 2,
      self(c) { c.idx(c.me).forEach(i => c.add(c.me, i, 1, 't2')); } },
    // ───── 27성 ─────
    { id: 'am50', t: 3, name: '자수정 눈', fx: 'gold', desc: '낮은 주사위 하나를 50으로 바꾼다.',
      self(c) { c.set(c.me, c.lo(c.me), 50, 't3'); } },
    { id: 'clock', t: 3, name: '역전의 시계', fx: 'clock', desc: '판정 때 내 합이 낮으면 서로의 주사위를 맞바꾼다. 비겨도 내가 이긴다.',
      onUse(c) { c.R.flags.clock[c.me] = c.op + 1; } },
    { id: 'comet', t: 3, name: '혜성 낙하', fx: 'comet', desc: '상대 두 주사위를 0으로 만들고, 내 두 주사위는 2배가 된다.',
      self(c) { for (const i of [0, 1]) c.set(c.me, i, c.get(c.me, i) * 2, 't3'); },
      opp(c) { c.set(c.op, 0, 0, 'curse'); c.set(c.op, 1, 0, 'curse'); } },
    { id: 'decree', t: 3, name: '왕의 칙령', fx: 'decree', desc: '두 주사위에 각각 +8. 이기면 승점 2점을 얻는다.',
      onUse(c) { c.R.flags.decree[c.me] = 1; }, self(c) { c.add(c.me, 0, 8, 't3'); c.add(c.me, 1, 8, 't3'); } },
    { id: 'chain', t: 3, name: '무한 연쇄', fx: 'chain', desc: '3성·9성 카드 효과 3개가 무작위로 연달아 터진다.',
      chain: true },
    { id: 'swap', t: 3, name: '운명 교환', fx: 'swap', desc: '나와 상대의 손패를 통째로 맞바꾼다.',
      onUse(c) { const m = c.m; const a = m.cards[c.me]; m.cards[c.me] = m.cards[c.op]; m.cards[c.op] = a; } },
    { id: 'dragon', t: 3, name: '용의 숨결', fx: 'dragon', desc: '상대 두 주사위를 0으로 태워 버리고, 내 낮은 주사위를 30으로.',
      opp(c) { c.set(c.op, 0, 0, 'curse'); c.set(c.op, 1, 0, 'curse'); }, self(c) { c.set(c.me, c.lo(c.me), 30, 't3'); } },
    { id: 'judgment', t: 3, name: '최후의 심판', fx: 'judgment', desc: '두 주사위에 각각 +5. 이기면 승점 +1, 지면 이번 라운드는 무승부가 된다.',
      onUse(c) { c.R.flags.judge[c.me] = 1; }, self(c) { c.add(c.me, 0, 5, 't3'); c.add(c.me, 1, 5, 't3'); } },
    { id: 'supernova', t: 3, name: '초신성', fx: 'supernova', desc: '두 주사위의 눈이 각각 4배가 된다.',
      self(c) { for (const i of [0, 1]) c.set(c.me, i, c.get(c.me, i) * 4, 't3'); } },
    { id: 'eclipse', t: 3, name: '일식', fx: 'eclipse', desc: '세상이 어두워진다. 상대 두 주사위는 1로, 내 두 주사위는 각각 +10.',
      opp(c) { c.set(c.op, 0, 1, 'curse'); c.set(c.op, 1, 1, 'curse'); }, self(c) { c.add(c.me, 0, 10, 't3'); c.add(c.me, 1, 10, 't3'); } },
    { id: 'timewarp', t: 3, name: '시간 왜곡', fx: 'clock', desc: '두 주사위에 각각 +3. 이번 라운드를 이기면 승점 3점.',
      onUse(c) { c.R.flags.timewarp[c.me] = 1; }, self(c) { c.add(c.me, 0, 3, 't3'); c.add(c.me, 1, 3, 't3'); } },
    { id: 'kraken', t: 3, name: '크라켄의 촉수', fx: 'tsunami', desc: '상대 두 주사위를 바다로 끌고 가 0으로 만들고, 상대 카드 2장을 부순다.',
      onUse(c) { for (let k = 0; k < 2 && c.m.cards[c.op].length; k++) c.m.cards[c.op].splice(c.rnd(0, c.m.cards[c.op].length - 1), 1); }, opp(c) { c.set(c.op, 0, 0, 'curse'); c.set(c.op, 1, 0, 'curse'); } },
    { id: 'starfall', t: 3, name: '별의 낙하', fx: 'comet', desc: '두 주사위에 각각 +25.',
      self(c) { c.add(c.me, 0, 25, 't3'); c.add(c.me, 1, 25, 't3'); } },
    { id: 'idol', t: 3, name: '황금 신상', fx: 'gold', desc: '두 주사위를 모두 30으로 바꾼다.',
      self(c) { c.set(c.me, 0, 30, 't3'); c.set(c.me, 1, 30, 't3'); } },
    { id: 'nullvoid', t: 3, name: '공허', fx: 'blackhole', desc: '상대 두 주사위를 0으로 지우고, 내 두 주사위는 2배가 된다.',
      opp(c) { c.set(c.op, 0, 0, 'curse'); c.set(c.op, 1, 0, 'curse'); }, self(c) { for (const i of [0, 1]) c.set(c.me, i, c.get(c.me, i) * 2, 't3'); } },
    { id: 'emperor', t: 3, name: '황제의 왕관', fx: 'decree', desc: '두 주사위에 각각 +6. 이번 라운드를 이기면 승점 4점.',
      onUse(c) { c.R.flags.crown4[c.me] = 1; }, self(c) { c.add(c.me, 0, 6, 't3'); c.add(c.me, 1, 6, 't3'); } },
    { id: 'timestop', t: 3, name: '시간 정지', fx: 'clock', desc: '상대 두 주사위를 1에 멈추고 카드도 봉인한다. 내 두 주사위에 각각 +5.',
      onUse(c) { c.R.silenced[c.op] = 1; }, opp(c) { c.set(c.op, 0, 1, 'frost'); c.set(c.op, 1, 1, 'frost'); }, self(c) { c.add(c.me, 0, 5, 't3'); c.add(c.me, 1, 5, 't3'); } },
    { id: 'dicearmy', t: 3, name: '주사위 군단', fx: 'adddice', desc: '주사위를 4개 더 던진다. (최대 6개)', add: 4 },
    { id: 'golddice', t: 3, name: '황금 추가 주사위', fx: 'adddice', desc: '주사위를 2개 더 던진다. 추가한 주사위의 눈은 5배가 된다.', add: 2,
      self(c) { c.extraIdx(c.me).forEach(i => c.set(c.me, i, c.get(c.me, i) * 5, 't3')); } },
    // ───── 54성 ─────
    { id: 'pact', t: 4, name: '악마의 계약', fx: 'pact', desc: '계약의 악마를 불러 상대와 악수한다. 상대의 두 주사위가 정사면체(최대 4)로 바뀌고, 이번 라운드 동안 맵이 이계로 변한다.',
      onUse(c) { c.R.d4[c.op] = 1; if (c.R.vals[c.op]) for (const i of c.idx(c.op)) c.set(c.op, i, Math.min(4, c.get(c.op, i)), 'd4'); } },
    { id: 'apocalypse', t: 4, name: '종말의 주사위', fx: 'apocalypse', desc: '하늘에서 운석이 쏟아진다. 상대의 손패를 모두 부수고, 상대 두 주사위를 0으로.',
      onUse(c) { c.m.cards[c.op] = []; }, opp(c) { c.set(c.op, 0, 0, 'curse'); c.set(c.op, 1, 0, 'curse'); } },
    { id: 'abyss', t: 4, name: '심연의 문', fx: 'blackhole', desc: '심연의 문이 열린다. 상대의 카드와 별을 모두 빼앗고, 상대 두 주사위는 절반이 된다.',
      onUse(c) { const m = c.m; m.cards[c.me].push(...m.cards[c.op]); m.cards[c.op] = []; m.stars[c.me] += m.stars[c.op]; m.stars[c.op] = 0; },
      opp(c) { for (const i of [0, 1]) c.set(c.op, i, Math.floor(c.get(c.op, i) / 2), 'curse'); } },
    { id: 'worldtree', t: 4, name: '세계수', fx: 'harvest', desc: '세계수가 축복을 내린다. 두 주사위에 각각 +50.',
      self(c) { c.add(c.me, 0, 50, 't4'); c.add(c.me, 1, 50, 't4'); } },
    { id: 'ragnarok', t: 4, name: '신들의 황혼', fx: 'apocalypse', desc: '신들의 시대가 저문다. 상대의 카드와 별을 모두 없애고 상대 두 주사위는 0, 내 두 주사위는 3배.',
      onUse(c) { c.m.cards[c.op] = []; c.m.stars[c.op] = 0; }, opp(c) { c.set(c.op, 0, 0, 'curse'); c.set(c.op, 1, 0, 'curse'); }, self(c) { for (const i of [0, 1]) c.set(c.me, i, c.get(c.me, i) * 3, 't4'); } },
    { id: 'sunforge', t: 4, name: '태양 용광로', fx: 'supernova', desc: '태양의 불길로 주사위를 벼린다. 두 주사위의 눈이 각각 6배.',
      self(c) { for (const i of [0, 1]) c.set(c.me, i, c.get(c.me, i) * 6, 't4'); } },
    // ───── 81성 ─────
    { id: 'orbital', t: 5, name: '오비탈 캐논', fx: 'orbital', desc: '하늘이 무너지고, 궤도 포대가 마지막 한 방울까지 쥐어짜 테이블을 포격한다. 상대 두 주사위 0, 내 두 주사위에 각각 +40. 이기면 승점 +1.',
      onUse(c) { c.R.flags.decree[c.me] = 1; }, opp(c) { c.set(c.op, 0, 0, 'curse'); c.set(c.op, 1, 0, 'curse'); }, self(c) { c.add(c.me, 0, 40, 't5'); c.add(c.me, 1, 40, 't5'); } },
    { id: 'blackstar', t: 5, name: '검은 별', fx: 'blackhole', desc: '별이 무너져 검은 구멍이 된다. 상대 두 주사위 0, 상대 카드를 모두 빨아들이고, 내 두 주사위에 각각 +60.',
      onUse(c) { c.m.cards[c.me].push(...c.m.cards[c.op]); c.m.cards[c.op] = []; }, opp(c) { c.set(c.op, 0, 0, 'curse'); c.set(c.op, 1, 0, 'curse'); }, self(c) { c.add(c.me, 0, 60, 't5'); c.add(c.me, 1, 60, 't5'); } },
    { id: 'genesis', t: 5, name: '창세의 주사위', fx: 'supernova', desc: '세상이 처음 만들어진 순간의 힘. 두 주사위를 모두 99로. 이번 라운드를 이기면 승점 +2.',
      onUse(c) { c.R.flags.timewarp[c.me] = 1; }, self(c) { c.set(c.me, 0, 99, 't5'); c.set(c.me, 1, 99, 't5'); } },
  ];
  const BY_ID = Object.fromEntries(CARDS.map(c => [c.id, c]));
  BY_ID.__plus3 = { id: '__plus3', self(c) { c.add(c.me, c.lo(c.me), 3, 't0'); } };  // 흉내쟁이 대체 효과

  const fill = (n, v) => Array.from({ length: n }, () => (typeof v === 'function' ? v() : v));
  const FLAGS = ['tieWin', 'insure', 'harvest', 'decree', 'clock', 'judge', 'starx', 'piggy', 'phoenix', 'timewarp', 'bet3', 'crown4'];
  // n = 인원 수 (2인 대결 또는 4인 개인전)
  const newRound = (n = 2) => ({
    raw: fill(n, null), vals: fill(n, null), used: fill(n, 0), selfFx: fill(n, () => []), pendOpp: fill(n, () => []), pendAdd: fill(n, 0),
    silenced: fill(n, 0), d4: fill(n, 0), extra: fill(n, 0), late: [], flags: Object.fromEntries(FLAGS.map(k => [k, fill(n, 0)])), lastCard: fill(n, null), immune: fill(n, 0),
  });
  const ri = (rng, a, b) => a + Math.floor(rng() * (b - a + 1));
  const randomOfTier = (t, rng) => { const pool = CARDS.filter(c => c.t === t); return pool[ri(rng, 0, pool.length - 1)].id; };

  function newMatch(target, rng, n = 2) {
    return { target, n, scores: fill(n, 0), stars: fill(n, 0), earned: fill(n, 0), cards: fill(n, () => [randomOfTier(0, rng)]), round: newRound(n) };
  }
  const seatsOf = m => m.round.vals.map((_, i) => i);
  // 상대 한 명을 골라야 하는 카드인지 (4인전에서 대상 선택)
  function needsTarget(id) {
    const c = BY_ID[id]; if (!c) return false;
    return !!(c.opp || c.late || c.mimic || c.chain || (c.onUse && /c\.op\b|\bop\b/.test(c.onUse.toString())));
  }

  function ctx(m, me, rng, steps, op) {
    const R = m.round;
    if (op == null || op === me) op = R.vals.length === 2 ? 1 - me : (me + 1) % R.vals.length;
    const c = {
      m, R, me, op, steps,
      rnd: (a, b) => ri(rng, a, b),
      get: (s, i) => R.vals[s][i],
      lo: s => { const v = R.vals[s]; let k = 0; v.forEach((x, i) => { if (x < v[k]) k = i; }); return k; },
      hi: s => { const v = R.vals[s]; let k = v.length - 1; v.forEach((x, i) => { if (x > v[k]) k = i; }); return k; },
      sum: s => sm(R.vals[s]),
      idx: s => R.vals[s].map((_, i) => i),
      extraIdx: s => R.vals[s].map((_, i) => i).filter(i => i >= 2),
      set(s, i, v, th) { if (s !== me && R.immune[s] && (th === 'curse' || th === 'frost' || th === 'd4')) return; v = Math.max(0, Math.round(v)); R.vals[s][i] = v; steps.push({ s, i, v, th }); },
      add(s, i, dv, th) { c.set(s, i, R.vals[s][i] + dv, th); },
      give(s, amount, th) { if (R.vals[s]) c.add(s, c.lo(s), amount, th); else R.pendAdd[s] += amount; },
    };
    return c;
  }

  function activate(m, seat, id, rng, steps, picks, op) {
    const card = BY_ID[id], R = m.round, c = ctx(m, seat, rng, steps, op); op = c.op;
    if (card.mimic) {
      const NO = ['mimic', 'swap', 'pact', 'orbital', 'apocalypse', 'abyss', 'cardstorm', 'chain'];
      const t = R.lastCard[op];
      if (t && !NO.includes(t)) { picks.push(t); activate(m, seat, t, rng, steps, picks, op); }
      else { R.selfFx[seat].push('__plus3'); }
      return;
    }
    if (card.chain) {
      const pool = CARDS.filter(x => x.t <= 1);
      for (let k = 0; k < 3; k++) { const p = pool[ri(rng, 0, pool.length - 1)].id; picks.push(p); activate(m, seat, p, rng, steps, picks, op); }
      return;
    }
    if (card.add) R.extra[seat] = Math.min(MAXD - 2, R.extra[seat] + card.add);
    if (card.onUse) card.onUse(c);
    if (card.self) R.selfFx[seat].push(id);
    if (card.opp) { if (R.vals[op]) card.opp(c); else R.pendOpp[op].push({ id, caster: seat, op }); }
    if (card.late) R.late.push({ id, caster: seat, op });
  }
  // 둘 다 굴린 뒤에 발동하는 효과 + 정사면체 한도
  function settleLate(m, rng, steps) {
    const R = m.round;
    if (R.vals.every(v => v) && R.late.length) { const L = R.late; R.late = []; for (const p of L) BY_ID[p.id].late(ctx(m, p.caster, rng, steps, p.op)); }
    for (const s of seatsOf(m)) if (R.d4[s] && R.vals[s]) { const c = ctx(m, s, rng, steps); for (const i of c.idx(s)) if (R.vals[s][i] > 4) c.set(s, i, 4, 'd4'); }
  }

  // 카드 사용 (자기 차례, 던지기 전, 한 번)
  function useCard(m, seat, id, rng = Math.random, target) {
    const N = m.round.vals.length;
    if (N === 2) target = 1 - seat;
    else if (needsTarget(id) && !(Number.isInteger(target) && target >= 0 && target < N && target !== seat)) return { ok: false, msg: '대상을 골라 주세요' };
    else if (!Number.isInteger(target) || target === seat || target < 0 || target >= N) target = (seat + 1) % N;
    const R = m.round, inv = m.cards[seat], k = inv.indexOf(id);
    if (!BY_ID[id] || k < 0) return { ok: false, msg: '그 카드를 가지고 있지 않아요' };
    if (R.vals[seat]) return { ok: false, msg: '이미 굴렸어요' };
    if (R.silenced[seat]) return { ok: false, msg: '봉인되어 이번 라운드엔 카드를 쓸 수 없어요' };
    inv.splice(k, 1); R.used[seat]++;
    const steps = [], picks = [];
    activate(m, seat, id, rng, steps, picks, target);
    if (!BY_ID[id].mimic) R.lastCard[seat] = id;
    return { ok: true, steps, picks, target };
  }

  // 주사위가 멈췄을 때: 내 카드 효과 → 넘겨받은 보너스 → 상대가 건 저주 순서
  function rollEnd(m, seat, raw, rng = Math.random) {
    const R = m.round, steps = [];
    const need = 2 + R.extra[seat];
    raw = raw.slice(0, need); while (raw.length < need) raw.push(1 + Math.floor(rng() * 6));
    if (R.d4[seat]) raw = raw.map(v => Math.min(4, v));
    R.raw[seat] = raw.slice(); R.vals[seat] = raw.slice();
    const me = ctx(m, seat, rng, steps);
    for (const id of R.selfFx[seat]) BY_ID[id].self(me);
    if (R.pendAdd[seat]) { me.add(seat, me.lo(seat), R.pendAdd[seat], 't1'); R.pendAdd[seat] = 0; }
    for (const p of R.pendOpp[seat]) BY_ID[p.id].opp(ctx(m, p.caster, rng, steps, seat));
    R.pendOpp[seat] = [];
    settleLate(m, rng, steps);
    return { steps, values: R.vals.map(v => v && v.slice()) };
  }

  function grant(m, seat, rng) {
    const got = [];
    for (let t = TIER_STARS.length - 1; t >= 0; t--)
      while (m.stars[seat] >= TIER_STARS[t]) { m.stars[seat] -= TIER_STARS[t]; const id = randomOfTier(t, rng); m.cards[seat].push(id); got.push(id); }
    return got;
  }

  function resolve(m, rng = Math.random) {
    const R = m.round, F = R.flags, notes = [], N = R.vals.length, S = seatsOf(m);
    let sums = R.vals.map(sm);
    // 역전의 시계: 판정 때 내 합이 대상보다 낮으면 주사위를 맞바꿈
    for (const s of S) if (F.clock[s]) {
      const t = F.clock[s] - 1;
      if (t !== s && t >= 0 && t < N && !F.clock[t] && sums[s] < sums[t]) { const tmp = R.vals[s]; R.vals[s] = R.vals[t]; R.vals[t] = tmp; sums = R.vals.map(sm); notes.push({ k: 'clock', s, t }); }
    }
    const top = Math.max(...sums), tops = S.filter(s => sums[s] === top);
    let w = tops.length === 1 ? tops[0] : -1;
    if (w < 0) { const tw = tops.filter(s => F.tieWin[s] || F.clock[s]); if (tw.length === 1) { w = tw[0]; notes.push({ k: 'tie', s: w }); } }
    if (w >= 0 && !F.judge[w]) { const j = S.find(s => s !== w && F.judge[s]); if (j !== undefined) { notes.push({ k: 'judgeDraw', s: j }); w = -1; } }
    let points = 0, gains = [], steal = null;
    if (w >= 0) {
      points = 1 + (F.decree[w] ? 1 : 0) + (F.judge[w] ? 1 : 0) + (F.timewarp[w] ? 2 : 0) + (F.crown4[w] ? 3 : 0); m.scores[w] += points;
      if (F.decree[w]) notes.push({ k: 'decree', s: w });
      if (F.judge[w]) notes.push({ k: 'judge', s: w });
      const losers = S.filter(s => s !== w), second = losers.reduce((a, b) => (sums[b] > sums[a] ? b : a), losers[0]);
      if (F.harvest[w] && m.cards[second].length) {
        const id = m.cards[second].splice(ri(rng, 0, m.cards[second].length - 1), 1)[0];
        m.cards[w].push(id); steal = { from: second, to: w, id };
      }
      // 승자: 진 사람들과의 눈금차 평균, 패자: 승자와의 눈금차 절반 (2인전이면 기존과 같음)
      const avg = Math.round(losers.reduce((a, l) => a + (sums[w] - sums[l]), 0) / losers.length);
      const wm = (F.starx[w] ? 2 : 1) * (F.bet3[w] ? 3 : 1), ws = avg * wm;
      m.stars[w] += ws; m.earned[w] += ws;
      gains.push({ seat: w, stars: ws, mult: wm, cards: grant(m, w, rng) });
      for (const l of losers) {
        const lm = (F.insure[l] ? 2 : 1) * (F.starx[l] ? 2 : 1) * (F.piggy[l] ? 3 : 1) * (F.phoenix[l] ? 5 : 1), ls = Math.floor((sums[w] - sums[l]) / 2) * lm;
        m.stars[l] += ls; m.earned[l] += ls;
        gains.push({ seat: l, stars: ls, mult: lm, cards: grant(m, l, rng) });
      }
    }
    const over = w >= 0 && m.scores[w] >= m.target;
    return { winner: w, sums, values: R.vals.map(v => v.slice()), points, notes, gains, steal, over, scores: m.scores.slice(), cards: m.cards.map(a => a.slice()), stars: m.stars.slice(), earned: m.earned.slice() };
  }

  // AI용: 카드별 승률을 모의 실험해서 고른다
  const clone = o => JSON.parse(JSON.stringify(o));
  function winRate(m, seat, id, rng, trials = 60) {
    let w = 0;
    for (let k = 0; k < trials; k++) {
      const mm = clone(m);
      if (id) useCard(mm, seat, id, rng);
      const rr = s_ => Array.from({ length: 2 + mm.round.extra[s_] }, () => ri(rng, 1, 6));
      if (!mm.round.vals[seat]) rollEnd(mm, seat, rr(seat), rng);
      if (!mm.round.vals[1 - seat]) rollEnd(mm, 1 - seat, rr(1 - seat), rng);
      const r = resolve(mm, rng);
      w += r.winner === seat ? 1 : r.winner < 0 ? 0.5 : 0;
    }
    return w / trials;
  }
  function botChoose(m, seat, rng = Math.random) {
    const R = m.round;
    if (R.silenced[seat] || !m.cards[seat].length || R.used[seat] >= 3) return null;
    const base = winRate(m, seat, null, rng);
    const danger = m.scores[1 - seat] >= m.target - 1;
    let best = null, bestScore = -1;
    for (const id of new Set(m.cards[seat])) {
      const wr = winRate(m, seat, id, rng), sc = wr - BY_ID[id].t * 0.04;
      if (sc > bestScore) { bestScore = sc; best = { id, wr }; }
    }
    if (!best) return null;
    const lift = best.wr - base;
    if (lift > 0.25 || (danger && lift > 0.05) || (lift > 0.12 && rng() < 0.5)) return best.id;
    return null;
  }

  return { VERSION, MAXD, TIER_STARS, CARDS, BY_ID, newMatch, newRound, needsTarget, useCard, rollEnd, resolve, botChoose };
});
