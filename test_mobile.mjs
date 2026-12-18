// mobile.html 검증: 코어 회귀 4케이스 · 코덱 · 스키마/저장소 · 붙여넣기 파서 · lorb1. 양방향 호환
// 실행: /workspace/.cache/node-v22.24.0-linux-x64/bin/node test_mobile.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BASE = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(BASE, 'mobile.html'), 'utf8');
function block(id) {
  const m = html.match(new RegExp(`<script id="${id}">([\\s\\S]*?)</script>`));
  if (!m) throw new Error('script block not found: ' + id);
  return m[1];
}
const coreSrc = block('core');
const schemaStorageSrc = block('schema-storage');
const parseSrc = block('parse');

const J = (x) => JSON.parse(JSON.stringify(x));
const fails = [];
async function check(name, fn) {
  try { await fn(); console.log('PASS', name); }
  catch (e) { fails.push(name); console.log('FAIL', name, '-', e.message); }
}

// ---------- mobile.html 내부 스크립트를 Node vm에서 그대로 실행 ----------
const ctx = { module: { exports: {} }, console, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, Response, Blob, URL, setTimeout };
vm.createContext(ctx);
vm.runInContext(coreSrc, ctx);
const M = ctx.module.exports;
vm.runInContext(schemaStorageSrc, ctx);
vm.runInContext(parseSrc, ctx);
vm.runInContext(block('tier'), ctx);
vm.runInContext(block('swap'), ctx);
const { solve, pickDiverse, fixture, compact, expand, encodeLink, decodeLink } = M;

// ---------- 1) 회귀 4케이스 (기존 test_core.py와 같은 기대값) ----------
const expect = {
  normal: { ok: true, cands: 3, diff: 0.0 },
  tight: { ok: true, cands: 3, diff: 0.0 },
  ties: { ok: true, cands: 3, diff: 0.0 },
  impossible: { ok: false },
};
for (const [nm, ex] of Object.entries(expect)) {
  await check('회귀 ' + nm, () => {
    const ms = fixture(nm);
    const out = solve(ms);
    if (!ex.ok) {
      assert.equal(out.ok, false);
      assert.ok(out.reason.includes('정글'), 'reason=' + out.reason);
      return;
    }
    assert.equal(out.ok, true);
    assert.equal(out.best, ex.diff);
    const p = pickDiverse(out.candidates, 3);
    assert.equal(p.length, ex.cands);
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
      let c = 0;
      p[i].ga.forEach(x => { if (!p[j].ga.includes(x)) c++; });
      p[j].ga.forEach(x => { if (!p[i].ga.includes(x)) c++; });
      assert.ok(c >= 2, 'diversity ' + c);
    }
    console.log('   ', nm, { count: out.count, best: out.best, cands: p.length, diff: p[0].diff, divs: [p[0].ga, p[1].ga, p[2].ga].length });
  });
}

// ---------- 2) 코덱 왕복·거부 (mobile 자체) ----------
await (async () => {
  const ms = fixture('normal');
  const S = { members: ms.map(m => ({ name: m.name, possible: m.possible, scores: m.scores, pref: m.pref, active: true })), matches: [], settings: { goal: 'bal', tol: 0.5, minDiff: 2 }, t: 0 };
  const c = compact(S);
  const link = await encodeLink(c);
  const back = await decodeLink(link);
  const ex = expand(back);
  await check('mobile 코덱 왕복 (lorb1. / lorb1u.)', () => {
    assert.ok(link.startsWith('lorb1.'), 'prefix ' + link.slice(0, 7));
    assert.equal(JSON.stringify(back.m), JSON.stringify(c.m));
    assert.deepEqual(J(ex.map(x => x.name)).slice(0, 2), ['김탑', '이정글']);
    assert.deepEqual(J(ex[0].scores), { TOP: 9, MID: 6 });
  });
  for (const bad of ['lorb9.abc', 'lorb1.!!!', 'hello']) {
    let rejected = false;
    try { await decodeLink(bad); } catch { rejected = true; }
    await check('mobile 코덱 거부 ' + bad.slice(0, 8), () => assert.equal(rejected, true));
  }
})();

// ---------- 3) 붙여넣기 파서 ----------
await check('parseRoster: 예시 텍스트 10명 → 포지션·점수 정확히', () => {
  const ms = ctx.parseRoster(ctx.DEMO_TEXT);
  assert.equal(ms.length, 10);
  const fx = fixture('normal');
  assert.deepEqual(J(ms.map(m => m.name)), J(fx.map(m => m.name)));
  assert.deepEqual(J(ms.map(m => m.possible)), J(fx.map(m => m.possible)));
  assert.deepEqual(J(ms.map(m => m.scores)), J(fx.map(m => m.scores)));
  assert.equal(ctx.parseRosterDetailed(ctx.DEMO_TEXT).issues.length, 0);
});
await check('예시 텍스트 파싱 결과 → solve 결과가 fixture(normal)과 동일', () => {
  const ms = ctx.parseRoster(ctx.DEMO_TEXT);
  const a = solve(ms), b = solve(fixture('normal'));
  assert.equal(a.ok, true);
  assert.equal(a.best, b.best);
  assert.equal(a.count, b.count);
  assert.equal(pickDiverse(a.candidates, 3).map(r => r.diff).join(','), pickDiverse(b.candidates, 3).map(r => r.diff).join(','));
});
await check('parseRoster: 이름만 10줄 → 10명, possible 빈 배열', () => {
  const text = ['가나다', '라마바', '사아자', '차카타', '파하가', '나다라', '마바사', '아자차', '카타파', '하가나'].join('\n');
  const d = ctx.parseRosterDetailed(text);
  assert.equal(d.members.length, 10);
  assert.ok(d.members.every(m => m.possible.length === 0));
  assert.equal(d.issues.length, 0);
});
await check('parseRoster: 다양한 구분자·형식 (탭/쉼표/콜론/괄호/번호/영문/점수점)', () => {
  const text = [
    '1. 김탑\t탑\t6',
    '2) 이정글, JGL, 8.5',
    '박미드: 미드/ADC: 8/7',
    '@최원딜 (원딜) 8점',
    '- 정서폿 서폿 6',
  ].join('\n');
  const ms = ctx.parseRoster(text);
  assert.deepEqual(J(ms.map(m => m.name)), ['김탑', '이정글', '박미드', '최원딜', '정서폿']);
  assert.deepEqual(J(ms[0].scores), { TOP: 6 });
  assert.deepEqual(J(ms[1].scores), { JGL: 8.5 });
  assert.deepEqual(J(ms[2].possible), ['MID', 'ADC']);
  assert.deepEqual(J(ms[2].scores), { MID: 8, ADC: 7 });
  assert.deepEqual(J(ms[3].scores), { ADC: 8 });
  assert.deepEqual(J(ms[4].scores), { SUP: 6 });
});
await check('parseRoster: 괄호 — 포지션(탑)은 구분자, 이름 뒤 숫자(2)는 이름 일부', () => {
  const text = ['김탑(탑) 6', '박미드 (미드) 8', '이정글(정글/탑) 8/6.5', '김탑(2) 정글 7'].join('\n');
  const d = ctx.parseRosterDetailed(text);
  assert.deepEqual(J(d.members.map(m => m.name)), ['김탑', '박미드', '이정글', '김탑(2)']);
  assert.deepEqual(J(d.members[0].scores), { TOP: 6 });
  assert.deepEqual(J(d.members[1].scores), { MID: 8 });
  assert.deepEqual(J(d.members[2].scores), { JGL: 8, TOP: 6.5 });
  assert.deepEqual(J(d.members[3].scores), { JGL: 7 });
  assert.equal(d.issues.length, 0, JSON.stringify(J(d.issues)));
});
await check('parseRoster: 단일 점수 + 복수 포지션 → 모든 포지션에 같은 점수', () => {
  const ms = ctx.parseRoster('김탑 탑/미드 7');
  assert.deepEqual(J(ms[0].scores), { TOP: 7, MID: 7 });
});
await check('parseRosterDetailed: 읽지 못한 줄은 줄 번호 + 원문 + 이유를 남긴다', () => {
  const text = [
    '김탑 탑 6',          // 1 ok
    '',                    // 2 빈 줄 (issue 아님)
    '탑 6',                // 3 이름 없음
    '이정글 정글 12',      // 4 점수 범위 밖
    '박미드 미드 6.3',     // 5 0.5 단위 아님
    '최원딜 8',            // 6 포지션 없이 점수
    '정서폿 서폿',         // 7 포지션만 있고 점수 없음
    '한탑2 탑 6 7',        // 8 점수가 포지션보다 많음
    '김탑 미드 7',         // 9 이름 중복
  ].join('\n');
  const d = ctx.parseRosterDetailed(text);
  const byLine = Object.fromEntries(d.issues.map(it => [it.line, it]));
  assert.ok(!byLine[1], '1번 줄은 정상');
  assert.ok(!byLine[2], '빈 줄은 이슈 아님');
  assert.ok(byLine[3] && byLine[3].reason.includes('이름'), '3: ' + JSON.stringify(byLine[3]));
  assert.ok(byLine[4] && byLine[4].reason.includes('1~10'), '4: ' + JSON.stringify(byLine[4]));
  assert.ok(byLine[5] && byLine[5].reason.includes('0.5'), '5: ' + JSON.stringify(byLine[5]));
  assert.ok(byLine[6] && byLine[6].reason.includes('포지션'), '6: ' + JSON.stringify(byLine[6]));
  assert.ok(byLine[7] && byLine[7].reason.includes('점수'), '7: ' + JSON.stringify(byLine[7]));
  assert.ok(byLine[8] && byLine[8].reason.includes('많아'), '8: ' + JSON.stringify(byLine[8]));
  assert.ok(byLine[9] && byLine[9].reason.includes('중복'), '9: ' + JSON.stringify(byLine[9]));
  assert.equal(d.issues.length, 7);
  assert.equal(d.members.length, 7); // 3번 줄(이름 없음)만 빠지고 나머지 7줄은 카드로 반영
  assert.equal(byLine[4].raw, '이정글 정글 12');
  console.log('   issues:', d.issues.map(i => `${i.line}:${i.reason}`).join(' | '));
});

await check('parseRoster: 포지션 별칭 매핑표 (대소문자 무관) 전부 정확', () => {
  const table = {
    TOP: ['탑', '탑솔', 'top', 'TOP', 'Top'],
    JGL: ['정글', '정글러', 'jgl', 'jg', 'jungle', 'JGL', 'Jungle'],
    MID: ['미드', 'mid', 'MID'],
    ADC: ['원딜', '원딜러', '바텀', '봇', 'adc', 'bot', 'ad', 'ADC', 'Bot'],
    SUP: ['서폿', '서포터', 'sup', 'supp', 'support', 'SUP', 'Support'],
  };
  for (const [pos, aliases] of Object.entries(table)) {
    for (const a of aliases) {
      const d = ctx.parseRosterDetailed('테스트 ' + a + ' 7');
      assert.equal(d.issues.length, 0, a + ' issues=' + JSON.stringify(J(d.issues)));
      assert.deepEqual(J(d.members[0].possible), [pos], a + ' -> ' + JSON.stringify(J(d.members[0].possible)));
      assert.equal(d.members[0].scores[pos], 7, a + ' score');
    }
  }
});
await check('parseRoster: 11명 이상 — 앞 10명 출전·나머지 후보(결장) 기본값, 토글로 10명 선택', () => {
  const lines = ['김탑 탑 6','이정글 정글 8','박미드 미드 8.5','최원딜 원딜 8','정서폿 서폿 6','한탑2 탑 5','오정글2 정글 6','서미드2 미드 6.5','강원딜2 원딜 5.5','윤서폿2 서폿 5','추가탑 탑 7'];
  const d = ctx.parseRosterDetailed(lines.join('\n'));
  assert.equal(d.members.length, 11);
  assert.equal(d.issues.length, 0);
  assert.deepEqual(J(d.members.map(m => m.active)), [true,true,true,true,true,true,true,true,true,true,false]);
  const out = solve(d.members.filter(m => m.active));
  assert.equal(out.ok, true);
  assert.equal(pickDiverse(out.candidates, 3).length, 3);
  const all = solve(d.members.map(m => ({ ...m, active: true })));
  assert.equal(all.ok, false);
  assert.ok(all.reason.includes('11명'), all.reason);
});
await check('11명 후보/출전 상태가 lorb1. 공유 링크에 그대로 담겨 왕복된다', async () => {
  const lines = ['김탑 탑 6','이정글 정글 8','박미드 미드 8.5','최원딜 원딜 8','정서폿 서폿 6','한탑2 탑 5','오정글2 정글 6','서미드2 미드 6.5','강원딜2 원딜 5.5','윤서폿2 서폿 5','추가탑 탑 7'];
  const members = ctx.parseRoster(lines.join('\n'));
  members[0].active = false; members[10].active = true; // 후보 교체
  const st = { members: members, matches: [], settings: { goal: 'bal', tol: 0.5, minDiff: 2 }, t: 3 };
  const c = compact(st);
  assert.equal(c.m.length, 11);
  assert.equal(c.m[0].length, 5, '전원 출전이 아니면 active 칸 포함');
  assert.equal(c.m[0][4], false);
  assert.equal(c.m[10][4], true);
  const link = await encodeLink(c);
  assert.ok(link.startsWith('lorb1.'));
  const back = await decodeLink(link);
  const ex = expand(back);
  assert.equal(ex.length, 11);
  assert.equal(ex[0].active, false);
  assert.equal(ex[10].active, true);
  assert.equal(ex.filter(m => m.active).length, 10);
});

await check('parseRoster: 포지션 별칭은 토큰 단위 정확 일치 — 이름에 ad/bot/mid 등이 들어도 안 잘림', () => {
  const text = ['bad 탑 6', 'robot 정글 7', 'midking 미드 8', 'supportme 서폿 6', '탑장인 탑 5', 'adc왕 원딜 7', 'bot주인 원딜 6'].join('\n');
  const d = ctx.parseRosterDetailed(text);
  assert.equal(d.issues.length, 0, JSON.stringify(J(d.issues)));
  assert.deepEqual(J(d.members.map(m => m.name)), ['bad', 'robot', 'midking', 'supportme', '탑장인', 'adc왕', 'bot주인']);
  assert.deepEqual(J(d.members.map(m => m.possible[0])), ['TOP', 'JGL', 'MID', 'SUP', 'TOP', 'ADC', 'ADC']);
});
await check('긴 이름 16자 초과: 저장 시 자르지 않고 원문 유지 · 링크 왕복에서도 유지', async () => {
  const long = '김준혁탑라이너부계정입니다'; // 14자? 아래 두 개 더 길게
  const longer = '아주아주긴닉네임을가진탑라이너입니다'; // 18자
  const d = ctx.parseRosterDetailed(longer + ' 탑 7');
  assert.equal(d.issues.length, 0, JSON.stringify(J(d.issues)));
  assert.equal(d.members[0].name, longer);
  assert.equal(d.members[0].name.length > 16, true);
  const st = { members: d.members, matches: [], settings: { goal: 'bal', tol: 0.5, minDiff: 2 }, t: 0 };
  const back = await decodeLink(await encodeLink(compact(st)));
  const ex = expand(back);
  assert.equal(ex[0].name, longer);
  assert.equal(ctx.validateFormat(st).filter(e => e.includes('이름')).length, 0);
});
await check('점수 범위 밖/0.5 단위 위반: 반영 안 함 + _badScore 표시, 짝 맞춤 유지', () => {
  const d1 = ctx.parseRosterDetailed('박미드 미드 15');
  assert.equal(d1.members[0]._badScore, true);
  assert.deepEqual(J(d1.members[0].scores), {});
  const d2 = ctx.parseRosterDetailed('한탑2 탑 6.3');
  assert.equal(d2.members[0]._badScore, true);
  assert.deepEqual(J(d2.members[0].scores), {});
  const d3 = ctx.parseRosterDetailed('서미드2 미드/원딜 15/7');
  assert.equal(d3.members[0]._badScore, true);
  assert.deepEqual(J(d3.members[0].scores), { ADC: 7 }); // 15는 미드에 넣지 않고, 7은 원딜에 그대로
  const ok = ctx.parseRosterDetailed('김탑 탑/미드 9/6');
  assert.equal(ok.members[0]._badScore, undefined);
  assert.deepEqual(J(ok.members[0].scores), { TOP: 9, MID: 6 });
});

// ---------- 4) 스키마·저장소 (schema.js / storage.js 그대로 싣혔는지) ----------
await check('storage: fresh/validateFormat/normalizeState 동작', () => {
  const f = ctx.fresh();
  assert.equal(f.v, 1);
  assert.deepEqual(J(f.members), []);
  const errs = ctx.validateFormat({ members: [{ name: '김탑', possible: ['TOP'], scores: {} }] });
  assert.ok(errs.length === 1 && errs[0].includes('점수를'));
  const st = ctx.normalizeState({ v: 1, members: fixture('normal'), settings: { goal: 'bal' }, t: 0 });
  assert.equal(st.members.length, 10);
  assert.ok(Array.isArray(st.matches));
});
await check('schema: makeMatchRecord/normalizeMatch/matchFromBoard 동작', () => {
  const ms = fixture('normal');
  const out = solve(ms);
  const rec = ctx.matchFromBoard(pickDiverse(out.candidates, 3)[0], ms, { winner: 'blue', date: '2026-12-18' });
  assert.equal(rec.date, '2026-12-18');
  assert.equal(rec.winner, 'blue');
  assert.equal(rec.teams.blue.length, 5);
  assert.equal(rec.teams.red.length, 5);
  assert.deepEqual(J(rec.teams.blue.map(p => p.position)), ['TOP', 'JGL', 'MID', 'ADC', 'SUP']);
  const bad = ctx.normalizeMatch({ date: 'bad', winner: 'draw', teams: { blue: [{ name: 'x', position: 'XX', score: 3 }] } });
  assert.equal(bad.date, null);
  assert.equal(bad.winner, null);
  assert.equal(bad.teams.blue.length, 0);
});

// ---------- 5) lorb1. 양방향 호환 (다른 코어 구현 ↔ mobile.html) ----------
// 워크스페이스(handoff) 실행: react 시안의 core.js·schema.js를 그대로 import.
// 저장소 단독 실행: react 소스는 저장소에 없고 빌드 산출물만 있으므로, 같은 코어가 들어간 index.html 코어 스크립트로 검증한다.
const compatSrc = path.resolve(BASE, '..', '..', '🧹-내전-밸런서-탈ai-톤조정', 'react-app', 'src');
let reactCore, reactSchema, compatLabel;
if (fs.existsSync(path.join(compatSrc, 'core.js')) && fs.existsSync(path.join(compatSrc, 'schema.js'))) {
  reactCore = await import(pathToFileURL(path.join(compatSrc, 'core.js')).href);
  reactSchema = await import(pathToFileURL(path.join(compatSrc, 'schema.js')).href);
  compatLabel = 'react-app/src/core.js·schema.js';
} else {
  const vanillaHtml = fs.readFileSync(path.join(BASE, 'index.html'), 'utf8');
  const m = vanillaHtml.match(/<script>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('index.html 코어 스크립트를 찾지 못함');
  const c2 = { module: { exports: {} }, console, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, Response, Blob, URL, setTimeout };
  vm.createContext(c2);
  vm.runInContext(m[1], c2);
  reactCore = c2.module.exports;
  reactSchema = { matchFromBoard: ctx.matchFromBoard };
  compatLabel = 'index.html 코어 스크립트 (저장소 단독 실행)';
}
console.log('    호환 검증 상대:', compatLabel);

const normMs = fixture('normal');
const state = { members: normMs, matches: [], settings: { goal: 'bal', tol: 0.5, minDiff: 2 }, t: 0 };
const outM = solve(normMs);
const rec = reactSchema.matchFromBoard(pickDiverse(outM.candidates, 3)[0], normMs, { winner: 'blue', date: '2026-12-18' });
const withMatchState = { ...state, matches: [rec], t: 1 };

// mobile으로 만든 링크 → React(core.js)로 읽기
const mobileLink = await encodeLink(compact(withMatchState));
const reactDecoded = await reactCore.decodeLink(mobileLink);
await check('mobile → react: lorb1. 링크 decode·expand·g(대전기록) 동일', () => {
  assert.ok(mobileLink.startsWith('lorb1.'));
  const ex = reactCore.expand(reactDecoded);
  assert.deepEqual(J(ex.map(m => m.name)), J(normMs.map(m => m.name)));
  assert.deepEqual(J(ex[0].scores), J(normMs[0].scores));
  assert.equal(reactDecoded.g.length, 1);
  assert.equal(reactDecoded.g[0].winner, 'blue');
  assert.equal(reactDecoded.t, 1);
});
// React로 만든 링크 → mobile로 읽기
const reactLink = await reactCore.encodeLink(reactCore.compact(withMatchState));
const mobileDecoded = await decodeLink(reactLink);
await check('react → mobile: lorb1. 링크 decode·expand·g(대전기록) 동일', () => {
  const ex = expand(mobileDecoded);
  assert.deepEqual(J(ex.map(m => m.name)), J(normMs.map(m => m.name)));
  assert.deepEqual(J(ex[1].scores), J(normMs[1].scores));
  assert.equal(mobileDecoded.g.length, 1);
  const patch = ctx.applyShared(mobileDecoded);
  assert.equal(patch.members.length, 10);
  assert.equal(patch.matches.length, 1);
  assert.equal(ctx.normalizeMatches(patch.matches, patch.members).length, 1);
});
// lorb1u. (무압축) 경로 양방향
await check('lorb1u. 무압축 링크 양방향 decode', async () => {
  const obj = compact(state);
  const rawB64 = M.b64u(new TextEncoder().encode(JSON.stringify(obj)));
  const linkU = 'lorb1u.' + rawB64;
  const d1 = await decodeLink(linkU);
  const d2 = await reactCore.decodeLink(linkU);
  assert.equal(d1.v, 1);
  assert.equal(d2.v, 1);
});

// ---------- 6) 결과 화면 선수 자리 1:1 교체 (무제약) ----------
// 기존 예시 명단(fixture normal) 후보: 후보1 차이 0.0(A 30.0 / B 30.0) · 후보2 차이 0.5(A 30.5 / B 31.0) · 후보3 차이 0.0(A 29.5 / B 29.5)
function swapBase(ci) {
  const ms = fixture('normal');
  const out = solve(ms);
  const picked = pickDiverse(out.candidates, 3);
  const board = ctx.boardFromResult(picked[ci], ms);
  return { ms, out, picked, board };
}

await check('자리 교체: 초기 보드는 solve 결과의 총점·점수차와 같고 교체 이력 없음', () => {
  const { ms, picked, board } = swapBase(0);
  assert.equal(board.ta, picked[0].ta);
  assert.equal(board.tb, picked[0].tb);
  assert.equal(board.diff, picked[0].diff);
  assert.equal(board.ta, 30); assert.equal(board.tb, 30); assert.equal(board.diff, 0);
  assert.equal(board.ca, 5); assert.equal(board.cb, 5);
  const st = ctx.boardStats(board);
  assert.equal(st.bal, 100); assert.equal(st.ca, 5); assert.equal(st.cb, 5);
  assert.equal(st.incomplete, false);
  assert.equal(board.prev, null);
  assert.deepEqual(J(board.orig), J(board.assign));
  const lanes = ctx.boardLanes(board, ms);
  assert.equal(lanes.length, 5);
  assert.ok(lanes.every(l => !l.aMissing && !l.bMissing));
});

await check('자리 교체 ① 팀 간 다른 포지션: 후보2 A팀 원딜 최원딜 ↔ B팀 미드 박미드 → 새 포지션 점수로 A 29.5 vs B 28.5 · 차이 1.0 · 밸런스 98%', () => {
  const { ms, board } = swapBase(1);
  assert.equal(board.ta, 30.5); assert.equal(board.tb, 31); assert.equal(board.diff, 0.5);
  const s1 = { team: 0, pos: 'ADC' }, s2 = { team: 1, pos: 'MID' };
  const r = ctx.swapApply(board, ms, s1, s2);
  assert.equal(r.ok, true);
  assert.equal(r.before, 0.5);
  // 최원딜(ADC 8, MID 6) → B팀 미드: 새 포지션 MID 점수 6.0 / 박미드(MID 8.5, ADC 7) → A팀 원딜: 새 포지션 ADC 점수 7.0
  assert.equal(r.p1Score.missing, false); assert.equal(r.p1Score.score, 6);
  assert.equal(r.p2Score.missing, false); assert.equal(r.p2Score.score, 7);
  assert.equal(ms[board.assign.MID[1]].name, '최원딜');
  assert.equal(ms[board.assign.ADC[0]].name, '박미드');
  assert.equal(board.ta, 29.5); assert.equal(board.tb, 28.5); assert.equal(board.diff, 1);
  assert.equal(board.ca, 5); assert.equal(board.cb, 5);
  const st = ctx.boardStats(board);
  assert.equal(st.bal, 98);   // round((1 - 1/58) * 100) = 98
  assert.equal(st.incomplete, false);
  assert.ok(Math.abs(st.pa - (29.5 / 58) * 100) < 1e-9);
  const lanes = ctx.boardLanes(board, ms);
  const mid = lanes.find(l => l.pos === 'MID'), adc = lanes.find(l => l.pos === 'ADC');
  assert.equal(mid.bName, '최원딜'); assert.equal(mid.bScore, 6); assert.equal(mid.aWin, false); assert.equal(mid.bWin, false); // 김탑 6 vs 최원딜 6 동점
  assert.equal(adc.aName, '박미드'); assert.equal(adc.aScore, 7); assert.equal(adc.aWin, true);   // 박미드 7 vs 강원딜2 5.5
  assert.ok(board.prev);
  console.log('    팀 간 다른 포지션:', { before: r.before, after: r.after, ta: board.ta, tb: board.tb, bal: st.bal });
});

await check('자리 교체 ② 같은 팀: 후보3 A팀 탑 이정글 ↔ A팀 정글 한탑2 → A 30.5 vs B 29.5 · 차이 1.0 · 밸런스 98%', () => {
  const { ms, board } = swapBase(2);
  assert.equal(board.ta, 29.5); assert.equal(board.tb, 29.5); assert.equal(board.diff, 0);
  const r = ctx.swapApply(board, ms, { team: 0, pos: 'TOP' }, { team: 0, pos: 'JGL' });
  assert.equal(r.ok, true);
  assert.equal(r.p1Score.missing, false); assert.equal(r.p1Score.score, 8);    // 이정글 → 정글 8.0
  assert.equal(r.p2Score.missing, false); assert.equal(r.p2Score.score, 5);    // 한탑2 → 탑 5.0
  assert.equal(ms[board.assign.TOP[0]].name, '한탑2');
  assert.equal(ms[board.assign.JGL[0]].name, '이정글');
  assert.equal(ms[board.assign.TOP[1]].name, '정서폿');   // B팀 탑은 그대로
  assert.equal(ms[board.assign.JGL[1]].name, '오정글2');
  assert.equal(board.ta, 30.5); assert.equal(board.tb, 29.5); assert.equal(board.diff, 1);
  assert.equal(ctx.boardStats(board).bal, 98);
  assert.equal(ctx.boardStats(board).incomplete, false);
  const lanes = ctx.boardLanes(board, ms);
  const top = lanes.find(l => l.pos === 'TOP'), jgl = lanes.find(l => l.pos === 'JGL');
  assert.equal(top.aName, '한탑2'); assert.equal(top.aScore, 5); assert.equal(top.bScore, 4); assert.equal(top.aWin, true);
  assert.equal(jgl.aName, '이정글'); assert.equal(jgl.aScore, 8); assert.equal(jgl.bScore, 6); assert.equal(jgl.aWin, true);
  assert.ok(board.prev);
  console.log('    같은 팀:', { before: r.before, after: r.after, ta: board.ta, tb: board.tb, bal: ctx.boardStats(board).bal });
});

await check('자리 교체 ③ 미등록 포지션 허용 + 점수 없음(-)·합계 제외(0/평균 대체 안 함): 후보2 A팀 탑 한탑2 ↔ B팀 미드 박미드 → A 25.5(4명) vs B 22.5(4명) · 차이 3.0(참고) · 합계 불완전 → 밸런스 계산 보류', () => {
  const { ms, board } = swapBase(1);
  const r = ctx.swapApply(board, ms, { team: 0, pos: 'TOP' }, { team: 1, pos: 'MID' });
  assert.equal(r.ok, true);
  // 한탑2(탑 5.0/정글 5.5) → B팀 미드: 미드 미등록 → 점수 없음(null, 합계 제외)
  // 박미드(미드 8.5/원딜 7.0) → A팀 탑: 탑 미등록 → 점수 없음(null, 합계 제외)
  assert.equal(r.p1Score.missing, true); assert.equal(r.p1Score.score, null);
  assert.equal(r.p2Score.missing, true); assert.equal(r.p2Score.score, null);
  assert.equal(board.ta, 25.5); assert.equal(board.tb, 22.5);   // 30.5-5.0, 31.0-8.5 (미등록 2자리 제외)
  assert.equal(board.ca, 4); assert.equal(board.cb, 4);
  assert.equal(board.diff, 3); assert.equal(r.after, 3);
  const st3 = ctx.boardStats(board);
  assert.equal(st3.incomplete, true);   // 합계 불완전(미등록 포지션 포함) → 밸런스 %는 계산 보류(null)
  assert.equal(st3.bal, null);
  const lanes = ctx.boardLanes(board, ms);
  const top = lanes.find(l => l.pos === 'TOP'), mid = lanes.find(l => l.pos === 'MID');
  assert.equal(top.aName, '박미드'); assert.equal(top.aScore, null); assert.equal(top.aMissing, true); assert.equal(top.aWin, false);
  assert.equal(mid.bName, '한탑2'); assert.equal(mid.bScore, null); assert.equal(mid.bMissing, true); assert.equal(mid.bWin, false);
  console.log('    미등록(점수 없음):', { before: r.before, after: r.after, ta: board.ta, tb: board.tb, ca: board.ca, cb: board.cb, incomplete: st3.incomplete, bal: st3.bal });
});

await check('자리 교체 ④ 되돌리기 직전 1회만(히스토리 없음) · 원래 배정으로 리셋 · 새 팀 나누기 초기화', () => {
  const { ms, board } = swapBase(1);
  const orig = J(board.orig);
  const init = J(ctx.boardStats(board));
  ctx.swapApply(board, ms, { team: 0, pos: 'ADC' }, { team: 1, pos: 'MID' });
  const after1 = J(board.assign), stat1 = J(ctx.boardStats(board));
  ctx.swapApply(board, ms, { team: 0, pos: 'TOP' }, { team: 1, pos: 'SUP' });
  assert.notEqual(board.diff, init.diff);   // 두 번째 교체: A팀 탑 한탑2 ↔ B팀 서폿 윤서폿2(둘 다 미등록) → A 24.5(4명) vs B 23.5(4명), 차이 1.0
  const u1 = ctx.swapUndo(board, ms);
  assert.equal(u1.ok, true);
  assert.deepEqual(J(board.assign), after1);       // 직전 1회(두 번째 교체)만 되돌림
  assert.deepEqual(J(ctx.boardStats(board)), stat1);
  assert.equal(board.prev, null);
  assert.equal(u1.atOrig, false);
  assert.equal(ctx.swapUndo(board, ms), null);     // 히스토리 없음 — 두 번째 되돌리기 불가
  ctx.swapApply(board, ms, { team: 0, pos: 'TOP' }, { team: 1, pos: 'SUP' });
  const rs = ctx.swapReset(board, ms);
  assert.equal(rs.ok, true);
  assert.deepEqual(J(board.assign), orig);
  assert.equal(board.prev, null);
  assert.deepEqual(J(ctx.boardStats(board)), init);
  assert.equal(ctx.swapReset(board, ms).ok, false);
  assert.equal(ctx.encodeBoardShare(board, 1), null);   // 교체 없는 보드는 공유 배정(x) 없음
  // 원래 배정에서 한 번 바꿨다가 되돌리면 원래 자동 배정으로 복귀(atOrig true)
  ctx.swapApply(board, ms, { team: 0, pos: 'ADC' }, { team: 1, pos: 'MID' });
  const u2 = ctx.swapUndo(board, ms);
  assert.equal(u2.atOrig, true);
  assert.deepEqual(J(board.assign), orig);
  assert.deepEqual(J(ctx.boardStats(board)), init);
  // 팀 나누기를 다시 누르면(새 보드) 이전 교체·되돌리기와 무관하게 빈 상태로 시작
  const fresh = ctx.boardFromResult(pickDiverse(solve(ms).candidates, 3)[1], ms);
  assert.equal(fresh.prev, null);
  assert.deepEqual(J(fresh.assign), J(orig));
  assert.deepEqual(J(ctx.boardStats(fresh)), init);
});

await check('자리 교체 ⑤ 공유 링크(lorb1. x): 교체 배정을 담아 다시 열면 배정·점수·미등록 경고까지 그대로, 예전 디코더는 무시', async () => {
  const { ms, board } = swapBase(1);
  ctx.swapApply(board, ms, { team: 0, pos: 'TOP' }, { team: 1, pos: 'MID' });   // A팀 탑 ↔ B팀 미드 (미등록 2명)
  const x = ctx.encodeBoardShare(board, 1);
  assert.ok(x && Array.isArray(x.b) && x.b.length === 5 && x.i === 1);
  const S = { members: ms.map(m => ({ name: m.name, possible: m.possible, scores: m.scores, pref: m.pref, active: true })), matches: [], settings: { goal: 'bal', tol: 0.5, minDiff: 2 }, t: 0 };
  const c = compact(S); c.t = 1; c.x = x;
  const link = await encodeLink(c);
  assert.ok(link.startsWith('lorb1.'));
  const back = await decodeLink(link);
  assert.deepEqual(J(back.x), J(x));
  assert.deepEqual(J(back.m), J(compact(S).m));   // 명단·점수 필드는 그대로
  // 다시 열기: 링크 명단으로 자동 배정을 다시 계산하고 x를 덮어쓴다
  const members = expand(back);
  const active = members.filter(m => m.active);
  const parsed = ctx.parseBoardShare(back.x, active);
  assert.ok(parsed && parsed.i === 1);
  const out2 = solve(active);
  const picked2 = pickDiverse(out2.candidates, 3);
  const b2 = ctx.boardFromResult(picked2[parsed.i], active);
  b2.assign = ctx.cloneAssign(parsed.assign);
  b2.prev = ctx.cloneAssign(b2.orig);   // 다시 연 화면에서도 되돌리기 1회 가능
  ctx.syncBoard(b2, active);
  assert.deepEqual(J(b2.assign), J(board.assign));
  assert.equal(b2.ta, 25.5); assert.equal(b2.tb, 22.5); assert.equal(b2.diff, 3);
  assert.equal(b2.ca, 4); assert.equal(b2.cb, 4);
  const st2 = ctx.boardStats(b2);
  assert.equal(st2.incomplete, true);
  assert.equal(st2.bal, null);   // 공유 링크 재열기 화면에도 합계 불완전 → 밸런스 계산 보류
  assert.equal(b2.ta, board.ta); assert.equal(b2.tb, board.tb); assert.equal(b2.diff, board.diff);
  // 공유 링크에서 다시 연 화면에도 미등록 경고(점수 없음)가 그대로 유지된다
  const lanes2 = ctx.boardLanes(b2, active);
  assert.equal(lanes2.find(l => l.pos === 'TOP').aMissing, true);
  assert.equal(lanes2.find(l => l.pos === 'TOP').aName, '박미드');
  assert.equal(lanes2.find(l => l.pos === 'MID').bMissing, true);
  assert.equal(lanes2.find(l => l.pos === 'MID').bName, '한탑2');
  assert.equal(lanes2.filter(l => l.aMissing || l.bMissing).length, 2);
  // 다시 연 화면에서도 되돌리기 1회 가능(원래 자동 배정으로)
  const u = ctx.swapUndo(b2, active);
  assert.equal(u.ok, true); assert.equal(u.atOrig, true);
  assert.equal(b2.ta, 30.5); assert.equal(b2.tb, 31); assert.equal(b2.diff, 0.5);
  assert.equal(ctx.boardStats(b2).incomplete, false);
  assert.equal(ctx.boardStats(b2).bal, 99);
  // 예전 디코더(react core) 호환: 모르는 필드 x는 무시하고 명단은 그대로 읽힌다
  const reactBack = await reactCore.decodeLink(link);
  assert.equal(reactBack.v, 1);
  assert.equal(reactCore.expand(reactBack).length, 10);
  assert.ok(reactBack.x && reactBack.x.b.length === 5);
  // 깨진 x는 무시
  assert.equal(ctx.parseBoardShare({ i: 0, b: [[0, 1]] }, active), null);
  assert.equal(ctx.parseBoardShare({ i: 0, b: [[0, 0], [1, 1], [2, 2], [3, 3], [4, 4]] }, active), null);
  assert.equal(ctx.parseBoardShare({ i: 0, b: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]] }, active), null);
});

// ---------- 7) 4건 보완: 가능 포지션 아님 · 교체됨/순서 · 원래 배정 보기 · 탭 전환 선택 초기화 ----------
await check('보완 ① slotScore: 미등록(점수 없음)과 가능 포지션 아님을 분리 — 점수 있으면 가능 포지션 밖이어도 점수 사용·경고 flag', () => {
  assert.deepEqual(J(ctx.slotScore({ possible: ['TOP'], scores: { TOP: 6 } }, 'TOP')), { score: 6, missing: false, notPossible: false });
  // 점수는 있으나 가능 포지션 목록에 없는 자리 → 점수 사용, missing=false, notPossible=true
  assert.deepEqual(J(ctx.slotScore({ possible: ['TOP'], scores: { TOP: 6, MID: 5 } }, 'MID')), { score: 5, missing: false, notPossible: true });
  // 가능 포지션 밖 + 점수도 없음 → 미등록(-) + 가능 포지션 아님 둘 다
  assert.deepEqual(J(ctx.slotScore({ possible: ['TOP'], scores: { TOP: 6 } }, 'MID')), { score: null, missing: true, notPossible: true });
  // 가능 포지션은 맞는데 점수만 없음 → 미등록만, 가능 포지션 아님 아님
  assert.deepEqual(J(ctx.slotScore({ possible: ['TOP', 'MID'], scores: { TOP: 6 } }, 'MID')), { score: null, missing: true, notPossible: false });
});

await check('보완 ① 교체: 점수는 있으나 가능 포지션 아닌 자리 → 가능 포지션 아님 경고(점수로 계산·완전 합계) + 점수 없는 자리는 -·미등록·합계 제외 유지', () => {
  // 한탑2: possible=탑/정글, scores에 미드 6.0을 추가(가능 포지션 목록 밖 점수)
  const ms = fixture('normal').map(m => ({ ...m, possible: m.possible.slice(), scores: { ...m.scores } }));
  ms[5].scores.MID = 6;
  const out = solve(ms);
  const picked = pickDiverse(out.candidates, 3);
  const board = ctx.boardFromResult(picked[1], ms);   // 후보2: A탑 한탑2 · B미드 박미드
  assert.equal(ms[board.assign.TOP[0]].name, '한탑2');
  assert.equal(ms[board.assign.MID[1]].name, '박미드');
  const before = { ta: board.ta, tb: board.tb };
  const r = ctx.swapApply(board, ms, { team: 0, pos: 'TOP' }, { team: 1, pos: 'MID' });
  // 한탑2 → B미드: 가능 포지션 아님 + 점수 6.0 있음 → 그 점수로 계산, missing=false, notPossible=true
  assert.equal(r.p1Score.missing, false); assert.equal(r.p1Score.score, 6); assert.equal(r.p1Score.notPossible, true);
  // 박미드 → A탑: 가능 포지션 아님 + 점수 없음 → missing=true, notPossible=true
  assert.equal(r.p2Score.missing, true); assert.equal(r.p2Score.score, null); assert.equal(r.p2Score.notPossible, true);
  assert.equal(board.ta, 25.5); assert.equal(board.tb, 28.5);   // A: 30.5-5.0(한탑2 탑) / B: 31.0-8.5(박미드 미드)+6.0(한탑2 미드)
  assert.equal(board.ca, 4); assert.equal(board.cb, 5);          // B는 5명 모두 점수 있음 → 5명 기준
  assert.equal(board.diff, 3);
  const st = ctx.boardStats(board);
  assert.equal(st.incomplete, true);   // 미등록(점수 없음) 1자리 포함 → 합계 불완전→ 밸런스 계산 보류
  assert.equal(st.bal, null);
  const lanes = ctx.boardLanes(board, ms);
  const mid = lanes.find(l => l.pos === 'MID'), top = lanes.find(l => l.pos === 'TOP');
  assert.equal(mid.bName, '한탑2'); assert.equal(mid.bScore, 6); assert.equal(mid.bMissing, false); assert.equal(mid.bNotPoss, true);
  assert.equal(top.aName, '박미드'); assert.equal(top.aScore, null); assert.equal(top.aMissing, true); assert.equal(top.aNotPoss, true);
  // 정상 교체(가능 포지션 안)는 notPoss=false — 케이스 ① 다시 확인
  const ms2 = fixture('normal');
  const board2 = ctx.boardFromResult(pickDiverse(solve(ms2).candidates, 3)[1], ms2);
  ctx.swapApply(board2, ms2, { team: 0, pos: 'ADC' }, { team: 1, pos: 'MID' });
  const lanes2 = ctx.boardLanes(board2, ms2);
  assert.ok(lanes2.every(l => !l.aNotPoss && !l.bNotPoss));
  // 가능 포지션은 맞는데 점수만 없는 자리 → 미등록만
  const s = ctx.slotScore({ possible: ['MID', 'ADC'], scores: { MID: 8 } }, 'ADC');
  assert.equal(s.missing, true); assert.equal(s.notPossible, false);
  console.log('    가능 포지션 아님:', { ta: board.ta, tb: board.tb, ca: board.ca, cb: board.cb, diff: board.diff, incomplete: st.incomplete, bal: st.bal });
});

await check('보완 ② 교체된 후보 탭 교체됨 표시 + 점수차가 바뀌어도 후보 1·2·3 순서 재정렬 금지', () => {
  const ms = fixture('normal');
  const out = solve(ms);
  const picked = pickDiverse(out.candidates, 3);
  const boards = picked.map(r => ctx.boardFromResult(r, ms));
  const lastView = { picked, members: ms, idx: 1, boards };
  let tabs = ctx.candidateTabs(lastView);
  assert.deepEqual(J(tabs.map(t => t.i)), [0, 1, 2]);
  assert.deepEqual(J(tabs.map(t => t.label)), ['후보 1', '후보 2', '후보 3']);
  assert.deepEqual(J(tabs.map(t => t.swapped)), [false, false, false]);
  assert.deepEqual(J(tabs.map(t => t.diff)), [0, 0.5, 0]);
  // 후보2(원래 차이 0.5)를 교체해 차이 1.0으로 — 후보3(0.0)보다 커져도 순서는 1·2·3 그대로
  ctx.swapApply(boards[1], ms, { team: 0, pos: 'ADC' }, { team: 1, pos: 'MID' });
  boards.forEach(b => ctx.syncBoard(b, ms));
  tabs = ctx.candidateTabs(lastView);
  assert.equal(tabs[1].diff, 1);
  assert.ok(tabs[2].diff < tabs[1].diff, '후보3 차이(' + tabs[2].diff + ') < 후보2 차이(' + tabs[1].diff + ')');
  assert.deepEqual(J(tabs.map(t => t.i)), [0, 1, 2]);            // 재정렬 없음
  assert.deepEqual(J(tabs.map(t => t.label)), ['후보 1', '후보 2', '후보 3']);
  assert.deepEqual(J(tabs.map(t => t.swapped)), [false, true, false]);   // 교체된 후보2 탭만 교체됨
  assert.equal(lastView.idx, 1);
  // 되돌리면 교체됨 해제
  ctx.swapUndo(boards[1], ms);
  boards.forEach(b => ctx.syncBoard(b, ms));
  assert.deepEqual(J(ctx.candidateTabs(lastView).map(t => t.swapped)), [false, false, false]);
  // 교체 → 원래 배정으로(리셋)도 교체됨 해제
  ctx.swapApply(boards[1], ms, { team: 0, pos: 'ADC' }, { team: 1, pos: 'MID' });
  ctx.swapReset(boards[1], ms);
  assert.deepEqual(J(ctx.candidateTabs(lastView).map(t => t.swapped)), [false, false, false]);
});

await check('보완 ③ 공유 링크로 열린 화면: 되돌리기 대신 원래 배정 보기 라벨 + 누르면 원래 자동 배정/다시 교체 배정 보기', async () => {
  const ms = fixture('normal');
  const out = solve(ms);
  const picked = pickDiverse(out.candidates, 3);
  const board = ctx.boardFromResult(picked[1], ms);
  ctx.swapApply(board, ms, { team: 0, pos: 'TOP' }, { team: 1, pos: 'MID' });   // 미등록 2명 있는 교체
  const x = ctx.encodeBoardShare(board, 1);
  const S = { members: ms.map(m => ({ name: m.name, possible: m.possible, scores: m.scores, pref: m.pref, active: true })), matches: [], settings: { goal: 'bal', tol: 0.5, minDiff: 2 }, t: 0 };
  const c = compact(S); c.t = 1; c.x = x;
  const back = await decodeLink(await encodeLink(c));
  const members = expand(back);
  const active = members.filter(m => m.active);
  const parsed = ctx.parseBoardShare(back.x, active);
  const picked2 = pickDiverse(solve(active).candidates, 3);
  const built = ctx.lastFromShared(parsed, picked2, active);
  assert.ok(built && built.last.idx === 1);
  const bd = built.board;
  assert.equal(bd.fromShare, true);
  assert.equal(bd.ta, 25.5); assert.equal(bd.tb, 22.5); assert.equal(bd.diff, 3);
  assert.equal(ctx.boardStats(bd).incomplete, true); assert.equal(ctx.boardStats(bd).bal, null);
  // 후보 탭 순서 유지 + 교체된 후보2 탭에 교체됨
  const tabs = ctx.candidateTabs(built.last);
  assert.deepEqual(J(tabs.map(t => t.i)), [0, 1, 2]);
  assert.deepEqual(J(tabs.map(t => t.swapped)), [false, true, false]);
  // 버튼: 되돌리기 없음 · 원래 배정 보기만
  let btns = ctx.swapButtons(bd);
  assert.equal(btns.length, 1);
  assert.equal(btns[0].id, 'btnUndo'); assert.equal(btns[0].label, '원래 배정 보기');
  assert.ok(!btns.some(b => b.label === '되돌리기' || b.label === '원래 배정으로'));
  assert.ok(!ctx.swapButtons(bd).some(b => b.label.includes('되돌리기')));
  // 동작: 누르면 원래 자동 배정 보기(점수차 0.5 · A 30.5 vs B 31.0 · 밸런스 99%)
  let t = ctx.toggleShareView(bd, active);
  assert.equal(t.ok, true); assert.equal(t.showingOrig, true);
  assert.equal(bd.ta, 30.5); assert.equal(bd.tb, 31); assert.equal(bd.diff, 0.5);
  assert.equal(ctx.boardStats(bd).incomplete, false); assert.equal(ctx.boardStats(bd).bal, 99);
  btns = ctx.swapButtons(bd);
  assert.equal(btns.length, 1); assert.equal(btns[0].label, '교체 배정 보기');
  assert.ok(!btns.some(b => b.label === '되돌리기'));
  assert.equal(ctx.encodeBoardShare(bd, 1), null);   // 원래 자동 배정 보기 중에는 x 없음
  // 다시 누르면 공유된 교체 배정으로
  t = ctx.toggleShareView(bd, active);
  assert.equal(t.showingOrig, false);
  assert.equal(bd.ta, 25.5); assert.equal(bd.tb, 22.5); assert.equal(bd.diff, 3);
  assert.equal(ctx.swapButtons(bd)[0].label, '원래 배정 보기');
  assert.ok(ctx.encodeBoardShare(bd, 1));
  // 일반 화면(공유 링크 아님)은 그대로 되돌리기·원래 배정으로
  const ms3 = fixture('normal');
  const b3 = ctx.boardFromResult(pickDiverse(solve(ms3).candidates, 3)[1], ms3);
  assert.deepEqual(J(ctx.swapButtons(b3)), []);
  ctx.swapApply(b3, ms3, { team: 0, pos: 'ADC' }, { team: 1, pos: 'MID' });
  assert.deepEqual(J(ctx.swapButtons(b3).map(b => b.label)), ['되돌리기', '원래 배정으로']);
  // 공유 배정이 자동 배정과 같으면(교체 없음) 일반 보드로 — 버튼 없음
  const ms4 = fixture('normal');
  const picked4 = pickDiverse(solve(ms4).candidates, 3);
  const b4 = ctx.boardFromResult(picked4[1], ms4);
  const parsedSame = ctx.parseBoardShare({ i: 1, b: ctx.POSITIONS.map(p => b4.orig[p]) }, ms4);
  const builtSame = ctx.lastFromShared(parsedSame, picked4, ms4);
  assert.equal(builtSame.board.fromShare, false); assert.equal(builtSame.board.prev, null);
  assert.equal(builtSame.last.idx, 1);
  assert.deepEqual(J(ctx.swapButtons(builtSame.board)), []);
});

await check('보완 ④ 후보 탭 전환 시 선택 상태(pick/sel) 즉시 초기화 — 같은 탭은 유지, 다른 탭은 null', () => {
  const ms = fixture('normal');
  const picked = pickDiverse(solve(ms).candidates, 3);
  const boards = picked.map(r => ctx.boardFromResult(r, ms));
  const lastView = { picked, members: ms, idx: 0, boards };
  let pick = { team: 0, pos: 'TOP' };   // 후보1에서 선수 1명 선택한 상태
  // 같은 탭(0) 재선택 → 유지
  let sw = ctx.selectCandidate(lastView, pick, 0);
  assert.equal(sw.ok, true); assert.equal(sw.changed, false);
  assert.deepEqual(J(sw.pick), { team: 0, pos: 'TOP' });
  assert.equal(lastView.idx, 0);
  // 다른 후보(1) 탭으로 전환 → 즉시 null
  sw = ctx.selectCandidate(lastView, pick, 1);
  assert.equal(sw.ok, true); assert.equal(sw.changed, true);
  assert.equal(sw.pick, null);
  assert.equal(lastView.idx, 1);
  pick = sw.pick;
  // 후보2에서 다른 선수 선택 후 후보3으로 전환 → 즉시 null
  pick = { team: 1, pos: 'MID' };
  sw = ctx.selectCandidate(lastView, pick, 2);
  assert.equal(sw.pick, null); assert.equal(lastView.idx, 2);
  // 같은 탭(2) 클릭은 유지
  pick = { team: 0, pos: 'SUP' };
  sw = ctx.selectCandidate(lastView, pick, 2);
  assert.equal(sw.changed, false); assert.deepEqual(J(sw.pick), { team: 0, pos: 'SUP' });
  // 없는 후보 인덱스 → 변경 없음
  sw = ctx.selectCandidate(lastView, pick, 9);
  assert.equal(sw.ok, false); assert.equal(lastView.idx, 2);
  // mobile.html 앱 코드에 연결되어 있음 + 4건 표시 문자열 존재
  assert.ok(html.includes('selectCandidate(last, pick, +tab.dataset.cand)'), 'selectCandidate 연결');
  assert.ok(html.includes('가능 포지션 아님'), '가능 포지션 아님 배지');
  assert.ok(html.includes('>교체됨<'), '교체됨 표시');
  assert.ok(html.includes('원래 배정 보기'), '원래 배정 보기 라벨');
  assert.ok(html.includes('ctab-sw'), 'ctab-sw CSS');
  assert.ok(html.includes('lwarn'), 'lwarn CSS');
});

await check('보완 ⑤ 합계 불완전 후보 탭은 차이 수치 대신 차이 보류 — 정상 후보만 차이 N.N 표시', () => {
  const ms = fixture('normal');
  const out = solve(ms);
  const picked = pickDiverse(out.candidates, 3);
  const boards = picked.map(r => ctx.boardFromResult(r, ms));
  const lastView = { picked, members: ms, idx: 1, boards };
  let tabs = ctx.candidateTabs(lastView);
  // 초기 정상 상태: 후보1 0.0 · 후보2 0.5 · 후보3 0.0 → 차이 수치 그대로
  assert.deepEqual(J(tabs.map(t => ctx.tabDiffLabel(t))), ['차이 0.0', '차이 0.5', '차이 0.0']);
  assert.ok(tabs.every(t => t.incomplete === false && ctx.tabDiffTitle(t) === ''));
  // 후보2에서 미등록(점수 없음) 유발 교체: A탑 한탑2 ↔ B미드 박미드 → 합계 불완전(참고 점수차 3.0)
  ctx.swapApply(boards[1], ms, { team: 0, pos: 'TOP' }, { team: 1, pos: 'MID' });
  boards.forEach(b => ctx.syncBoard(b, ms));
  tabs = ctx.candidateTabs(lastView);
  assert.equal(tabs[1].incomplete, true);
  assert.equal(tabs[1].diff, 3);                             // 내부 참고값은 그대로 계산되지만
  assert.equal(ctx.tabDiffLabel(tabs[1]), '차이 보류');        // 탭에는 정상 비교 수치처럼 보이지 않게 보류
  assert.ok(!ctx.tabDiffLabel(tabs[1]).includes('3.0'));
  assert.ok(ctx.tabDiffTitle(tabs[1]).includes('합계 불완전') && ctx.tabDiffTitle(tabs[1]).includes('3.0'));
  assert.deepEqual(J(tabs.map(t => ctx.tabDiffLabel(t))), ['차이 0.0', '차이 보류', '차이 0.0']);
  // 되돌리면 정상 차이 라벨로 복귀
  ctx.swapUndo(boards[1], ms);
  boards.forEach(b => ctx.syncBoard(b, ms));
  assert.equal(ctx.tabDiffLabel(ctx.candidateTabs(lastView)[1]), '차이 0.5');
  // mobile.html 앱 코드에 연결 + CSS 존재 + 예전 '차이 N*' 표시 제거
  assert.ok(html.includes('tabDiffLabel(t)'), 'tabDiffLabel 연결');
  assert.ok(html.includes('ctab-hold'), 'ctab-hold CSS');
  assert.ok(html.includes("t.incomplete ? ' ctab-hold' : ''"), 'ctab-hold 적용');
  assert.ok(!html.includes("(t.incomplete ? '*' : '')"), '별표 차이 표시 제거');
});

// ---------- 8) 표시용 티어 (입력·표시·공유 링크 호환) ----------
await check('티어 ① 티어 없는 기존 lorb1. 공유 링크 호환 — 오류 없이 로드, 티어는 빈값, 점수 계산 그대로', async () => {
  // 티어 필드가 전혀 없는 예전 형식 링크(compact 결과 그대로 — 최상위 r 없음, 멤버 행 4~5칸)
  const ms = fixture('normal');
  const S0 = { members: ms.map(m => ({ ...m })), matches: [], settings: { goal: 'bal', tol: 0.5, minDiff: 2 }, t: 0 };
  const c0 = compact(S0);
  assert.equal(c0.r, undefined);
  assert.equal(c0.n, undefined);
  const link0 = await encodeLink(c0);
  assert.ok(link0.startsWith('lorb1.'));
  const back0 = await decodeLink(link0);
  assert.equal(back0.r, undefined);
  assert.equal(back0.n, undefined);
  const patch0 = ctx.applyShared(back0);
  assert.equal(patch0.members.length, 10);
  const tm0 = ctx.tierMapFromLink(back0, patch0.members);
  const mm0 = ctx.memoMapFromLink(back0, patch0.members);
  assert.deepEqual(J(tm0), {});
  assert.deepEqual(J(mm0), {});
  assert.ok(patch0.members.every(m => ctx.memberTierCode({ tierById: tm0 }, m) === ''));
  assert.ok(patch0.members.every(m => ctx.memberMemo({ memoById: mm0 }, m) === ''));
  assert.ok(patch0.members.every(m => ctx.tierTagHtml(ctx.memberTierCode({ tierById: tm0 }, m)) === ''));
  assert.ok(patch0.members.every(m => ctx.memoTagHtml(ctx.memberMemo({ memoById: mm0 }, m)) === ''));
  const out0 = solve(patch0.members.filter(m => m.active));
  assert.equal(out0.ok, true); assert.equal(out0.best, 0);
  // 기존에 만들어 둔 실제 예전 링크(preview/mobile-normal.link.txt) — 저장소 단독 실행에는 preview 폴더가 없으므로 예전 인코더(index 코어)로 같은 링크를 만든다
  const prevPath = path.join(BASE, 'preview', 'mobile-normal.link.txt');
  const prevLink = fs.existsSync(prevPath)
    ? fs.readFileSync(prevPath, 'utf8').trim()
    : await reactCore.encodeLink(reactCore.compact({ members: ms, matches: [], settings: { goal: 'bal', tol: 0.5, minDiff: 2 }, t: 0 }));
  const prevBack = await decodeLink(prevLink);
  assert.equal(prevBack.r, undefined);
  assert.equal(prevBack.n, undefined);
  const prevPatch = ctx.applyShared(prevBack);
  assert.equal(prevPatch.members.length, 10);
  assert.deepEqual(J(ctx.tierMapFromLink(prevBack, prevPatch.members)), {});
  assert.deepEqual(J(ctx.memoMapFromLink(prevBack, prevPatch.members)), {});
  assert.equal(solve(prevPatch.members.filter(m => m.active)).best, 0);
});

await check('티어 ② 티어 선택·변경 후 공유 링크 재열기 시 유지 — 예전 디코더는 r 무시하고 정상 로드, 깨진 r은 무시', async () => {
  const ms = fixture('normal').map(m => ({ ...m }));
  const st = { members: ms, matches: [], settings: { goal: 'bal', tol: 0.5, minDiff: 2 }, t: 0, tierById: {} };
  st.tierById[ms[0].id] = 'CH';      // 김탑 → 챌린저
  st.tierById[ms[2].id] = 'DI';      // 박미드 → 다이아
  st.tierById[ms[9].id] = 'UR';      // 윤서폿2 → 언랭
  let r = ctx.tierShareField(st);
  assert.equal(r.length, 10);
  assert.equal(r[0], 'CH'); assert.equal(r[1], null); assert.equal(r[2], 'DI'); assert.equal(r[9], 'UR');
  const c = compact(st);
  assert.equal(c.r, undefined, 'core.compact는 건드리지 않음');
  c.r = r;
  const link = await encodeLink(c);
  const back = await decodeLink(link);
  assert.deepEqual(J(back.r), J(r));
  const patch = ctx.applyShared(back);
  const tm = ctx.tierMapFromLink(back, patch.members);
  assert.equal(ctx.memberTierCode({ tierById: tm }, patch.members[0]), 'CH');
  assert.equal(ctx.memberTierCode({ tierById: tm }, patch.members[1]), '');
  assert.equal(ctx.memberTierCode({ tierById: tm }, patch.members[2]), 'DI');
  assert.equal(ctx.memberTierCode({ tierById: tm }, patch.members[9]), 'UR');
  assert.ok(ctx.tierTagHtml(ctx.memberTierCode({ tierById: tm }, patch.members[2])).includes('다이아'));
  // 티어 변경(김탑 챌린저 → 골드, 박미드 다이아 → 없음, 이정글 실버 추가) 후 새 링크 → 다시 열면 바뀐 값 그대로
  const st2 = { members: patch.members, matches: [], settings: { goal: 'bal', tol: 0.5, minDiff: 2 }, t: patch.t || 0, tierById: tm };
  st2.tierById[st2.members[0].id] = 'GO';
  delete st2.tierById[st2.members[2].id];
  st2.tierById[st2.members[1].id] = 'SI';
  const r2 = ctx.tierShareField(st2);
  const c2 = compact(st2); c2.t = 1; c2.r = r2;
  const link2 = await encodeLink(c2);
  assert.ok(link2.startsWith('lorb1.'));
  const back2 = await decodeLink(link2);
  const patch2 = ctx.applyShared(back2);
  const tm2 = ctx.tierMapFromLink(back2, patch2.members);
  assert.equal(ctx.memberTierCode({ tierById: tm2 }, patch2.members[0]), 'GO');
  assert.equal(ctx.memberTierCode({ tierById: tm2 }, patch2.members[1]), 'SI');
  assert.equal(ctx.memberTierCode({ tierById: tm2 }, patch2.members[2]), '');
  assert.equal(ctx.memberTierCode({ tierById: tm2 }, patch2.members[9]), 'UR');
  // 티어가 하나도 없으면 r 생략(예전과 같은 링크)
  assert.equal(ctx.tierShareField({ members: ms, tierById: {} }), null);
  // 예전 디코더(react core 또는 index.html 코어) 호환: 모르는 필드 r은 무시하고 명단·점수·해가 그대로
  const oldBack = await reactCore.decodeLink(link2);
  const oldEx = reactCore.expand(oldBack);
  assert.equal(oldEx.length, 10);
  assert.deepEqual(J(oldEx[0].scores), J(ms[0].scores));
  assert.equal(oldEx[0].name, '김탑');
  const oldOut = solve(oldEx.filter(m => m.active));
  assert.equal(oldOut.ok, true); assert.equal(oldOut.best, 0);
  // 깨진 r / 모르는 코드는 오류 없이 무시
  assert.deepEqual(J(ctx.tierMapFromLink({ r: 'x' }, patch.members)), {});
  assert.deepEqual(J(ctx.tierMapFromLink({ r: ['ZZ', null, 3] }, patch.members)), {});
  assert.deepEqual(J(ctx.tierMapFromLink({ r: ['GO', 'ZZ'] }, patch.members)), { [patch.members[0].id]: 'GO' });
  // 태그·선택 칸 확인 (mobile.html)
  assert.equal(ctx.tierTagHtml(''), '');
  assert.ok(ctx.tierTagHtml('GM').includes('그랜드마스터') && ctx.tierTagHtml('GM').includes('class="ttag"'));
  assert.ok(html.includes('class="tiersel"'));
  assert.ok(html.includes('>없음</option>'));
  for (const lb of ['언랭', '아이언', '브론즈', '실버', '골드', '플래티넘', '에메랄드', '다이아', '마스터', '그랜드마스터', '챌린저']) {
    assert.ok(J(ctx.TIER_LIST).some(t => t.label === lb), lb);
    assert.ok(html.includes("label: '" + lb + "'"), 'mobile.html TIER_LIST ' + lb);
  }
  assert.ok(html.includes('c.r = shareTiers'), '공유 링크에 티어 필드 r');
  assert.ok(html.includes('tierMapFromLink(obj, patch.members)'), '공유 링크 재열기에서 티어 복원');
});

await check('티어 ③ 티어+메모 함께 공유 링크 왕복 — 변경 후 재열기 유지, 한쪽만 있어도 복원, 예전 디코더는 r·n 무시, 깨진 값 무시', async () => {
  const ms = fixture('normal').map(m => ({ ...m }));
  const st = { members: ms, matches: [], settings: { goal: 'bal', tol: 0.5, minDiff: 2 }, t: 0, tierById: {}, memoById: {} };
  st.tierById[ms[0].id] = 'GM'; st.memoById[ms[0].id] = '3반';
  st.memoById[ms[3].id] = '지인';                     // 티어 없는 멤버에 메모만
  st.tierById[ms[4].id] = 'PL';                      // 메모 없는 멤버에 티어만
  st.memoById[ms[1].id] = '  가나다라마바사아자차카타파하가나다라마바사 ';   // 공백 정리 + 20자 제한(스물자)
  let r = ctx.tierShareField(st), n = ctx.memoShareField(st);
  assert.equal(r.length, 10); assert.equal(n.length, 10);
  assert.equal(r[0], 'GM'); assert.equal(n[0], '3반');
  assert.equal(r[3], null); assert.equal(n[3], '지인');
  assert.equal(r[4], 'PL'); assert.equal(n[4], null);
  assert.equal(n[1], '가나다라마바사아자차카타파하가나다라마바');
  assert.equal(ctx.MEMO_MAX, 20);
  const c = compact(st); c.r = r; c.n = n;
  const link = await encodeLink(c);
  assert.ok(link.startsWith('lorb1.'));
  const back = await decodeLink(link);
  assert.deepEqual(J(back.r), J(r));
  assert.deepEqual(J(back.n), J(n));
  const patch = ctx.applyShared(back);
  const tm = ctx.tierMapFromLink(back, patch.members);
  const mm = ctx.memoMapFromLink(back, patch.members);
  assert.equal(ctx.memberTierCode({ tierById: tm }, patch.members[0]), 'GM');
  assert.equal(ctx.memberMemo({ memoById: mm }, patch.members[0]), '3반');
  assert.equal(ctx.memberMemo({ memoById: mm }, patch.members[3]), '지인');
  assert.equal(ctx.memberTierCode({ tierById: tm }, patch.members[3]), '');
  assert.equal(ctx.memberTierCode({ tierById: tm }, patch.members[4]), 'PL');
  assert.equal(ctx.memberMemo({ memoById: mm }, patch.members[4]), '');
  // 결과 보드 이름 옆 태그는 티어(단색 slate) + 메모(테두리) 둘 다, HTML 이스케이프
  const tag0 = ctx.tierTagHtml(ctx.memberTierCode({ tierById: tm }, patch.members[0]));
  const mtag0 = ctx.memoTagHtml(ctx.memberMemo({ memoById: mm }, patch.members[0]));
  assert.ok(tag0.includes('그랜드마스터') && tag0.includes('class="ttag"'));
  assert.ok(mtag0.includes('3반') && mtag0.includes('class="mtag"'));
  assert.ok(ctx.memoTagHtml('<b>x</b>').includes('&lt;b&gt;'));
  assert.equal(ctx.memoTagHtml('   '), '');
  assert.equal(ctx.cleanMemo('a\n\t b   c'), 'a b c');
  assert.equal(ctx.cleanMemo('1234567890123456789012345').length, 20);
  assert.equal(ctx.cleanMemo('한 줄\n메모\t테스트').indexOf('\n'), -1);   // 한 줄 유지(줄바꿈→공백)
  // 변경(티어·메모 바꾸고 하나 지움) 후 새 링크 → 다시 열면 바뀐 값 그대로
  const st2 = { members: patch.members, matches: [], settings: st.settings, t: 0, tierById: tm, memoById: mm };
  st2.tierById[st2.members[0].id] = 'DI';
  st2.memoById[st2.members[0].id] = '5반';
  delete st2.memoById[st2.members[3].id];
  const c2 = compact(st2); c2.t = 1;
  c2.r = ctx.tierShareField(st2); c2.n = ctx.memoShareField(st2);
  const back2 = await decodeLink(await encodeLink(c2));
  const patch2 = ctx.applyShared(back2);
  const tm2 = ctx.tierMapFromLink(back2, patch2.members), mm2 = ctx.memoMapFromLink(back2, patch2.members);
  assert.equal(ctx.memberTierCode({ tierById: tm2 }, patch2.members[0]), 'DI');
  assert.equal(ctx.memberMemo({ memoById: mm2 }, patch2.members[0]), '5반');
  assert.equal(ctx.memberMemo({ memoById: mm2 }, patch2.members[3]), '');
  assert.equal(ctx.memberMemo({ memoById: mm2 }, patch2.members[4]), '');
  assert.equal(ctx.memberTierCode({ tierById: tm2 }, patch2.members[4]), 'PL');
  // 한쪽만 있는 링크: 티어만 / 메모만
  const cT = compact(st); cT.r = r;                    // r만, n 없음
  const bT = await decodeLink(await encodeLink(cT));
  const pT = ctx.applyShared(bT);
  assert.equal(ctx.memberTierCode({ tierById: ctx.tierMapFromLink(bT, pT.members) }, pT.members[0]), 'GM');
  assert.deepEqual(J(ctx.memoMapFromLink(bT, pT.members)), {});
  const cN = compact(st); cN.n = n;                    // n만, r 없음
  const bN = await decodeLink(await encodeLink(cN));
  const pN = ctx.applyShared(bN);
  assert.deepEqual(J(ctx.tierMapFromLink(bN, pN.members)), {});
  assert.equal(ctx.memberMemo({ memoById: ctx.memoMapFromLink(bN, pN.members) }, pN.members[0]), '3반');
  // 하나도 없으면 필드 생략(예전과 같은 링크)
  assert.equal(ctx.tierShareField({ members: ms, tierById: {} }), null);
  assert.equal(ctx.memoShareField({ members: ms, memoById: {} }), null);
  // 예전 디코더 호환: 모르는 필드 r·n을 무시하고 명단·점수·해 그대로
  const oldBack = await reactCore.decodeLink(link);
  const oldEx = reactCore.expand(oldBack);
  assert.equal(oldEx.length, 10);
  assert.deepEqual(J(oldEx[0].scores), J(ms[0].scores));
  assert.equal(solve(oldEx.filter(m => m.active)).best, 0);
  // 깨진 r·n은 무시
  assert.deepEqual(J(ctx.tierMapFromLink({ r: 'x' }, patch.members)), {});
  assert.deepEqual(J(ctx.tierMapFromLink({ r: ['ZZ', null, 3] }, patch.members)), {});
  assert.deepEqual(J(ctx.memoMapFromLink({ n: 'x' }, patch.members)), {});
  assert.deepEqual(J(ctx.memoMapFromLink({ n: [null, '', 5, '  '] }, patch.members)), {});
  // mobile.html 연결 확인
  assert.ok(html.includes('class="memosel"'), '메모 입력 칸');
  assert.ok(html.includes('placeholder="메모 (예: 3반)"'), '메모 placeholder');
  assert.ok(html.includes('c.n = shareMemos'), '공유 링크에 메모 필드 n');
  assert.ok(html.includes('memoMapFromLink(obj, patch.members)'), '공유 링크 재열기에서 메모 복원');
  assert.ok(html.includes('memoTagHtml(memoText)'), '결과 보드 이름 옆 메모 태그');
  // 20자 제한 · 말줄임 · 점수 밀림 방지 CSS · 공유 안내 문구
  assert.ok(html.includes('maxlength="20"'), '메모 입력 maxlength 20');
  assert.ok(/\.mtag\{[^}]*max-width:[^}]*text-overflow:ellipsis/s.test(html), '.mtag 말줄임 CSS');
  assert.ok(/\.lscore\{[^}]*flex:none/s.test(html), '.lscore flex:none(점수 밀림 방지)');
  assert.ok(html.includes('티어·메모는 공유 링크에 함께 표시됨'), '공유 링크 안내 문구');
});

console.log('\nRESULT:', fails.length ? 'FAIL ' + fails.join(', ') : 'ALL PASS');
process.exit(fails.length ? 1 : 0);
