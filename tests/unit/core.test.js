// 計算の核の単体テスト（仕様書「単体テスト」）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { P, DEPTHS } from '../../src/core/params.js';
import { NN, KIND, makeLog, snapPoint, rimIndex, DIR_X, DIR_Y } from '../../src/core/grid.js';
import { templateCuts, expandCuts, applyCut, cutLength } from '../../src/core/cut.js';
import { createSim } from '../../src/core/sim.js';
import { runStage } from '../../src/core/eval.js';
import { makeDaily } from '../../src/core/daily.js';
import { STAGES, stageById } from '../../src/data/stages.js';

const CIRCLE = { species: 'sugi', shape: { type: 'circle', r: 26 } };
const tplSim = (logDef, tpl, depth = 1, w = 2, rot = 0, blade = Infinity) => {
  const log = makeLog(logDef);
  return createSim(logDef, { depth, cuts: expandCuts(log, templateCuts(tpl, rot), w, blade) });
};

test('24方向の数表：長さ1、上が0で時計回り', () => {
  for (let k = 0; k < 24; k++) assert.ok(Math.abs(DIR_X[k] ** 2 + DIR_Y[k] ** 2 - 1) < 1e-12);
  assert.ok(Math.abs(DIR_X[0]) < 1e-12 && DIR_Y[0] === -1);   // 上
  assert.ok(DIR_X[6] === 1 && Math.abs(DIR_Y[6]) < 1e-12);     // 右
  assert.ok(Math.abs(DIR_X[12]) < 1e-12 && DIR_Y[12] === 1);  // 下
});

test('吸着点：外周は半径26、中心は(28,28)', () => {
  const log = makeLog(CIRCLE);
  const p = snapPoint(log, rimIndex(6));
  assert.ok(Math.abs(p.x - 54) < 1e-9 && Math.abs(p.y - 28) < 1e-9);
  assert.deepEqual(snapPoint(log, 0), { x: 28, y: 28 });
  assert.ok(Math.abs(cutLength(log, 0, rimIndex(12)) - 52) < 1e-9);
});

test('型：溝・口・ブロックの数', () => {
  const cases = { cross: [1, 4, 4], star: [1, 8, 8], tri: [1, 3, 3], igeta: [1, 8, 9] };
  for (const [tpl, [slots, mouths, blocks]] of Object.entries(cases)) {
    const s = tplSim(CIRCLE, tpl);
    assert.equal(s.tp.nSlots, slots, tpl + ' slots');
    assert.equal(s.tp.slotMouths[0], mouths, tpl + ' mouths');
    assert.equal(s.tp.nBlocks, blocks, tpl + ' blocks');
  }
});

test('細い刃の斜めの線も1本の溝につながる', () => {
  const s = tplSim(CIRCLE, 'star', 1, 1);
  assert.equal(s.tp.nSlots, 1);
  assert.equal(s.tp.nBlocks, 8);
});

test('溝の幅：標準は約2マス、細刃は約1マス', () => {
  for (const [w, lo, hi] of [[2, 1.6, 2.4], [1, 0.8, 1.4]]) {
    const s = tplSim(CIRCLE, 'cross', 1, w);
    const wbar = 2 * s.tp.slotArea[0] / s.tp.slotPerim[0];
    assert.ok(wbar > lo && wbar < hi, `w=${w} wbar=${wbar}`);
  }
});

test('燃料：十字は104マス、米字は208マス', () => {
  assert.ok(Math.abs(tplSim(CIRCLE, 'cross').fuelUsed - 104) < 1e-6);
  assert.ok(Math.abs(tplSim(CIRCLE, 'star').fuelUsed - 208) < 1e-6);
});

test('節で刃が止まり、使う燃料が減る', () => {
  const st = stageById('3-2');
  const s = tplSim(st.log, 'cross');
  assert.ok(s.knotHits >= 2);
  assert.ok(s.fuelUsed < 104);
  for (let i = 0; i < NN; i++) if (s.log.knot[i]) assert.equal(s.kind[i], KIND.KNOT);
});

test('刃の長さを超える線は両側からの2本に分かれる', () => {
  const log = makeLog(CIRCLE);
  const cuts = expandCuts(log, templateCuts('cross', 0), 2, 30);
  assert.equal(cuts.length, 4);
  for (const [a, b] of cuts) assert.ok(cutLength(log, a, b) <= 30 + 1e-9);
});

test('値の範囲：燃料は増えず、温度は外気温〜1100℃、不正な数が出ない', () => {
  const s = tplSim({ species: 'nara', shape: { type: 'ellipse', a: 26, b: 20, rot: 30 }, wind: { from: 90, strength: 0.8 } }, 'star', 2, 1);
  const prev = Float32Array.from(s.fuel);
  for (let n = 0; n < 900 && !s.ended; n++) {
    s.step();
    if (n % 5 === 0 && n % 50 === 0) s.fuigo();
    for (let i = 0; i < NN; i++) {
      assert.ok(s.fuel[i] <= prev[i] + 1e-6);
      assert.ok(Number.isFinite(s.fuel[i]) && Number.isFinite(s.T[i]) && Number.isFinite(s.base[i]));
      const k = s.kind[i];
      if (k === KIND.WOOD || k === KIND.CHAR || k === KIND.KNOT) assert.ok(s.T[i] >= P.Ta - 1e-3 && s.T[i] <= P.tMax + 1e-3);
      prev[i] = s.fuel[i];
    }
    assert.ok(Number.isFinite(s.power) && s.power >= 0 && s.power <= 100);
  }
});

test('同じ入力なら同じ結果（毎ゲーム秒のハッシュが一致）', () => {
  const run = () => { const s = tplSim(CIRCLE, 'tri', 2, 1, 1); const h = []; while (!s.ended && s.t < 120) { s.step(); if (s.steps % 10 === 0) h.push(s.hash()); } return h; };
  assert.deepEqual(run(), run());
});

// 修正⑬：木のむらで片寄って燃えるため、標準の十字も燃え残り2割を切る200分ごろには崩れることがある（実物どおり）。180分までは崩れない
test('崩壊：深い米字のスギは崩れ、標準の十字は180分まで崩れない', () => {
  const a = tplSim(CIRCLE, 'star', 2); while (!a.ended && a.t < 240) a.step();
  assert.ok(a.collapses > 0);
  const b = tplSim(CIRCLE, 'cross', 1); while (!b.ended && b.t < 180) b.step();
  assert.equal(b.collapses, 0);
});

test('失敗理由：切らない→火が移らない、鍋の面で崩れる→崩壊', () => {
  const st = stageById('1-1');
  const r1 = runStage(st, createSim(st.log, { depth: 1, cuts: [] }));
  assert.equal(r1.cleared, false); assert.equal(r1.reason, 'noSpread');
  const st4 = stageById('1-4');
  const log = makeLog(st4.log);
  const r2 = runStage(st4, createSim(st4.log, { depth: 2, cuts: expandCuts(log, templateCuts('star', 0), 2) }));
  assert.equal(r2.cleared, false); assert.equal(r2.reason, 'collapse');
});

test('日替わりの丸太：同じ日付なら同じ丸太、日付が変われば変わる', () => {
  assert.deepEqual(makeDaily(20261221), makeDaily(20261221));
  const a = JSON.stringify(makeDaily(20261221)), b = JSON.stringify(makeDaily(20261222));
  assert.notEqual(a, b);
});

test('計算のコードは Math.exp・pow・sin・cos・random を使わない', () => {
  for (const f of ['sim.js', 'cut.js', 'grid.js', 'topo.js', 'params.js', 'daily.js']) {
    const src = fs.readFileSync(new URL('../../src/core/' + f, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/Math\.(exp|pow|sin|cos|tan|atan2?|log|random)\b/.test(src), f);
  }
});

test('12面のデータがそろっている', () => {
  assert.equal(STAGES.length, 12);
  for (const s of STAGES) { assert.ok(s.goal.limit > 0); assert.ok(s.rules.fuel > 0); assert.ok(s.star3); }
});

test('日替わり：作り直しも日付から決まり、解ける形を順に探す', async () => {
  const { makeDaily, resolveDaily } = await import('../../src/core/daily.js');
  const a = makeDaily(20270315, 0, 2), b = makeDaily(20270315, 0, 2), c = makeDaily(20270315, 0, 0);
  assert.deepEqual(a.log, b.log);
  assert.notDeepEqual(a.log, c.log);
  const seen = [];
  const st = resolveDaily(20270315, s => { seen.push([s.variant, s.relax]); return s.variant === 1 && s.relax === 0.1; });
  assert.deepEqual(seen, [[0, 0], [0, 0.1], [0, 0.2], [1, 0], [1, 0.1]]);
  assert.equal(st.variant, 1);
});

test('切り込みの長さの上限：途中で止まり、燃料もその長さだけ使う', async () => {
  const { makeLog, KIND, rimIndex } = await import('../../src/core/grid.js');
  const { applyCut, previewCut, cutLength } = await import('../../src/core/cut.js');
  const log = makeLog({ species: 'sugi', shape: { type: 'circle', r: 26 } });
  const base = () => { const k = new Uint8Array(56 * 56); for (let i = 0; i < k.length; i++) k[i] = log.inside[i] ? KIND.WOOD : KIND.OUT; return k; };
  const full = applyCut(log, base(), [0, rimIndex(12), 2]);
  const part = applyCut(log, base(), [0, rimIndex(12), 2, 20]);
  assert.ok(Math.abs(full.used - cutLength(log, 0, rimIndex(12))) < 1e-9);
  assert.equal(part.used, 20);
  assert.ok(part.cells.length < full.cells.length * 0.5);
  const k = base(), sc = new Uint8Array(k.length);
  const pv = previewCut(log, k, [0, rimIndex(12), 2], sc);
  assert.equal(pv.cells.length, full.cells.length);
  assert.ok(k.every((v, i) => v === base()[i]), '予告では刻まない');
});

test('鍋の重さ：太く残した切り方は沸くまで崩れず、深く細かく切ると鍋が落ちて失敗', async () => {
  const { createSim } = await import('../../src/core/sim.js');
  const { runStage } = await import('../../src/core/eval.js');
  const { stageById, potOf, potSpec } = await import('../../src/data/stages.js');
  const { makeLog } = await import('../../src/core/grid.js');
  const { templateCuts, expandCuts } = await import('../../src/core/cut.js');
  const st = stageById('1-2');
  assert.ok(potOf(st) > 0, '湯を沸かす面には鍋が載る');
  assert.equal(potOf(stageById('1-3')), 0, '燃やし続ける面には鍋がない');
  const lg = makeLog(st.log);
  const safe = runStage(st, createSim(st.log, { depth: 1, cuts: expandCuts(lg, templateCuts('cross', 0), 2), ...potSpec(st) }));
  assert.ok(safe.cleared && safe.collapses === 0, `十字・標準は崩れずに沸く（${safe.reasonName}）`);
  const spokes = []; for (let k = 0; k < 8; k++) spokes.push([k * 3, 0, 2]);
  const bad = runStage(st, createSim(st.log, { depth: 2, cuts: spokes, ...potSpec(st) }));
  assert.ok(!bad.cleared && bad.reason === 'potFell', `深い8本は鍋の重さで崩れる（${bad.reasonName}）`);
  const noPot = createSim(st.log, { depth: 2, cuts: spokes });
  for (let i = 0; i < 50; i++) noPot.step();
  assert.equal(noPot.collapses, 0, '鍋がなければ燃やし始めでは崩れない');
});

test('きしみ：ぐらつきより先に知らせる', async () => {
  const { createSim } = await import('../../src/core/sim.js');
  const { stageById } = await import('../../src/data/stages.js');
  const { makeLog } = await import('../../src/core/grid.js');
  const { templateCuts, expandCuts } = await import('../../src/core/cut.js');
  const st = stageById('1-4'), lg = makeLog(st.log);
  const cuts = expandCuts(lg, templateCuts('cross', 0), 2).concat(expandCuts(lg, templateCuts('tri', 0), 2));
  const sim = createSim(st.log, { depth: 2, cuts });
  while (!sim.ended && sim.collapses === 0 && sim.t < 200) sim.step();
  const c = sim.events.find(e => e.type === 'creak'), w = sim.events.find(e => e.type === 'wobble');
  assert.ok(c && w && c.t <= w.t, `きしみ ${c && c.t} ≤ ぐらつき ${w && w.t}`);
});

// 修正⑤：沸いたあとに鍋が落ちても失敗（理由「鍋が落ちた」）
import { trackStep as _ts, createTracker as _ct, finish as _fin } from '../../src/core/eval.js';
test('沸いたあとに鍋が落ちたら失敗', async () => {
  const { stageById, potOf, potSpec } = await import('../../src/data/stages.js');
  const { createSim } = await import('../../src/core/sim.js');
  const st = stageById('1-2');
  const sim = createSim(st.log, { depth: 1, cuts: [[0, 0, 2], [8, 0, 2], [16, 0, 2]], ...potSpec(st) });
  const tr = _ct(st, sim);
  let boiled = false;
  for (let i = 0; i < 20000 && !tr.done; i++) {
    sim.step(); _ts(tr, st, sim);
    if (tr.boilT !== null && !boiled) { boiled = true; sim.potFell = true; sim.potOn = false; }   // 沸いた直後に鍋を落とす
  }
  const r = _fin(tr, st, sim);
  assert.ok(boiled, '沸いている');
  assert.equal(r.cleared, false);
  assert.equal(r.reason, 'potFell');
  assert.equal(r.reasonName, '鍋が落ちた');
  assert.ok(!sim.events.some(e => e.type === 'clear'), '達成の出来事を出さない');
  assert.ok(sim.events.some(e => e.type === 'boil'), '沸いたの出来事を出す');
});
test('沸いて鍋が載ったまま終われば達成（達成の出来事は終わりに1回）', async () => {
  const { stageById, potOf, potSpec } = await import('../../src/data/stages.js');
  const { createSim } = await import('../../src/core/sim.js');
  const st = stageById('1-2');
  const sim = createSim(st.log, { depth: 1, cuts: [[0, 0, 2], [8, 0, 2], [16, 0, 2]], ...potSpec(st) });
  const tr = _ct(st, sim);
  for (let i = 0; i < 20000 && !tr.done; i++) { sim.step(); _ts(tr, st, sim); }
  const r = _fin(tr, st, sim);
  assert.equal(r.cleared, true);
  const clears = sim.events.filter(e => e.type === 'clear');
  assert.equal(clears.length, 1);
  assert.ok(clears[0].t >= tr.boilT + 2 - 1e-9);
});
test('種火：普通は指定なしと同じ結果、上手は燃え始めが早い（修正⑦）', async () => {
  const { stageById, potOf, potSpec } = await import('../../src/data/stages.js');
  const st = stageById('1-2');
  const spec = { depth: 1, cuts: [[0, 0, 2], [8, 0, 2], [16, 0, 2]], ...potSpec(st) };
  const a = runStage(st, createSim(st.log, spec), { early: true });
  const b = runStage(st, createSim(st.log, spec, { kindling: 'normal' }), { early: true });
  assert.equal(a.metric, b.metric);
  assert.equal(a.maxPower, b.maxPower);
  const s1 = createSim(st.log, spec), s2 = createSim(st.log, spec, { kindling: 'good' });
  for (let i = 0; i < 300; i++) { s1.step(); s2.step(); }   // 30ゲーム秒
  assert.ok(s2.power > s1.power, `上手のほうが火力が高い（${s1.power.toFixed(1)} → ${s2.power.toFixed(1)}）`);
  const c = runStage(st, createSim(st.log, spec, { kindling: 'good' }), { early: true });
  assert.ok(c.cleared && c.metric <= a.metric, `沸くのが同じか早い（${a.metric} → ${c.metric}）`);
});

// 段階B：傾く間・火ばさみ・小枝
const deepStar = () => tplSim(CIRCLE, 'star', 2);
function runUntil(sim, fn, limit = 400) { let seen = 0; while (!sim.ended && sim.t < limit) { sim.step(); for (; seen < sim.events.length; seen++) { const r = fn(sim.events[seen]); if (r) return r; } } return null; }

test('傾く：崩壊の線を下回ってから15ゲーム秒は崩れず、過ぎたら外へ崩れる', () => {
  const sim = deepStar();
  const tl = runUntil(sim, e => e.type === 'tilt' ? e : null);
  assert.ok(tl, '傾く');
  assert.ok(sim.tiltedBlock() && sim.tiltedBlock().cells.length > 0);
  const c = runUntil(sim, e => e.type === 'collapse' ? e : null);
  assert.ok(c && !c.inward);
  assert.ok(c.t - tl.t >= P.tiltTime - 1e-6, `傾いてから ${(c.t - tl.t).toFixed(1)} 秒で崩れた`);
});

test('火ばさみ：傾いたブロックを内側へ倒すと、崩壊に数えず、燃料は中心の熾火の山へ移る', () => {
  const sim = deepStar();
  runUntil(sim, e => e.type === 'tilt');
  assert.equal(sim.tongs(), true);
  const e = sim.events[sim.events.length - 1];
  assert.equal(e.type, 'tongs'); assert.ok(e.moved > 0);
  assert.equal(sim.collapses, 0); assert.equal(sim.fallen, 0);
  assert.ok(sim.pile > 0); assert.equal(sim.tongsLeft, 1);
  // 傾いていないときは押せない（回数も減らない）
  const left = sim.tongsLeft; if (!sim.tiltedBlock()) { assert.equal(sim.tongs(), false); assert.equal(sim.tongsLeft, left); }
  // 熾火の山は燃えて減っていく
  const p0 = sim.pile; for (let k = 0; k < 100; k++) sim.step(); assert.ok(sim.pile < p0);
});

test('火ばさみ：器具を支えるブロックは選ばない（押しても倒せず、器具は落ちない）', () => {
  const st = stageById('1-2');
  const log = makeLog(st.log);
  const sim = createSim(st.log, { depth: 2, cuts: expandCuts(log, templateCuts('star', 0), 2, Infinity), pot: 1600 });
  const tl = runUntil(sim, e => e.type === 'tilt' && e.pot ? e : null);
  assert.ok(tl, '鍋の下のブロックが傾く');
  const tb = sim.tiltedBlock();
  if (!tb) { assert.equal(sim.tongs(), false); assert.equal(sim.tongsLeft, 2); }
  else { assert.equal(sim.tongs(), true); }
  assert.equal(sim.potFell, false);
});

test('小枝：燃焼中に足すと中心があたたまり、続けては足せない・2本まで', () => {
  const a = tplSim(CIRCLE, 'cross'), b = tplSim(CIRCLE, 'cross');
  for (let k = 0; k < 120; k++) { a.step(); b.step(); }
  assert.equal(b.twig(), true); assert.equal(b.twig(), false);
  const sumT = s => { let v = 0; for (let i = 0; i < NN; i++) if (s.kind[i] !== KIND.OUT) v += s.T[i]; return v; };
  for (let k = 0; k < 31; k++) { a.step(); b.step(); }
  assert.ok(sumT(b) > sumT(a), '小枝で温度が上がる');
  assert.equal(b.twig(), true); assert.equal(b.twigLeft, 0); for (let k = 0; k < 31; k++) b.step(); assert.equal(b.twig(), false);
});

test('世話も同じ操作なら同じ結果（ハッシュが一致）', () => {
  const run = () => { const s = deepStar(); let seen = 0, h = [];
    while (!s.ended && s.t < 200) { s.step(); for (; seen < s.events.length; seen++) if (s.events[seen].type === 'tilt') s.tongs(); if (Math.abs(s.t - 50) < 0.05) s.twig(); if (s.steps % 100 === 0) h.push(s.hash()); }
    return h.join(','); };
  assert.equal(run(), run());
});

test('★2：世話なし（小枝を足さない）と、火ばさみを使わずに崩さない', () => {
  const st = stageById('1-3');
  const mk = () => tplSim(st.log, 'cross');
  const r0 = runStage(st, mk());
  const s1 = mk(); const r1 = runStage(st, s1, { tend: true });
  assert.equal(r0.tongs, 0);
  if (r1.tongs > 0 && r1.cleared) assert.equal(r1.stars[1], false);
});

test('★3は火ばさみを使わずに：火ばさみで救った回は★3にならない', () => {
  const st = stageById('1-4');
  let seen = 0;
  for (let rot = 0; rot < 24 && seen < 3; rot++) {
    const log = makeLog(st.log);
    const sim = createSim(st.log, { depth: 2, cuts: expandCuts(log, templateCuts('star', rot), 2, Infinity) });
    const r = runStage(st, sim, { tend: true });
    if (r.tongs > 0) { seen++; assert.equal(r.stars[2], false); }
  }
  assert.ok(seen > 0, '火ばさみを使う回があった');
});

// 段階C：調理器具・出口をふさぐ・標準の深さ
test('器具：焼く面はスキレット（軽く広い）、崩さずには ダッチオーブン（重い）、灯す面は器具なし', async () => {
  const { stageById, potOf, potROf, cookwareOf } = await import('../../src/data/stages.js');
  assert.equal(cookwareOf(stageById('1-2')), 'pot'); assert.equal(potROf(stageById('1-2')), 18);
  assert.equal(cookwareOf(stageById('2-2')), 'skillet'); assert.equal(potROf(stageById('2-2')), 21);
  assert.equal(cookwareOf(stageById('1-4')), 'dutch'); assert.equal(potROf(stageById('1-4')), 20);
  assert.equal(cookwareOf(stageById('1-3')), null); assert.equal(potOf(stageById('2-3')), 0);
  assert.ok(Math.abs(potOf(stageById('2-2')) - 3000 * 0.7) < 1e-9);
  assert.ok(Math.abs(potOf(stageById('1-4')) - 1600 * 1.3) < 1e-9);
  const { potFellName } = await import('../../src/core/eval.js');
  assert.equal(potFellName(stageById('2-2')), 'スキレットが落ちた');
  assert.equal(potFellName(stageById('1-1')), '鍋が落ちた');
});

test('出口をふさぐ：広い器具ほど溝の通気が減り、器具がなければ減らない', () => {
  const run = (pot, potR) => { const log = makeLog(CIRCLE); const s = createSim(CIRCLE, { depth: 1, cuts: expandCuts(log, templateCuts('cross', 0), 2, Infinity), pot, potR }); for (let k = 0; k < 300; k++) s.step(); let v = 0; for (let q = 0; q < s.tp.nSlots; q++) v += s.slotD[q] * s.tp.slotArea[q]; return v; };
  const none = run(0, 0), small = run(1, 11), wide = run(1, 14);
  assert.ok(small < none, `器具で減る（${none.toFixed(2)} → ${small.toFixed(2)}）`);
  assert.ok(wide < small, `広いほど減る（${small.toFixed(2)} → ${wide.toFixed(2)}）`);
});

test('標準の深さは72%（浅い50%・深い85%）', () => {
  assert.deepEqual(DEPTHS, [0.50, 0.72, 0.85]);
});

test('器具はお題を満たしたら下ろす（以後は落ちず、出口もふさがない）', async () => {
  const { stageById, potSpec } = await import('../../src/data/stages.js');
  const st = stageById('2-2'), log = makeLog(st.log);
  const sim = createSim(st.log, { depth: 1, cuts: expandCuts(log, templateCuts('cross', 0), 2, Infinity), ...potSpec(st) });
  const r = runStage(st, sim);
  if (r.cleared) { assert.equal(sim.potOn, false); assert.ok(sim.events.some(e => e.type === 'potLift')); assert.equal(r.reason, null); }
  else assert.ok(!sim.events.some(e => e.type === 'potLift'));
});
