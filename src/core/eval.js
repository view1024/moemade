// 評価（仕様書「評価：星・失敗理由・ヒント」）
import { P, COOKWARE } from './params.js';
import { N, C } from './grid.js';

// 燃やす前の切り方の特徴（ヒントに使う）
export function cutFeatures(sim) {
  const tp = sim.tp;
  let closed = 0, wSum = 0, pSum = 0, centerJoin = false;
  for (let s = 0; s < tp.nSlots; s++) {
    if (tp.slotMouths[s] === 0) closed++;
    const per = tp.slotPerim[s];
    if (per > 0) { wSum += 2 * tp.slotArea[s]; pSum += per; }
    if (tp.slotCenter[s] && tp.slotMouths[s] >= 2) centerJoin = true;
  }
  const ind = sim.indicators();
  return {
    slots: tp.nSlots, closed, meanWidth: pSum > 0 ? wSum / pSum : 0, centerJoin,
    depth: sim.depth, ventLevel: ind.ventLevel, strengthLevel: ind.strengthLevel, vent: ind.vent, strength: ind.strength,
  };
}

export function goalNeedHeat(stage) { return (stage.goal.mult || 1) * P.boilStd; }

export function createTracker(stage, sim) {
  const features = cutFeatures(sim);
  features.goalType = stage.goal.type;
  return {
    features,
    acc: 0, accBand: 0, accAbove: 0, accBelow: 0,
    boilT: null, cleared: false, clearT: null, failed: null, done: false, doneReason: null,
    maxPower: 0, watches: [], seenEvents: 0, collapseHurt: false,
  };
}

// sim.step() のあとに毎回呼ぶ
export function trackStep(tr, stage, sim, opts = {}) {
  if (tr.done) return;
  const g = stage.goal, p = sim.power, dt = P.dt, t = sim.t;
  if (p > tr.maxPower) tr.maxPower = p;
  // 崩壊の影響を見張る
  while (tr.seenEvents < sim.events.length) {
    const e = sim.events[tr.seenEvents++];
    if (e.type === 'collapse') tr.watches.push({ t0: e.t, before: Math.max(e.powerBefore, 1e-9), min: e.powerBefore });
  }
  for (const w of tr.watches) if (t <= w.t0 + 30) { if (p < w.min) w.min = p; if (w.min <= 0.7 * w.before) tr.collapseHurt = true; }

  const low = g.low ?? 0, high = g.high ?? Infinity;
  if (g.type === 'keep' || g.type === 'hold') { if (p >= low) tr.acc += dt; }
  if (g.type === 'band') {
    if (p >= low && p <= high) tr.accBand += dt;
    else if (p > high) tr.accAbove += dt; else tr.accBelow += dt;
  }
  if (g.type === 'boil' || g.type === 'smoke') {
    if (tr.boilT === null && sim.potHeat >= goalNeedHeat(stage)) { tr.boilT = t; sim.events.push({ t, type: 'boil' }); }
  }
  // 失敗の確定
  // 鍋が落ちたら、いつ落ちても失敗（沸いたあとに落ちても。v1.5）
  if (sim.potFell) { tr.failed = 'potFell'; tr.cleared = false; tr.done = true; tr.doneReason = 'goalFail'; return; }
  if (g.type === 'hold' && sim.collapses > 0) { tr.failed = 'collapse'; tr.done = true; tr.doneReason = 'goalFail'; return; }
  if (g.type === 'smoke' && sim.smoke > g.smokeMult * P.smokeStd) { tr.failed = 'smoke'; tr.done = true; tr.doneReason = 'goalFail'; return; }
  // 達成（沸かすお題は、沸いたあと鍋が載ったまま燃え終わったときに決まる）
  const boilType = g.type === 'boil' || g.type === 'smoke';
  if (!tr.cleared && !boilType) {
    let ok = false;
    if (g.type === 'keep' || g.type === 'hold') ok = tr.acc >= g.need;
    else if (g.type === 'band') ok = tr.accBand >= g.need;
    if (ok) {
      tr.cleared = true; tr.clearT = t; sim.events.push({ t, type: 'clear' });
      // 段階C：お題を満たしたら器具を下ろす（以後は落ちず、出口もふさがない。★3のために火は燃え続ける）
      if (sim.potOn) sim.liftPot();
    }
  }
  // 沸かすお題は沸騰の2ゲーム秒後に終わる
  if (boilType && tr.boilT !== null && t >= tr.boilT + 2) {
    tr.cleared = true; tr.clearT = t; sim.events.push({ t, type: 'clear' });
    tr.done = true; tr.doneReason = 'boiled'; return;
  }
  // 沸いたあと、2ゲーム秒たつ前に火が消えた・時間切れ（鍋は載ったまま）も達成
  if (boilType && tr.boilT !== null && (sim.ended || t >= g.limit - 1e-9)) {
    tr.cleared = true; tr.clearT = t; sim.events.push({ t, type: 'clear' });
    tr.done = true; tr.doneReason = 'boiled'; return;
  }
  if (sim.ended) { tr.done = true; tr.doneReason = sim.ended; return; }
  if (t >= g.limit - 1e-9) { tr.done = true; tr.doneReason = 'limit'; return; }
  // 段階C：解けるかどうかだけ知りたいとき（日替わりの確かめ）は、達成した時点で止める
  if (opts.stopOnClear && tr.cleared) { tr.done = true; tr.doneReason = 'clear'; return; }
  // 試算用：結果が決まったら早めに止める
  if (opts.early) {
    const rest = g.limit - t;
    if (g.type === 'keep' || g.type === 'hold') {
      if (!tr.cleared && tr.acc + rest < g.need) { tr.done = true; tr.doneReason = 'limit'; }
    } else if (g.type === 'band') {
      if (!tr.cleared && tr.accBand + rest < g.need) { tr.done = true; tr.doneReason = 'limit'; }
    }
  }
}

export const REASON_NAMES = {
  quit: '途中でやめた', potFell: '鍋が落ちた', collapse: '崩壊', smoke: '煙が多すぎる', damp: '湿気', oxygen: '酸欠', noSpread: '火が移らない',
  burnout: '燃え尽きが早い', tooHot: '火が強すぎる', tooWeak: '火が弱い', lowPower: '火力が足りない', slow: '火が育つのが遅い',
};

function failReason(tr, stage, sim, quit) {
  const g = stage.goal;
  if (quit) return 'quit';
  if (tr.failed) return tr.failed;
  if (tr.collapseHurt) return 'collapse';
  const end = tr.doneReason;
  if (end === 'extinguished') {
    // 長く燃えたあとで消えたなら、燃え尽きと見なす
    if (sim.t >= 60 && sim.remaining <= 0.6) return 'burnout';
    const w = sim.win;
    let mS = 0, mC = 0, aS = 0, aC = 0;
    for (let i = 0; i < 30; i++) { mS += w.mSum[i]; mC += w.mCnt[i]; aS += w.aSum[i]; aC += w.aCnt[i]; }
    if (mC > 0 && mS / mC > 10) return 'damp';
    if (tr.maxPower < 5) return 'noSpread';   // 火が一度も育たなかった
    if (aC > 0 && aS / aC < 0.5) return 'oxygen';
    return 'noSpread';
  }
  if (end === 'burnt') return 'burnout';
  // 時間切れ
  if (g.type === 'band') return tr.accAbove > tr.accBand ? 'tooHot' : 'tooWeak';
  if (g.type === 'keep' || g.type === 'hold') return 'tooWeak';
  return tr.maxPower < 30 ? 'lowPower' : 'slow';
}

function hintFor(reason, f, sim, stage) {
  switch (reason) {
    case 'oxygen':
      if (f.closed > 0) return '外に通じていない切り込みがあります。外周まで切ると空気が入ります。';
      if (f.meanWidth > 0 && f.meanWidth < 1.5) return '溝が細く、空気が通りにくいようです。';
      if (!f.centerJoin) return '切り込みが中心で出会うと、煙突のように空気を引きます。';
      return '空気の通り道が足りません。切り込みを増やすか、深くしてみましょう。';
    case 'potFell': {
      // 段階C：器具の名前で書く
      const nm = stage ? potFellName(stage).replace('が落ちた', '') : '鍋';
      if (f.depth === 2) return `${nm}の重さを支えきれずに崩れました。深く切ったぶん台座が薄くなっています。`;
      return `${nm}の下のブロックが燃えて細くなり、重さを支えきれませんでした。${nm}の下を太く残すか、切り込みを減らしましょう。`;
    }
    case 'collapse': {
      if (f.depth === 2) return '深く切ったぶん、台座が薄くなっています。';
      const c = sim.events.find(e => e.type === 'collapse');
      if (c && blockAngle(c.cells) < 40) return '細く分けたブロックは、根元から燃えて倒れやすくなります。';
      return '中心の熾火が台座を焼き、支えを失いました。中心を通らない切り方もあります。';
    }
    case 'damp':
      if (f.ventLevel === 2) return '溝が多いと熱が逃げて、乾くのが遅くなります。';
      return '湿った丸太は、まず乾かす時間がいります。中心に火を集めると早く乾きます。';
    case 'noSpread': return '火種の熱が丸太に移っていません。中心まで切り込みを入れてみましょう。';
    case 'lowPower': return '火力が足りません。通気を増やしてみましょう。';
    case 'slow': return '火が育つまでに時間がかかっています。中心で溝をつなげると早く強くなります。';
    case 'burnout': return '早く燃え尽きました。切り込みを減らすか、浅くすると長持ちします。';
    case 'tooHot': return '火が強すぎます。溝を細くするか、数を減らしてみましょう。';
    case 'tooWeak': return f.goalType === 'band' ? '火が帯まで届いていません。通気を少しだけ増やしてみましょう。' : '火力が下限を割る時間が長すぎます。通気を少しだけ増やすか、長持ちする切り方にしてみましょう。';
    case 'smoke': return '煙は酸素が足りないところから出ます。溝を外周までつなげて、空気の通り道を増やしましょう。';
  }
  return '';
}

// ブロックの、中心から見た角度の幅（度）
export function blockAngle(cells) {
  if (!cells || !cells.length) return 360;
  const angs = cells.map(i => {
    const x = (i % N) + 0.5 - C, y = ((i / N) | 0) + 0.5 - C;
    let a = Math.atan2(x, -y) * 180 / Math.PI; if (a < 0) a += 360; return a;
  }).sort((p, q) => p - q);
  let maxGap = 0;
  for (let i = 0; i < angs.length; i++) {
    const gap = (i === angs.length - 1 ? angs[0] + 360 : angs[i + 1]) - angs[i];
    if (gap > maxGap) maxGap = gap;
  }
  return 360 - maxGap;
}

export function leftover(sim) {
  if (sim.fuel0 <= 0) return 0;
  return (sim.remaining * sim.fuel0 + sim.fallen * 100 / sim.sp.rho) / sim.fuel0;
}

// 結果をまとめる
export function finish(tr, stage, sim, quit = false) {
  const g = stage.goal;
  const cleared = !quit && tr.cleared && !tr.failed;
  let metricName, metric, better;
  if (g.type === 'boil' || g.type === 'smoke') {
    metricName = g.type === 'smoke' ? 'smoke' : 'boilTime';
    metric = g.type === 'smoke' ? sim.smoke / P.smokeStd : (tr.boilT ?? Infinity);
    better = 'low';
  } else if (g.type === 'keep') { metricName = 'keepTime'; metric = tr.acc; better = 'high'; }
  else if (g.type === 'band') { metricName = 'bandTime'; metric = tr.accBand; better = 'high'; }
  else { metricName = 'leftover'; metric = leftover(sim); better = 'low'; }
  // 段階B：★2「世話なし」＝ふいご・燃焼中の小枝を使わない（火ばさみは数えない）。「崩さない」＝火ばさみを使わずに崩さない
  const noCare = (sim.twigUsed || 0) === 0;   // 修正⑯：ふいごはなくした。世話なし＝燃えている間に小枝を足さない
  const s2 = cleared && (stage.star2 === 'noFuigo' ? noCare : sim.collapses === 0 && (sim.tongsUsed || 0) === 0);
  let s3 = false, toStar3 = null;
  const st3 = stage.star3;
  if (cleared) {
    if (st3.boilWithin !== undefined) { s3 = tr.boilT <= st3.boilWithin; if (!s3) toStar3 = { kind: 'time', value: tr.boilT - st3.boilWithin }; }
    else if (st3.keep !== undefined) { s3 = tr.acc >= st3.keep; if (!s3) toStar3 = { kind: 'time', value: st3.keep - tr.acc }; }
    else if (st3.band !== undefined) { s3 = tr.accBand >= st3.band; if (!s3) toStar3 = { kind: 'time', value: st3.band - tr.accBand }; }
    else if (st3.noFuigo) { s3 = noCare; }
    else if (st3.smoke !== undefined) { s3 = sim.smoke <= st3.smoke * P.smokeStd; if (!s3) toStar3 = { kind: 'smoke', value: sim.smoke / P.smokeStd - st3.smoke }; }
    else if (st3.leftover !== undefined) { const lo = leftover(sim); s3 = lo <= st3.leftover; if (!s3) toStar3 = { kind: 'ratio', value: lo - st3.leftover }; }
    // 段階B：★3は火ばさみを使わずに（火ばさみは崩れを救う手。切り方の工夫で取る★3には数えない）
    if ((sim.tongsUsed || 0) > 0) { if (s3) toStar3 = { kind: 'tongs' }; s3 = false; }
  }
  const reason = cleared ? null : failReason(tr, stage, sim, quit);
  return {
    cleared, stars: [cleared, s2, s3], reason, reasonName: reason ? (reason === 'potFell' ? potFellName(stage) : REASON_NAMES[reason]) : null,
    hint: reason ? hintFor(reason, tr.features, sim, stage) : '',
    metricName, metric, better, toStar3,
    maxPower: tr.maxPower, collapses: sim.collapses, fuigo: sim.fuigoUsed, twig: sim.twigUsed || 0, tongs: sim.tongsUsed || 0, t: sim.t, end: tr.doneReason,
    features: tr.features,
  };
}

// 段階C：器具が落ちたときの理由の名前（鍋が落ちた・スキレットが落ちた・ダッチオーブンが落ちた）
export function potFellName(stage) {
  const t = stage.goal.type, c = stage.cookware !== undefined ? stage.cookware : t === 'band' ? 'skillet' : t === 'hold' ? 'dutch' : 'pot';
  return c === 'pot' || !COOKWARE[c] ? '鍋が落ちた' : `${COOKWARE[c].name}が落ちた`;
}
// 1回燃やして結果を返す（試算・テスト用）。fuigoAt：ふいごを使う時刻の配列。
// tend：世話ありの試算（段階B）。火ばさみは傾き始めて1ゲーム秒後、小枝は火が消えかけて3ゲーム秒たったとき
export function runStage(stage, sim, opts = {}) {
  const tr = createTracker(stage, sim);
  const fu = (opts.fuigoAt || []).slice();
  let weak = 0, seenTilt = 0, tongAt = Infinity;
  while (!tr.done) {
    if (fu.length && sim.t >= fu[0]) { sim.fuigo(); fu.shift(); }
    if (opts.tend) {
      for (; seenTilt < sim.events.length; seenTilt++) { const e = sim.events[seenTilt]; if (e.type === 'tilt' && tongAt === Infinity) tongAt = e.t + 1; }
      if (sim.t >= tongAt - 1e-9) { sim.tongs(); tongAt = Infinity; if (sim.tiltedBlock()) tongAt = sim.t + 1; }
      if (sim.t >= 10 && sim.power < 2 * P.extP) weak += P.dt; else weak = 0;
      if (weak >= 3 && sim.twig()) weak = 0;
    }
    sim.step();
    trackStep(tr, stage, sim, opts);
  }
  return finish(tr, stage, sim);
}
