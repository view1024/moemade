// 燃焼の計算（仕様書「計算モデル」）。画面に触れず、ブラウザと Node の両方で同じ結果になる。
// 計算で使うのは四則・大小比較・Math.sqrt・Math.floor だけ。乱数は使わない。
import { P, SPECIES, DEPTHS } from './params.js';
import { N, NN, C, KIND, makeLog, DIR_X, DIR_Y, SQ, SQN } from './grid.js';
import { carve } from './cut.js';
import { makeTopo, computeTopo } from './topo.js';
import { fnv1a, mulberry32 } from './rng.js';

const OUT = KIND.OUT, WOOD = KIND.WOOD, CHAR = KIND.CHAR, SLOT = KIND.SLOT, KNOT = KIND.KNOT;

function gOf(w) {
  const t = P.gW;
  if (w <= t[0]) return t[1] * (w / t[0]);
  for (let j = 2; j < t.length; j += 2) {
    if (w <= t[j]) {
      const w0 = t[j - 2], g0 = t[j - 1], w1 = t[j], g1 = t[j + 1];
      return g0 + (g1 - g0) * (w - w0) / (w1 - w0);
    }
  }
  return t[t.length - 1];
}

// logDef：丸太の定義。cutSpec = { depth: 0|1|2, cuts: [[a, b, w], ...] }
export function createSim(logDef, cutSpec, opts = {}) {
  const log = makeLog(logDef);
  const sp = SPECIES[logDef.species];
  // 種火の育て方（修正⑦）：'good'（上手に育てた）は種火が少し大きく、長く続く。ふつうは従来どおり
  const good = opts.kindling === 'good';
  const seedR = good ? P.seedR * P.goodSeedR : P.seedR, seedTime = good ? P.seedTime * P.goodSeedTime : P.seedTime;
  const h = DEPTHS[cutSpec.depth ?? 1];
  const b = 1 - h;
  const kind = new Uint8Array(NN);
  for (let i = 0; i < NN; i++) kind[i] = log.inside[i] ? (log.knot[i] ? KNOT : WOOD) : OUT;
  const carved = carve(log, kind, cutSpec.cuts || []);

  const fuel = new Float32Array(NN), moist = new Float32Array(NN);
  let T = new Float32Array(NN), T2 = new Float32Array(NN);
  let base = new Float32Array(NN), base2 = new Float32Array(NN);
  const oxy = new Float32Array(NN), rate = new Float32Array(NN), alpha = new Float32Array(NN);
  const seedW = new Float32Array(NN), potW = new Float32Array(NN), windAdd = new Float32Array(NN), windLoss = new Float32Array(NN);
  const centerMask = new Uint8Array(NN), wobbled = new Uint8Array(NN);
  // 段階B：傾き始めたゲーム時刻（-1＝傾いていない）
  const tilt = new Float32Array(NN).fill(-1);
  const wAcc = new Float32Array(NN), wCnt = new Uint8Array(NN), wallT = new Float32Array(NN), slotLocal = new Float32Array(NN);
  const flameAcc = new Float32Array(NN), flameIn = new Float32Array(NN), flameTmp = new Float32Array(NN);
  const activeSlot = new Int32Array(NN); let nActive = 0;
  const insideList = [];
  // 風
  const wind = logDef.wind && logDef.wind.strength > 0 ? logDef.wind : null;
  const wk = wind ? (((wind.from / 15) | 0) % 24 + 24) % 24 : 0;
  const windFrom = wind ? { x: DIR_X[wk], y: DIR_Y[wk] } : null;
  const wstr = wind ? wind.strength : 0;

  let fuel0 = 0;
  for (let i = 0; i < NN; i++) {
    if (!log.inside[i]) continue;
    insideList.push(i);
    base[i] = 100;
    const x = i % N, y = (i / N) | 0;
    const dx = x + 0.5 - C, dy = y + 0.5 - C;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d <= seedR) seedW[i] = 1 - d / seedR;
    if (d <= P.centerR) centerMask[i] = 1;
    potW[i] = 0.2 + 0.6 * (1 - log.dist[i]);
    if (windFrom) {
      const side = d > 0 ? (dx * windFrom.x + dy * windFrom.y) / d : 0;
      windAdd[i] = side > 0 ? P.oWindUp * wstr : -P.oWindDown * wstr;
      windLoss[i] = side > 0 ? P.windLoss * wstr : 0;
    }
    T[i] = P.Ta;
    const k = kind[i];
    if (k === WOOD || k === KNOT) {
      fuel[i] = 100;
      fuel0 += 100;
      moist[i] = sp.moistOut + (sp.moistIn - sp.moistOut) * (1 - log.dist[i]);
      alpha[i] = k === KNOT ? P.aKnot : P.aWood;
    }
  }
  // 修正⑬：木のむら。丸太ごとに決まった値（同じ丸太・同じ切り方なら同じ結果）。
  // 年輪に沿った濃淡と、数マス大のまだらを重ね、燃える速さ・火のつく温度・水分を少しずつ違える
  const vary = new Float32Array(NN), tOff = new Float32Array(NN);
  {
    const str = JSON.stringify(logDef), cs = new Uint32Array(str.length);
    for (let j = 0; j < str.length; j++) cs[j] = str.charCodeAt(j);
    const rnd = mulberry32(fnv1a([cs]) ^ 0x5bd1e995);
    const G = 6, GN = Math.floor(N / G) + 2;
    const g1 = new Float32Array(GN * GN), g2 = new Float32Array(GN * GN), g3 = new Float32Array(GN * GN);
    for (let j = 0; j < GN * GN; j++) { g1[j] = rnd(); g2[j] = rnd(); g3[j] = rnd(); }
    const ringPh = rnd() * 3, ringK = 0.28 + 0.12 * rnd();
    // 片側が詰まって硬い（偏った年輪）：ゆるやかな片寄り
    let lcx = rnd() * 2 - 1, lsy = rnd() * 2 - 1;
    { const L = Math.sqrt(lcx * lcx + lsy * lsy) || 1; lcx /= L; lsy /= L; }
    const lerp2 = (g, x, y) => {
      const gx = x / G, gy = y / G, ix = Math.floor(gx), iy = Math.floor(gy);
      let fx = gx - ix, fy = gy - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const a = g[iy * GN + ix], b2 = g[iy * GN + ix + 1], c = g[(iy + 1) * GN + ix], d = g[(iy + 1) * GN + ix + 1];
      return a + (b2 - a) * fx + (c - a) * fy + (a - b2 - c + d) * fx * fy;
    };
    for (let i = 0; i < NN; i++) {
      if (!log.inside[i]) continue;
      const x = (i % N) + 0.5, y = ((i / N) | 0) + 0.5, dx = x - C, dy = y - C;
      const rr = Math.sqrt(dx * dx + dy * dy) * ringK + ringPh, fr = rr - Math.floor(rr);
      const ring = fr < 0.5 ? fr * 2 : 2 - fr * 2;      // 年輪の濃淡（三角波）
      const v1 = 0.65 * lerp2(g1, x, y) + 0.35 * ring;
      const lin = (dx * lcx + dy * lsy) / C;
      vary[i] = 1 - P.varyRate + 2 * P.varyRate * v1 + P.varyLin * lin;
      tOff[i] = (lerp2(g2, x, y) - 0.5) * 2 * P.varyTign - lin * P.varyTign * 0.6;
      if (moist[i] > 0) moist[i] *= 1 - P.varyMoist + 2 * P.varyMoist * lerp2(g3, x, y);
    }
  }
  // 通気の揺らぎ：8×8マスの区画ごとに、2.5ゲーム秒ごとの値を直線でつなぐ（風のいたずら）
  const regOf = new Uint8Array(NN);
  for (let i = 0; i < NN; i++) regOf[i] = ((((i / N) | 0) >> 3) << 3) + ((i % N) >> 3);
  const gustR = new Float32Array(64);
  const gustSeed = (fnv1a([Uint32Array.from(JSON.stringify(logDef), (ch) => ch.charCodeAt(0))]) ^ 0x27d4eb2d) >>> 0;
  function hashU(a, b2) {
    let h2 = (gustSeed ^ Math.imul(a, 0x9e3779b1) ^ Math.imul(b2, 0x85ebca77)) >>> 0;
    h2 = Math.imul(h2 ^ (h2 >>> 16), 0x7feb352d) >>> 0; h2 = Math.imul(h2 ^ (h2 >>> 15), 0x846ca68b) >>> 0;
    return ((h2 ^ (h2 >>> 16)) >>> 0) / 4294967296;
  }
  function updateGust(t) {
    const u = t / P.gustPeriod, k = Math.floor(u), f = u - k;
    for (let r = 0; r < 64; r++) {
      const a = hashU(r, k), c = hashU(r, k + 1);
      gustR[r] = 1 + P.gustAmp * (2 * (a + (c - a) * f) - 1);
    }
  }
  const insideArr = Int32Array.from(insideList);
  // 丸太の外の台座は、計算で「燃えた」と見なさないよう100のままにしておく
  for (let i = 0; i < NN; i++) if (!log.inside[i]) { base[i] = 100; base2[i] = 100; }
  const cxA = new Float32Array(NN), cyA = new Float32Array(NN);
  for (let i = 0; i < NN; i++) { cxA[i] = (i % N) + 0.5; cyA[i] = ((i / N) | 0) + 0.5; }
  const SPS = Math.round(1 / P.dt); // 1ゲーム秒のステップ数

  const tp = makeTopo();
  computeTopo(tp, kind, windFrom);
  const maxS = NN;
  const slotTs = new Float64Array(maxS), slotTc = new Float64Array(maxS);
  const slotD = new Float64Array(maxS), slotR = new Float64Array(maxS), slotTbar = new Float64Array(maxS), covCnt = new Float64Array(maxS);
  let covDirty = true;
  const slotRate = new Float64Array(maxS);
  const bF = new Float64Array(maxS), bFx = new Float64Array(maxS), bFy = new Float64Array(maxS);
  const bSup = new Float64Array(maxS), bSx = new Float64Array(maxS), bSy = new Float64Array(maxS), bSq = new Float64Array(maxS);
  const bCnt = new Float64Array(maxS), bWob = new Uint8Array(maxS), bStab = new Float64Array(maxS);
  // 鍋：鍋の下にあるマスの数（ブロックごと）と、きしみを知らせたか
  const bPot = new Float64Array(maxS), creaked = new Uint8Array(NN), bCrk = new Uint8Array(maxS), bTl = new Float64Array(maxS);
  // 知らせの線：ブロックのはじめの安定度 s0 から見て、余裕（s0 − 1.0）の4割を失ったらきしみ、7割でぐらつき。
  // 鍋のない丸太（はじめの余裕が大きい）では仕様の 1.6 と 1.3 のまま。崩壊の線 1.0 は変えない
  const s0 = new Float32Array(NN), bS0 = new Float64Array(maxS), bThW = new Float64Array(maxS), bThC = new Float64Array(maxS);
  let s0set = false;
  const potOn = (cutSpec.pot || 0) > 0;
  const potMass = (cutSpec.pot || 0) * P.potScale;
  const potMask = new Uint8Array(NN), potRad = cutSpec.potR || P.potR;
  if (potOn) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const dx = x + 0.5 - C, dy = y + 0.5 - C; if (dx * dx + dy * dy <= potRad * potRad) potMask[y * N + x] = 1; }

  const sim = {
    log, sp, kind, fuel, moist, oxy, rate, alpha, tp, h, b, wobbled, tilt,
    get T() { return T; }, get base() { return base; },
    t: 0, steps: 0, power: 0, powerRaw: 0, potHeat: 0, smoke: 0, steam: 0,
    remaining: 1, fallen: 0, ended: null, topoDirty: false,
    fuelUsed: carved.used, knotHits: carved.knots, depth: cutSpec.depth ?? 1,
    events: [], fuigoLeft: 3, fuigoUntil: -1, fuigoUsed: 0,
    tongsLeft: opts.tongs ?? P.tongsN, tongsUsed: 0, twigLeft: opts.twigs ?? P.twigN, twigUntil: -1, twigUsed: 0, pile: 0, tilts: 0,
    lowTime: 0, history: { power: [], pot: [], smoke: [] }, potOn, potFell: false,
    secAcc: 0, secN: 0,
    win: { aSum: new Float64Array(30), aCnt: new Float64Array(30), mSum: new Float64Array(30), mCnt: new Float64Array(30) },
    snapshots: opts.record ? [] : null,
    stabMin: Infinity, collapses: 0, wobbles: 0, blockStab: bStab, blockWobbleAt: bThW, blockCreakAt: bThC,
    fuel0, windFrom, wstr,
    slotD, slotTbar, slotR, slotLocal, flameIn,
  };

  sim.fuigo = function () {
    if (sim.fuigoLeft <= 0 || sim.t < sim.fuigoUntil || sim.ended) return false;
    sim.fuigoLeft--; sim.fuigoUsed++;
    sim.fuigoUntil = sim.t + P.fuigoTime;
    sim.events.push({ t: sim.t, type: 'fuigo' });
    return true;
  };

  // 段階B：小枝を足す（種火の範囲を twigTime ゲーム秒あたためる）
  sim.twig = function () {
    if (sim.twigLeft <= 0 || sim.t < sim.twigUntil || sim.ended) return false;
    sim.twigLeft--; sim.twigUsed++;
    sim.twigUntil = sim.t + P.twigTime;
    sim.events.push({ t: sim.t, type: 'twig' });
    return true;
  };
  // いちばん早く傾き始めたブロック（{ q, cells, start }。なければ null）
  // 段階C：器具を支えているブロックは選ばない（火ばさみで倒すと器具が落ちるので、押せないようにする）
  sim.tiltedBlock = function () {
    if (sim.topoDirty) { computeTopo(tp, kind, windFrom); covDirty = true; sim.topoDirty = false; }
    const bid = tp.blockId, sol = tp.solid, nSol = tp.nSolid;
    const potQ = new Set();
    if (sim.potOn) for (let j = 0; j < nSol; j++) { const i = sol[j], k = kind[i]; if (potMask[i] && k !== SLOT && k !== OUT) potQ.add(bid[i]); }
    let best = Infinity, bq = -1;
    for (let j = 0; j < nSol; j++) {
      const i = sol[j], k = kind[i];
      if (k === SLOT || k === OUT || tilt[i] < 0) continue;
      const q = bid[i];
      if (potQ.has(q)) continue;
      if (tilt[i] < best || (tilt[i] === best && q < bq)) { best = tilt[i]; bq = q; }
    }
    if (bq < 0) return null;
    const cells = [];
    for (let j = 0; j < nSol; j++) { const i = sol[j], k = kind[i]; if (bid[i] === bq && k !== SLOT && k !== OUT) cells.push(i); }
    return { q: bq, cells, start: best };
  };
  // 段階B：火ばさみ。傾いたブロックを内側へ倒す。燃料は中心の台座へ熾火の山として移る（落ちた量に入れない）
  sim.tongs = function () {
    if (sim.tongsLeft <= 0 || sim.ended) return false;
    const tb = sim.tiltedBlock();
    if (!tb) return false;
    let moved = 0, fx = 0, fy = 0, fw = 0, potHit = false;
    for (const i of tb.cells) {
      const w = fuel[i] + 1; fx += (i % N + 0.5) * w; fy += (((i / N) | 0) + 0.5) * w; fw += w;
      moved += fuel[i];
      if (potMask[i]) potHit = true;
      kind[i] = OUT; fuel[i] = 0; rate[i] = 0; tilt[i] = -1;
    }
    sim.pile += moved; sim.tongsLeft--; sim.tongsUsed++; sim.topoDirty = true;
    const potFell = sim.potOn && potHit;
    if (potFell) { sim.potOn = false; sim.potFell = true; }
    sim.events.push({ t: sim.t, type: 'tongs', cells: tb.cells, gx: fx / fw, gy: fy / fw, moved, potFell });
    return true;
  };

  // 修正⑯：育った火（最大火力が smolderFrom 以上）は、面が終わったあとも消えずに熾火で燃え尽きるまで続ける
  sim.startSmolder = function (peak) {
    if ((peak ?? 0) < P.smolderFrom || sim.remaining < P.burntOut) return false;
    sim.smolder = true; sim.lowTime = 0;
    if (sim.ended === 'extinguished') sim.ended = null;
    return true;
  };
  // 段階C：器具を下ろす（お題を満たしたとき）
  sim.liftPot = function () {
    if (!sim.potOn) return false;
    sim.potOn = false; sim.potLifted = true;
    sim.events.push({ t: sim.t, type: 'potLift' });
    return true;
  };

  sim.hash = function () {
    return fnv1a([new Uint32Array(fuel.buffer), new Uint32Array(T.buffer), new Uint32Array(kind.buffer), new Uint32Array(base.buffer)]);
  };

  // 壁の温度を集め、溝ごとの通気と、溝の中の空気の温度を求める（T は前の値）
  // fixedT を与えると壁の温度をその値と仮定する（めやす用）
  function computeSlots(fixedT) {
    const ns = tp.nSlots, sid = tp.slotId, sc = tp.slotCells, nsc = tp.nSlotCells;
    const sol = tp.solid, nSol = tp.nSolid;
    for (let s = 0; s < ns; s++) { slotTs[s] = 0; slotTc[s] = 0; }
    for (let j = 0; j < nsc; j++) { const n = sc[j]; wAcc[n] = 0; wCnt[n] = 0; }
    for (let j = 0; j < nSol; j++) {
      const i = sol[j];
      const k = kind[i];
      if (k === SLOT || k === OUT) continue;
      const Ti = T[i], T2i = Ti * Ti;
      let n = i - 1;
      if (kind[n] === SLOT) { const s = sid[n]; if (s >= 0) { slotTs[s] += T2i; slotTc[s] += Ti; wAcc[n] += Ti; wCnt[n]++; } }
      n = i + 1;
      if (kind[n] === SLOT) { const s = sid[n]; if (s >= 0) { slotTs[s] += T2i; slotTc[s] += Ti; wAcc[n] += Ti; wCnt[n]++; } }
      n = i - N;
      if (kind[n] === SLOT) { const s = sid[n]; if (s >= 0) { slotTs[s] += T2i; slotTc[s] += Ti; wAcc[n] += Ti; wCnt[n]++; } }
      n = i + N;
      if (kind[n] === SLOT) { const s = sid[n]; if (s >= 0) { slotTs[s] += T2i; slotTc[s] += Ti; wAcc[n] += Ti; wCnt[n]++; } }
    }
    const fu = sim.t < sim.fuigoUntil ? P.fuigoD : 0;
    // 覆い率は溝の形が変わったときだけ数え直す
    if (sim.potOn && covDirty) { covDirty = false; covCnt.fill(0, 0, ns); for (let j = 0; j < nsc; j++) { const i = sc[j]; if (potMask[i]) { const s = sid[i]; if (s >= 0) covCnt[s]++; } } }
    const Ta = P.Ta;
    for (let s = 0; s < ns; s++) {
      // 熱い壁ほど重く数える平均（ΣT²/ΣT）。長い溝の冷たい端で、中心の通気が薄まらないようにする
      const Tb = fixedT !== undefined ? fixedT : (slotTc[s] > 0 ? slotTs[s] / slotTc[s] : Ta);
      slotTbar[s] = Tb;
      const per = tp.slotPerim[s];
      const w = per > 0 ? 2 * tp.slotArea[s] / per : 4;
      let o = 0.3 + 0.35 * tp.slotMouths[s];
      if (o > 1) o = 1;
      o += P.windMouth * tp.slotWindMouths[s] * wstr;
      let D = P.kd * h * ((Tb - Ta) / (Tb + 273)) * gOf(w) * o + fu;
      // 段階C：器具が上の出口をふさぐ（器具の下にある溝のマスの割合だけ通気が減る）
      if (sim.potOn && tp.slotArea[s] > 0) D *= 1 - P.potBlock * covCnt[s] / tp.slotArea[s];
      if (D < 0) D = 0; else if (D > 1) D = 1;
      slotD[s] = D;
      slotR[s] = w < 1 ? 1 : 1 / (1 + 0.5 * (w - 1));
    }
    // 溝の中の空気の温度：その場所の壁と、となりの溝マス（向かいの壁）の平均
    nActive = 0;
    for (let j = 0; j < nsc; j++) {
      const n = sc[j];
      if (wCnt[n] > 0) { wallT[n] = wAcc[n] / wCnt[n]; activeSlot[nActive++] = n; } else { wallT[n] = -1; flameIn[n] = 0; flameAcc[n] = 0; }
    }
    for (let j = 0; j < nsc; j++) {
      const n = sc[j];
      let s = 0, c = 0, v;
      v = wallT[n]; if (v >= 0) { s += v; c++; }
      if (kind[n - 1] === SLOT) { v = wallT[n - 1]; if (v >= 0) { s += v; c++; } }
      if (kind[n + 1] === SLOT) { v = wallT[n + 1]; if (v >= 0) { s += v; c++; } }
      if (kind[n - N] === SLOT) { v = wallT[n - N]; if (v >= 0) { s += v; c++; } }
      if (kind[n + N] === SLOT) { v = wallT[n + N]; if (v >= 0) { s += v; c++; } }
      slotLocal[n] = c > 0 ? s / c : Ta;
    }
  }

  // 炎の熱を溝に沿って広げ、壁1マスあたりの受け取りにする
  function spreadFlame() {
    // 壁に接する溝マスだけで広げる（真ん中の空いた所には炎の熱は届かない）
    const sc = activeSlot, nsc = nActive;
    for (let pass = 0; pass < P.flamePasses; pass++) {
      for (let j = 0; j < nsc; j++) {
        const n = sc[j];
        // 斜めのとなりも 1/√2 の重みで数える（斜めの溝でも炎が同じ速さで広がるように）
        let s = 0, c = 0;
        if (kind[n - 1] === SLOT) { s += flameAcc[n - 1]; c++; }
        if (kind[n + 1] === SLOT) { s += flameAcc[n + 1]; c++; }
        if (kind[n - N] === SLOT) { s += flameAcc[n - N]; c++; }
        if (kind[n + N] === SLOT) { s += flameAcc[n + N]; c++; }
        const dw = 0.7071067811865476;
        if (kind[n - N - 1] === SLOT) { s += dw * flameAcc[n - N - 1]; c += dw; }
        if (kind[n - N + 1] === SLOT) { s += dw * flameAcc[n - N + 1]; c += dw; }
        if (kind[n + N - 1] === SLOT) { s += dw * flameAcc[n + N - 1]; c += dw; }
        if (kind[n + N + 1] === SLOT) { s += dw * flameAcc[n + N + 1]; c += dw; }
        flameTmp[n] = c > 0 ? 0.5 * flameAcc[n] + 0.5 * s / c : flameAcc[n];
      }
      for (let j = 0; j < nsc; j++) { const n = sc[j]; flameAcc[n] = flameTmp[n]; }
    }
    for (let j = 0; j < nsc; j++) {
      const n = sc[j];
      flameIn[n] = wCnt[n] > 0 ? flameAcc[n] / wCnt[n] : 0;
      flameAcc[n] = 0;
    }
  }

  // めやす（燃やす前の見込み）
  sim.indicators = function () {
    computeSlots(600);
    let V = 0;
    for (let s = 0; s < tp.nSlots; s++) V += slotD[s] * tp.slotPerim[s];
    V /= 160;
    let S = Infinity;
    const base0 = P.K * sp.sigma * b / sp.rho;
    // 鍋が載る面では、鍋の下の面積の割合で鍋の重さを分けて足す
    const under = new Float64Array(tp.nBlocks);
    let uSum = 0;
    if (potOn) for (let i = 0; i < NN; i++) { const q = tp.blockId[i]; if (q >= 0 && potMask[i] && kind[i] !== SLOT && kind[i] !== OUT && tp.blockSize[q] >= P.minBlock) { under[q]++; uSum++; } }
    for (let k = 0; k < tp.nBlocks; k++) {
      const n = tp.blockSize[k];
      if (n < P.minBlock) continue;
      const m = sp.rho * n + (uSum > 0 ? potMass * under[k] / uSum : 0);
      const v = base0 * sp.rho * n / m * Math.min(1, n / 250);
      if (v < S) S = v;
    }
    if (S === Infinity) S = 0;
    computeSlots();
    return { vent: V, strength: S, ventLevel: V < 0.35 ? 0 : V < 0.7 ? 1 : 2, strengthLevel: S < 1.8 ? 0 : S < 2.6 ? 1 : 2 };
  };

  const toChar = new Int32Array(NN), toSlot = new Int32Array(NN);

  // 修正⑫：最後まで燃やすとき（結果が決まったあとの見るための続き）だけ使う。くさび（ブロック q）を崩す。
  // 通常のプレイと自動試算では呼ばないので、結果と計算の一致には関わらない
  sim.dropBlock = function (q, inward = false) {
    if (sim.topoDirty) { computeTopo(tp, kind, windFrom); covDirty = true; sim.topoDirty = false; }
    if (q < 0) return false;   // つながりを数え直すだけ
    const bid = tp.blockId, sol = tp.solid, nSol = tp.nSolid;
    const cells = [];
    for (let j = 0; j < nSol; j++) { const i = sol[j]; if (bid[i] === q && kind[i] !== SLOT && kind[i] !== OUT) cells.push(i); }
    return sim.dropCells(cells, inward);
  };
  // 修正⑬：かけら（マスの集まり）を崩す。最後まで燃やすときだけ使う
  sim.dropCells = function (cells, inward = false) {
    const got = [];
    let fallen = 0, fx = 0, fy = 0, fw = 0;
    for (const i of cells) {
      const k = kind[i];
      if (k === SLOT || k === OUT) continue;
      got.push(i);
      const w = fuel[i] + 1; fx += (i % N + 0.5) * w; fy += (((i / N) | 0) + 0.5) * w; fw += w;
      fallen += sp.rho * fuel[i] / 100;
      kind[i] = OUT; fuel[i] = 0; rate[i] = 0;
    }
    if (!got.length) return false;
    sim.fallen += fallen; sim.collapses++; sim.topoDirty = true;
    sim.events.push({ t: sim.t, type: 'collapse', cells: got, gx: fx / fw, gy: fy / fw, fallen, powerBefore: sim.power, potFell: false, inward, crumb: true });
    return true;
  };

  // 修正⑫：最後まで燃やしたあと、崩れずに残った小さな欠片を消す（見るためだけ）
  sim.clearRest = function () {
    let n = 0;
    for (let i = 0; i < NN; i++) if (log.inside[i] && kind[i] !== OUT && kind[i] !== SLOT) { kind[i] = OUT; fuel[i] = 0; rate[i] = 0; n++; }
    if (n) sim.topoDirty = true;
    return n;
  };

  sim.step = function () {
    if (sim.ended) return;
    const dt = P.dt;
    if (sim.topoDirty) { computeTopo(tp, kind, windFrom); covDirty = true; sim.topoDirty = false; }
    computeSlots();
    const sid = tp.slotId, bid = tp.blockId, sol = tp.solid, nSol = tp.nSolid, nb = tp.nBlocks;
    const Ta = P.Ta, Tign0 = sp.Tign, ks = P.ksBase * sp.spread, E = sp.E, tMax = P.tMax;
    updateGust(sim.t);
    const oOut = P.oOut + (sim.t < sim.fuigoUntil ? P.fuigoOut : 0);
    const oSB = P.oSlotBase, oSD = P.oSlotD;
    const beta = P.beta, kSlot = P.kSlot, kOutC = P.kOut, fFl = P.fFlame;
    const seedOn = sim.t < seedTime, hSeed = P.hSeed, seedTemp = P.seedTemp;
    const twigOn = sim.t < sim.twigUntil, hTwig = P.hTwig;
    const smold = !!sim.smolder, smT = P.smolderT, hSm = P.hSmolder;
    let pileF = sim.pile / P.pileRef; if (pileF > 1) pileF = 1;
    const hPileF = P.hPile * pileF, pileTemp = P.pileTemp;
    const kW = P.kWood, kC = P.kChar, kK = P.kKnot, nW = P.oNeedWood, nC = P.oNeedChar, smP = P.smokeP;
    const evap = P.evap, charAt = P.charAt, supMin = P.supportMin;
    let Qsum = 0, pot = 0, smk = 0, stm = 0, fsum = 0, aS = 0, aC = 0, mS = 0, mC = 0;
    let nChar = 0, nSlot = 0;
    for (let q = 0; q < tp.nSlots; q++) slotRate[q] = 0;
    for (let q = 0; q < nb; q++) { bF[q] = 0; bFx[q] = 0; bFy[q] = 0; bSup[q] = 0; bSx[q] = 0; bSy[q] = 0; bSq[q] = 0; bCnt[q] = 0; bWob[q] = 0; bPot[q] = 0; bCrk[q] = 0; bS0[q] = Infinity; bTl[q] = Infinity; }

    for (let j = 0; j < nSol; j++) {
      const i = sol[j];
      const k = kind[i];
      if (k === SLOT || k === OUT) continue;
      const T0 = T[i], ai = alpha[i] * dt;
      let O = 0, nOut = 0, s1 = -1, s2 = -1, cond = 0, Tl = 0, nl = 0, fin = 0;
      for (let t = 0; t < 4; t++) {
        const n = t === 0 ? i - 1 : t === 1 ? i + 1 : t === 2 ? i - N : i + N;
        const kn = kind[n];
        if (kn === OUT) { O += (oOut + windAdd[i]) * gustR[regOf[i]]; nOut++; }
        else if (kn === SLOT) {
          const s = sid[n];
          if (s >= 0) {
            O += oSB + oSD * slotD[s] * gustR[regOf[n]];
            Tl += slotLocal[n]; nl++;
            fin += flameIn[n] * slotR[s];
            if (s1 < 0) s1 = s; else if (s !== s1 && s2 < 0) s2 = s;
          }
        } else {
          const an = alpha[n] * dt;
          cond += (an < ai ? an : ai) * (T[n] - T0);
        }
      }
      // 向きによる差を消す：酸素は開いた面1つあたりの平均、燃える速さと熱のやりとりは √（開いた面の数）倍
      const nAir = nOut + nl;
      const ex = SQ[nAir];
      if (nAir > 0) O /= nAir;
      // 炎から受け取る熱（fin）は溝の側で配り分け済みなので、ここでは割り戻さない
      if (O > 1) O = 1; else if (O < 0) O = 0;
      oxy[i] = O;
      // 燃焼
      let r = 0, p = 0, f = fuel[i];
      const m0 = moist[i];
      const Tign = Tign0 + tOff[i];
      if (m0 <= 0 && T0 >= Tign) {
        let phi = (T0 - Tign) / 300; if (phi > 1) phi = 1;
        const need = k === CHAR ? nC : nW;
        let a = O / need; if (a > 1) a = 1;
        const kap = k === WOOD ? kW : k === CHAR ? kC : kK;
        r = ks * kap * phi * a * ex * vary[i];
        p = smP * ks * kap * phi * (1 - a) * ex;
        f -= (r + p) * dt;
        if (f < 0) f = 0;
        aS += a; aC++;
      }
      const Q = r * E;
      // 熱：溝に面していれば、熱の一部を溝の中の炎に渡す（次のステップで溝に沿って広がる）
      let keep = Q;
      if (nl > 0 && Q > 0) {
        const give = fFl * Q;
        keep = Q - give;
        const per = give / nl;
        if (kind[i - 1] === SLOT) flameAcc[i - 1] += per;
        if (kind[i + 1] === SLOT) flameAcc[i + 1] += per;
        if (kind[i - N] === SLOT) flameAcc[i - N] += per;
        if (kind[i + N] === SLOT) flameAcc[i + N] += per;
      }
      let dT = (keep + fin) * dt + cond;
      if (nl > 0) {
        const sq = SQ[nl];
        dT += beta * slotR[s1] * (Tl / nl - T0) * dt * sq;
        dT -= kSlot * (0.3 + slotD[s1]) * (T0 - Ta) * dt * sq;
      }
      if (nOut > 0) dT -= kOutC * (1 + windLoss[i]) * (T0 - Ta) * dt * SQ[nOut];
      if (seedOn) dT += hSeed * seedW[i] * (seedTemp - T0) * dt;
      // 小枝と熾火の山は熱を足すだけ（目標より熱いマスは冷やさない）
      if (twigOn && T0 < seedTemp) dT += hTwig * seedW[i] * (seedTemp - T0) * dt;
      // 修正⑯：熾火（面が終わったあとだけ）。空気に触れていて燃え始めたマスは冷えきらず、少しずつ燃え進む
      if (smold && nAir > 0 && f > 0) { const tg = f < 97 ? smT : smT * 0.85; if (T0 < tg) dT += hSm * (tg - T0) * dt; }
      if (hPileF > 0 && T0 < pileTemp) dT += hPileF * seedW[i] * (pileTemp - T0) * dt;
      let Tn = T0 + dT;
      if (Tn < Ta) Tn = Ta; else if (Tn > tMax) Tn = tMax;
      // 水分
      if (m0 > 0) {
        if (Tn > 100) {
          const e = Tn - 100;
          let m = m0 - evap * e; if (m < 0) m = 0;
          moist[i] = m; Tn = 100; stm += e;
          mS += m0; mC++;   // 熱せられて乾きかけている壁の水分（失敗理由「湿気」の判定に使う）
        }
      }
      T2[i] = Tn;
      fuel[i] = f;
      rate[i] = r;
      Qsum += Q; pot += Q * potW[i]; smk += (p + 0.05 * r) * dt;
      if (r > 0 && s1 >= 0) { slotRate[s1] += r; if (s2 >= 0) slotRate[s2] += r; }
      fsum += f;
      if (f <= 0) toSlot[nSlot++] = i;
      else if (k === WOOD && f < charAt) toChar[nChar++] = i;
      // ブロックの集計（台座は前のステップの値）
      const q = bid[i];
      const x = cxA[i], y = cyA[i];
      bF[q] += f; bFx[q] += f * x; bFy[q] += f * y; bCnt[q]++;
      if (potMask[i] && sim.potOn) bPot[q]++;
      if (wobbled[i]) bWob[q] = 1;
      if (creaked[i]) bCrk[q] = 1;
      if (tilt[i] >= 0 && tilt[i] < bTl[q]) bTl[q] = tilt[i];
      if (s0set && s0[i] < bS0[q]) bS0[q] = s0[i];
      if (base[i] >= supMin) { bSup[q]++; bSx[q] += x; bSy[q] += y; bSq[q] += x * x + y * y; }
    }
    for (let j = 0; j < nSol; j++) { const i = sol[j]; T[i] = T2[i]; }
    spreadFlame();
    for (let j = 0; j < nChar; j++) { const i = toChar[j]; kind[i] = CHAR; alpha[i] = P.aChar; }
    for (let j = 0; j < nSlot; j++) { const i = toSlot[j]; kind[i] = SLOT; rate[i] = 0; }
    if (nSlot > 0) sim.topoDirty = true;

    // 台座
    const bScale = b / 0.33;
    const kb = P.kb * sp.spread, kb2 = P.kb2 * sp.spread, eRef = P.emberRef, cEm = P.centerEmber;
    const ia = insideArr, nIn = ia.length, inside = log.inside;
    for (let j = 0; j < nIn; j++) {
      const i = ia[j];
      const k = kind[i];
      let v = base[i];
      if (k === OUT || v <= 0) { base2[i] = v; continue; }
      if (k === SLOT) {
        // 溝に落ちた熾火：その溝の壁の燃える速さの和を溝のマス数で割った量
        const q = sid[i];
        let em = q >= 0 && tp.slotArea[q] > 0 ? slotRate[q] / tp.slotArea[q] / eRef : 0;
        if (em > 1) em = 1;
        if (em > 0 && centerMask[i]) em += cEm;
        v -= kb * em * dt / bScale;
      } else {
        let low = 0;
        if (base[i - 1] < 50) low++;
        if (base[i + 1] < 50) low++;
        if (base[i - N] < 50) low++;
        if (base[i + N] < 50) low++;
        v -= (kb2 * (low / 4) + 0.3 * rate[i] / 8) * dt / bScale;
      }
      base2[i] = v < 0 ? 0 : v;
    }
    { const tmp = base; base = base2; base2 = tmp; }

    // 崩壊の判定
    let worst = -1, worstS = Infinity;
    const Kb = P.K * sp.sigma * b;
    let potSum = 0;
    if (sim.potOn) for (let q = 0; q < nb; q++) if (bCnt[q] >= P.minBlock && bF[q] > 0) potSum += bPot[q];
    for (let q = 0; q < nb; q++) {
      if (bCnt[q] < P.minBlock || bF[q] <= 0) { bStab[q] = Infinity; continue; }
      // ブロックの重さ＋鍋の重さのうち、このブロックが支える分
      const M = sp.rho * bF[q] / 100 + (potSum > 0 ? potMass * bPot[q] / potSum : 0);
      let st = 0;
      if (bSup[q] > 0) {
        const px = bSx[q] / bSup[q], py = bSy[q] / bSup[q];
        let s2v = bSq[q] / bSup[q] - (px * px + py * py);
        if (s2v < 4) s2v = 4;
        const gx = bFx[q] / bF[q], gy = bFy[q] / bF[q];
        const lam = Math.sqrt(((gx - px) * (gx - px) + (gy - py) * (gy - py)) / s2v);
        let pen = lam - P.leanGrace; if (pen < 0) pen = 0; else if (pen > 1) pen = 1;
        st = Kb * (bSup[q] / M) * (1 - pen);
      }
      bStab[q] = st;
      if (st < sim.stabMin) sim.stabMin = st;
      const m0 = s0set ? bS0[q] : st;
      const thW = Math.min(P.wobble, P.collapse + 0.3 * (m0 - P.collapse)), thC = Math.min(P.creakAt, P.collapse + 0.6 * (m0 - P.collapse));
      bThW[q] = thW; bThC[q] = thC;
      // きしみ：安定度が creakAt を初めて下回ったブロック（音と小さな揺れで知らせる。計算には関わらない）
      if (st < thC && !bCrk[q]) {
        for (let j = 0; j < nSol; j++) { const i = sol[j]; if (bid[i] === q && kind[i] !== SLOT && kind[i] !== OUT) creaked[i] = 1; }
        sim.events.push({ t: sim.t, type: 'creak', block: q, gx: bFx[q] / bF[q], gy: bFy[q] / bF[q] });
      }
      if (st < thW && !bWob[q]) {
        for (let j = 0; j < nSol; j++) { const i = sol[j]; if (bid[i] === q && kind[i] !== SLOT && kind[i] !== OUT) wobbled[i] = 1; }
        sim.wobbles++;
        sim.events.push({ t: sim.t, type: 'wobble', block: q, gx: bFx[q] / bF[q], gy: bFy[q] / bF[q] });
      }
      // 段階B：崩壊の線を下回ったら、すぐには崩れず tiltTime ゲーム秒傾く。過ぎたら外へ崩れる（いちばん早く傾いたものから1つ）
      if (st < P.collapse && bTl[q] === Infinity) {
        for (let j = 0; j < nSol; j++) { const i = sol[j]; if (bid[i] === q && kind[i] !== SLOT && kind[i] !== OUT) tilt[i] = sim.t; }
        bTl[q] = sim.t; sim.tilts++;
        sim.events.push({ t: sim.t, type: 'tilt', block: q, gx: bFx[q] / bF[q], gy: bFy[q] / bF[q], until: sim.t + P.tiltTime, pot: bPot[q] > 0 });
      }
      if (bTl[q] !== Infinity && sim.t - bTl[q] >= P.tiltTime - 1e-6 && bTl[q] < worstS) { worstS = bTl[q]; worst = q; }
    }
    if (!s0set) { for (let j = 0; j < nSol; j++) { const i = sol[j]; const q = bid[i]; s0[i] = q >= 0 && q < nb ? bStab[q] : Infinity; } s0set = true; }
    if (worst >= 0) {
      const cells = [];
      let fallen = 0;
      for (let j = 0; j < nSol; j++) {
        const i = sol[j];
        if (bid[i] !== worst) continue;
        const k = kind[i];
        if (k === SLOT || k === OUT) continue;
        cells.push(i);
        fallen += sp.rho * fuel[i] / 100;
        fsum -= fuel[i];
        kind[i] = OUT; fuel[i] = 0; rate[i] = 0; tilt[i] = -1;
      }
      sim.fallen += fallen;
      sim.collapses++;
      sim.topoDirty = true;
      // 鍋を支えていたブロックが崩れたら、鍋が落ちる
      const potFell = sim.potOn && bPot[worst] > 0;
      if (potFell) { sim.potOn = false; sim.potFell = true; }
      sim.events.push({ t: sim.t, type: 'collapse', cells, gx: bFx[worst] / bF[worst], gy: bFy[worst] / bF[worst], fallen, powerBefore: sim.power, potFell });
    }

    // 段階B：中心の熾火の山（火ばさみで倒した分）
    if (sim.pile > 0) {
      const burn = sim.pile * P.pileK * dt, Qp = sim.pile * P.pileK * sp.E;
      sim.pile -= burn; if (sim.pile < 1) sim.pile = 0;
      Qsum += Qp; pot += Qp * P.pilePot; smk += 0.05 * burn; fsum += sim.pile;
    }
    // 集計
    sim.powerRaw = Qsum;
    let pw = 100 * Qsum / P.Pref; if (pw > 100) pw = 100;
    sim.power = pw;
    if (!sim.potFell) sim.potHeat += pot * dt;
    sim.smoke += smk;
    sim.steam = stm;
    sim.remaining = sim.fuel0 > 0 ? fsum / sim.fuel0 : 0;
    sim.t += dt; sim.steps++;
    // 失敗理由のための直近30秒
    const sec = Math.floor(sim.t) % 30;
    const w = sim.win;
    if (sim.steps % SPS === 1) { w.aSum[sec] = 0; w.aCnt[sec] = 0; w.mSum[sec] = 0; w.mCnt[sec] = 0; }
    w.aSum[sec] += aS; w.aCnt[sec] += aC; w.mSum[sec] += mS; w.mCnt[sec] += mC;
    // 1ゲーム秒ごとの記録
    sim.secAcc += pw; sim.secN++;
    if (sim.steps % SPS === 0) {
      sim.history.power.push(sim.secAcc / sim.secN);
      sim.history.pot.push(sim.potHeat);
      sim.history.smoke.push(sim.smoke);
      sim.secAcc = 0; sim.secN = 0;
      if (sim.snapshots) sim.snapshots.push(snapshot());
    }
    // 終わる条件（計算側）
    if (sim.t >= P.extAfter && !sim.smolder) {
      if (pw < P.extP) sim.lowTime += dt; else sim.lowTime = 0;
      if (sim.lowTime >= P.extTime) { sim.ended = 'extinguished'; sim.events.push({ t: sim.t, type: 'extinguish' }); }
    }
    if (!sim.ended && sim.remaining < P.burntOut) sim.ended = 'burnt';
  };

  // 巻き戻しの記録：1つの領域にまとめて取り、丸めは足し算と切り捨てで行う（毎秒1回、燃やす画面の描画を止めない）
  function snapshot() {
    const buf = new Uint8Array(NN * 5);
    const k8 = buf.subarray(0, NN), f8 = buf.subarray(NN, NN * 2), t8 = buf.subarray(NN * 2, NN * 3), o8 = buf.subarray(NN * 3, NN * 4), b8 = buf.subarray(NN * 4);
    k8.set(kind);
    for (let i = 0; i < NN; i++) {
      f8[i] = (fuel[i] + 0.5) | 0;
      const tv = (T[i] * 0.2 + 0.5) | 0; t8[i] = tv > 255 ? 255 : tv;
      o8[i] = (oxy[i] * 255 + 0.5) | 0; b8[i] = (base[i] + 0.5) | 0;
    }
    return { t: sim.t, kind: k8, fuel: f8, temp: t8, oxy: o8, base: b8 };
  }

  return sim;
}
