// 燃やす画面（実装計画 段階2、仕様書「燃やす画面」）
import { showWind } from './wind.js';
import { flameShape, toolById, drawTool } from './tools.js';
import { N, C, KIND, DIR_X, makeLog } from '../core/grid.js';
import { P, DEPTHS } from '../core/params.js';
import { createSim } from '../core/sim.js';
import { createTracker, trackStep, finish, goalNeedHeat, potFellName } from '../core/eval.js';
import { goalText, goalHtml, potOf, potSpec, potROf, cookwareOf } from '../data/stages.js';
import { woodFor } from '../render/wood.js';
import { createField } from '../render/field.js';
import { createView, frontMouths } from '../render/view.js';
import { createParticles } from '../render/particles.js';
import { createBurnout } from './burnout.js';
import { createFlames } from '../render/flames.js';
import * as audio from '../audio/audio.js';
import { ask, setBackGuard, back } from './screens.js';
import { tutorialStep, tutorialHide, onTutorialSkip } from './tutorial.js';
import { woodPx } from './cut.js';

const $ = (id) => document.getElementById(id);
const SPEEDS = [1, 2, 5];
let bstate = null;               // 面の状態（前回の倍速 speed を持つ。最初の挑戦は1×）
let eco = false;                 // 省電力：30fps、粒を半分、にじみのぼかしなし
let lastDrawT = 0;
export function setEco(v) { eco = !!v; }
const tune = new URLSearchParams(location.search).has('tune');

let stage, sim, tr, log, field, view, parts, flames, woodImg, mouths = [];
let raf = 0, running = false, paused = false, hiddenPause = false, ended = false, result = null;
let speed = 1, acc = 0, lastT = 0, seenEv = 0, now = 0;
let tween = null, obl = 0, pot = null, anyCreak = false, anyWobble = false, lastCreak = -9;
let badgeTimer = 0;
let smokeHist = [], lastSec = -1, chimney = false, creaked = false;
let perf = { compute: [], draw: [], frames: 0, fpsT: 0, fps: 0, seen: 0, slow: 0 };
let lite = false, autoSlowed = 0;                // 自動で軽くした絵（端末が遅いとき）
const NOLITE = typeof location !== 'undefined' && /[?&]nolite\b/.test(location.search);  // 見た目の確認用：自動で軽くしない
function setLite(v) { lite = v; if (field) field.setEco(v || eco); if (flames) flames.setSimple(v || eco); if (view) view.st.lite = v || eco; }
let onResult;
// 点火と鍋（修正⑥）：phase は 'ignite'（道具で火をつける）→ 'pot'（鍋を下ろす）→ 'run'（時間が進む）
let phase = 'run', ig = null, toolId = 'flint', autoIgnite = false, flare = 0;
// 火を育てる（修正⑦）：grow は育てている途中、kindling は結果（'good' 上手／'normal' 普通）
let grow = null, kindling = 'normal', growAssist = false;
let tutOn = false, tutPaused = false;
// 修正⑨：削りくず（切った割合 r と、木口に残った位置）。火口の山になる
let shav = { r: 0.5, dust: [] }, gather = null;   // 1-1 のチュートリアル中（修正⑧）
export function setTutorial(v) { tutOn = !!v; }
export function setShavings(v) { shav = v || { r: 0.5, dust: [] }; }
export function setGrowAssist(v) { growAssist = !!v; }
export function setTool(id) { toolId = id; }
export function setAutoIgnite(v) { autoIgnite = !!v; }
// 自動操作のテスト用：燃え終わりの演出をとばす（?test=1。&ending=1 で見せる）
let skipEnding = false;
// 段階C：調理器具（pot・skillet・dutch）と、載る範囲の半径
let cook = null, potRad = P.potR, cookSig = 0, oilT = 0, rimT = 0;
// 段階B：世話（燃焼中の小枝・火ばさみ）
let careWeak = 0, careTb = null, careTbT = 0, twigRun = null, tongsAnim = null, careSeen = null, careSave = null, careHintTimer = 0;
export function setCareSeen(list, save) { careSeen = new Set(list || []); careSave = save || null; }
export function careSeenHas(key) { return !!careSeen && careSeen.has(key); }
export function careSeenAdd(key) { if (!careSeen) careSeen = new Set(); if (careSeen.has(key)) return; careSeen.add(key); if (careSave) careSave([...careSeen]); }
export function setSkipEnding(v) { skipEnding = !!v; }
let wetSteam = 0;
let flameSat = 1;               // 煙が多いときに炎の色を落とす（前のフレームの値） // 湿った木から湯気が出ているマスの数（ジュッという音の強さ）
const hudCache = {};

// ---------- 視点の切り替え ----------
const easeInOut = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
// 修正⑪・⑫：丸太の高さは燃料が減っても変えない。燃え進みは天面と、くさびごとの崩れで見せる
function frameNow() { return view.frame(obl, 1); }
function tweenTo(target, dur, done) { tween = { from: obl, to: target, t0: performance.now(), dur: dur * 1000, done }; }
function stepTween(t) {
  if (!tween) return;
  const u = tween.dur > 0 ? Math.min(1, (t - tween.t0) / tween.dur) : 1;
  obl = tween.from + (tween.to - tween.from) * easeInOut(u);
  if (u >= 1) { const d = tween.done; tween = null; if (d) d(); }
}
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- 表示（上の帯） ----------
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function setStyle(id, prop, v) { const key = id + prop; if (hudCache[key] !== v) { hudCache[key] = v; $(id).style[prop] = v; } }
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function hud() {
  const g = stage.goal;
  setText('b-time', clock(sim.t));
  setText('b-power', String(Math.round(sim.power)));
  setStyle('b-needle', 'left', `${Math.min(100, sim.power).toFixed(1)}%`);
  const lo = g.low ?? null, hi = g.high ?? null;
  const inBand = lo !== null && sim.power >= lo && (hi === null || sim.power <= hi);
  $('b-needle').classList.toggle('in', inBand);
  if (g.type === 'boil' || g.type === 'smoke') {
    const p = Math.min(1, sim.potHeat / goalNeedHeat(stage));
    setStyle('b-water', 'transform', `translateY(${(-p * 17).toFixed(1)}px)`);
    $('b-steamico').setAttribute('opacity', p >= 0.9 ? '1' : '0');
    if (g.type === 'smoke') {
      const lim = g.smokeMult * P.smokeStd;
      setStyle('b-gfill', 'width', `${Math.min(100, 100 * sim.smoke / (lim * 1.25)).toFixed(1)}%`);
      setText('b-gtxt', `煙 ${Math.round(100 * sim.smoke / lim)}%`);
    } else {
      setStyle('b-gfill', 'width', `${(p * 100).toFixed(1)}%`);
      setText('b-gtxt', `沸騰 ${Math.round(p * 100)}%`);
    }
  } else {
    const have = g.type === 'band' ? tr.accBand : tr.acc;
    setStyle('b-gfill', 'width', `${Math.min(100, 100 * have / g.need).toFixed(1)}%`);
    setText('b-gtxt', `保った時間 ${Math.floor(have)} / ${g.need}分`);
  }
  // 段階B：世話の帯（小枝・火ばさみ）。光るのは押しどきだけ
  const run = phase === 'run' && !ended;
  const twOk = run && sim.twigLeft > 0 && sim.t >= sim.twigUntil && !twigRun;
  setText('twigrun-dots', '●'.repeat(sim.twigLeft) + '○'.repeat(Math.max(0, P.twigN - sim.twigLeft)));
  $('twigrun').disabled = !twOk;
  $('twigrun').classList.toggle('glow', twOk && careWeak >= 3);
  $('twigrun').classList.toggle('show', twOk && careWeak >= 3);   // 修正⑯：押しどきだけ出す
  const tgOk = run && sim.tongsLeft > 0 && !!careTb && !tongsAnim;
  setText('tongs-dots', '●'.repeat(sim.tongsLeft) + '○'.repeat(Math.max(0, P.tongsN - sim.tongsLeft)));
  $('tongs').disabled = !tgOk;
  $('tongs').classList.toggle('glow', tgOk);
  $('tongs').classList.toggle('show', tgOk);
}
function setupHud() {
  const g = stage.goal;
  $('burn-name').innerHTML = `<small>${stage.label || stage.id}</small>${stage.name}`;
  $('burn-goal').innerHTML = goalHtml(stage);
  $('b-limit').textContent = '/ ' + clock(g.limit);
  $('b-clear').hidden = true;
  const band = $('b-band');
  if (g.low !== undefined) {
    band.style.display = 'block';
    band.style.left = g.low + '%';
    band.style.right = (g.high !== undefined ? 100 - g.high : 0) + '%';
  } else band.style.display = 'none';
  $('b-pot').style.display = (g.type === 'boil' || g.type === 'smoke') ? '' : 'none';
  $('b-gfill').style.background = g.type === 'smoke' ? '#9a928a' : (g.type === 'boil' ? '#6fa8c8' : 'var(--spark)');
  const lim = $('b-glimit');
  lim.style.display = g.type === 'smoke' ? 'block' : 'none';
  lim.style.left = (100 / 1.25) + '%';
  for (const k in hudCache) delete hudCache[k];
}
function badge(text, kind, ms = 2000) {
  const b = $('b-badge');
  b.textContent = text; b.className = 'badge on ' + kind;
  clearTimeout(badgeTimer); badgeTimer = setTimeout(() => b.classList.remove('on'), ms);
}
function setSpeed(v) { speed = v; if (bstate) bstate.speed = v; $('speed-lbl').textContent = `${v}×`; }
// 修正⑱：面が終わったあと、火が燃え続けて崩れていく間は、速さを選べる
function endingSpeedOk() { return !!(ending && ending.live && ['fade', 'wait', 'burnout', 'embers'].includes(ending.st)); }

// ---------- 画面の大きさ ----------
function layout() {
  const area = $('burn-area');
  const W = area.clientWidth, H = area.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  view.resize(W, H, Math.min(dpr, 1.25)); // 燃やす画面は光とにじみが主なので1.25倍で足りる（性能のため）
  const cv = $('burn-cv');
  cv.width = Math.round(W * view.st.dpr); cv.height = Math.round(H * view.st.dpr);
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  const forStage = stage;
  woodImg = woodFor(log, stage.log, woodPx(view.st.s, dpr), stage.wkey || stage.id, (img) => { if (stage === forStage) woodImg = img; });
}

// ---------- 粒を出す ----------
const exposed = new Uint8Array(N * N);
let burnList = new Int32Array(N * N), burnW = new Float32Array(N * N);
function spawnParticles(dtReal, f, potS) {
  if (paused) return;
  // 鍋の下から出る粒は鍋の縁へ移す。鍋の後ろに隠れる位置なら、炎の粒は出さず、火の粉と煙はふたの上から出す
  const at = (i, jit) => {
    let gx = (i % N) + (jit ? Math.random() : 0.5), gy = ((i / N) | 0) + (jit ? Math.random() : 0.5);
    if (potS) {
      const dx = gx - C, dy = gy - C, d = Math.sqrt(dx * dx + dy * dy);
      if (d < potRad + 0.5) {
        const a = Math.random() * 6.283, ux = d > 0.3 ? dx / d : Math.cos(a), uy = d > 0.3 ? dy / d : Math.sin(a);
        gx = C + ux * (potRad + 0.6); gy = C + uy * (potRad + 0.6);
      }
    }
    const p = view.toScreen(f, gx, gy);
    p.hidden = !!(potS && gy < C && Math.abs(p.x - potS.cx) < potS.rx && p.y > potS.top);
    // 手前でも、鍋の胴に重なる位置の炎の粒は出さない（炎の舌が縁からあふれる形を見せる）
    p.front = !!(potS && gy >= C && Math.abs(p.x - potS.cx) < potS.rx * 0.95 && p.y > potS.top);
    return p;
  };
  const k = sim.kind, rate = sim.rate, inside = log.inside, T = sim.T, oxy = sim.oxy, moist = sim.moist;
  let n = 0, wsum = 0, smoky = 0, steamy = 0;
  const smokeCells = [], steamCells = [], knotHot = [];
  for (let i = N; i < N * N - N; i++) {
    const kk = k[i];
    if (!inside[i] || kk === KIND.SLOT || kk === KIND.OUT) continue;
    const r = rate[i];
    if (r > 0) {
      const ex = k[i - 1] === KIND.SLOT || k[i + 1] === KIND.SLOT || k[i - N] === KIND.SLOT || k[i + N] === KIND.SLOT || !inside[i - 1] || !inside[i + 1] || !inside[i - N] || !inside[i + N] || k[i - 1] === KIND.OUT || k[i + 1] === KIND.OUT || k[i - N] === KIND.OUT || k[i + N] === KIND.OUT;
      if (ex) { burnList[n] = i; wsum += r; burnW[n++] = wsum; }
      const need = kk === KIND.CHAR ? P.oNeedChar : P.oNeedWood;
      if (oxy[i] / need < 0.6 && smokeCells.length < 200) { smokeCells.push(i); smoky++; }
    }
    if (moist[i] > 18 && T[i] >= 98 && steamCells.length < 200) { steamCells.push(i); steamy++; }
    if (kk === KIND.KNOT && T[i] > 420 && knotHot.length < 60) knotHot.push(i);
  }
  const wind = stage.log.wind ? -DIR_X[((stage.log.wind.from / 15) | 0) % 24] * stage.log.wind.strength * 45 : 0;
  const sp = Math.max(1, speed * 0.6);
  const eK = ending ? ending.scale * (1 - ending.quench) : 1;   // 燃え終わりは炎の粒もしぼむ
  const flameN = poisson(dtReal * (sim.power / 100) * 150 * Math.min(2.2, sp) * eK);
  for (let j = 0; j < flameN && n > 0; j++) {
    const r = Math.random() * wsum;
    let lo = 0, hi = n - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (burnW[m] < r) lo = m + 1; else hi = m; }
    const i = burnList[lo];
    const p = at(i, true);
    if (p.hidden || p.front) { if (Math.random() < 0.05) parts.spawn(1, p.hidden ? p.x + (Math.random() - 0.5) * potS.rx : p.x, p.hidden ? potS.top : p.y, wind * 0.3, 0); continue; }
    parts.spawn(0, p.x, p.y, wind * 0.3, 0);
    if (Math.random() < 0.05 * spCrackle().spark) parts.spawn(1, p.x, p.y, wind * 0.3, 0);
  }
  const smokeN = poisson(dtReal * Math.min(25, smoky * 0.25) * Math.min(2, sp));
  for (let j = 0; j < smokeN; j++) {
    const i = smokeCells[(Math.random() * smokeCells.length) | 0];
    const p = at(i, false);
    parts.spawn(2, p.x, p.hidden ? potS.top : p.y - 4, wind, 0);
  }
  const steamN = poisson(dtReal * Math.min(16, steamy * 0.2) * Math.min(2, sp));
  for (let j = 0; j < steamN; j++) {
    const i = steamCells[(Math.random() * steamCells.length) | 0];
    const p = at(i, false);
    parts.spawn(3, p.x, p.hidden ? potS.top : p.y, wind, 0);
  }
  wetSteam = steamy;
  // 節：やにがはぜて、火の粉が飛ぶ
  const popN = poisson(dtReal * Math.min(3, knotHot.length * 0.08) * Math.min(2, sp));
  for (let j = 0; j < popN; j++) {
    const i = knotHot[(Math.random() * knotHot.length) | 0];
    const p = view.toScreen(f, (i % N) + 0.5, ((i / N) | 0) + 0.5);
    burst(p.x, p.y, 4 + ((Math.random() * 4) | 0), 0.4);
    audio.pop();
  }
  parts.step(dtReal, wind);
}
// 修正⑪：樹種の音と火の粉。スギは樹脂でよくはぜ、ナラは静かで熾火が長い
const SP_FX = { sugi: { rate: 1.3, snap: 1.7, spark: 1.6 }, nara: { rate: 0.6, snap: 0.5, spark: 0.55 }, sugi_wet: { rate: 0.85, snap: 0.9, spark: 0.8 } };
function spCrackle() { return SP_FX[stage.log.species] || SP_FX.sugi; }
function poisson(m) { let n = Math.floor(m); if (Math.random() < m - n) n++; return n; }
function burst(x, y, n, spread = 1) { for (let j = 0; j < n; j++) parts.spawn(1, x + (Math.random() - 0.5) * 30 * spread, y + (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 60, -20); }
// 修正⑰：崩れて熾火が動いたときの火の粉。噴き上げず、ゆっくり昇る
function drift(x, y, n) { for (let j = 0; j < n; j++) parts.spawn(1, x + (Math.random() - 0.5) * 34, y + (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 24, 95 + Math.random() * 30); }
// 修正⑰：灰がふわっと舞う（灰のかけら＋薄い灰煙）
function ashPuff(x, y, n) {
  for (let j = 0; j < n; j++) parts.spawn(6, x + (Math.random() - 0.5) * 30, y - Math.random() * 6, (Math.random() - 0.5) * 30, 70 + Math.random() * 30);
  if (n >= 4) parts.spawn(2, x, y - 4, 0, 0);
}

// ---------- 出来事 ----------
function handleEvents(f) {
  while (seenEv < sim.events.length) {
    const e = sim.events[seenEv++];
    if (e.type === 'wobble') {
      // 修正⑧：ぐらついても速さは変えず、札も振動も出さない。きしむ音だけ（焚き火の音のうち）
      anyWobble = true;
      audio.creak();
    } else if (e.type === 'creak') {
      // きしみ：崩れる前の知らせ（同時に複数のブロックが来ても、音は1.5秒に1回）
      anyCreak = true;
      if (now - lastCreak > 1.5) { lastCreak = now; audio.creak(); }
    } else if (e.type === 'potLift') {
      // 段階C：お題を満たしたので器具を下ろし、右上の画面の外へ運ぶ
      if (pot && pot.fall === 0 && !(pot.lift > 0)) { pot.liftT = 0; pot.lift = 0.0001; audio.potLift(); badge(`${cookName()}を下ろした`, 'good', 1800); }
    } else if (e.type === 'tilt') {
      // 段階B：崩れる前に15ゲーム秒傾く。そのブロックのマスを絵に切り出して、外へ少しずつずらす
      const cells = [], tl = sim.tilt, bid = sim.tp.blockId, t32 = Math.fround(e.t);
      for (let i = 0; i < N * N; i++) if (tl[i] === t32 && bid[i] === e.block && sim.kind[i] !== KIND.SLOT && sim.kind[i] !== KIND.OUT) cells.push(i);
      view.buildTop(woodImg, field, null);
      const v = view.startTilt({ cells, gx: e.gx, gy: e.gy, t: e.t, until: e.until });
      if (v) { v.nextCreak = now + 0.2; v.nextSpark = now + 0.3; }
      audio.creak();
      if (!ended) careHint('tongs');
      careTbT = 0;
    } else if (e.type === 'tongs') {
      // 段階B：火ばさみ。つかむまで（0.35秒）は傾いた姿のまま、そのあと内側へ倒れる
      if (e.potFell && pot) {
        const dx = e.gx - C, dy = e.gy - C, L = Math.sqrt(dx * dx + dy * dy) || 1;
        pot.ux = -dx / L; pot.uy = -dy / L; pot.fall = 0.0001;
        badge(potFellName(stage), 'warn', 2400);
      }
      const tl = view.st.tilts.find(x => e.cells.some(i => x.cells.has(i)));
      const lean = tl ? view.tiltShift(tl, e.t) : 0;
      view.stopTilt(e.cells);
      view.buildTop(woodImg, field, null);
      view.startFall({ ...e, inward: true, tongs: true, lean, thick: view.st.s * 2.2 }, f);   // 内へ倒れるので、側面の厚みはほとんど見えない
      if (!tongsAnim) audio.tongsClick();
      careTbT = 0;
    } else if (e.type === 'collapse') {
      { const tl = view.st.tilts.find(x => e.cells.some(i => x.cells.has(i))); if (tl && !e.crumb) e.lean = view.tiltShift(tl, e.t); view.stopTilt(e.cells); }
      if (e.potFell && pot) {
        const dx = e.gx - C, dy = e.gy - C, L = Math.sqrt(dx * dx + dy * dy) || 1;
        pot.ux = dx / L; pot.uy = dy / L; pot.fall = 0.0001;
        badge(potFellName(stage), 'warn', 2400);
      }
      view.buildTop(woodImg, field, null); // 直前の状態（まだ崩れる前の絵）から切り出す
      view.startFall(e, f);
      audio.creak();
    } else if (e.type === 'fuigo') {
      const p = view.toScreen(f, C, C);
      burst(p.x, p.y, 24, 2);
      audio.bellows();
    } else if (e.type === 'boil') {
      // 沸いた時点では「沸いた」だけ。達成は鍋が載ったまま燃え終わったときに決まる
      badge('沸いた', 'good', 1600);
      audio.tick(1300);
    } else if (e.type === 'clear') {
      $('b-clear').hidden = false;
      badge('達成', 'good', 1800);
      audio.tick(1500);
      if (stage.goal.type !== 'boil' && stage.goal.type !== 'smoke') $('toresult').hidden = false;
    }
  }
  if (!chimney && sim.power >= 30) { chimney = true; audio.roarBoost(); }
}

// ---------- 1フレーム ----------
function loop(t) {
  raf = 0;
  if (!running) return;
  // 省電力：30fpsに間引く（計算は経過時間で進むので、物語の速さは変わらない）
  if (eco && lastDrawT && t - lastDrawT < 30) { raf = requestAnimationFrame(loop); return; }
  lastDrawT = t;
  const dtReal = Math.min(0.1, (t - (lastT || t)) / 1000); lastT = t;
  now = t / 1000;
  stepTween(t);
  if (ending) stepEnding(dtReal);
  const t0 = performance.now();
  let gdt = 0;
  if (phase !== 'run') { if (!paused) stepIgnite(dtReal); }
  else if (!paused && !ended) {
    acc += dtReal * speed / P.dt; // 1秒＝物語の1分＝1ゲーム秒
    let steps = 0;
    while (acc >= 1 && !tr.done) {
      sim.step(); trackStep(tr, stage, sim); acc -= 1; steps++;
      if (performance.now() - t0 > 12) { acc = 0; break; } // 追いつこうとして固まらない
    }
    gdt = steps * P.dt;
  } else if (!paused && ending && ending.live && (ending.st === 'fade' || ending.st === 'wait' || ending.st === 'burnout') && !sim.ended) {
    // 修正⑪：面が終わっても火は燃え続ける（見るためだけ。結果と記録は終わった時点で固定）。放っておくと早送りで最後まで
    const rate = speed;   // 修正⑱：燃え尽きるまでも、選んでいる速さのまま（勝手に10倍にしない）
    acc += dtReal * rate / P.dt;
    let steps = 0;
    while (acc >= 1 && !sim.ended) {
      sim.step(); acc -= 1; steps++;
      if (steps >= 6 || performance.now() - t0 > 8) { acc = Math.min(acc, 1); break; }
    }
    gdt = steps * P.dt;

  }
  const tc = performance.now() - t0;
  // 計算が重い端末では倍速を下げる（5倍速で4ミリ秒が目安）
  perf.compute.push(tc); if (perf.compute.length > 30) perf.compute.shift();
  if (speed > 1 && SPEEDS.includes(speed) && perf.compute.length === 30) {
    const avg = perf.compute.reduce((a, b) => a + b, 0) / 30;
    if (avg > 4 * (speed / 5) + 2) { setSpeed(SPEEDS[SPEEDS.indexOf(speed) - 1]); perf.compute.length = 0; autoSlowed++; }   // 段階5：文字の札は出さない（速さのボタンの表示が変わる）
  }
  const f = frameNow();
  handleEvents(f);
  stepCare(dtReal, gdt, f);
  // 煙の量（直近10ゲーム秒）
  const sec = Math.floor(sim.t);
  if (sec !== lastSec) { lastSec = sec; smokeHist.push(sim.smoke); if (smokeHist.length > 11) smokeHist.shift(); }
  const t1 = performance.now();
  draw(f, dtReal, gdt);
  const td = performance.now() - t1;
  perf.draw.push(td); if (perf.draw.length > 30) perf.draw.shift();
  if (!paused && phase === 'run' && !ended) audio.crackle(Math.max(sim.power, growPower() * carryK()), now, wetSteam, spCrackle());
  { const k = carryK(); if (k > 0 && !paused) { const gg = igGeom(f); if (Math.random() < dtReal * 5 * k) parts.spawn(1, gg.cx + (Math.random() - 0.5) * gg.s * 0.6, gg.cy, 0, 0); } }
  audio.burnUpdate(sim.power / 100, Math.min(1, wetSteam / 60), (stage.goal.type === 'boil' || stage.goal.type === 'smoke') && !(pot && pot.lift > 0) ? sim.potHeat / goalNeedHeat(stage) : cook === 'dutch' && pot && !(pot.lift > 0) && pot.fall === 0 ? cookSig * 0.88 : 0);
  hud();
  perf.frames++;
  if (t - perf.fpsT > 500) {
    perf.fps = perf.frames * 1000 / (t - perf.fpsT); perf.frames = 0; perf.fpsT = t;
    // 見た目の自動調整：2秒たってから、40fpsを割る区間が3回続いたら、炭の模様・割れ目の光・炎の芯を省く（省電力と同じ軽い絵）
    if (!lite && !eco && !paused && !NOLITE && perf.fps > 0) {
      if (++perf.seen > 4 && perf.fps < 40) { if (++perf.slow >= 3) setLite(true); } else perf.slow = 0;
    }
  }
  if (tune) perfHud();
  if (tr.done && !ended) end(false);
  raf = requestAnimationFrame(loop);
}

function draw(f, dtReal, gdt) {
  const ctx = $('burn-cv').getContext('2d');
  const { dpr, W, H } = view.st;
  // 状態と発光
  field.update(sim, now);
  view.buildSide(f, mouths, DEPTHS[sim.depth ?? 1], sim.kind);
  // 修正⑰：画面は揺らさない
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(-10, -10, W + 20, H + 20);
  view.drawGround(ctx, f, sim.power);
  view.stepFalls(dtReal, gdt, (fa) => {
    // 修正⑰：静かに崩れる。画面は揺らさず、振動もしない。炭は軽くもろいので、落ちた所で火の粉が大きさに見合うだけゆっくり昇り、灰がふわっと舞う
    const p = fa.inward ? view.toScreen(f, C, C) : view.toScreen(f, C + fa.ux * 26, C + fa.uy * 26);
    const py = fa.inward ? p.y + (view.st.pitD || 0) : f.topY + f.hb, big = Math.sqrt(fa.n);
    if (fa.crumb && fa.n < 40) { drift(p.x, py, Math.min(8, 1 + Math.round(big))); if (fa.n > 12) ashPuff(p.x, py, 2); return; }
    if (fa.tongs) {   // 段階B：火ばさみで内側へ倒した。火の粉が天面の開いた所から昇り、炎が一度大きくなる
      drift(p.x, p.y, 20); ashPuff(p.x, p.y, 5);
      audio.settle(0.7); audio.crumble(8); audio.vibrate(15); flare = Math.max(flare, 0.4);   // 自分で操作したので短い振動は残す
      return;
    }
    drift(p.x, py, Math.min(26, 5 + Math.round(big * 1.4))); ashPuff(p.x, py, Math.min(12, 3 + Math.round(big * 0.7)));
    audio.settle(Math.min(1, fa.n / 300)); audio.crumble(Math.min(20, 3 + fa.n / 12));
    if (!fa.bo) audio.softThud();   // 面の途中で壁が崩れて失敗したときだけ、合図に小さなドサッ
  });
  view.drawChunks(ctx, f, now);
  drawPuddle(ctx, f);
  view.drawSide(ctx);
  // 修正⑫：崩れた所からは、切り株の上の熾火と、残ったくさびの内側の壁が見える
  view.drawPitFloor(ctx, f, pitGlow(), now);
  view.drawWalls(ctx);
  drawRunoff(ctx, f);
  // 修正⑯：バケツは描かない（水の筋・湯気・音で水をかけたことは伝わる）
  view.drawFireLight(ctx, f, phase === 'grow' && grow ? growPower() : ending ? sim.power * ending.scale * (1 - ending.quench) : Math.max(sim.power, growPower() * carryK()), now);
  view.drawTopDirect(ctx, f, woodImg, field, ending && ending.qr > 0 ? drawWetGrid : null);
  if (phase === 'grow' && grow) drawGrow(ctx, f);   // 火口と小枝は炎の下
  else if (carryK() > 0) { ctx.save(); ctx.globalAlpha = carryK(); drawGrow(ctx, f); ctx.restore(); }   // 移ったあとも小枝は少しずつ消える
  if (view.st.tilts.length) view.drawTilts(ctx, f, sim.t, now, reduceMotion());
  view.drawFalls(ctx, f);
  // 鍋の影と、鍋の画面上の形（炎と粒の重なりに使う）
  let potS = null;
  const potShown = pot && (phase === 'pot' || phase === 'run');      // 鍋は火が移ったあとに下ろす
  if (potShown) {
    if (pot.fall > 0 && pot.fall < 1) pot.fall = Math.min(1, pot.fall + dtReal / 0.6);
    if (pot.fall === 0 && pot.drop >= 1 && !(pot.lift > 0)) potS = view.potScreen(f, potRad);
  }
  flames.setPot(potS ? potRad : 0);
  flames.setSimple(eco || lite);
  const ck = carryK();
  flames.update(phase === 'grow' && grow ? growSim() : ending ? endSim() : ck > 0 ? carrySim(ck) : sim, dtReal);   // 育てている間は、見た目だけの火元を本番と同じ炎で描く
  const windN = stage.log.wind ? -DIR_X[((stage.log.wind.from / 15) | 0) % 24] * stage.log.wind.strength : 0;
  // 奥の炎（鍋の後ろ）。鍋がなければここで全部
  if (obl > 0.05) { ctx.save(); ctx.globalAlpha = Math.min(1, obl * 1.2) * flameSat; flames.draw(ctx, f, now, windN, 'back', potS); ctx.restore(); }
  // 鍋：炎の後ろから照らされ、すすが増え、沸騰が近いとふたが揺れて湯気が漏れる
  // 下ろしている途中の鍋は、火の粒より手前に描く（粒が鍋の胴に重ならないように）
  const dropping = potShown && pot.drop < 1;
  if (potShown && !dropping && !(pot.lift > 0)) {
    const bf = (stage.goal.type === 'boil' || stage.goal.type === 'smoke') ? sim.potHeat / goalNeedHeat(stage) : cook === 'dutch' ? cookSig * 0.9 : 0;
    const pm = view.drawPot(ctx, f, potRad, bf, pot, Math.min(1, sim.t / 120), Math.min(1, sim.power / 70), now);
    if (pot.fall === 0 && !paused) drawCookSignals(pm, f, dtReal);
    if (pot.fall === 0 && bf >= 0.6 && !paused) {
      const n = poisson(dtReal * (3 + 24 * Math.min(1, (bf - 0.6) / 0.4)));
      for (let j = 0; j < n; j++) {
        const a = Math.PI * (0.9 + Math.random() * 1.2);
        parts.spawn(3, pm.x + Math.cos(a) * pm.rx * 1.02, pm.y + Math.sin(a) * pm.ry - 1, 0, 0);
      }
    }
  }
  // 手前の炎（鍋の下のほう3割まで）
  if (potS && obl > 0.05) { ctx.save(); ctx.globalAlpha = Math.min(1, obl * 1.2) * flameSat; flames.draw(ctx, f, now, windN, 'front', potS); ctx.restore(); }
  // 修正⑩：きしむ・ぐらつくブロックの輪郭（枠）はやめた。知らせはきしむ音だけ
  // 燃え終わりに地面へ下ろした鍋（丸太の手前なので、炎のあと・粒の前に描く）
  if (pot && pot.lift > 0) {
    ctx.save(); ctx.globalAlpha = Math.min(1, obl * 1.4);
    const bf = (stage.goal.type === 'boil' || stage.goal.type === 'smoke') ? sim.potHeat / goalNeedHeat(stage) : 0;
    const pm = view.drawPot(ctx, f, potRad, Math.min(0.8, bf), pot, Math.min(1, sim.t / 120), 0, now);
    ctx.restore();
    if (bf >= 0.6 && obl > 0.5 && pot.lift < 1 && Math.random() < dtReal * 6) parts.spawn(3, pm.x + (Math.random() - 0.5) * pm.rx * 1.6, pm.y - 1, 0, 0);
  }
  // 粒
  spawnParticles(dtReal, f, potS);
  // 煙の帯と彩度：直近10ゲーム秒の煙の量
  const recent = smokeHist.length > 1 ? (smokeHist[smokeHist.length - 1] - smokeHist[0]) / (smokeHist.length - 1) : 0;
  const sm = Math.min(1, recent / (P.smokeStd / 40));
  const sat = 1 - 0.3 * sm;
  flameSat = sat;
  // 熱の光（plume）は炎の舌と重なるので、斜めのときは描かない（お渡し③の修正で性能のため）
  if (obl < 0.05) view.drawPlume(ctx, f, field, sim.power);
  parts.draw(ctx, sat);
  if (dropping) view.drawPot(ctx, f, potRad, 0, pot, 0, Math.min(1, sim.power / 70), now);
  if (phase === 'ignite' && ig) drawIgnite(ctx, f);
  if (phase === 'grow' && grow && grow.fly) drawFly(ctx);
  if (twigRun) drawTwigRun(ctx, f);
  if (tongsAnim && !view.drawTongs(ctx, f, tongsAnim)) tongsAnim = null;
  drawStream(ctx, f);
  drawCleanup(ctx, f);
  // 火が入った瞬間のぱっと明るい光（0.7秒で消える）
  if (flare > 0) {
    const c = view.toScreen(f, C, C), r = view.st.s * 30 * (1.2 - flare * 0.4);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const gr = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r);
    gr.addColorStop(0, `rgba(255,200,120,${0.55 * flare})`); gr.addColorStop(0.4, `rgba(255,120,40,${0.25 * flare})`); gr.addColorStop(1, 'rgba(255,90,20,0)');
    ctx.fillStyle = gr; ctx.fillRect(c.x - r, c.y - r, r * 2, r * 2); ctx.restore();
    flare = Math.max(0, flare - dtReal / 0.7);
  }
  if (sm > 0.02) {
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.25);
    g.addColorStop(0, `rgba(120,112,104,${0.35 * sm})`); g.addColorStop(1, 'rgba(120,112,104,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.25);
  }
  const fl = `saturate(${sat.toFixed(2)})`;
  if (hudCache.cvFilter !== fl) { hudCache.cvFilter = fl; $('burn-cv').style.filter = sat < 0.995 ? fl : ''; }
}

function perfHud() {
  const avg = (a) => (a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)).toFixed(1);
  $('perf').textContent = `fps ${perf.fps.toFixed(0)}\n計算 ${avg(perf.compute)}ms\n描画 ${avg(perf.draw)}ms\n粒 ${parts.alive()} 炎 ${flames.count()}\n${speed}× t=${sim.t.toFixed(0)}${lite ? ' 軽' : ''}`;
}

// ---------- 途中でやめる（修正⑧） ----------
let quitOpen = false;
function openQuit() {
  if (ended) { toResultNow(); return; }   // 面が終わったあと（燃え終わりの演出中）は、× で結果へ
  if (quitOpen) return;
  quitOpen = true; paused = true;
  if (ig && ig.tool === 'burner') audio.burner(false);
  audio.burnUpdate(0, 0, 0);
  $('quitsheet').classList.add('on');
  setTimeout(() => $('q-resume').focus(), 30);
}
function closeQuit(leaving) {
  if (!quitOpen) return;
  quitOpen = false;
  $('quitsheet').classList.remove('on');
  if (!leaving) { paused = hiddenPause || tutPaused; lastT = 0; }
}
function leaveTo(where) {
  ended = true; quitTo = where;
  setBackGuard(null);
  audio.burnStop();
  if (where === 'cut') back(); else history.go(-2);
}
let quitTo = null;
export function debugEnding() { return ending ? { smolder: !!sim.smolder, ended: sim.ended || '', fallen: bo ? { ...bo.fallen } : null, tap: !$('ighint').hidden && $('ighint').classList.contains('tap') ? $('ighint').textContent : '', hintText: $('ighint').hidden ? '' : $('ighint').textContent, waterShown: !$('waterbtn').hidden, rimLeft: view.st.rimLeft ?? -1, resultShown, carry: pot ? pot.carry || 0 : null, st: ending.st, auto: ending.auto, live: ending.live, wet: ending.wet, lift: pot ? pot.lift || 0 : null, qr: ending.qr, rem: sim.remaining, t: sim.t, power: sim.power, frozenEvents: frozen ? frozen.events.length : null } : null; }
export function debugQuit() { return { open: quitOpen, to: quitTo }; }

// ---------- 終わり ----------
function end(quit) {
  if (ended) return;
  ended = true;
  result = finish(tr, stage, sim, quit);
  freezeSim();
  // バグ直し：燃え終わりの演出中に戻る操作をしても、結果（と記録）を飛ばさず、すぐ結果へ移る
  setBackGuard(() => toResultNow());
  $('toresult').hidden = true;
  audio.burnStop();
  // 結果へ移るときは0.8秒かけて真上の視点に戻す。崩れて終わったときは、倒れて地面に落ちるのを見せてから
  const wait = view.st.falling.length ? 1100 : 0;
  setTimeout(() => { if (running) startEnding(); }, wait);
}

// ---------- 燃え終わり（修正⑨・⑩・⑪） ----------
// 火が残っていれば、火はそのまま燃え続け、鍋を地面へ下ろす → 「水をかける」。6秒放っておくと最後まで燃やす（隠し）。
// 火が消えて（燃え尽きて）終わったときは、熾火が明滅 → 水をかける。どこをタップしても結果へ。2回目以降（auto）は動きを短く
let ending = null, frozen = null;
const IDLE_BURNOUT = 6;
// 修正⑱：崩れ・台座の沈みはゲームの時間で進める。もとは10倍速の計算に合わせた間隔なので、速さ÷10を掛ける（等倍ならゆっくり）
const boK = () => speed / 10;
// 結果に使う値は、面が終わった時点で固定する（続きの計算は見るためだけ）
function freezeSim() {
  frozen = { events: sim.events, history: sim.history, smoke: sim.smoke, snaps: sim.snapshots || [] };
  sim.events = []; seenEv = 0; sim.snapshots = null; sim.history = { power: [], pot: [], smoke: [] };
}
// 燃え終わりの途中で戻る操作・×・タップ：すぐ結果へ（演出が始まる前でも）
function toResultNow() {
  if (resultShown) return;
  if (ending) { finishEnding(); return; }
  skipToResult = true;
  tweenTo(0, 0.4, showResult);
}
let resultShown = false, skipToResult = false;
function startEnding() {
  if (resultShown || skipToResult) return;
  if (reduceMotion() || skipEnding) { tweenTo(0, reduceMotion() ? 0 : 0.8, showResult); return; }
  // バグ直し：火が育たないまま終わった回（鍋が火のつく前に落ちた など）は、燃え終わりを見せずに結果へ
  const peak = frozen ? Math.max(0, ...frozen.history.power) : sim.power;
  if (peak < 5 && sim.power < 2) { tweenTo(0, 0.8, showResult); return; }
  const auto = growAssist;
  // 修正⑯：育った火（最大火力20以上）は、面が終わっても消えない。熾火でくすぶり、放っておくと燃え尽きるまで燃える
  const smold = sim.startSmolder(peak);
  const live = smold || (!sim.ended && sim.power >= 2);
  ending = { t: 0, st: 'fade', auto, live, fade: auto ? 0.6 : 1.5, scale: 1, wet: 0, quench: 0, waterT: 0, cr: 0, idle: 0, bt: 0,
    ph: [Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28], qr: 0, runoff: [], drips: 0 };
  // 鍋が載っていれば、持ち上げて地面へ下ろす（落ちた鍋はそのまま）。下ろしたら計算からも鍋の重さを外す
  if (pot && pot.fall === 0 && pot.drop >= 1) { ending.lift = { delay: auto ? 0 : 0.15, dur: auto ? 0.6 : 1.5 }; sim.potOn = false; }
  else if (pot && pot.fall > 0) ending.carry = { delay: auto ? 0.1 : 0.5, dur: auto ? 0.6 : 1.4 };   // 落ちた鍋も運び去る
  if (live) audio.burnStart();   // 焚き火の音も続ける
  document.querySelector('.burnctl').classList.add('ending');
  $('waterbtn').hidden = true;
  endTap(false);   // 修正⑮：燃え終わりの説明はやめた（水をかけるボタンが出ている間は何も出さない）
}
// 修正⑮：水をかけるボタンが消えたあとだけ、画面の下に小さく薄く「タップで結果へ」
function endTap(on) {
  const h = $('ighint');
  if (!on) { h.hidden = true; h.classList.remove('tap'); return; }
  h.classList.add('tap'); h.innerHTML = '<small>タップで結果へ</small>'; h.hidden = false;
}
// 修正⑫：最後まで燃やすときの崩れ方。くさび（ブロック）ごとに、燃え残りの割合がそのくさびのしきい値を切ったら崩す。
// しきい値はくさびごとにばらつかせ（0.2〜0.6）、燃えの強いくさびほど早く減るので先に崩れる。外へ7割・中へ3割。
// 続けて崩れすぎないよう、次の崩れまで0.9〜2.2秒あける。燃料が8%を切ったら、残りも順に崩す
let bo = null, slot0 = null;   // bo：最後まで燃やすときの崩れ方（burnout.js）
// 隠し：放っておくと、早送りで最後まで燃やす
function startBurnout() {
  view.stopTilt();   // 段階B：最後まで燃やすときは傾きの絵を消し、崩れ方は burnout.js に任せる
  const e = ending; if (!e || e.st !== 'wait') return;
  e.st = 'burnout'; e.bt = 0; e.live = true;   // 燃え尽きて終わった面も、放っておけば崩れて灰になる
  bo = createBurnout({ sim, log, view, frame: frameNow, top: () => ({ woodImg, field }), parts, audio, Dw: frameNow().hb * DEPTHS[sim.depth ?? 1], slot0, species: stage.log.species });
  $('waterbtn').hidden = true; endTap(true);
}
// ---------- 片付け（修正⑭）：火消し壺とスコップで、灰を3回すくって壺に入れ、ふたをする ----------
const SCOOPS = [[-0.42, 0.1], [0.4, -0.05], [0, 0.05]];
function startCleanup() {
  const e = ending; if (!e || e.st === 'clean') return;
  e.st = 'clean'; e.ct = 0; e.scoopN = 0; $('waterbtn').hidden = true;
  endTap(true);
}
function stepCleanup(dt) {
  const e = ending;
  e.ct += dt;
  const per = 1.15, k = Math.floor(e.ct / per);
  if (k > e.scoopN && e.scoopN < SCOOPS.length) {
    // すくう瞬間：灰を取り、粉が舞う
    const [ux, uy] = SCOOPS[e.scoopN];
    bo.scoop(C + ux * C, C + uy * C, C * 0.62);
    const f = frameNow(), p = view.toScreen(f, C + ux * C, C + uy * C);
    for (let j = 0; j < 10; j++) parts.spawn(6, p.x + (Math.random() - 0.5) * view.st.s * 8, p.y + (view.st.pitD || 0), 0, 0);
    parts.spawn(2, p.x, p.y + (view.st.pitD || 0), 0, 0);
    audio.crumble(30);
    view.st.chunks.splice(0, Math.ceil(view.st.chunks.length / (SCOOPS.length - e.scoopN)));
    e.scoopN++;
  }
  if (e.ct >= per * SCOOPS.length && !e.lidded) { e.lidded = true; bo.clearAll(); view.st.chunks.length = 0; audio.potDown(0.35); }
  if (e.ct >= per * SCOOPS.length + 1.6) finishEnding();
}
function drawCleanup(ctx, f) {
  const e = ending; if (!e || e.st !== 'clean' || f.obl < 0.5) return;
  const s = view.st.s, rx = 26 * s, fy = f.topY + f.hb + (view.st.standH || 0) * f.obl;
  const px = Math.min(view.st.W - s * 9, view.st.cx + rx * 1.12), py = fy + rx * 0.34 * f.k;
  const app = Math.min(1, e.ct / 0.35);
  // 火消し壺：黒い鉄の壺、ふたと取っ手
  ctx.save(); ctx.globalAlpha = app;
  const w = Math.max(s * 11, 40), h = w * 1.2;
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(px, py, w * 0.62, w * 0.18, 0, 0, 6.283); ctx.fill();
  const g = ctx.createLinearGradient(px - w / 2, 0, px + w / 2, 0);
  g.addColorStop(0, '#2a2928'); g.addColorStop(0.35, '#77736f'); g.addColorStop(0.55, '#4b4846'); g.addColorStop(1, '#1d1c1b');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.moveTo(px - w * 0.42, py); ctx.quadraticCurveTo(px - w * 0.58, py - h * 0.55, px - w * 0.4, py - h); ctx.lineTo(px + w * 0.4, py - h); ctx.quadraticCurveTo(px + w * 0.58, py - h * 0.55, px + w * 0.42, py); ctx.closePath(); ctx.fill();
  const lid = e.lidded ? 0 : Math.min(1, e.ct / 0.4);
  ctx.save(); ctx.translate(px + w * 0.4, py - h); ctx.rotate(-0.9 * lid); ctx.translate(-(px + w * 0.4), -(py - h));
  ctx.fillStyle = '#2b2928'; ctx.beginPath(); ctx.ellipse(px, py - h, w * 0.44, w * 0.12, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#8a8581'; ctx.fillRect(px - w * 0.08, py - h - w * 0.12, w * 0.16, w * 0.1);
  ctx.restore();
  ctx.restore();
  // スコップ：壺と灰のあいだを行き来する
  const per = 1.15, k = Math.min(SCOOPS.length - 1, Math.floor(e.ct / per)), u = (e.ct - k * per) / per;
  if (e.ct >= per * SCOOPS.length) return;
  const [ux, uy] = SCOOPS[k];
  const tp = view.toScreen(f, C + ux * C, C + uy * C);
  const ax = tp.x, ay = tp.y + (view.st.pitD || 0), bx = px - w * 0.2, by = py - h * 1.15;
  let x, y, ang, full;
  if (u < 0.35) { const t = u / 0.35; x = bx + (ax - bx) * t; y = by + (ay - by) * t - Math.sin(t * Math.PI) * s * 6; ang = -0.6; full = false; }
  else if (u < 0.5) { x = ax; y = ay + s * 0.6; ang = -0.2; full = u > 0.45; }
  else if (u < 0.85) { const t = (u - 0.5) / 0.35; x = ax + (bx - ax) * t; y = ay + (by - ay) * t - Math.sin(t * Math.PI) * s * 6; ang = -0.3; full = true; }
  else { x = bx; y = by; ang = 0.9 * ((u - 0.85) / 0.15); full = u < 0.92; }
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(1.6, 1.6);
  ctx.strokeStyle = '#6b4a2e'; ctx.lineWidth = s * 0.7; ctx.beginPath(); ctx.moveTo(s * 1.5, -s * 0.3); ctx.lineTo(s * 9, -s * 3); ctx.stroke();   // 柄
  ctx.fillStyle = '#7d8286'; ctx.beginPath(); ctx.moveTo(-s * 2.6, -s * 1.3); ctx.lineTo(s * 1.8, -s * 1.1); ctx.lineTo(s * 1.8, s * 0.9); ctx.lineTo(-s * 2.6, s * 1.1); ctx.closePath(); ctx.fill();   // 刃
  if (full) { ctx.fillStyle = '#a9a39b'; ctx.beginPath(); ctx.ellipse(-s * 0.4, -s * 1.1, s * 2, s * 0.9, 0, Math.PI, 0); ctx.fill(); }
  ctx.restore();
}
function startWater() {
  if (!ending || ending.st === 'water' || ending.st === 'done') return;
  if (ending.lift && pot) pot.lift = 1;
  const e = ending;
  e.st = 'water'; e.waterT = 0; $('waterbtn').hidden = true;
  if (e.live) { audio.burnStop(); e.scale = Math.min(1, Math.max(0.35, sim.power / 60)); }
  e.W = e.auto ? 0.5 : 1.1; e.hitT = e.auto ? 0.15 : 0.3; e.grow = e.auto ? 0.5 : 1.6; e.tot = e.auto ? 2.2 : 6.2;   // 修正⑬：湯気が収まり、しずくが落ち終わるまで見せる
  // 側面を伝う水の筋：溝の口から（なければ前の3か所から）。順に流れ出す
  // 手前に開いた溝の口（手前ほど先に）と、縁からあふれる2〜3か所。端（輪郭ぎわ）は見えないので除く
  const xs = [];
  for (const m of [...mouths].sort((a, b) => b.y - a.y)) if (Math.abs(m.x - C) < C * 0.75 && !xs.some((x) => Math.abs(x - m.x) < 4)) xs.push(m.x);
  for (const gx of [C - 15, C + 9, C - 5, C + 17]) if (xs.length < 5 && !xs.some((x) => Math.abs(x - gx) < 5)) xs.push(gx + (Math.random() - 0.5) * 3);
  const src = xs.slice(0, 5);
  e.runoff = src.map((gx, k) => ({ gx, gy: mouthY(gx), t0: e.hitT + 0.35 + k * 0.18 + Math.random() * 0.25, w: 0.7 + Math.random() * 0.6, wob: Math.random() * 6 }));
  endTap(true);
  audio.pour(e.W);
}
// 手前の外周で、その列（gx）にいちばん近い木口の縁のマス
function mouthY(gx) {
  const x = Math.max(0, Math.min(N - 1, Math.round(gx)));
  for (let y = N - 1; y >= C; y--) if (log.inside[y * N + x]) return y + 0.5;
  return C + 20;
}
function finishEnding() {
  if (!ending || ending.st === 'done') return;
  ending.st = 'done';
  audio.burnStop();
  if (ending.lift && pot) pot.lift = 1;
  $('ighint').hidden = true; $('waterbtn').hidden = true;
  document.querySelector('.burnctl').classList.remove('ending');
  tweenTo(0, ending.auto ? 0.4 : 0.8, showResult);
}
function stepEnding(dt) {
  const e = ending; if (!e || e.st === 'done') return;
  e.t += dt;
  const f = frameNow(), c = view.toScreen(f, C, C), s = view.st.s;
  // 鍋を持ち上げて下ろす
  let liftDone = true;
  if (e.lift && pot) {
    const u = Math.max(0, Math.min(1, (e.t - e.lift.delay) / e.lift.dur));
    if (u > 0 && !e.lift.started) { e.lift.started = true; audio.potLift(); }
    if (pot.lift < 1) pot.lift = Math.max(pot.lift || 0, u);
    liftDone = pot.lift >= 1;
  }
  if (e.carry && pot) {
    const u = Math.max(0, Math.min(1, (e.t - e.carry.delay) / e.carry.dur));
    if (u > 0 && !e.carry.started) { e.carry.started = true; audio.potLift(); }
    pot.carry = Math.max(pot.carry || 0, u);
  }
  if (bo) bo.growHoles(dt);
  document.querySelector('.burnctl').classList.toggle('spd', endingSpeedOk());   // 修正⑱：燃え続けている間は速さのボタンを出す
  if (e.live) {
    // 火は計算のまま燃え続ける。音も続ける
    if (e.st !== 'embers' && !(e.st === 'burnout' && sim.ended)) e.scale = 1;
    if (e.st !== 'water' && !paused) audio.crackle(sim.power, now, wetSteam, spCrackle());
    if (e.st === 'fade' && e.t >= e.fade * 0.6 && liftDone) { e.st = 'wait'; $('waterbtn').hidden = false; }
    else if (e.st === 'wait') { e.idle += dt; if (e.idle >= IDLE_BURNOUT) startBurnout(); }
    else if (e.st === 'burnout') {
      e.bt += dt;
      bo.crumble(dt * boK(), false);
      // 燃え尽きた：熾火がゆっくり呼吸して暗くなり、消し炭が残る
      if (sim.ended || sim.remaining < P.burntOut * 1.2 || (e.bt > 3 && sim.power < 0.6)) {
        e.st = 'embers'; e.et = 0; endTap(true);
      }
    }
    if (e.st === 'embers') {
      e.et += dt;
      // 燃え尽きる前後に、残ったくさびも順に崩れる（最後は切り株と熾火の山）
      // 壁が崩れきったら、台座もマスごとに違う速さで沈み、ところどころ崩れて灰の粉が舞う（修正⑭）
      const walls = bo.crumble(dt * boK(), true);
      if (walls) e.et = 0;
      else if (!e.sunk) { e.sunk = bo.sinkStump(dt * boK()); e.et = 0; }
      const dur = stage.log.species === 'nara' ? 6 : 4;   // ナラの熾火は長く赤い
      e.emb = Math.max(0.12, 1 - e.et / dur);
      if (Math.random() < dt * 1.5 && obl > 0.5) { const p = view.toScreen(f, C + (Math.random() - 0.5) * 20, C + (Math.random() - 0.5) * 20); parts.spawn(2, p.x, p.y + (view.st.pitD || 0), 0, 0); }
      if (e.et >= dur) startCleanup();
    }
    if (e.st === 'clean') {
      stepCleanup(dt);
    }
  } else if (e.st === 'fade' || e.st === 'wait') {
    // 燃え尽きて終わった面：放っておくと、残った壁が崩れて切り株になる（隠し）
    if (e.st === 'wait' && (sim.ended === 'burnt' || sim.remaining < 0.2)) { e.idle += dt; if (e.idle >= IDLE_BURNOUT) { startBurnout(); return; } }
    const u = Math.min(1, e.t / e.fade);
    e.scale = 1 - (1 - (1 - u) * (1 - u));
    if (Math.random() < dt * 3 * e.scale) audio.crackle(20 * e.scale, now, 0, spCrackle());
    if (e.st === 'fade' && u >= 1 && liftDone) { if (e.auto) startWater(); else { e.st = 'wait'; $('waterbtn').hidden = false; } }
  }
  // 熾火の明滅（0.6回/秒）
  const breathe = 0.82 + 0.18 * Math.sin(e.t * 6.283 * 0.6);
  let k = 0;
  if (e.st === 'water') {
    e.waterT += dt;
    const wt = e.waterT, hit = e.hitT, A = e.auto ? 0.6 : 1;
    // 注ぎ口から落ちる途中で、筋からちぎれる粒
    if (wt < e.W && Math.random() < dt * 16 * A) {
      const u = 0.3 + Math.random() * 0.6, p = streamPoint(f, u);
      parts.spawn(5, p.x + (Math.random() - 0.5) * s, p.y, (c.x - p.x) * 1.2 + (Math.random() - 0.5) * 30, 60 + Math.random() * 80, 0.12 + Math.random() * 0.1);
    }
    if (wt >= hit) {
      const first = !e.hit;
      if (first) {
        e.hit = true; audio.quench(e.auto ? 0.9 : 2.8); audio.vibrate(25);
        // ボフッ：当たった瞬間に湯気が勢いよく噴き上がり、灰と最後の火の粉が舞う
        for (let j = 0; j < (e.auto ? 7 : 12); j++) parts.spawn(4, c.x + (Math.random() - 0.5) * s * 10, c.y - s * 2, (Math.random() - 0.5) * 60, -(110 + Math.random() * 150), 1.4 + Math.random() * 0.9);
        for (let j = 0; j < (e.auto ? 10 : 22); j++) parts.spawn(6, c.x + (Math.random() - 0.5) * s * 12, c.y - s, 0, 0);
        for (let j = 0; j < 7; j++) parts.spawn(1, c.x + (Math.random() - 0.5) * s * 10, c.y - s, (Math.random() - 0.5) * 80, -60);
      }
      k = Math.min(1, (wt - hit) / e.grow);
      const ke = 1 - (1 - k) * (1 - k);
      e.qr = (C + 3) * ke; e.wet = ke; e.quench = k;
      const since = wt - hit;
      // 湯気：はじめの0.5秒は勢いよく、そのあとは水の届いた縁（熾火が消えていく所）から細くたなびく
      if (since < 0.5) { if (Math.random() < dt * 34 * A) parts.spawn(4, c.x + (Math.random() - 0.5) * s * 14, c.y - s * 2, (Math.random() - 0.5) * 40, -(70 + Math.random() * 110), 1.2 + Math.random() * 0.8); }
      const settle = since < e.grow + 0.8 ? 1 : Math.max(0.04, Math.exp(-(since - e.grow - 0.8) / 1.6));   // 湯気はだんだん収まる
      const edgeRate = (since < 0.5 ? 6 : 12) * A * (1 - k * 0.7) * settle;
      if (Math.random() < dt * edgeRate) {
        const a = Math.random() * 6.283, rr = Math.max(2, e.qr * (0.85 + Math.random() * 0.2));
        const p = view.toScreen(f, C + Math.cos(a) * Math.min(rr, C - 2), C + Math.sin(a) * Math.min(rr, C - 2));
        parts.spawn(4, p.x, p.y - s, (Math.random() - 0.5) * 16, 20, 1.6 + Math.random() * 1.0);
      }
      // 天面に落ちた粒が熱い炭ではじける（小さな湯気）
      if (Math.random() < dt * 14 * A * (1 - k * 0.6) * settle) {
        const a = Math.random() * 6.283, rr = Math.random() * Math.min(C - 2, e.qr + 4);
        const p = view.toScreen(f, C + Math.cos(a) * rr, C + Math.sin(a) * rr);
        parts.spawn(3, p.x, p.y, 0, 0);
      }
      // しぶき：注いでいる間、当たった所から弧を描いて跳ねる
      if (wt < e.W) {
        const n = poisson(dt * 75 * A);
        for (let j = 0; j < n; j++) {
          const sgn = Math.random() < 0.5 ? -1 : 1;
          parts.spawn(5, c.x + (Math.random() - 0.5) * s * 6, c.y - s * 0.5, sgn * (60 + Math.random() * 230), -(100 + Math.random() * 260), 0.3 + Math.random() * 0.35);
        }
        if (Math.random() < dt * 6 * A) parts.spawn(6, c.x + (Math.random() - 0.5) * s * 6, c.y - s, 0, 0);
      }
      // 側面の筋の下から落ちるしずく（ポタッ）
      if (since > 1.2 && e.drips < (e.auto ? 2 : 9) && Math.random() < dt * 2.0) {
        e.drips++;
        const r = e.runoff[(Math.random() * e.runoff.length) | 0];
        if (r) { const p = view.toScreen(f, r.gx, r.gy); parts.spawn(5, p.x, p.y + f.hb * 0.98, 0, 40, 0.18); }
        audio.drip();
      }
    }
    if (wt >= hit + e.tot - (e.auto ? 0.6 : 1.4) && !e.outMsg) { e.outMsg = true; endTap(true); }
    if (wt >= hit + e.tot) finishEnding();
  }
  view.st.quench = e.qr > 0 ? { r: e.qr, ph: e.ph } : null;
  view.st.glowMul = (e.live && e.st !== 'embers' && e.st !== 'water' ? 1 : breathe * (0.75 + 0.25 * e.scale)) * (1 - 0.3 * k) * (e.emb ?? 1);   // 熾火は残って明滅し、水の届いた所から消える
}
// 燃え終わりの炎：計算の値をそのまま小さくして、本番と同じ描き方でしぼませる
let eRate = null, eFl = null;
function endSim() {
  if (!eRate) { eRate = new Float32Array(N * N); eFl = new Float32Array(N * N); }
  // 修正⑮：片付けが始まったら炎は0.8秒で消える（灰をすくったあとに炎だけが浮かないように）
  const k = ending.scale * (1 - ending.quench) * (ending.st === 'clean' ? Math.max(0, 1 - ending.ct / 0.8) : 1);
  for (let i = 0; i < N * N; i++) { eRate[i] = sim.rate[i] * k; eFl[i] = sim.flameIn[i] * k; }
  return { kind: sim.kind, rate: eRate, flameIn: eFl, power: sim.power * k };
}
// 水の筋：やかんの口から、落ちるほど速くなる弧で中心へ。先が伸びて届き、注ぎ終わると根元から離れて落ちる。
// 修正⑩：口が小さく揺れ、筋の太さと位置もゆらぐ
function streamGeom(f) {
  const c = view.toScreen(f, C, C), s = view.st.s, tm = performance.now() / 1000;
  return { c, s, x0: c.x + s * 24 + Math.sin(tm * 2.3) * s * 0.7, y0: c.y - s * 30 + Math.sin(tm * 3.1) * s * 0.4, tm };
}
function streamPoint(f, u) {
  const g = streamGeom(f), sway = Math.sin(g.tm * 7 + u * 6) * g.s * 0.5 * u * (1 - u);
  return { x: g.x0 + (g.c.x - g.x0) * u + sway, y: g.y0 + (g.c.y - g.y0) * u * u };
}
function drawStream(ctx, f) {
  const e = ending; if (!e || e.st !== 'water') return;
  const { s, x0, y0, tm } = streamGeom(f), T = 0.3;
  const uh = Math.min(1, e.waterT / T), ut = e.waterT > e.W ? Math.min(1, (e.waterT - e.W) / T) : 0;
  // やかんの口（注いでいる間だけ）
  const pourA = Math.min(1, e.waterT / 0.12) * (e.waterT < e.W + 0.2 ? 1 : Math.max(0, 1 - (e.waterT - e.W - 0.2) / 0.3));
  if (pourA > 0) {
    ctx.save(); ctx.globalAlpha = pourA; ctx.translate(x0 + s * 2.4, y0 - s * 1.9); ctx.rotate(-0.6); ctx.scale(1.7, 1.7);
    ctx.fillStyle = '#5c5f63'; ctx.beginPath(); ctx.moveTo(-s * 1.2, -s * 1.1); ctx.lineTo(s * 7, -s * 1.6); ctx.lineTo(s * 7, s * 1.6); ctx.lineTo(-s * 1.2, s * 0.9); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(0, -s * 0.9, s * 6.5, s * 0.35);
    ctx.restore();
  }
  if (uh <= ut) return;
  const n = 26;
  for (const [w, col] of [[s * 3.8, 'rgba(160,195,222,.38)'], [s * 2.2, 'rgba(205,228,245,.8)'], [s * 1.0, 'rgba(240,248,255,.85)'], [s * 0.32, 'rgba(255,255,255,.95)']]) {   // 修正⑪：約2.5倍の太さ（やかんから勢いよく）
    ctx.strokeStyle = col; ctx.lineCap = 'round';
    let prev = streamPoint(f, ut);
    for (let i = 1; i <= n; i++) {
      const u = ut + (uh - ut) * i / n, p = streamPoint(f, u);
      ctx.lineWidth = w * (0.72 + 0.28 * Math.sin(tm * 34 + u * 11)) * (0.7 + 0.3 * u);
      ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      prev = p;
    }
  }
}
// 水が届いた所から、天面が黒く濡れて広がる（熾火の消え方と同じ形）。天面の格子の座標で描く（崩れた穴には描かない）
function drawWetGrid(ctx, S) {
  const e = ending;
  const cx = C * S, cy = C * S;
  for (const [sc, a] of [[1.12, 0.22], [1.0, 0.4], [0.85, 0.55]]) {
    view.quenchPath(ctx, cx, cy, e.qr * S * sc, e.ph); ctx.fillStyle = `rgba(12,9,7,${a * 0.9})`; ctx.fill();
  }
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = `rgba(120,140,160,${0.07 * e.wet})`;
  ctx.beginPath(); ctx.ellipse(cx - e.qr * S * 0.2, cy - e.qr * S * 0.25, e.qr * S * 0.45, e.qr * S * 0.18, -0.3, 0, 6.283); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
}
// 切り株の上の熾火の明るさ：火の勢いと、燃え終わりの明滅・水
function pitGlow() {
  let g = Math.min(1, 0.35 + sim.power / 50);
  if (ending) g *= (view.st.glowMul ?? 1) * (1 - ending.quench * 0.9);
  return g;
}
// 修正⑩：溝の口から側面を伝って流れ落ちる水。濡れた所は暗く、細い光が走る
function drawRunoff(ctx, f) {
  const e = ending; if (!e || (e.st !== 'water' && e.st !== 'done') || !e.runoff.length || f.hb < 4) return;
  const s = view.st.s, tm = performance.now() / 1000;
  const fa = Math.max(0, Math.min(1, (obl - 0.35) / 0.45)); if (fa <= 0) return;   // 真上へ戻るときは消す
  ctx.save(); ctx.lineCap = 'round'; ctx.globalAlpha = fa;
  for (const r of e.runoff) {
    const u = Math.min(1, Math.max(0, (e.waterT - r.t0) / 0.9));
    if (u <= 0) continue;
    const ri = Math.round(r.gy - 0.5) * N + Math.round(r.gx - 0.5);
    if (sim.kind[ri] === KIND.OUT) continue;   // 崩れたくさびの所は流れない
    const top = view.toScreen(f, r.gx, r.gy), len = f.hb * (1 - (1 - u) * (1 - u));
    const pts = [];
    for (let i = 0; i <= 10; i++) { const v = i / 10; pts.push({ x: top.x + Math.sin(v * 5 + r.wob) * s * 0.6 * v, y: top.y + len * v }); }
    const line = (w, col) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke(); };
    line(s * 4.2 * r.w, 'rgba(6,5,4,.30)');     // 濡れて暗くなった木肌
    line(s * 2.0 * r.w, 'rgba(6,5,4,.50)');
    line(s * 0.6 * r.w, 'rgba(120,140,160,.22)');   // 水の膜のにぶい照り
    // 流れる水の光：上から下へ走る短い明るみ
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const ph = ((tm * 1.6 + r.wob) % 1);
    const a = Math.max(0, Math.floor(ph * 10) - 1), b = Math.min(10, a + 3);
    ctx.strokeStyle = 'rgba(150,175,195,.35)'; ctx.lineWidth = s * 0.5 * r.w;
    ctx.beginPath(); for (let i = a; i <= b; i++) { const p = pts[i]; if (i === a) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); } ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}
// 修正⑩：丸太の根もとに広がる水たまり（丸太より先に描き、見えるのは手前と左右だけ）
function drawPuddle(ctx, f) {
  const e = ending; if (!e || (e.st !== 'water' && e.st !== 'done') || !e.runoff.length) return;
  const t0 = Math.min(...e.runoff.map((r) => r.t0)) + 0.7;
  const u = Math.min(1, Math.max(0, (e.waterT - t0) / 1.6));
  if (u <= 0) return;
  const s = view.st.s, k = f.k, gy = f.topY + f.hb, R0 = (C - 1.5) * s;
  const R1 = Math.min(R0 * view.PLATE_R * 0.98, R0 + s * 9 * (1 - (1 - u) * (1 - u)));   // 修正⑭：台の鉄板の上に広がる
  const fa = Math.max(0, Math.min(1, (obl - 0.35) / 0.45)); if (fa <= 0) return;   // 真上へ戻るときは消す
  ctx.save(); ctx.globalAlpha = fa;
  ctx.translate(view.st.cx + s * 2, gy); ctx.scale(1, k);
  view.quenchPath(ctx, 0, 0, R1, e.ph);
  ctx.fillStyle = `rgba(4,5,7,${0.6 * u})`; ctx.fill();
  // 水面の照り返し：空のにぶい光（縁と、丸太の根もとの映り込み）と、残った熾火の色
  ctx.globalCompositeOperation = 'lighter';
  const sh = ctx.createRadialGradient(0, 0, R0 * 0.98, 0, 0, R1);
  sh.addColorStop(0, `rgba(90,105,125,${0.0})`); sh.addColorStop(0.3, `rgba(90,105,125,${0.2 * u})`); sh.addColorStop(0.8, `rgba(90,105,125,${0.1 * u})`); sh.addColorStop(1, 'rgba(90,105,125,0)');
  view.quenchPath(ctx, 0, 0, R1, e.ph); ctx.fillStyle = sh; ctx.fill();
  ctx.lineWidth = s * 0.55 / k;
  view.quenchPath(ctx, 0, 0, R1 * 0.97, e.ph); ctx.strokeStyle = `rgba(150,170,190,${0.16 * u})`; ctx.stroke();
  // さざ波のきらめき
  const tm = performance.now() / 1000;
  ctx.fillStyle = `rgba(190,205,220,${0.25 * u})`;
  for (let i = 0; i < 9; i++) { const a = 0.35 + i * 0.27 + Math.sin(tm * 0.7 + i) * 0.05, rr = R0 + (R1 - R0) * (0.45 + 0.25 * Math.sin(i * 2.1 + tm * 1.3)); ctx.fillRect(Math.cos(a) * rr - s * 0.9, Math.sin(a) * rr, s * 1.8, s * 0.35 / k); }
  const g = ctx.createRadialGradient(0, R1 * 0.55, 0, 0, R1 * 0.55, R1 * 0.6);
  g.addColorStop(0, `rgba(255,110,40,${0.08 * u * (1 - e.quench)})`); g.addColorStop(1, 'rgba(255,110,40,0)');
  ctx.fillStyle = g; ctx.fillRect(-R1, 0, R1 * 2, R1 * 1.2);
  ctx.restore();
}
function showResult() {
  if (resultShown) return;
  resultShown = true;
  setBackGuard(null);
  const fs = frozen ? Object.assign(Object.create(sim), { events: frozen.events, history: frozen.history, smoke: frozen.smoke }) : sim;
  onResult({ stage, result, tr, sim: fs, snaps: frozen ? frozen.snaps : sim.snapshots || [], kindling });
}

// ---------- 入口 ----------
export function initBurn({ result: r }) {
  onResult = r;
  onTutorialSkip(() => { if (!tutOn) return; tutOn = false; tutResume(); if (phase === 'ignite') $('ighint').hidden = false; });
  $('twigbtn').addEventListener('click', () => { if (phase === 'grow' && grow && !grow.assist && !paused) { audio.unlock(); feedTwig(); } });
  $('speedbtn').addEventListener('click', () => { if (ended && !endingSpeedOk()) return; setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]); audio.tick(1100); });
  $('twigrun').addEventListener('click', () => { if (!ended && !paused && phase === 'run' && !twigRun && sim.twig()) { startTwigRun(); hideCareHint(); } hud(); });
  $('tongs').addEventListener('click', () => { if (!ended && !paused && phase === 'run' && !tongsAnim) startTongs(); hud(); });
  // 修正⑧：途中でやめる。続ける／切り直す（切る画面へ）／面の選択へ。やめた回は結果にも記録にも数えない
  $('quit').addEventListener('click', () => openQuit());
  $('q-resume').addEventListener('click', () => closeQuit());
  $('q-cut').addEventListener('click', () => { closeQuit(true); leaveTo('cut'); });
  $('q-select').addEventListener('click', () => { closeQuit(true); leaveTo('select'); });
  $('toresult').addEventListener('click', () => end(false));
  $('waterbtn').addEventListener('click', (ev) => { ev.stopPropagation(); startWater(); });
  $('burn-area').addEventListener('pointerdown', () => { if (ending && ending.st !== 'done') finishEnding(); });
  $('resume').addEventListener('click', () => { hiddenPause = false; paused = false; $('pause').hidden = true; lastT = 0; });
  // 画面が隠れたら一時停止し、「続ける」を押すまで止めておく
  document.addEventListener('visibilitychange', () => {
    if (!running || ended) return;
    if (document.hidden) { hiddenPause = true; paused = true; $('pause').hidden = false; audio.burnUpdate(0, 0, 0); }
  });
  window.addEventListener('resize', () => { if (running) { layout(); view.st.sideKey = ''; } });
  const area = $('burn-area');
  area.addEventListener('pointerdown', igDown);
  area.addEventListener('pointermove', igMove);
  area.addEventListener('pointerup', igUp);
  area.addEventListener('pointercancel', igUp);
}

// ---------- 点火（修正⑥） ----------
// どの道具も2〜3秒で終わる操作。タップだけでも点火できる（打つ・こする・はじく・押す、のどれもタップで代わりになる）
function startIgnite(again) {
  phase = 'ignite';
  if (!again) startGather();
  const tool = toolById(toolId);
  ig = { tool: tool.id, strikes: 0, lit: false, swing: 0, wheel: 0, t: 0, pos: null, move: null, hold: 0, down: null, pressed: false, ember: 0, done: 0 };
  $('ighint').hidden = false; $('igbtns').hidden = true;
  $('ighint').innerHTML = again ? `火が消えた。もう一度、火口に火を<small>${tool.name}・${tool.hint}</small>` : `${tool.hint}で、火口に火をつける<small>${tool.name}・タップでもつけられます</small>`;
  if (tutOn) { $('ighint').hidden = true; tutorialStep('ignite', { tool: tool.name, strikes: 0, need: tool.id === 'ferro' ? 2 : 3 }); }
  $('speedbtn').disabled = true;
  if (autoIgnite) setTimeout(() => { if (phase === 'ignite') finishIgnite(true); }, 300);
}
// 道具の置き場所と、火を入れる中心（画面の座標）
function igGeom(f) {
  const c = view.toScreen(f, C, C);
  const s = view.st.s * 7;
  return { cx: c.x, cy: c.y, s, hx: Math.min(c.x + view.st.s * 15, view.st.W - s * 1.9), hy: c.y + view.st.s * 9 };
}
function igPoint(e) { const r = $('burn-area').getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
function igDown(e) {
  if (phase === 'grow') return;   // 小枝は下のボタンでくべる（修正⑧）
  if (phase !== 'ignite' || !ig || obl < 0.9 || paused) return;
  audio.unlock();
  ig.down = { ...igPoint(e), t: performance.now() }; ig.pressed = true;
  const tool = ig.tool;
  if (tool === 'burner') { ig.lit = true; audio.burner(true); }
  if ((tool === 'match' || tool === 'lighter') && ig.lit) ig.dragging = true;
  try { $('burn-area').setPointerCapture(e.pointerId); } catch (er) { /* 古い端末 */ }
}
function igMove(e) {
  if (phase !== 'ignite' || !ig || !ig.down) return;
  const p = igPoint(e);
  if (ig.dragging) ig.pos = p;
}
function igUp(e) {
  if (phase !== 'ignite' || !ig || !ig.down) return;
  const p = igPoint(e), d = ig.down;
  const dx = p.x - d.x, dy = p.y - d.y, dist = Math.hypot(dx, dy);
  ig.down = null; ig.pressed = false;
  const tool = ig.tool;
  if (tool === 'flint') {
    // 下へはじく、またはタップ：1回打つ
    ig.swing = 1; ig.strikes++;
    audio.flint();
    sparkBurst(ig.strikes >= 3 ? 14 : 7);
    // 炭布に火花が落ちる（小さな赤い点がすぐ消える）
    ig.specks = (ig.specks || []).filter((p) => p.a > 0);
    for (let j = 0; j < 3; j++) ig.specks.push({ x: (Math.random() - 0.5) * 0.6, y: (Math.random() - 0.5) * 0.6, a: 1 });
    if (ig.strikes >= 3 && !ig.ember) { ig.ember = 0.01; }  // 4回目以降を打っても火種の育ちは戻さない
    if (tutOn) tutorialStep('ignite', { tool: '火打ち石', strikes: Math.min(3, ig.strikes), need: 3 });
  } else if (tool === 'ferro') {
    // メタルマッチ：擦り下ろす、またはタップ。白い火花がシャワーのように火口へ落ちる。2回で火口に火
    ig.swing = 1; ig.strikes++;
    audio.ferro();
    sparkShower(ig.strikes >= 2 ? 40 : 26);
    if (ig.strikes >= 2 && !ig.ember) { ig.ember = 0.01; }
  } else if (tool === 'match' || tool === 'lighter') {
    if (!ig.lit) {
      // こする・はじく、またはタップ：火がつく
      ig.lit = true; ig.wheel += 1;
      if (tool === 'match') audio.matchStrike(); else audio.lighterClick();
    } else if (ig.dragging && ig.pos) {
      // 運んで離した：中心の近くなら点火、遠ければそこから中心へ動かす
      ig.dragging = false;
      ig.move = { from: { ...ig.pos }, t: 0 };
    } else {
      ig.move = { from: null, t: 0 };       // タップ：自動で中心へ運ぶ
    }
    ig.dragging = false;
  } else if (tool === 'burner') {
    // 離しても、点火まで自動で続ける
    if (!ig.move) ig.move = { from: null, t: 0 };
  }
  void dist; void dx; void dy;
}
function sparkShower(n) {
  const f = frameNow(), g = igGeom(f);
  for (let i = 0; i < n; i++) {
    const u = Math.random();
    parts.spawn(1, g.cx + (Math.random() - 0.3) * g.s * 0.5 + u * g.s * 0.4, g.cy - g.s * 0.25 - u * g.s * 0.5, -0.6 - Math.random() * 1.2, 0);
  }
}
function sparkBurst(n) {
  const f = frameNow(), g = igGeom(f);
  const x0 = g.hx - g.s * 0.2, y0 = g.hy - g.s * 0.2;
  for (let i = 0; i < n; i++) parts.spawn(1, x0 + (Math.random() - 0.5) * 6, y0 + (Math.random() - 0.5) * 6, -1.5 - Math.random(), 0);
}
function stepIgnite(dt) {
  // 削りくずは、画面が斜めに傾き終わってから中心へ寄せる
  if (gather && gather.t < gather.dur && obl >= 0.99) { if (!gather.t && !reduceMotion()) audio.rustle(); gather.t += dt; }
  if (phase === 'grow') {
    stepGrow(dt); return;
  }
  if (!ig) return;
  ig.t += dt;
  ig.swing = Math.max(0, ig.swing - dt * (ig.tool === 'ferro' ? 3 : 5));
  if (phase === 'ignite') {
    if (ig.tool === 'burner' && ig.pressed && !ig.move) ig.move = { from: null, t: 0 };
    if (ig.move) {
      ig.move.t += dt / 0.35;
      if (ig.move.t >= 1) { ig.hold += dt; if (ig.hold >= (ig.tool === 'burner' ? 0.45 : 0.3)) finishIgnite(false); }
    }
    // 修正⑪：火打ち石は、火花を炭布で受けて赤くし（0.45秒）、炭布を火口に包んでから火がつく（0.45秒）
    if (ig.ember > 0) {
      ig.ember += dt;
      if (ig.tool === 'flint' && ig.ember > 0.45 && Math.random() < dt * 14) { const f = frameNow(), g = igGeom(f); parts.spawn(3, g.cx + (Math.random() - 0.5) * g.s * 0.3, g.cy - g.s * 0.1, 0, 0); }
      if (ig.ember > (ig.tool === 'flint' ? 0.9 : 0.5)) finishIgnite(false);
    }
    if (ig.specks) for (const sp of ig.specks) sp.a -= dt / 0.6;
  } else if (phase === 'pot') {
    pot.drop = Math.min(1, pot.drop + dt / 0.8);
    if (pot.drop >= 1) {
      // 段階C：器具ごとの音と手応え。ダッチオーブンは重く、丸太がわずかに沈む
      if (cook === 'dutch') { audio.potDown(1.5); audio.vibrate(30); }   // 修正⑰：画面は揺らさない
      else if (cook === 'skillet') { audio.potDown(0.6); audio.kan && audio.kan(); audio.vibrate(8); }
      else { audio.potDown(); audio.vibrate(12); }
      phase = 'run'; lastT = 0; enableRun(); tutRun();
    }
  }
}
// 火が入った：火の粉と炎の粒をはね上げ、鍋の面なら鍋を下ろす。テストでは quick（すぐ時間を進める）
function finishIgnite(quick) {
  if (phase !== 'ignite') return;
  if (ig && ig.tool === 'burner') audio.burner(false);
  if (quick) { $('ighint').hidden = true; $('igbtns').hidden = true; kindling = 'normal'; startRun(true); return; }
  // 火口に火がついた：ここから小枝をくべて育てる
  const f = frameNow(), c = view.toScreen(f, C, C);
  for (let i = 0; i < 10; i++) parts.spawn(1, c.x + (Math.random() - 0.5) * 8, c.y + (Math.random() - 0.5) * 4, 0, 0);
  audio.matchStrike(); audio.vibrate(10);
  startGrow();
}
// 育て終わった（またはテスト）：上手なら種火の大きい計算に入れ替えて、鍋を下ろしてから時間を進める
function startRun(quick) {
  if (kindling === 'good') {
    const cuts = []; for (const h of bstate.hands) for (const c of h.cuts) cuts.push(c);
    sim = createSim(stage.log, { depth: bstate.depth, cuts, ...potSpec(stage) }, { record: true, kindling: 'good' });
    tr = createTracker(stage, sim);
    mouths = frontMouths(log, sim.kind); slot0 = Uint8Array.from(sim.kind, (k) => k === KIND.SLOT ? 1 : 0); slot0 = Uint8Array.from(sim.kind, (k) => k === KIND.SLOT ? 1 : 0);
  }
  $('ighint').hidden = true; $('igbtns').hidden = true; endGrowUi();
  const f = frameNow(), c = view.toScreen(f, C, C);
  if (!quick) { for (let i = 0; i < 26; i++) parts.spawn(i % 3 ? 0 : 1, c.x + (Math.random() - 0.5) * 18, c.y + (Math.random() - 0.5) * 8, 0, 0); audio.ignite(); flare = 1; audio.vibrate(20); }
  if (pot && !quick) { phase = 'pot'; pot.drop = 0; }
  else { if (pot) pot.drop = 1; phase = 'run'; lastT = 0; enableRun(); if (!quick) tutRun(); }
}
// チュートリアル：火が移ったら時間を止めて、ふいごと速さを説明する
function tutRun() {
  if (!tutOn) return;
  paused = true; tutPaused = true;
  tutorialStep('run', { onOk: () => { tutorialHide(); tutResume(); } });
}
function tutResume() { if (tutPaused) { tutPaused = false; if (!quitOpen && !hiddenPause) { paused = false; lastT = 0; } } }

// ---------- 火を育てる（修正⑦） ----------
// 火口の炎が大きくなって輪に届いたら小枝をくべる。3本くべると切り込みに火が移る。
// 輪どおり（くべどき）に3本ともくべたら「上手」：種火が少し大きく燃え始めが早い。早すぎると炎が押しつぶされ、遅いと弱まる。消えたら火口からやり直し
const GROW = { rise: 1.5, hold: 0.75, decay: 3.2 };
// 要る小枝：スギ3本・ナラ4本・湿ったスギ5本。炎は1本ごとに一段ずつ大きくなる（0.42 → 0.95）
function twigNeed() { const sp = stage.log.species; return sp === 'nara' ? 4 : sp === 'sugi_wet' ? 5 : 3; }
function peakOf(lvl, need) { return need <= 1 ? 0.95 : 0.42 + (0.95 - 0.42) * lvl / (need - 1); }
function startGrow() {
  phase = 'grow';
  grow = { lvl: 0, t: 0, F: 0.14, from: 0.14, fed: 0, good: 0, need: twigNeed(), sticks: [], fly: null, end: 0, msg: '', msgT: 0, assist: false };
  hintGrow();
  if (tutOn) tutorialStep('grow', { fed: 0, ready: false, need: grow.need });
  document.querySelector('.burnctl').classList.add('growing'); $('twigbtn').hidden = false; $('twigbtn').disabled = false; $('twigbtn').classList.remove('ready');
}
// 小枝をくべた手応え：丸太の上に一言だけ浮かべて、0.8秒ほどで消える
function hintGrow(extra) {
  const g = grow; if (!g) return;
  // 修正⑭：火を育てる段は、下のお知らせを出さない（光るボタンだけ）。手応えの一言は丸太の上に短く浮かべる（drawGrowWord）
  $('ighint').hidden = true;
  $('twig-left').textContent = `のこり ${g.need - g.fed} 本`;
}
// チュートリアル中は炎の育ちをゆっくりにし、くべどきを長くする
function gt() {
  const sh = 0.8 + 0.6 * shav.r;   // 削りくずが多いほど、くべどきが長い
  return tutOn ? { rise: GROW.rise * 1.3, hold: GROW.hold * 2.4 * sh, decay: GROW.decay * 1.5 } : { rise: GROW.rise, hold: GROW.hold * sh, decay: GROW.decay };
}
function growWindow(g) {
  const T = gt();
  const w0 = T.rise * 0.82, w1 = T.rise + T.hold;
  return { w0, w1, inside: g.t >= w0 && g.t <= w1 };
}
function feedTwig() {
  const g = grow; if (!g || g.end || g.fly) return;
  // くべどきの判定は押した瞬間。炎の変化は、小枝が着いた瞬間に起こす（修正⑨：小枝が弧を描いて飛ぶ）
  const win = growWindow(g);
  const q = win.inside ? 'good' : g.t < win.w0 ? 'early' : 'late';
  if (q === 'good') g.good++;
  g.fed++;
  const f = frameNow(), gg = igGeom(f), cr = $('burn-cv').getBoundingClientRect(), br = $('twigbtn').getBoundingClientRect();
  g.fly = { q, t: 0, dur: reduceMotion() ? 0 : 0.45, x0: br.left + br.width / 2 - cr.left, y0: br.top - cr.top, x1: gg.cx, y1: gg.cy, rot0: Math.random() * 6.283, spin: (Math.random() < 0.5 ? -1 : 1) * 9.4 };
  $('twigbtn').disabled = true;
  audio.tick(900);
  if (tutOn) { g.rdy = false; tutorialStep('grow', { fed: g.fed, ready: false, need: g.need }); }
  hintGrow();
}
// 小枝が着いた：炎の変化・音・小枝を中心に残す
function landTwig() {
  const g = grow, q = g.fly.q; g.fly = null; g.bounce = 0.12;
  audio.vibrate(10); audio.twigLand();
  const f = frameNow(), gg = igGeom(f);
  for (let i = 0; i < 5; i++) parts.spawn(2, gg.cx + (Math.random() - 0.5) * gg.s * 0.6, gg.cy, 0, 0);   // 細かい灰が舞う
  // 修正⑮：手応えは文字にせず、火の反応だけで。くべどきなら炎が一瞬明るく大きくなってパチッと鳴る
  if (q === 'good') {
    audio.pop(); audio.crackle(60, performance.now() / 1000, 0);
    g.flash = 0.45; flare = Math.max(flare, 0.65);
    for (let i = 0; i < 14; i++) parts.spawn(1, gg.cx + (Math.random() - 0.5) * gg.s * 0.8, gg.cy - gg.s * 0.2, 0, 0);
  }
  else if (q === 'early') { g.F *= 0.6; audio.bellows(); smokePuff(); }
  else { audio.pop(); }
  g.msg = ''; g.msgT = 0;
  // くべた小枝は中心で交差する3本の棒として残り、先から火が移る
  const a0 = Math.random() * Math.PI;
  for (let i = 0; i < 3; i++) g.sticks.push({ a: a0 + i * 1.05 + (Math.random() - 0.5) * 0.3, len: 0.55 + Math.random() * 0.35, born: g.fed, char: 0, catchT: 0 });
  if (g.fed >= g.need) { g.end = 0.01; g.from = g.F; g.t = 0; }
  else { g.lvl++; g.t = 0; g.from = g.F; $('twigbtn').disabled = false; }
  hintGrow();
}
function endGrowUi() { document.querySelector('.burnctl').classList.remove('growing'); $('twigbtn').hidden = true; $('twigbtn').classList.remove('ready'); }
function smokePuff() {
  const f = frameNow(), c = view.toScreen(f, C, C);
  for (let i = 0; i < 8; i++) parts.spawn(2, c.x + (Math.random() - 0.5) * 20, c.y - 4, 0, 0);
}
function stepGrow(dt) {
  const g = grow; if (!g) return;
  { const rdy = !g.end && !g.assist && growWindow(g).inside; if (rdy !== g.rdy) { g.rdy = rdy; $('twigbtn').classList.toggle('ready', rdy); if (tutOn && !g.end) tutorialStep('grow', { fed: g.fed, ready: rdy, need: g.need }); } }
  if (g.fly) { g.fly.t += dt; if (g.fly.t >= g.fly.dur) landTwig(); }
  if (g.bounce > 0) g.bounce = Math.max(0, g.bounce - dt);
  for (const st of g.sticks) st.catchT = Math.min(0.3, st.catchT + dt);
  g.t += dt; if (g.flash > 0) g.flash = Math.max(0, g.flash - dt);
  for (const st of g.sticks) st.char = Math.min(1, st.char + dt * 0.25);
  if (g.end) {
    // 全部くべた：炎がふくらんで切り込みへ移る
    g.end += dt;
    g.F = g.from + (1.25 - g.from) * Math.min(1, g.end / 0.9);
    if (g.end >= 1.0) { kindling = g.good >= g.need ? 'good' : 'normal'; grow.done = true; startRun(false); }
  } else {
    const peak = peakOf(g.lvl, g.need), { rise, hold, decay } = gt();
    if (g.t < rise) { const u = g.t / rise, e = 1 - (1 - u) * (1 - u); g.F = g.from + (peak - g.from) * e; }
    else if (g.t < rise + hold) g.F = peak * (1 + 0.03 * Math.sin(g.t * 9));
    else {
      const u = Math.min(1, (g.t - rise - hold) / decay);
      const floor = 0.02;
      g.F = peak + (floor - peak) * u;
      if (g.F < 0.09) {
        // 消えた：火口からやり直し（くべた小枝も外す）
        g.msg = '火が消えた。もう一度、火口に火を'; audio.bellows();
        grow = null; $('igbtns').hidden = true; endGrowUi();
        startIgnite(true);
        return;
      }
    }
  }
  // 炎の粒：大きさに合わせて数と広がりを変える
  const f = frameNow(), gg = igGeom(f);
  // 火の粉と細い煙（炎の舌は本番と同じ描き方なので、ここでは粒だけ）
  if (Math.random() < dt * (1 + 5 * g.F)) parts.spawn(1, gg.cx + (Math.random() - 0.5) * gg.s * 0.6, gg.cy, 0, 0);
  if (Math.random() < dt * (2.5 - 1.5 * Math.min(1, g.F))) parts.spawn(2, gg.cx, gg.cy - gg.s * 0.4 * g.F, 0, 0);
  // 小さな焚き火の音
  audio.crackle(8 + 40 * g.F, performance.now() / 1000, 0);
}
// 修正⑨：火が切り込みへ移ったあとも、育てた炎をしばらく残す（鍋を下ろす間と、計算の火が育つまで）。
// 計算の火は0秒から少しずつ大きくなるので、そのままだと一度消えたように見える
function carryK() {
  if (!grow || !grow.done || ending) return 0;
  if (phase === 'pot') return 1;
  if (phase !== 'run') return 0;
  return Math.max(0, 1 - sim.t / 10);
}
let cRate = null, cFl = null;
function carrySim(k) {
  const g = growSim();
  if (!cRate) { cRate = new Float32Array(N * N); cFl = new Float32Array(N * N); }
  for (let i = 0; i < N * N; i++) { cRate[i] = Math.max(sim.rate[i], g.rate[i] * k); cFl[i] = Math.max(sim.flameIn[i], g.flameIn[i] * k); }
  return { kind: sim.kind, rate: cRate, flameIn: cFl, power: Math.max(sim.power, g.power * k) };
}
// 育てている炎を本番の炎の絵で描くための、見た目だけの火元（計算には使わない）
let gRate = null, gFl = null;
function growPower() { if (!grow) return 0; const fl = grow.flash > 0 ? grow.flash / 0.45 : 0, F = Math.min(1.25, grow.F * (1 + 0.7 * fl)); return 5 + 75 * F * Math.sqrt(F); }
function growSim() {
  if (!gRate) { gRate = new Float32Array(N * N); gFl = new Float32Array(N * N); }
  gRate.fill(0); gFl.fill(0);
  // 修正⑮：くべどきに当たった直後は、炎が一瞬大きくなる（0.45秒で戻る）
  const fl = grow.flash > 0 ? grow.flash / 0.45 : 0;
  const F = Math.min(1.25, grow.F * (1 + 0.7 * fl)), r = 1.5 + 4.5 * F, k = sim.kind;
  for (let y = C - 8; y <= C + 8; y++) for (let x = C - 8; x <= C + 8; x++) {
    const d = Math.hypot(x + 0.5 - C, y + 0.5 - C); if (d > r) continue;
    const i = y * N + x, w = (1 - d / r) * (0.4 + 0.6 * F);
    if (k[i] === KIND.SLOT) gFl[i] = w * 900; else gRate[i] = w;
  }
  return { kind: k, rate: gRate, flameIn: gFl, power: growPower() };
}
function drawGrow(ctx, f) {
  const g = grow; if (!g) return;
  const gg = igGeom(f), R0 = gg.s * 1.6;
  // 火口（麻ひもと杉の葉の小さな巣）
  ctx.save();
  ctx.translate(gg.cx, gg.cy - (g.bounce > 0 ? Math.sin(g.bounce / 0.12 * Math.PI) * 2 : 0)); ctx.scale(1, f.k);
  drawTinder(ctx, R0, 0.95, Math.min(1, 0.3 + g.fed * 0.25));
  // くべた小枝：外ほど明るい木肌、焼けるほど黒く、先に熾火
  for (const st of g.sticks) {
    const L = R0 * st.len, x = Math.cos(st.a) * L, y = Math.sin(st.a) * L;
    const c0 = Math.round(120 - 95 * st.char), c1 = Math.round(84 - 70 * st.char), c2 = Math.round(54 - 46 * st.char);
    ctx.strokeStyle = `rgb(${c0},${c1},${c2})`; ctx.lineWidth = Math.max(2, view.st.s * 0.9); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-x, -y); ctx.lineTo(x, y); ctx.stroke();
    if (st.char > 0.3) { ctx.fillStyle = `rgba(255,${120 + 60 * Math.random() | 0},40,${0.5 * st.char})`; ctx.beginPath(); ctx.arc(x * 0.35, y * 0.35, ctx.lineWidth * 0.5, 0, 6.283); ctx.fill(); }
    // 着いたばかりの小枝は、中心側の先から火が移って赤く光る
    if (st.catchT < 0.3) { const k = st.catchT / 0.3; ctx.fillStyle = `rgba(255,${150 + 60 * k | 0},60,${0.9 * k})`; ctx.beginPath(); ctx.arc(x * 0.15, y * 0.15, ctx.lineWidth * 0.9, 0, 6.283); ctx.fill(); }
  }
  ctx.restore();
  // 根元の熾火の光（炎そのものは本番と同じ描き方で、この上に重ねる）
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const r = R0 * (0.3 + g.F * 0.5), gr = ctx.createRadialGradient(gg.cx, gg.cy, 0, gg.cx, gg.cy, r);
  gr.addColorStop(0, `rgba(255,170,70,${0.25 + 0.3 * g.F})`); gr.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(gg.cx, gg.cy, r, r * Math.max(0.5, f.k), 0, 0, 6.283); ctx.fill();
  ctx.restore();
}
// 火口：切ったときに出た削りくずの山（修正⑨）。量は切った割合 shav.r で決まる。burnt 0〜1 で中から焦げる。grow 0〜1 で集まる途中の大きさ
function drawTinder(ctx, R0, a, burnt = 0, grow = 1) {
  const rr = R0 * (0.2 + 0.22 * shav.r) * grow, n = Math.round((30 + 45 * shav.r) * grow);
  let sd = 4242;
  const rnd = () => { sd = (Math.imul(sd, 1103515245) + 12345) >>> 0; return sd / 4294967296; };
  // 山の影と、下の粉
  ctx.fillStyle = `rgba(0,0,0,${0.35 * a})`; ctx.beginPath(); ctx.ellipse(rr * 0.1, rr * 0.18, rr * 1.15, rr * 0.9, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = `rgba(214,184,138,${0.8 * a})`; ctx.beginPath(); ctx.ellipse(0, 0, rr, rr * 0.8, 0, 0, 6.283); ctx.fill();
  // 丸まった削りくずを重ねる（外ほど明るく、上ほど光が当たる）
  for (let i = 0; i < n; i++) {
    const an = rnd() * 6.283, d = rr * Math.sqrt(rnd()) * 0.9, x = Math.cos(an) * d, y = Math.sin(an) * d * 0.8;
    const t = 0.75 + rnd() * 0.3 - (y / rr) * 0.08, ch = Math.max(0, burnt * 1.6 - d / rr) ;
    const c = [240 * t, 214 * t, 168 * t].map(v => v * (1 - Math.min(0.85, ch)) | 0);
    ctx.strokeStyle = `rgba(${c[0]},${c[1]},${c[2]},${a})`; ctx.lineWidth = Math.max(0.8, R0 * 0.018);
    const cr = R0 * (0.03 + rnd() * 0.04), a0 = rnd() * 6.283;
    ctx.beginPath(); ctx.arc(x, y, cr, a0, a0 + 3.5 + rnd() * 2); ctx.stroke();
  }
}
function drawGather(ctx, f, g) {
  // 木口に残った削りくずが、中心へ寄って山になる（少しずつずらして動き出す）
  const k = gather.t / gather.dur;
  for (const c of gather.chips) {
    const u = Math.max(0, Math.min(1, (k - c.delay) / (1 - c.delay)));
    if (u >= 1) continue;
    const e = u * u * (3 - 2 * u);
    const gx = c.gx + (C + c.ox - c.gx) * e, gy = c.gy + (C + c.oy - c.gy) * e;
    const p = view.toScreen(f, gx, gy), L = (c.sliver ? c.len : c.len * 0.5) * view.st.s;
    ctx.strokeStyle = `rgba(${240 * c.tone | 0},${214 * c.tone | 0},${168 * c.tone | 0},.95)`; ctx.lineWidth = Math.max(1.4, view.st.s * 0.3);
    ctx.beginPath(); ctx.moveTo(p.x - Math.cos(c.rot) * L / 2, p.y - Math.sin(c.rot) * L / 2 * f.k); ctx.lineTo(p.x + Math.cos(c.rot) * L / 2, p.y + Math.sin(c.rot) * L / 2 * f.k); ctx.stroke();
  }
  void g;
}
function drawFly(ctx) {
  // くべた小枝：ボタンから中心へ、回りながら弧を描いて飛ぶ
  const fl = grow.fly, u = Math.min(1, fl.t / Math.max(0.001, fl.dur));
  const x = fl.x0 + (fl.x1 - fl.x0) * (1 - (1 - u) * (1 - u)), y = fl.y0 + (fl.y1 - fl.y0) * u - Math.sin(Math.PI * u) * 90;
  const L = view.st.s * 7 * 1.1, rot = fl.rot0 + fl.spin * u;
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = Math.max(3, view.st.s); ctx.beginPath(); ctx.moveTo(-L / 2 + 2, 3); ctx.lineTo(L / 2 + 2, 3); ctx.stroke();
  ctx.strokeStyle = '#8f6440'; ctx.beginPath(); ctx.moveTo(-L / 2, 0); ctx.lineTo(L / 2, 0); ctx.stroke();
  ctx.strokeStyle = '#b8895c'; ctx.lineWidth = Math.max(1, view.st.s * 0.35); ctx.beginPath(); ctx.moveTo(-L / 2, -1); ctx.lineTo(L / 2, -1); ctx.stroke();
  // 小さな枝分かれ
  ctx.strokeStyle = '#8f6440'; ctx.lineWidth = Math.max(1.5, view.st.s * 0.5); ctx.beginPath(); ctx.moveTo(L * 0.1, 0); ctx.lineTo(L * 0.28, -L * 0.12); ctx.stroke();
  ctx.restore();
}
function startGather() {
  const src = shav.dust || [];
  const pick = []; const step = Math.max(1, src.length / 120);
  for (let i = 0; i < src.length && pick.length < 120; i += step) pick.push(src[i | 0]);
  gather = { t: 0, dur: reduceMotion() ? 0.01 : 0.6 + 0.3, chips: pick.map((c, i) => ({ ...c, delay: (i % 10) / 10 * 0.33, ox: (Math.random() - 0.5) * 2, oy: (Math.random() - 0.5) * 2 })) };
}
// 修正⑮：おまかせで育てるボタンはなくした（毎回自分で小枝をくべる。テストは ?test=1 の自動で進める）
function enableRun() { $('speedbtn').disabled = false; hud(); }
// 修正⑪：炭布（チャークロス）。火花を受けて赤い点ができ、3回目で火種が育ち、火口へ包まれる
function drawCharCloth(ctx, g, f, tx, ty, S) {
  const w = ig.ember > 0.45 ? Math.min(1, (ig.ember - 0.45) / 0.4) : 0, e = w * w * (3 - 2 * w);
  if (e >= 1) return;
  const x0 = tx - S * 0.36, y0 = ty - S * 0.1;
  const x = x0 + (g.cx - x0) * e, y = y0 + (g.cy - y0) * e - Math.sin(e * Math.PI) * g.s * 0.35;
  const sz = S * 0.3 * (1 - 0.7 * e);
  ctx.save(); ctx.translate(x, y); ctx.scale(1, 1 - (1 - f.k) * e); ctx.rotate(-0.35 + e * 1.4);
  // 黒く焼いた布：ふちのほつれた四角
  ctx.fillStyle = '#1d1916'; ctx.beginPath();
  const pts = 14;
  for (let i = 0; i < pts; i++) {
    const side = (i / pts) * 4, k = Math.floor(side), u = side - k;
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]][k], d = [[-1, -1], [1, -1], [1, 1], [-1, 1]][(k + 1) % 4];
    const jit = 1 + Math.sin(i * 7.3) * 0.08;
    const px = (c[0] + (d[0] - c[0]) * u) * sz * 0.5 * jit, py = (c[1] + (d[1] - c[1]) * u) * sz * 0.5 * jit;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(90,80,70,.5)'; ctx.lineWidth = 0.8; ctx.stroke();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of ig.specks || []) if (p.a > 0) { ctx.fillStyle = `rgba(255,120,40,${p.a * 0.9})`; ctx.beginPath(); ctx.arc(p.x * sz * 0.5, p.y * sz * 0.5, sz * 0.05, 0, 6.283); ctx.fill(); }
  if (ig.ember > 0) {
    const r = sz * (0.12 + 0.3 * Math.min(1, ig.ember / 0.45)), fl = 0.8 + 0.2 * Math.sin(ig.t * 23);
    const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    gr.addColorStop(0, `rgba(255,190,90,${fl})`); gr.addColorStop(0.5, `rgba(255,90,30,${0.7 * fl})`); gr.addColorStop(1, 'rgba(255,60,20,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.283); ctx.fill();
  }
  ctx.restore();
}
function drawIgnite(ctx, f) {
  const g = igGeom(f);
  // 火口：削りくずが中心へ寄って山になる
  if (gather && gather.t < gather.dur) drawGather(ctx, f, g);
  const gk = gather ? Math.min(1, gather.t / gather.dur) : 1;
  ctx.save(); ctx.translate(g.cx, g.cy); ctx.scale(1, f.k); drawTinder(ctx, g.s * 1.6, 0.95, 0, 0.25 + 0.75 * gk * gk * (3 - 2 * gk)); ctx.restore();
  let x = g.hx, y = g.hy;
  // マッチ・ライター・バーナーは中心へ運ぶ（火の出るところを中心へ）
  if (ig.pos && ig.dragging) { x = ig.pos.x; y = ig.pos.y; }
  if (ig.move) {
    const from = ig.move.from || { x: g.hx, y: g.hy };
    const u = Math.min(1, ig.move.t), e = 1 - (1 - u) * (1 - u);
    x = from.x + (g.cx - from.x) * e; y = from.y + (g.cy - from.y) * e;
  }
  // メタルマッチ：火花が落ちる火口（中心）がほのかに光る。火打ち石は炭布を包んでから光る
  if (ig.tool === 'flint' || ig.tool === 'ferro') {
    const a = ig.tool === 'flint' ? (ig.ember > 0.45 ? Math.min(1, (ig.ember - 0.45) / 0.45) * 0.9 : 0) : Math.min(1, ig.strikes / 2) * 0.5 + (ig.ember > 0 ? ig.ember : 0);
    if (a > 0) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; const gr = ctx.createRadialGradient(g.cx, g.cy, 0, g.cx, g.cy, g.s * 0.6); gr.addColorStop(0, `rgba(255,150,60,${a})`); gr.addColorStop(1, 'rgba(255,90,20,0)'); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(g.cx, g.cy, g.s * 0.6, 0, 6.283); ctx.fill(); ctx.restore(); }
  }
  drawTool(ctx, ig.tool, x, y, g.s * 1.8, { swing: ig.swing, lit: ig.lit, t: ig.t, wheel: ig.wheel });
  if (ig.tool === 'flint') drawCharCloth(ctx, g, f, x, y, g.s * 1.8);   // 炭布は石の上に載せて、火花を受ける
  // 中心の目印（火を入れる場所）
  ctx.save(); ctx.strokeStyle = `rgba(232,199,154,${0.35 + 0.25 * Math.sin(ig.t * 4)})`; ctx.setLineDash([3, 5]); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(g.cx, g.cy, g.s * 0.35, g.s * 0.35 * f.k, 0, 0, 6.283); ctx.stroke(); ctx.restore();
}
export function debugIgnite() { const w = grow && !grow.end ? growWindow(grow) : null; return { phase, tool: ig && ig.tool, strikes: ig && ig.strikes, lit: ig && ig.lit, drop: pot ? pot.drop : null, fed: grow ? grow.fed : 0, good: grow ? grow.good : 0, inWindow: !!(w && w.inside), F: grow ? grow.F : 0, kindling, word: grow && grow.msgT > 0 ? grow.msg : '', flash: grow ? grow.flash || 0 : 0, hint: !$('ighint').hidden }; }

// ---- 段階B：世話 ----
function stepCare(dt, gdt, f) {
  if (phase !== 'run') return;
  // 段階C：お題を満たして下ろす器具（1.4秒で持ち上げて運び去る）
  if (pot && pot.liftT !== undefined && pot.lift > 0 && pot.lift < 1 && !ending) { pot.liftT += dt; pot.lift = Math.min(1, pot.liftT / 1.4); }
  // 器具の合図：スキレットは帯の中、ダッチオーブンは下限以上（0〜1へゆっくり寄せる）
  if (cook && pot && pot.fall === 0 && !(pot.lift > 0)) {
    const g = stage.goal, p = sim.power;
    const on = cook === 'skillet' ? (p >= g.low && p <= g.high) : cook === 'dutch' ? p >= g.low : false;
    cookSig += ((on ? 1 : 0) - cookSig) * Math.min(1, dt * 3);
  } else cookSig = 0;
  if (!ended && gdt > 0) { if (sim.t >= 10 && sim.power < 2 * P.extP) careWeak += gdt; else careWeak = 0; }
  if (!ended && careWeak >= 3 && sim.twigLeft > 0) careHint('twig');
  // 傾いたブロック（火ばさみの押しどき）は0.1秒ごとに確かめる
  careTbT -= dt;
  if (careTbT <= 0) { careTbT = 0.1; careTb = ended ? null : sim.tiltedBlock(); }
  // 傾く間：きしむ音の間隔が詰まり、外へ炭と火の粉がこぼれる
  if (!paused) for (const tl of view.st.tilts) {
    const p = Math.max(0, Math.min(1, (sim.t - tl.t0) / Math.max(0.001, tl.until - tl.t0)));
    if (now >= tl.nextCreak) { audio.creak(); tl.nextCreak = now + 2.4 - 1.9 * p; }
    if (now >= tl.nextSpark) {
      const q = view.toScreen(f, tl.gx + tl.ux * 6, tl.gy + tl.uy * 6);
      burst(q.x, q.y, Math.round(1 + 4 * p), 0.8);
      tl.nextSpark = now + 0.55 - 0.35 * p;
    }
  }
  if (tongsAnim) {
    const ta = tongsAnim; if (!paused) ta.t += dt;
    if (!ta.clicked && ta.t >= 0.3) { ta.clicked = true; audio.tongsClick(); }
    // つかんだ瞬間に計算でも内側へ倒す（傾いたブロックがもうなければ、回数は減らない）
    if (!ta.done && ta.t >= 0.35) { ta.done = true; if (!ended && sim.tongs()) { careTb = null; handleEvents(f); } else ta.miss = true; }
  }
  if (twigRun) {
    const tw = twigRun; tw.t += dt;
    if (!tw.landed && tw.t >= tw.fly) { tw.landed = true; audio.twigLand(); audio.vibrate(10); }
    if (!tw.popped && tw.t >= tw.fly + tw.ins + 0.05) {
      tw.popped = true; audio.pop(); flare = Math.max(flare, 0.4);
      const c = view.toScreen(f, C, C); burst(c.x, c.y, 14, 1.4);
    }
    if (tw.t >= tw.fly + tw.ins + 0.6) twigRun = null;
  }
}
function cookName() { return cook === 'skillet' ? 'スキレット' : cook === 'dutch' ? 'ダッチオーブン' : '鍋'; }
// 段階C：器具の合図と、ふさいだ出口から縁の下を横へ逃げる煙
function drawCookSignals(pm, f, dt) {
  if (!pm || pm.rx <= 0 || pot.drop < 1 || pot.lift > 0) return;
  if (cook === 'skillet' && cookSig > 0.3) {
    // 帯の中：油が細かくはぜて、白い粒と細い煙
    oilT -= dt;
    if (oilT <= 0) {
      oilT = 0.12 + Math.random() * 0.35 / cookSig;
      const a = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * 0.8;
      const x = pm.x + Math.cos(a) * pm.rx * rr, y = pm.y + Math.sin(a) * pm.ry * rr;
      parts.spawn(1, x, y, (Math.random() - 0.5) * 30, -40 - Math.random() * 40, 0.25);
      if (Math.random() < 0.5) parts.spawn(2, x, y - 2, 0, 0, 1.4);
      if (Math.random() < 0.6) audio.oilPop();
    }
  }
  if (cook === 'dutch' && cookSig > 0.3) {
    // 下限以上：ふたの縁から湯気
    const n = poisson(dt * 5 * cookSig);
    for (let j = 0; j < n; j++) { const a = Math.PI * (0.95 + Math.random() * 1.1); parts.spawn(3, pm.x + Math.cos(a) * pm.rx * 1.03, pm.y + Math.sin(a) * pm.ry - 1, 0, 0); }
  }
  // ふさいだ分だけ、器具の縁の下から煙が横へ逃げる
  const cover = Math.min(1, (potRad / 14) * (potRad / 14));
  rimT -= dt * cover * Math.min(1, sim.power / 40);
  if (rimT <= 0) {
    rimT = 0.18 + Math.random() * 0.3;
    const sx = Math.random() < 0.5 ? -1 : 1, by = f.topY + 2;
    parts.spawn(2, st_cx() + sx * pm.rx * 1.02, by, sx * (25 + Math.random() * 25), -12 - Math.random() * 10, 2.2);
  }
}
function st_cx() { return view.st.cx; }
// 手前の溝の口（外周に開いた溝のうち、いちばん手前で中心寄りのもの）
function twigMouth(f) {
  let best = null, bs = -Infinity;
  for (const m of mouths) { if (sim.kind[(m.y | 0) * N + (m.x | 0)] !== KIND.SLOT) continue; const sc = m.y - Math.abs(m.x - C) * 0.6; if (sc > bs) { bs = sc; best = m; } }
  const top = best ? view.toScreen(f, best.x, best.y) : view.toScreen(f, C, C);
  const depth = DEPTHS[sim.depth ?? 1];
  return best ? { x: top.x, y: top.y + f.hb * depth * 0.5, top } : { x: top.x, y: top.y, top };
}
function startTongs() {
  const tb = careTb || sim.tiltedBlock(); if (!tb || sim.tongsLeft <= 0) return;
  let gx = 0, gy = 0; for (const i of tb.cells) { gx += i % N + 0.5; gy += ((i / N) | 0) + 0.5; } gx /= tb.cells.length; gy /= tb.cells.length;
  const dx = gx - C, dy = gy - C, L = Math.sqrt(dx * dx + dy * dy) || 1;
  hideCareHint();
  if (reduceMotion()) { tongsAnim = null; if (sim.tongs()) { careTb = null; handleEvents(frameNow()); } return; }
  tongsAnim = { t: 0, gx, gy, ux: dx / L, uy: dy / L, clicked: false, done: false };
}
function startTwigRun() {
  const f = frameNow(), m = twigMouth(f), cr = $('burn-cv').getBoundingClientRect(), br = $('twigrun').getBoundingClientRect();
  const rm = reduceMotion();
  twigRun = { t: 0, fly: rm ? 0 : 0.45, ins: rm ? 0 : 0.25, x0: br.left + br.width / 2 - cr.left, y0: br.top - cr.top, x1: m.x, y1: m.y, tx: m.top.x, ty: m.top.y, rot0: Math.random() * 6.283, spin: (Math.random() < 0.5 ? -1 : 1) * 9.4, landed: false, popped: false };
  audio.tick(900);
}
function drawTwigStick(ctx, L, alpha) {
  ctx.globalAlpha = alpha; ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = Math.max(3, view.st.s); ctx.beginPath(); ctx.moveTo(-L / 2 + 2, 3); ctx.lineTo(L / 2 + 2, 3); ctx.stroke();
  ctx.strokeStyle = '#8f6440'; ctx.beginPath(); ctx.moveTo(-L / 2, 0); ctx.lineTo(L / 2, 0); ctx.stroke();
  ctx.strokeStyle = '#b8895c'; ctx.lineWidth = Math.max(1, view.st.s * 0.35); ctx.beginPath(); ctx.moveTo(-L / 2, -1); ctx.lineTo(L / 2, -1); ctx.stroke();
}
function drawTwigRun(ctx, f) {
  const tw = twigRun, L0 = view.st.s * 7 * 1.1;
  ctx.save();
  if (tw.t < tw.fly) {
    // ボタンから溝の口へ、回りながら弧を描いて飛ぶ
    const u = tw.t / tw.fly;
    const x = tw.x0 + (tw.x1 - tw.x0) * (1 - (1 - u) * (1 - u)), y = tw.y0 + (tw.y1 - tw.y0) * u - Math.sin(Math.PI * u) * 90;
    const aim = Math.atan2(tw.ty - tw.y1, tw.tx - tw.x1);
    ctx.translate(x, y); ctx.rotate(tw.rot0 + tw.spin * u * (1 - u) + (aim - tw.rot0) * u * u);
    drawTwigStick(ctx, L0, 1);
  } else if (tw.t < tw.fly + tw.ins) {
    // 口から中へ差し込まれて見えなくなる（奥の端から短くなる）
    const u = (tw.t - tw.fly) / Math.max(0.001, tw.ins), aim = Math.atan2(tw.ty - tw.y1, tw.tx - tw.x1);
    const L = L0 * (1 - u * 0.85);
    ctx.translate(tw.x1 - Math.cos(aim) * (L / 2) + Math.cos(aim) * L0 * 0.5 * u, tw.y1 - Math.sin(aim) * (L / 2) + Math.sin(aim) * L0 * 0.5 * u);
    ctx.rotate(aim);
    drawTwigStick(ctx, L, 1 - u * 0.4);
  }
  ctx.restore();
}
function careHint(kind) {
  const key = 'care:' + kind;
  if (!careSeen || careSeen.has(key) || tutOn) return;
  careSeen.add(key); if (careSave) careSave([...careSeen]);
  const el = $('carehint'), btn = $(kind === 'tongs' ? 'tongs' : 'twigrun'), bar = el.parentElement;
  el.textContent = kind === 'tongs' ? '傾いた壁は、火ばさみで内側へ倒せる' : '火が弱ったら、小枝を足せる';
  el.hidden = false;
  // 修正⑯：ボタンは押しどきに出るので、出たあと（次の描画）で位置を決める
  requestAnimationFrame(() => {
    const br = btn.getBoundingClientRect(), pr = bar.getBoundingClientRect();
    el.style.left = Math.max(el.offsetWidth / 2 + 8, Math.min(pr.width - el.offsetWidth / 2 - 8, br.left + br.width / 2 - pr.left)) + 'px';
    el.classList.add('on');
  });
  clearTimeout(careHintTimer); careHintTimer = setTimeout(hideCareHint, 4500);
}
function hideCareHint() { const el = $('carehint'); if (!el) return; el.classList.remove('on'); clearTimeout(careHintTimer); careHintTimer = setTimeout(() => { el.hidden = true; }, 220); }
export function debugCook() { return { cook, potRad, viewCook: view.st.cook, lift: pot ? pot.lift || 0 : null, fall: pot ? pot.fall : null, sig: cookSig, potOn: sim.potOn, lifted: !!sim.potLifted, badge: $('b-badge').classList.contains('on') ? $('b-badge').textContent : '' }; }
export function debugCare() {
  return { twigLeft: sim.twigLeft, tongsLeft: sim.tongsLeft, twigUsed: sim.twigUsed, tongsUsed: sim.tongsUsed, tilting: view.st.tilts.length, tilted: !!careTb, weak: careWeak,
    twigGlow: $('twigrun').classList.contains('glow'), tongsGlow: $('tongs').classList.contains('glow'), tongsDisabled: $('tongs').disabled, twigDisabled: $('twigrun').disabled,
    twigShown: $('twigrun').classList.contains('show'), tongsShown: $('tongs').classList.contains('show'), fuigo: !!document.getElementById('fuigo'),
    hint: $('carehint').hidden ? '' : $('carehint').textContent, pile: sim.pile, collapses: sim.collapses, twigAnim: !!twigRun, tongsAnim: !!tongsAnim };
}

export function enterBurn(stg, state) {
  stage = stg; bstate = state;
  cook = cookwareOf(stg); potRad = potROf(stg) || P.potR; cookSig = 0; oilT = 0; rimT = 0;
  log = makeLog(stage.log);
  const cuts = []; for (const h of state.hands) for (const c of h.cuts) cuts.push(c);
  sim = createSim(stage.log, { depth: state.depth, cuts, ...potSpec(stage) }, { record: true });
  pot = potOf(stage) > 0 ? { fall: 0, ux: 0, uy: 0, drop: 0 } : null;
  tr = createTracker(stage, sim);
  field = createField(log, stage.log.species);
  field.setEco(eco || lite);
  view = createView(log, stage.log);
  view.setCook(cook || 'pot');
  view.st.eco = eco;
  view.st.lite = eco || lite;
  parts = createParticles(eco ? 150 : 300);
  flames = createFlames(view, log);
  mouths = frontMouths(log, sim.kind); slot0 = Uint8Array.from(sim.kind, (k) => k === KIND.SLOT ? 1 : 0);
  result = null; ended = false; acc = 0; lastT = 0; lastDrawT = 0; flare = 0; seenEv = 0; paused = false; hiddenPause = false;
  smokeHist = []; lastSec = -1; chimney = false; creaked = false; anyCreak = false; anyWobble = false; lastCreak = -9;
  perf = { compute: [], draw: [], frames: 0, fpsT: 0, fps: 0, seen: 0, slow: 0 };
  setupHud();
  showWind($('b-wind'), stage);
  grow = null; kindling = 'normal'; endGrowUi(); tutPaused = false;
  careWeak = 0; careTb = null; careTbT = 0; twigRun = null; tongsAnim = null; hideCareHint();
  ending = null; frozen = null; resultShown = false; skipToResult = false; if (bo) bo.dispose(); bo = null; view.st.glowMul = 1; view.st.burnHoles = null; view.st.hgt = null; view.st.slot0 = null; view.st.hgtVer = 0; view.st.stH = null; view.st.stHVer = 0; view.st.hOff = null; view.st.quench = null; if (pot) { pot.lift = 0; pot.carry = 0; } $('waterbtn').hidden = true; document.querySelector('.burnctl').classList.remove('ending');
  startIgnite();
  setSpeed(state.speed ?? 1);
  $('toresult').hidden = true; $('pause').hidden = true; $('perf').hidden = !tune;
  $('b-badge').classList.remove('on');
  layout();
  running = true;
  audio.burnStart();
  // 切る画面の丸太を0.6秒かけて斜めに倒す
  obl = 0; tweenTo(1, reduceMotion() ? 0 : 0.6);
  quitTo = null; quitOpen = false; $('quitsheet').classList.remove('on');
  setBackGuard(() => { if (quitOpen) closeQuit(); else openQuit(); });
  raf = requestAnimationFrame(loop);
}
export function leaveBurn() { quitOpen = false; $('quitsheet').classList.remove('on'); tutorialHide(); running = false; if (raf) cancelAnimationFrame(raf); raf = 0; audio.burnStop(); }
export function debugBurn() { return { wobble: anyWobble, autoSlowed, falling: view ? view.st.falling.map(f => ({ t: f.t, w: f.w, h: f.h, n: f.n, ux: f.ux, uy: f.uy, sw: f.spr.width })) : [], chunks: view ? view.st.chunks.length : 0, t: sim && sim.t, done: tr && tr.done, ended, obl, speed, power: sim && sim.power, particles: parts && parts.alive(), collapses: sim && sim.collapses, result: result && { cleared: result.cleared, stars: result.stars, reason: result.reasonName } }; }
export function setSpeedDebug(v) { if (phase === 'ignite') finishIgnite(true); else if (phase === 'grow') { kindling = 'normal'; grow = null; startRun(true); } else if (phase === 'pot') { pot.drop = 1; phase = 'run'; enableRun(); } setSpeed(v); }
export function perfStats() { const avg = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length); return { fps: perf.fps, compute: avg(perf.compute), draw: avg(perf.draw), lite }; }
