// タイトル（実装計画 段階4の作業1、仕様書「タイトル」）
// 焚き火台の上で、実際の計算で丸太が燃えている（十字に切ったスギ、5倍速）。
// 修正⑭：燃え進んだら、燃やす画面と同じようにボロボロ崩れて灰の山になるまで流し、熾火が消えたら暗くして新しい丸太に替える。
import { N, KIND, DIR_X, makeLog } from '../core/grid.js';
import { P, DEPTHS } from '../core/params.js';
import { createSim } from '../core/sim.js';
import { templateCuts, expandCuts } from '../core/cut.js';
import { woodFor } from '../render/wood.js';
import { createField } from '../render/field.js';
import { createView, frontMouths } from '../render/view.js';
import { createParticles } from '../render/particles.js';
import { createFlames } from '../render/flames.js';
import * as audio from '../audio/audio.js';
import { woodPx } from './cut.js';
import { createBurnout } from './burnout.js';

const $ = (id) => document.getElementById(id);
const DEF = { species: 'sugi', shape: { type: 'circle', r: 26 }, knots: [] };
const SPEED = 5;
const PRE_STEPS = 220;            // 火が回ってから見せる（22ゲーム秒ぶん先に進めておく）
let sim, log, field, view, parts, flames, woodImg, mouths;
let raf = 0, running = false, lastT = 0, acc = 0, fade = 0, eco = false, lastDrawT = 0, bed = false;
let bo = null, boPhase = '', boT = 0, slot0 = null;
const BO_START = 0.55, BO_SPEED = SPEED, BO_K = SPEED / 10;   // 燃料が55%を切ったら崩れ始める。修正⑱：崩れている間も同じ速さ（急に速くしない）。崩れの間隔はゲームの時間で
const burnList = new Int32Array(N * N), burnW = new Float32Array(N * N);

export function setTitleEco(v) { eco = !!v; }

let tPeak = 0;
function newLog() {
  if (bo) { bo.dispose(); bo = null; }
  boPhase = ''; boT = 0;
  log = makeLog(DEF);
  // 回す角度を毎回変えて、同じ絵が続かないようにする（計算そのものは決まった手順）
  const rot = [0, 1, 2, 3][(Math.random() * 4) | 0];
  const cuts = expandCuts(log, templateCuts('cross', rot), 2);
  sim = createSim(DEF, { depth: 1, cuts, pot: 0 }); tPeak = 0;
  for (let i = 0; i < PRE_STEPS; i++) sim.step();
  field = createField(log, DEF.species);
  field.setEco(eco);
  view = createView(log, DEF);
  view.st.eco = eco;
  parts = createParticles(eco ? 120 : 220);
  flames = createFlames(view, log);
  mouths = frontMouths(log, sim.kind);
  slot0 = Uint8Array.from(sim.kind, (k) => k === KIND.SLOT ? 1 : 0);
  layout();
}

function layout() {
  const cv = $('title-cv');
  const W = cv.clientWidth, H = cv.clientHeight;
  if (!W || !H) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
  // 丸太は画面のやや下（上は題字と炎の空間、下は「はじめる」）。描く範囲は幅いっぱい・高さ56%、丸太は幅の62%
  view.resize(W, H * 0.56, dpr, 0.62);
  view.st.offX = 0; view.st.offY = H * 0.26;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  woodImg = woodFor(log, DEF, woodPx(view.st.s, dpr), 'title', (img) => { woodImg = img; });
}

function poisson(m) { let n = Math.floor(m); if (Math.random() < m - n) n++; return n; }
function spawn(dt, f) {
  const k = sim.kind, rate = sim.rate, inside = log.inside;
  let n = 0, wsum = 0;
  for (let i = N; i < N * N - N; i++) {
    const r = rate[i];
    if (r <= 0 || !inside[i]) continue;
    if (k[i - 1] === KIND.SLOT || k[i + 1] === KIND.SLOT || k[i - N] === KIND.SLOT || k[i + N] === KIND.SLOT || !inside[i - 1] || !inside[i + 1] || !inside[i - N] || !inside[i + N]) { burnList[n] = i; wsum += r; burnW[n++] = wsum; }
  }
  const m = poisson(dt * (sim.power / 100) * 150 * 2);
  for (let j = 0; j < m && n > 0; j++) {
    const r = Math.random() * wsum;
    let lo = 0, hi = n - 1;
    while (lo < hi) { const mm = (lo + hi) >> 1; if (burnW[mm] < r) lo = mm + 1; else hi = mm; }
    const i = burnList[lo];
    const p = view.toScreen(f, (i % N) + Math.random(), ((i / N) | 0) + Math.random());
    parts.spawn(0, p.x, p.y, 0, 0);
    if (Math.random() < 0.06) parts.spawn(1, p.x, p.y, 0, 0);
  }
}

function loop(t) {
  raf = 0;
  if (!running) return;
  if (eco && lastDrawT && t - lastDrawT < 30) { raf = requestAnimationFrame(loop); return; }
  lastDrawT = t;
  const dt = Math.min(0.1, (t - (lastT || t)) / 1000); lastT = t;
  const now = t / 1000;
  const f = view.frame(1, 1);   // 修正⑨：タイトルは丸太の高さを変えない（燃え進みは天面の炭・灰と炎で見せる）
  // 修正⑭：燃え進んだら崩れ始め、灰の山になって熾火が消えるまで流す
  // 修正⑯：育った火は途中で消えない（熾火で燃え尽きるまで続ける）
  if (sim.power > tPeak) tPeak = sim.power;
  if (sim.ended === 'extinguished') sim.startSmolder(tPeak);
  if (!bo && (sim.remaining < BO_START || sim.ended || (sim.t > 40 && sim.power < 2 && !sim.smolder))) {
    bo = createBurnout({ sim, log, view, frame: () => view.frame(1, 1), top: () => ({ woodImg, field }), parts, audio: null, Dw: f.hb * DEPTHS[1], slot0, species: DEF.species });
    boPhase = 'crumble'; boT = 0;
  }
  let glow = 1;
  if (bo) {
    bo.growHoles(dt);
    if (boPhase === 'crumble') { const walls = bo.crumble(dt * BO_K, !!sim.ended); if (sim.ended && !walls) boPhase = 'sink'; }
    else if (boPhase === 'sink') { if (bo.sinkStump(dt * BO_K)) { boPhase = 'embers'; boT = 0; } }
    else if (boPhase === 'embers') { boT += dt; glow = Math.max(0, 1 - boT / 4); if (boT > 4.5) boPhase = 'out'; }
  }
  view.st.glowMul = glow * (bo ? 0.85 + 0.15 * Math.sin(now * 3.8) : 1);
  const out = boPhase === 'out';
  if (out) fade = Math.min(1, fade + dt / 0.8);
  else fade = Math.max(0, fade - dt / 0.8);
  if (out && fade >= 1) newLog();
  if (!out && !sim.ended) {
    acc += dt * (bo ? BO_SPEED : SPEED) / P.dt;
    const t0 = performance.now();
    while (acc >= 1 && !sim.ended) { sim.step(); acc -= 1; if (performance.now() - t0 > 8) { acc = 0; break; } }
  }
  const cv = $('title-cv'), ctx = cv.getContext('2d');
  const { dpr } = view.st;
  field.update(sim, now);
  view.buildSide(f, mouths, DEPTHS[1], sim.kind);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  ctx.setTransform(dpr, 0, 0, dpr, view.st.offX * dpr, view.st.offY * dpr);
  view.drawGround(ctx, f, sim.power);
  view.stepFalls(dt, dt * (bo ? BO_SPEED : SPEED), () => {});
  view.drawChunks(ctx, f, now);
  view.drawSide(ctx);
  view.drawPitFloor(ctx, f, Math.min(1, 0.35 + sim.power / 50) * glow, now);
  view.drawWalls(ctx);
  view.drawFireLight(ctx, f, sim.power, now);
  view.drawTopDirect(ctx, f, woodImg, field);
  view.drawFalls(ctx, f);
  flames.update(sim, dt);
  flames.draw(ctx, f, now, 0);
  spawn(dt, f);
  parts.step(dt, 0);
  parts.draw(ctx, 1);
  if (fade > 0) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = `rgba(16,12,9,${fade})`; ctx.fillRect(0, 0, cv.width, cv.height); }
  // 音：最初のタップのあとに、パチパチと火の音を流す
  if (audio.ready()) {
    if (!bed) { audio.burnStart(); bed = true; }
    audio.crackle(sim.power * (1 - fade), now, 0);
    audio.burnUpdate(sim.power / 100 * (1 - fade) * 0.7, 0, 0);
  }
  raf = requestAnimationFrame(loop);
}

export function enterTitle({ storageOk }) {
  $('t-note').hidden = storageOk;
  if (!sim) newLog(); else layout();
  running = true; lastT = 0; lastDrawT = 0;
  raf = requestAnimationFrame(loop);
}
export function leaveTitle() {
  running = false; if (raf) cancelAnimationFrame(raf); raf = 0;
  if (bed) { audio.burnStop(); bed = false; }
}
export function initTitle({ start, settings }) {
  $('t-start').addEventListener('click', () => { audio.unlock(); start(); });
  $('t-settings').addEventListener('click', () => settings());
  window.addEventListener('resize', () => { if (running && view) { layout(); view.st.sideKey = ''; } });
}
export function debugTitle() { return sim && { t: sim.t, power: sim.power, running, fade, phase: boPhase || 'burn', remaining: sim.remaining }; }
