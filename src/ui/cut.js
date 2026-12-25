// 切る画面（仕様書「切る画面」、実装計画 段階1の作業4〜7）
import { showWind } from './wind.js';
import { N, C, KIND, DIR_X, DIR_Y, makeLog, snapPoint, rimIndex, isRim, RINGS } from '../core/grid.js';
import { applyCut, previewCut, cutLength } from '../core/cut.js';
import { createSim } from '../core/sim.js';
import { DEPTHS, DEPTH_NAMES } from '../core/params.js';
import { goalText, goalHtml, potOf, potSpec, cookwareOf } from '../data/stages.js';
import { careSeenHas, careSeenAdd } from './burn.js';
import { woodFor, renderWood, logPath, CUT_FACE } from '../render/wood.js';
import * as audio from '../audio/audio.js';
import { ask, back } from './screens.js';
import { showGuide, hideGuide } from './guide.js';
import { TOOLS, TOOL_ICONS, toolById } from './tools.js';
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const $ = (id) => document.getElementById(id);
const FINGER_OFFSET = 48;   // 指の位置から上にずらす量（px）
const MIN_LEN = 1.5;        // これより短い切り込みは捨てる（マス）
const DEAD_R = 8;           // 中心からこの半径（マス）に置いた指は無視
const LEVELS = ['弱', '中', '強'];

let stage = null, st = null, log = null, base = null, kind = null, scratch = null;
let applied = [];           // 刻んだ切り込みごとの結果 { cut, used, knot, hand }
let usedTotal = 0;
let woodImg = null, geo = null;
let drag = null;            // 指を置いているあいだの状態
let anim = null;            // 最後に刻んだ切り込みの伸びる動き
let parts = [];             // 切りくずと火花
let dust = [], dustStage = null, sinking = [];   // 修正⑮：溝の上で止まった削りくずは溝へ落ちる（sinking）              // 修正⑨：落ち着いた削りくず（丸太の木口に残る。丸太の格子の座標で持つ）
let raf = 0, dirty = true;
let onFire = null;
let potFails = false;
let guideKind = null;
let seenGuide = new Set();
let onGuideSeen = () => {};
// 操作案内を見た面（保存から渡す）
let cutListener = () => {}, cutTutorial = false;
export function setCutListener(fn) { cutListener = fn; }
export function setCutTutorial(v) { cutTutorial = !!v; }
export function setSeenGuide(list, cb) { seenGuide = new Set(list); onGuideSeen = cb || (() => {}); }
export const metrics = { lastInputToDraw: 0, samples: [] }; // 指への反応の計測（自動操作のテスト用）

function freshKind() {
  const k = new Uint8Array(N * N);
  for (let i = 0; i < k.length; i++) k[i] = log.inside[i] ? (log.knot[i] ? KIND.KNOT : KIND.WOOD) : KIND.OUT;
  return k;
}
function allCuts() { const out = []; for (const h of st.hands) for (const c of h.cuts) out.push(c); return out; }
const remaining = () => stage.rules.fuel - usedTotal;
const bladeLen = () => stage.rules.blade;

// 切り込みをすべて刻み直す（戻す・回すのあとも同じ道を通す）
function rebuild() {
  kind = freshKind();
  applied = []; usedTotal = 0;
  st.hands.forEach((h, hi) => {
    for (const c of h.cuts) {
      const r = applyCut(log, kind, c);
      applied.push({ cut: c, used: r.used, knot: r.knot, hand: hi });
      usedTotal += r.used;
    }
  });
  updateUI();
  // 修正⑮：新しい溝の上にあった削りくずは、溝の中へ落ちる
  if (dust.length) {
    const keep = [];
    for (const d of dust) { if (overSlot(d.gx, d.gy)) sinking.push({ ...d, t: 0, delay: Math.random() * 0.3 }); else keep.push(d); }
    if (keep.length !== dust.length) { dust = keep; kick(); }
  }
  dirty = true;
}
function overSlot(gx, gy) { const x = gx | 0, y = gy | 0; if (x < 0 || y < 0 || x >= N || y >= N) return false; return kind && kind[y * N + x] === KIND.SLOT; }

// ---------- 表示（上の帯・下の帯） ----------
function updateUI() {
  const rem = Math.max(0, remaining());
  $('fuel-num').innerHTML = `${Math.round(rem)}<span>/ ${stage.rules.fuel}</span>`;
  $('fuel-fill').style.width = (100 * rem / stage.rules.fuel) + '%';
  // めやす（仕様書「めやす」）：通気と強度の3段のバー
  const sim = createSim(stage.log, { depth: st.depth, cuts: allCuts(), ...potSpec(stage) });
  const ind = sim.indicators();
  setBars('g-vent', ind.ventLevel, st.hands.length ? LEVELS[ind.ventLevel] : '—');
  // 修正⑭：パズルなので、鍋の重さで崩れる切り方でも先に知らせない（強度は「弱い」とだけ出す。燃やして確かめる）
  potFails = false;
  if (potOf(stage) > 0 && st.hands.length) { sim.step(); potFails = sim.collapses > 0; }
  setBars('g-str', potFails ? 0 : ind.strengthLevel, LEVELS[potFails ? 0 : ind.strengthLevel]); $('g-str-lv').classList.remove('bad');
  $('undo').disabled = $('clear').disabled = st.hands.length === 0;
  drawSide();
}
function setBars(id, lv, label) {
  const bars = $(id).children;
  for (let i = 0; i < 3; i++) bars[i].classList.toggle('on', i <= lv);
  $(id + '-lv').textContent = label;
}
// 横から見た断面の図（修正⑥）：丸太を縦に割った面に、溝の深さと下に残る台座の厚さを描く。深さを変えると溝が伸び縮みする
function drawSide() {
  const h = DEPTHS[st.depth];
  const X0 = 8, X1 = 124, top = 6, H = 50, dpx = H * h, base = H - dpx;
  const nara = stage.log.species === 'nara', wet = stage.log.species === 'sugi_wet';
  const wood = nara ? '#b8966a' : wet ? '#8a6c55' : '#c08a5c', dark = nara ? '#8f7350' : wet ? '#6d5442' : '#9a6a44';
  // 年輪の縦すじ（割った面に出る木目）
  let grain = '';
  for (let i = 1; i < 9; i++) { const x = X0 + (X1 - X0) * i / 9; grain += `<path d="M${x.toFixed(1)} ${top + 1}q${(i % 2 ? 2 : -2)} ${H / 2} 0 ${H - 2}" stroke="${dark}" stroke-width=".7" fill="none" opacity=".6"/>`; }
  const slots = [X0 + 22, (X0 + X1) / 2, X1 - 22].map((x, i) => {
    const w = i === 1 ? 6 : 4;   // 中心の溝は縦に割った面にそのまま出るので太く
    return `<rect x="${x - w / 2}" y="${top}" width="${w}" height="${dpx.toFixed(1)}" fill="#120b07"/><rect x="${x - w / 2}" y="${top}" width="${w}" height="${dpx.toFixed(1)}" fill="url(#sg)"/>`;
  }).join('');
  $('side').innerHTML =
    `<defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2416" stop-opacity=".9"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient>` +
    `<pattern id="bh" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v5" stroke="${CUT_FACE}" stroke-width="1" opacity=".5"/></pattern></defs>` +
    `<rect x="${X0}" y="${top}" width="${X1 - X0}" height="${H}" rx="3" fill="${wood}"/>` + grain +
    `<rect x="${X0}" y="${top + dpx}" width="${X1 - X0}" height="${base}" fill="url(#bh)"/>` + slots +
    `<rect x="${X0}" y="${top}" width="${X1 - X0}" height="${H}" rx="3" fill="none" stroke="#2a1d14" stroke-width="2.4"/>` +
    `<line x1="${X0 - 4}" x2="${X1 + 4}" y1="${(top + dpx).toFixed(1)}" y2="${(top + dpx).toFixed(1)}" stroke="${CUT_FACE}" stroke-width="1.2" stroke-dasharray="3 3"/>` +
    `<line x1="${X0 - 4}" x2="${X1 + 4}" y1="${top + H + 2}" y2="${top + H + 2}" stroke="#5a4a3c" stroke-width="2"/>`;
  $('side-cap').textContent = `溝 ${Math.round(h * 100)}%・台座 ${Math.round((1 - h) * 100)}%`;
}

function toast(msg) {
  const t = $('cut-toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 1600);
}
function fuelShake() { const f = $('fuel'); f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake'); audio.vibrate(15); }

// ---------- 画面の大きさと座標 ----------
function layout() {
  const area = $('cut-area');
  const W = area.clientWidth, H = area.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  // 丸太の直径は画面幅の86%（縦が足りなければ縦に合わせる）。入口の印のぶん少し余白を取る
  const s = areaScale(log, W, H);
  const cx = W / 2, cy = (H - BTN_H) / 2 + 4;
  geo = { W, H, dpr, s, ox: cx - C * s, oy: cy - C * s, cx, cy };
  for (const id of ['cut-cv', 'cut-fx']) {
    const cv = $(id);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
  }
  const px = woodPx(s, dpr);
  const forStage = stage;
  woodImg = woodFor(log, stage.log, px, stage.wkey || stage.id, (img) => { if (stage === forStage) { woodImg = img; dirty = true; kick(); } });
  dirty = true;
}
// 木目の画像の大きさ。20画素刻みにまとめて、切る画面と燃やす画面で同じ画像を使い回す
export function woodPx(s, dpr) { return Math.min(760, Math.round(N * s * Math.min(dpr, 2) / 20) * 20); }
// 下の角の「戻す」「全部戻す」のぶん（52px）を空けて、その上に丸太を置く
const BTN_H = 52;
function areaScale(lg, W, H) { const R = Math.max(lg.a, lg.b); return Math.min(W * 0.86, (H - BTN_H - 24) * 0.92) / (2 * R); }
// 面の選択を開いているあいだに、木目を先に描いておく（切る画面に入ったときに待たせない）
export function prewarm(stages) {
  const scr = $('s-cut');
  const was = scr.style.cssText;
  scr.style.cssText = 'display:flex;visibility:hidden';
  const W = $('cut-area').clientWidth, H = $('cut-area').clientHeight;
  scr.style.cssText = was;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const list = stages.slice();
  // 面の選択画面にいる間だけ、1面ずつ描いておく（燃やしている間に描くと、炎の動きが止まりやすい）
  const next = () => {
    if (!$('s-select').classList.contains('on')) { setTimeout(next, 600); return; }
    const stg = list.shift(); if (!stg) return;
    const lg = makeLog(stg.log);
    renderWood(lg, stg.log, woodPx(areaScale(lg, W, H), dpr), stg.id);
    setTimeout(next, 120);
  };
  setTimeout(next, 300);
}
const toPx = (p) => ({ x: geo.ox + p.x * geo.s, y: geo.oy + p.y * geo.s });
const toGrid = (x, y) => ({ x: (x - geo.ox) / geo.s, y: (y - geo.oy) / geo.s });

// 中心から見た角度にいちばん近い入口
function nearestEntry(g) {
  const dx = g.x - C, dy = g.y - C;
  let best = 0, bd = -2;
  const L = Math.sqrt(dx * dx + dy * dy) || 1;
  for (let k = 0; k < 24; k++) { const d = (DIR_X[k] * dx + DIR_Y[k] * dy) / L; if (d > bd) { bd = d; best = k; } }
  return best;
}
// いちばん近い吸着点（入口そのものは除く）
function nearestSnap(g, a) {
  let best = 0, bd = (g.x - C) ** 2 + (g.y - C) ** 2;
  for (let j = 1; j <= RINGS; j++) for (let k = 0; k < 24; k++) {
    const idx = j * 24 + k;
    if (idx === rimIndex(a)) continue;
    const p = snapPoint(log, idx);
    const d = (p.x - g.x) ** 2 + (p.y - g.y) ** 2;
    if (d < bd) { bd = d; best = idx; }
  }
  return best;
}

// 今の指の位置から、切り込みの候補を作る
function candidate(px, py) {
  const g = toGrid(px, py - FINGER_OFFSET);
  const b = nearestSnap(g, drag.a);
  const full = cutLength(log, drag.a, b);
  const rem = remaining();
  const lim = Math.min(bladeLen(), rem);
  const cut = lim < full - 1e-9 ? [drag.a, b, st.width, Math.max(0, lim)] : [drag.a, b, st.width];
  const r = previewCut(log, kind, cut, scratch);
  const limitedBy = lim < full - 1e-9 ? (bladeLen() < rem ? 'blade' : 'fuel') : null;
  return { b, full, cut, used: r.used, knot: r.knot, limitedBy, aim: g };
}

// ---------- 指の操作（スワイプの手順） ----------
const pointers = new Map();
function onDown(e) {
  audio.unlock();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size > 1) { if (drag) cancelDrag('2本指で取り消しました'); return; }
  const rect = $('cut-area').getBoundingClientRect();
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  const g = toGrid(x, y);
  if ((g.x - C) ** 2 + (g.y - C) ** 2 < DEAD_R * DEAD_R) return; // 誤操作の防止
  if (remaining() < MIN_LEN) { fuelShake(); toast('刃の持ちが尽きました'); return; }
  try { $('cut-area').setPointerCapture(e.pointerId); } catch (err) { /* 合成の入力などで捕まえられないときはそのまま */ }
  drag = { id: e.pointerId, a: nearestEntry(g), x, y, cand: null };
  drag.cand = candidate(x, y);
  audio.engineStart();
  audio.vibrate(8);
  hideGuide();
  dirty = true; kick();
}
function onMove(e) {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (!drag || e.pointerId !== drag.id) return;
  const t0 = performance.now();
  const rect = $('cut-area').getBoundingClientRect();
  drag.x = e.clientX - rect.left; drag.y = e.clientY - rect.top;
  const prev = drag.cand && drag.cand.b;
  drag.cand = candidate(drag.x, drag.y);
  if (drag.cand.b !== prev) { audio.tick(drag.cand.knot ? 600 : 1600); }
  dirty = true; kick();
  drag.t0 = t0;
}
function onUp(e) {
  pointers.delete(e.pointerId);
  if (!drag || e.pointerId !== drag.id) return;
  const c = drag.cand;
  audio.engineStop();
  drag = null;
  dirty = true; kick();
  resetFuelBar();
  if (!c || c.used < MIN_LEN) return;
  // 確定：超えた分は切らない（c.cut は長さの上限つき）
  st.hands.push({ type: 'swipe', cuts: [c.cut] });
  const from = applied.length;
  rebuild();
  cutListener(st.hands.length);
  startCutAnim(from);
  audio.cutSound(1, st.depth == null ? 1 : st.depth); audio.vibrate(8);
  audio.vibrate(c.knot ? [10, 30, 25] : 18);
  if (c.limitedBy === 'fuel') toast('刃の持ちの残りの分だけ切りました');
  else if (c.limitedBy === 'blade') toast('刃が届く長さまで切りました。反対側からも切れます');
  doneGuide('swipe');
}
function onCancel(e) { pointers.delete(e.pointerId); if (drag && e.pointerId === drag.id) cancelDrag(); }
function cancelDrag(msg) { drag = null; audio.engineStop(); dirty = true; kick(); resetFuelBar(); if (msg) toast(msg); }
function resetFuelBar() {
  $('fuel-num').innerHTML = `${Math.round(Math.max(0, remaining()))}<span>/ ${stage.rules.fuel}</span>`;
  $('fuel-fill').style.width = (100 * Math.max(0, remaining()) / stage.rules.fuel) + '%';
  $('fuel-over').style.opacity = 0;
}

// ---------- 刻む動きと粒 ----------
function startCutAnim(from) {
  anim = { from, to: applied.length, t0: performance.now(), dur: 380, knotDone: false, last: {} };
  kick();
}
function segPx(ap, lenOverride) {
  const pr = snapPoint(log, rimIndex(ap.cut[0])), pe = snapPoint(log, ap.cut[1]);
  const dx = pe.x - pr.x, dy = pe.y - pr.y, full = Math.sqrt(dx * dx + dy * dy) || 1;
  const ux = dx / full, uy = dy / full;
  const len = lenOverride ?? ap.used;
  const reachedRim = isRim(ap.cut[1]) && len >= full - 1e-6;
  const s0 = { x: pr.x - ux * 2, y: pr.y - uy * 2 };
  const e0 = { x: pr.x + ux * (len + (reachedRim ? 2 : 0)), y: pr.y + uy * (len + (reachedRim ? 2 : 0)) };
  return { s: toPx(s0), e: toPx(e0), ux, uy, head: toPx({ x: pr.x + ux * len, y: pr.y + uy * len }) };
}
// 削りくずと粉：刃の向きに直交する左右へ±40°で飛び、回りながら減速して落ち着く。落ち着いた物は dust に残る
let shCarry = 0;
function shavings(p, sg, n) {
  shCarry += n; const m = shCarry | 0; shCarry -= m;
  const nx = -sg.uy, ny = sg.ux;
  for (let i = 0; i < m; i++) {
    const side = Math.random() < 0.5 ? -1 : 1, a = Math.atan2(ny * side, nx * side) + (Math.random() - 0.5) * 1.4;
    const v = 150 + Math.random() * 170, sliver = Math.random() < 0.5;
    parts.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.45 + Math.random() * 0.25, spark: false, shav: true, sliver,
      rot: Math.random() * 6.283, vr: (Math.random() - 0.5) * 24, len: sliver ? 5 + Math.random() * 7 : 1.6 + Math.random() * 2, tone: 0.82 + Math.random() * 0.22 });
  }
  if (parts.length > 400) parts.splice(0, parts.length - 400);
}
function emitChips(p, n, spark) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (spark ? 90 : 40) + Math.random() * (spark ? 160 : 90);
    parts.push({ x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (spark ? 40 : 20), life: 0, max: spark ? 0.35 + Math.random() * 0.25 : 0.5 + Math.random() * 0.5, spark, sz: spark ? 1.4 : 1.2 + Math.random() * 1.8 });
  }
  if (parts.length > 300) parts.splice(0, parts.length - 300);
}

// ---------- 描画 ----------
function kick() { if (!raf) raf = requestAnimationFrame(frame); }
let lastT = 0;
function frame(now) {
  raf = 0;
  const dt = Math.min(0.05, (now - (lastT || now)) / 1000); lastT = now;
  let busy = false;
  if (anim) {
    const k = Math.min(1, (now - anim.t0) / anim.dur);
    for (let i = anim.from; i < anim.to; i++) {
      const ap = applied[i]; if (!ap) continue;
      const sg = segPx(ap, ap.used * easeOut(k));
      // 削りくず：刃が進んだ長さ100pxあたり約18粒を、刃の左右へ（修正⑨）
      const prev = anim.last[i] || sg.s, adv = Math.hypot(sg.head.x - prev.x, sg.head.y - prev.y);
      anim.last[i] = sg.head;
      shavings(sg.head, sg, adv * 0.34 * (reduceMotion() ? 0.5 : 1));
      if (k >= 1 && ap.knot && !anim.knotDone) { emitChips(sg.head, 22, true); audio.kan(); kickback(sg); }
    }
    if (k >= 1) { anim.knotDone = true; anim = null; }
    dirty = true; busy = true;
  }
  if (dirty) { draw(now); dirty = false; if (drag && drag.t0) { metrics.lastInputToDraw = performance.now() - drag.t0; metrics.samples.push(metrics.lastInputToDraw); drag.t0 = 0; } }
  if (parts.length || sinking.length) { drawFx(dt); busy = true; } else clearFx();
  if (busy || drag) kick();
}
const easeOut = (k) => 1 - (1 - k) * (1 - k) * (1 - k);
// 修正⑪：節に当たると、刃が手前へ跳ね返される（チェーンソーは節も切れるが、硬くて跳ねやすい）。画面を刃の逆向きに小さく揺らす
let kickToastStage = '';
function kickback(sg) {
  audio.kickback(); audio.vibrate([30, 20, 15]);
  const dx = sg.head.x - sg.s.x, dy = sg.head.y - sg.s.y, L = Math.hypot(dx, dy) || 1;
  const cvEl = document.getElementById('cut-cv');
  if (cvEl && cvEl.animate && !reduceMotion()) {
    const ux = -dx / L * 7, uy = -dy / L * 7;
    cvEl.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${ux}px,${uy}px) rotate(${(Math.random() - 0.5) * 1.2}deg)` }, { transform: `translate(${-ux * 0.3}px,${-uy * 0.3}px)` }, { transform: 'translate(0,0)' }], { duration: 260, easing: 'ease-out' });
  }
  if (kickToastStage !== stage.id) { kickToastStage = stage.id; toast('節に当たって刃が跳ね返った'); }
}

function draw(now) {
  const cv = $('cut-cv'), ctx = cv.getContext('2d');
  const { dpr, s } = geo;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, geo.W, geo.H);
  // 地面に落ちる影
  ctx.save();
  ctx.translate(4, 10); logPath(ctx, stage.log, s, geo.ox, geo.oy, 1.2);
  ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.filter = 'blur(10px)'; ctx.fill(); ctx.filter = 'none';
  ctx.restore();
  // 木口
  ctx.drawImage(woodImg, geo.ox, geo.oy, N * s, N * s);
  // 溝
  ctx.save();
  logPath(ctx, stage.log, s, geo.ox, geo.oy); ctx.clip();
  ctx.lineCap = 'butt';
  for (let i = 0; i < applied.length; i++) {
    const ap = applied[i];
    let len = ap.used;
    if (anim && i >= anim.from && i < anim.to) len *= easeOut(Math.min(1, (now - anim.t0) / anim.dur));
    if (len <= 0.01) continue;
    const sg = segPx(ap, len);
    const w = ap.cut[2];
    groove(ctx, sg, w * s, i >= (anim ? anim.from : Infinity));
  }
  ctx.restore();
  drawDust(ctx);
  drawGhost(ctx);
  drawGuideLines(ctx);
  drawEntries(ctx);
  if (drag && drag.cand) drawPreview(ctx, drag.cand);
}
// 1-1 の初回だけ：外周から中心への点線の目安（切ったものは消える）
function drawGuideLines(ctx) {
  if (!stage.rules.guide || !st.guideLines) return;
  ctx.save();
  ctx.setLineDash([3, 7]); ctx.lineCap = 'round'; ctx.lineWidth = 3;
  const t = performance.now() / 1000;
  for (const [a, b] of stage.rules.guide) {
    if (applied.some(e => e.cut[0] === a)) continue;
    const p0 = toPx(snapPoint(log, rimIndex(a))), p1 = toPx(snapPoint(log, b));
    ctx.strokeStyle = `rgba(232,199,154,${0.55 + 0.25 * Math.sin(t * 3)})`;
    ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  }
  ctx.restore();
  if (stage.rules.guide.some(([a]) => !applied.some(e => e.cut[0] === a))) kick();
}
// 「この切り方を直す」で戻ったとき：前回の形を薄く重ねる（今の切り込みと同じものは描かない）
let ghostShown = false;
function drawGhost(ctx) {
  const same = (a, b) => a.cut[0] === b.cut[0] && a.cut[1] === b.cut[1] && a.cut[2] === b.cut[2] && Math.abs(a.used - b.used) < 0.01;
  const gone = st.ghostOn && st.lastApplied ? st.lastApplied.filter(g => !applied.some(a => same(a, g))) : [];
  if (ghostShown !== gone.length > 0) { ghostShown = gone.length > 0; $('ghostnote').hidden = !ghostShown; }
  if (!gone.length) return;
  ctx.save();
  logPath(ctx, stage.log, geo.s, geo.ox, geo.oy); ctx.clip();
  ctx.setLineDash([6, 5]); ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(239,230,218,.55)';
  for (const g of gone) {
    const sg = segPx(g);
    ctx.lineWidth = Math.max(1.5, g.cut[2] * geo.s * 0.5);
    ctx.beginPath(); ctx.moveTo(sg.s.x, sg.s.y); ctx.lineTo(sg.e.x, sg.e.y); ctx.stroke();
  }
  ctx.restore();
}
function groove(ctx, sg, wpx, fresh) {
  // 切り口（明るい木の色）を下に、暗い溝を上に重ねる
  ctx.strokeStyle = fresh ? '#f3d9b0' : CUT_FACE; ctx.globalAlpha = fresh ? 0.9 : 0.5;
  ctx.lineWidth = wpx + Math.max(1.6, wpx * 0.2);
  ctx.beginPath(); ctx.moveTo(sg.s.x, sg.s.y); ctx.lineTo(sg.e.x, sg.e.y); ctx.stroke();
  ctx.globalAlpha = 1;
  // 溝の底の暗さは深さで変える（浅いと底の木が見え、深いと真っ暗）
  const grd = ctx.createLinearGradient(sg.s.x - sg.uy * wpx, sg.s.y + sg.ux * wpx, sg.s.x + sg.uy * wpx, sg.s.y - sg.ux * wpx);
  const [edge, mid] = st.depth === 0 ? ['#6a4630', '#3e2818'] : st.depth === 2 ? ['#140c08', '#000000'] : ['#2a1a10', '#0e0806'];
  grd.addColorStop(0, edge); grd.addColorStop(0.5, mid); grd.addColorStop(1, edge);
  ctx.strokeStyle = grd; ctx.lineWidth = Math.max(1.5, wpx * 0.86);
  ctx.beginPath(); ctx.moveTo(sg.s.x, sg.s.y); ctx.lineTo(sg.e.x, sg.e.y); ctx.stroke();
  // 修正⑦：縁のささくれと、入口のまわりのおが屑（位置は溝ごとに決まった乱数）
  const len = Math.hypot(sg.e.x - sg.s.x, sg.e.y - sg.s.y); if (len < 4) return;
  let sd = (Math.round(sg.s.x * 7 + sg.e.y * 13) * 2654435761) >>> 0;
  const rr = () => { sd = (Math.imul(sd ^ (sd >>> 15), 2246822519) + 0x6d2b79f5) >>> 0; return sd / 4294967296; };
  const ux = (sg.e.x - sg.s.x) / len, uy = (sg.e.y - sg.s.y) / len, nx = -uy, ny = ux, hw = Math.max(0.75, wpx * 0.43);
  ctx.lineCap = 'round';
  const n = Math.min(120, len / 1.5 | 0);
  for (let i = 0; i < n; i++) {
    const t = rr() * len, side = rr() < 0.5 ? -1 : 1, l = 0.8 + rr() * 2.2;
    const x = sg.s.x + ux * t + nx * hw * side, y = sg.s.y + uy * t + ny * hw * side;
    ctx.strokeStyle = rr() < 0.6 ? 'rgba(246,224,188,.55)' : 'rgba(60,36,22,.45)'; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + nx * side * l + ux * (rr() - 0.5) * 1.5, y + ny * side * l + uy * (rr() - 0.5) * 1.5); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(240,214,170,.7)';
  for (let i = 0; i < 14; i++) {
    const a = rr() * 6.283, d = hw + 1 + rr() * 7;
    const x = sg.s.x + Math.cos(a) * d + ux * rr() * 6, y = sg.s.y + Math.sin(a) * d + uy * rr() * 6;
    ctx.fillRect(x, y, 0.8 + rr(), 0.8 + rr());
  }
  ctx.lineCap = 'butt';
}
function drawEntries(ctx) {
  const s = geo.s;
  for (let k = 0; k < 24; k++) {
    const R = log.radius[k] + 2.2;
    const p = toPx({ x: C + DIR_X[k] * R, y: C + DIR_Y[k] * R });
    const on = drag && drag.a === k;
    if (on) {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 14);
      g.addColorStop(0, 'rgba(255,170,90,.9)'); g.addColorStop(1, 'rgba(255,122,46,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffd2a0'; ctx.beginPath(); ctx.arc(p.x, p.y, 3.2, 0, 7); ctx.fill();
    } else {
      ctx.fillStyle = k % 6 === 0 ? 'rgba(232,199,154,.55)' : 'rgba(232,199,154,.26)';
      ctx.beginPath(); ctx.arc(p.x, p.y, k % 6 === 0 ? 2.1 : 1.5, 0, 7); ctx.fill();
    }
  }
  void s;
}
function drawPreview(ctx, c) {
  const s = geo.s;
  // 吸着点の格子をうっすら見せる（狙いやすくするため）
  ctx.fillStyle = 'rgba(239,230,218,.13)';
  for (let j = 1; j < RINGS; j++) for (let k = 0; k < 24; k++) { const p = toPx(snapPoint(log, j * 24 + k)); ctx.fillRect(p.x - 0.8, p.y - 0.8, 1.6, 1.6); }
  const ap = { cut: c.cut, used: c.used };
  const sg = segPx(ap, c.used);
  const w = st.width * s;
  // 切れる分：刃の幅の帯
  ctx.save();
  logPath(ctx, stage.log, s, geo.ox, geo.oy, 2.4); ctx.clip();
  ctx.strokeStyle = 'rgba(243,217,176,.42)'; ctx.lineWidth = w; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.moveTo(sg.s.x, sg.s.y); ctx.lineTo(sg.head.x, sg.head.y); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,240,215,.95)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.moveTo(sg.s.x, sg.s.y); ctx.lineTo(sg.head.x, sg.head.y); ctx.stroke();
  ctx.restore();
  // 切れない分：赤い破線（刃の長さ・燃料）。節で止まる分は灰色の破線
  const end = toPx(snapPoint(log, c.b));
  if (c.used < c.full - 0.05) {
    ctx.setLineDash([5, 5]); ctx.lineWidth = 2;
    ctx.strokeStyle = c.knot && !c.limitedBy ? 'rgba(239,230,218,.45)' : '#e0402a';
    ctx.beginPath(); ctx.moveTo(sg.head.x, sg.head.y); ctx.lineTo(end.x, end.y); ctx.stroke();
    ctx.setLineDash([]);
  }
  // 節で止まる位置：火花の印
  if (c.knot) {
    ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 1.6;
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.3; ctx.beginPath(); ctx.moveTo(sg.head.x + Math.cos(a) * 4, sg.head.y + Math.sin(a) * 4); ctx.lineTo(sg.head.x + Math.cos(a) * 9, sg.head.y + Math.sin(a) * 9); ctx.stroke(); }
  }
  // 吸着した点
  ctx.strokeStyle = c.limitedBy ? '#e0402a' : '#fff0d8'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(end.x, end.y, 6, 0, 7); ctx.stroke();
  // 指の上の照準（吸着の前の点）
  const aim = toPx(c.aim);
  ctx.strokeStyle = 'rgba(239,230,218,.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(aim.x - 5, aim.y); ctx.lineTo(aim.x + 5, aim.y); ctx.moveTo(aim.x, aim.y - 5); ctx.lineTo(aim.x, aim.y + 5); ctx.stroke();
  // 燃料ゲージにも、切ったあとの残りを映す
  const rem = Math.max(0, remaining() - c.used);
  $('fuel-fill').style.width = (100 * rem / stage.rules.fuel) + '%';
  $('fuel-num').innerHTML = `${Math.round(rem)}<span>/ ${stage.rules.fuel}</span>`;
  $('fuel-over').style.opacity = c.limitedBy === 'fuel' ? 0.9 : 0;
  $('fuel-over').style.width = '100%';
}
function drawFx(dt) {
  const cv = $('cut-fx'), ctx = cv.getContext('2d');
  ctx.setTransform(geo.dpr, 0, 0, geo.dpr, 0, 0);
  ctx.clearRect(0, 0, geo.W, geo.H);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life += dt;
    if (p.shav) {
      // 真上から見ているので落ちずに滑って止まる（強い摩擦）。止まったら木口に残す
      const fr = Math.pow(0.0009, dt); p.vx *= fr; p.vy *= fr; p.rot += p.vr * dt; p.vr *= fr;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.life >= p.max) { parts.splice(i, 1); settle(p); kick(); continue; }
      drawShaving(ctx, p, 1);
      continue;
    }
    if (p.life >= p.max) { parts.splice(i, 1); continue; }
    p.vy += (p.spark ? 260 : 340) * dt; p.vx *= 0.97; p.x += p.vx * dt; p.y += p.vy * dt;
    const k = 1 - p.life / p.max;
    ctx.globalAlpha = k;
    ctx.fillStyle = p.spark ? '#ffd27a' : '#f0d3a6';
    ctx.fillRect(p.x, p.y, p.sz, p.sz);
  }
  ctx.globalAlpha = 1;
  // 修正⑮：溝へ落ちていく削りくず（0.25秒で小さく暗くなって見えなくなる）
  for (let i = sinking.length - 1; i >= 0; i--) {
    const d = sinking[i];
    if (d.delay > 0) { d.delay -= dt; drawShaving(ctx, { x: geo.ox + d.gx * geo.s, y: geo.oy + d.gy * geo.s, rot: d.rot, len: d.len * geo.s, sliver: d.sliver, tone: d.tone * 0.92 }, 0.9); continue; }
    d.t += dt;
    const u = Math.min(1, d.t / 0.25);
    if (u >= 1) { sinking.splice(i, 1); continue; }
    drawShaving(ctx, { x: geo.ox + d.gx * geo.s, y: geo.oy + d.gy * geo.s + u * geo.s * 0.4, rot: d.rot + u * 0.8, len: d.len * geo.s * (1 - 0.7 * u), sliver: d.sliver, tone: d.tone * (0.92 - 0.6 * u) }, 0.9 * (1 - u * 0.8));
  }
}
function drawShaving(ctx, p, a) {
  const t = p.tone, c = `rgba(${240 * t | 0},${214 * t | 0},${168 * t | 0},${a})`;
  if (p.sliver) {
    // 細長い削りくず：少し曲がった線と、下の小さな影
    const L = p.len, cx = Math.cos(p.rot) * L / 2, cy = Math.sin(p.rot) * L / 2;
    ctx.strokeStyle = `rgba(0,0,0,${0.3 * a})`; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(p.x - cx + 0.6, p.y - cy + 0.8); ctx.quadraticCurveTo(p.x + 0.6 + cy * 0.3, p.y + 0.8 - cx * 0.3, p.x + cx + 0.6, p.y + cy + 0.8); ctx.stroke();
    ctx.strokeStyle = c; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(p.x - cx, p.y - cy); ctx.quadraticCurveTo(p.x + cy * 0.3, p.y - cx * 0.3, p.x + cx, p.y + cy); ctx.stroke();
  } else { ctx.fillStyle = c; ctx.fillRect(p.x - p.len / 2, p.y - p.len / 2, p.len, p.len * 0.8); }
}
// 止まった削りくずは丸太の格子の座標で残す（画面の大きさが変わっても同じ所に）。木口の外に出た物は捨てる
function settle(p) {
  const gx = (p.x - geo.ox) / geo.s, gy = (p.y - geo.oy) / geo.s;
  if ((gx - C) ** 2 + (gy - C) ** 2 > (C - 1.5) ** 2) return;
  if (overSlot(gx, gy)) { sinking.push({ gx, gy, rot: p.rot, len: p.len / geo.s, sliver: p.sliver, tone: p.tone, t: 0, delay: 0 }); kick(); return; }
  dust.push({ gx, gy, rot: p.rot, len: p.len / geo.s, sliver: p.sliver, tone: p.tone });
  if (dust.length > 900) dust.shift();
  dirty = true;
}
function drawDust(ctx) {
  for (const d of dust) drawShaving(ctx, { x: geo.ox + d.gx * geo.s, y: geo.oy + d.gy * geo.s, rot: d.rot, len: d.len * geo.s, sliver: d.sliver, tone: d.tone * 0.92 }, 0.9);
}
// 燃やす画面へ渡す：削りくずの量（燃料を使った割合）と、残った位置
export function debugDust() { let over = 0; for (const d of dust) if (overSlot(d.gx, d.gy)) over++; return { dust: dust.length, over, sinking: sinking.length }; }
export function shavingInfo() { return { r: Math.max(0, Math.min(1, (stage.rules.fuel - remaining()) / stage.rules.fuel)), dust: dust.map(d => ({ gx: d.gx, gy: d.gy, sliver: d.sliver, tone: d.tone, rot: d.rot, len: d.len })) }; }
function clearFx() { const cv = $('cut-fx'); cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); }

// ---------- 最初の操作案内 ----------
function maybeGuide() {
  guideKind = null;
  if (seenGuide.has(stage.id) && !cutTutorial) return;
  if (stage.id === '1-1' || stage.id === '1-2') guideKind = 'swipe';
  if (!guideKind) return;
  {
    const rect = $('cut-area').getBoundingClientRect();
    // 1-1 は点線の目安の1本目（上）から、1-2 は左（9時）の入口から中心へ
    const k = stage.rules.guide ? stage.rules.guide[0][0] : 18;
    const from = toPx({ x: C + DIR_X[k] * (log.radius[k] + 1), y: C + DIR_Y[k] * (log.radius[k] + 1) });
    const to = toPx({ x: C + DIR_X[k] * 3, y: C + DIR_Y[k] * 3 });
    showGuide({ kind: 'swipe', from: { x: rect.left + from.x, y: rect.top + from.y + FINGER_OFFSET }, to: { x: rect.left + to.x, y: rect.top + to.y + FINGER_OFFSET }, text: cutTutorial ? '' : stage.rules.guide ? '点線を外から中心へなぞる' : '外から中心へなぞる', textY: rect.top + 14 });
  }
}
function doneGuide(kindDone) {
  if (guideKind && guideKind === kindDone) { seenGuide.add(stage.id); onGuideSeen([...seenGuide]); guideKind = null; hideGuide(); }
}

// ---------- 画面に入る・出る ----------
// 火をつける道具の選択（main から星の合計と選んでいる道具を受け取る）
let toolSrc = null;
export function setToolSource(src) { toolSrc = src; }
function renderToolBtn() {
  if (!toolSrc) return;
  const { selected } = toolSrc.get();
  $('tool-icon').innerHTML = TOOL_ICONS[selected];
  $('tool-name').textContent = toolById(selected).name;
}
function openToolPop(open) {
  const pop = $('toolpop');
  pop.hidden = !open; $('toolbtn').setAttribute('aria-expanded', String(open));
  if (!open) return;
  const { stars, selected } = toolSrc.get();
  pop.innerHTML = TOOLS.map(t => {
    const ok = stars >= t.need;
    return `<button role="menuitemradio" data-tool="${t.id}" aria-checked="${t.id === selected}"${ok ? '' : ' disabled'}>${TOOL_ICONS[t.id]}<span>${t.name}</span><small>${ok ? (t.id === selected ? '使用中' : '') : `★あと${t.need - stars}`}</small></button>`;
  }).join('');
  for (const b of pop.querySelectorAll('button:not(:disabled)')) b.addEventListener('click', () => { toolSrc.select(b.dataset.tool); renderToolBtn(); openToolPop(false); audio.tick(1100); });
}

export function initCut({ fire }) {
  onFire = fire;
  $('toolbtn').addEventListener('click', () => { if (toolSrc) openToolPop($('toolpop').hidden); });
  document.addEventListener('pointerdown', (e) => { if (!$('toolpop').hidden && !e.target.closest('#toolpop') && !e.target.closest('#toolbtn')) openToolPop(false); });
  const area = $('cut-area');
  area.addEventListener('pointerdown', onDown);
  area.addEventListener('pointermove', onMove);
  area.addEventListener('pointerup', onUp);
  area.addEventListener('pointercancel', onCancel);
  area.addEventListener('lostpointercapture', (e) => { if (drag && e.pointerId === drag.id) onUp(e); });
  // 丸太の上に浮いたボタンなので、押しても切る操作が始まらないようにする
  for (const id of ['undo', 'clear']) $(id).addEventListener('pointerdown', (e) => e.stopPropagation());
  $('undo').addEventListener('click', () => { if (!st.hands.length) return; st.hands.pop(); rebuild(); kick(); audio.tick(700); cutListener(st.hands.length); });
  $('clear').addEventListener('click', async () => {
    if (!st.hands.length) return;
    if (st.hands.length > 2 && !(await ask('切り込みを全部戻しますか', '全部戻す', 'やめる'))) return;
    st.hands = []; rebuild(); kick(); audio.tick(500); cutListener(0);
  });
  $('cut-back').addEventListener('click', () => back());
  $('fire').addEventListener('click', async () => {
    audio.unlock();
    if (!st.hands.length && !(await ask('切らずに燃やしますか', '燃やす', '切る'))) return;
    // 修正⑭：鍋が載らない切り方でも、燃やす前に確かめない
    st.lastApplied = applied.map(a => ({ cut: a.cut.slice(), used: a.used }));
    st.ghostOn = false;
    onFire(stage.id);
  });
  window.addEventListener('resize', () => { if (stage && $('s-cut').classList.contains('on')) { layout(); kick(); } });
}

function buildControls() {
  const r = stage.rules;
  // 型
  // 深さ（1-3から）。まだ開いていない操作はボタンごと出さない
  const dep = $('depth'); dep.innerHTML = '';
  dep.hidden = !r.depth;
  if (r.depth) DEPTH_NAMES.forEach((nm, i) => {
    const b = document.createElement('button'); b.textContent = nm; b.setAttribute('aria-pressed', String(st.depth === i));
    b.addEventListener('click', () => { st.depth = i; for (const x of dep.children) x.setAttribute('aria-pressed', String(x === b)); updateUI(); dirty = true; kick(); audio.tick(1000); });
    dep.appendChild(b);
  });
  // 刃の幅（第2章から）
  const wd = $('width'); wd.innerHTML = '';
  const hasThin = r.widths.includes(1);
  wd.hidden = !hasThin;
  // 深さを選べない面でも、断面の図は出す（深さは「標準」）
  if (hasThin) [[2, '標準刃'], [1, '細刃']].forEach(([w, nm]) => {
    const b = document.createElement('button'); b.textContent = nm; b.setAttribute('aria-pressed', String(st.width === w));
    b.addEventListener('click', () => { st.width = w; for (const x of wd.children) x.setAttribute('aria-pressed', String(x === b)); updateUI(); dirty = true; kick(); audio.tick(1000); });
    wd.appendChild(b);
  });
}

export function enterCut(stg, state) {
  stage = stg; st = state;
  log = makeLog(stage.log);
  scratch = new Uint8Array(N * N);
  $('cut-name').innerHTML = `<small>${stage.label || stage.id}</small>${stage.name}`;
  $('cut-goal').innerHTML = goalHtml(stage);
  // 段階C：器具が初めて出る面で一行だけ（1回だけ、保存）
  { const c = cookwareOf(stage), el = $('cookhint'), key = 'cook:' + c;
    if ((c === 'skillet' || c === 'dutch') && !careSeenHas(key)) { el.textContent = c === 'skillet' ? 'スキレットは軽いが広く、上の出口を多くふさぐ。焼き終えたら火から下ろす' : 'ダッチオーブンは重い。台座を厚く残す。煮終えたら火から下ろす'; el.hidden = false; careSeenAdd(key); }
    else el.hidden = true; }
  showWind($('cut-wind'), stage);
  renderToolBtn(); openToolPop(false);
  buildControls();
  layout();
  rebuild();
  anim = null; parts = []; drag = null;
  if (dustStage !== stage.id) { dust = []; sinking = []; dustStage = stage.id; }
  kick();
  requestAnimationFrame(() => maybeGuide());
  ghostShown = false; $('ghostnote').hidden = true;
}
export function leaveCut() { audio.engineStop(); drag = null; hideGuide(); guideKind = null; }
// 自動操作のテスト用：画面上の座標を返す
export function debugPoint(kind, idx) {
  const p = kind === 'entry' ? { x: C + DIR_X[idx] * (log.radius[idx] + 2.2), y: C + DIR_Y[idx] * (log.radius[idx] + 2.2) } : snapPoint(log, idx);
  const rect = $('cut-area').getBoundingClientRect();
  const q = toPx(p);
  return { x: rect.left + q.x, y: rect.top + q.y };
}
export function debugState() { return { ghost: !!(st.ghostOn && st.lastApplied), hands: st.hands.map(h => ({ type: h.type, cuts: h.cuts })), used: usedTotal, applied: applied.map(a => ({ used: a.used, knot: a.knot })), guideLines: !!st.guideLines, depth: st.depth }; }
