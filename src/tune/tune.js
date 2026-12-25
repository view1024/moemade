// 燃え方の確認ページ（段階0）。真上から見た簡単な表示で燃やす。のちに ?tune=1 の隠し画面のもとにする。
import { P, P_DEFAULT, SPECIES, DEPTH_NAMES, setParams } from '../core/params.js';
import { N, NN, KIND, makeLog } from '../core/grid.js';
import { templateCuts, expandCuts, TEMPLATES } from '../core/cut.js';
import { createSim } from '../core/sim.js';
import { createTracker, trackStep, finish, goalNeedHeat } from '../core/eval.js';
import { STAGES, goalText, GOAL_NAMES } from '../data/stages.js';

const $ = s => document.querySelector(s);
const cv = $('#log'), ctx = cv.getContext('2d');
const chart = $('#chart'), cctx = chart.getContext('2d');
const off = document.createElement('canvas'); off.width = N; off.height = N;
const octx = off.getContext('2d');
const img = octx.createImageData(N, N);

let stage = STAGES[0], sim = null, tr = null, result = null, running = false, speed = 1, acc = 0, last = 0;
let view = 'heat';
let prevCurve = null;

// 選択肢
const selStage = $('#stage');
for (const s of STAGES) { const o = document.createElement('option'); o.value = s.id; o.textContent = `${s.id} ${s.name}（${SPECIES[s.log.species].name}・${GOAL_NAMES[s.goal.type]}）`; selStage.appendChild(o); }
const selTpl = $('#tpl');
for (const [k, t] of Object.entries(TEMPLATES)) { const o = document.createElement('option'); o.value = k; o.textContent = t.name; selTpl.appendChild(o); }
{ const o = document.createElement('option'); o.value = 'none'; o.textContent = '切らない'; selTpl.appendChild(o); }

// 定数のつまみ
const KNOBS = [
  ['kd', '通気の強さ k_d', 0.4, 3, 0.1], ['fFlame', '炎に渡す割合', 0, 0.9, 0.05], ['kSlot', '溝の空気への放熱', 0, 0.6, 0.01],
  ['beta', '溝をはさむ熱のやりとり β', 0, 4, 0.1], ['kOut', '外気への放熱', 0, 2, 0.05], ['ksBase', '燃える速さ', 2, 16, 0.5],
  ['kb', '溝の下の台座が燃える速さ', 0, 4, 0.1], ['kb2', '台座が広がって燃える速さ', 0, 20, 0.5], ['K', '安定度の係数 K', 3, 15, 0.5],
  ['Pref', '火力100に当たる熱', 20000, 200000, 5000],
];
const knobBox = $('#knobs');
function buildKnobs() {
  knobBox.innerHTML = '';
  for (const [k, label, min, max, step] of KNOBS) {
    const row = document.createElement('label'); row.className = 'knob';
    row.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${P[k]}"><output>${P[k]}</output>`;
    const inp = row.querySelector('input'), out = row.querySelector('output');
    inp.addEventListener('input', () => { setParams({ [k]: +inp.value }); out.textContent = inp.value; });
    knobBox.appendChild(row);
  }
}
buildKnobs();
$('#reset').addEventListener('click', () => { setParams(JSON.parse(JSON.stringify(P_DEFAULT))); buildKnobs(); });
$('#export').addEventListener('click', () => {
  const o = {}; for (const [k] of KNOBS) o[k] = P[k];
  navigator.clipboard?.writeText(JSON.stringify(o)); $('#msg').textContent = 'つまみの値をコピーしました：' + JSON.stringify(o);
});

function cutSpec() {
  const log = makeLog(stage.log);
  const tpl = selTpl.value, rot = +$('#rot').value, w = +$('#width').value;
  const cuts = tpl === 'none' ? [] : expandCuts(log, templateCuts(tpl, rot), w, stage.rules.blade);
  return { depth: +$('#depth').value, cuts: cuts || [] };
}

function reset() {
  stage = STAGES.find(s => s.id === selStage.value);
  if (sim && sim.history.power.length) prevCurve = sim.history.power.slice();
  sim = createSim(stage.log, cutSpec());
  tr = createTracker(stage, sim);
  result = null; running = false; acc = 0;
  $('#go').textContent = '燃やす';
  $('#goal').textContent = goalText(stage);
  const f = tr.features;
  $('#ind').textContent = `めやす：通気 ${['弱', '中', '強'][f.ventLevel]}（${f.vent.toFixed(2)}）・強度 ${['弱', '中', '強'][f.strengthLevel]}（${f.strength.toFixed(2)}）・燃料 ${sim.fuelUsed.toFixed(0)} / ${stage.rules.fuel}`;
  $('#result').textContent = '';
  draw(); drawChart(); readout();
}

for (const id of ['#stage', '#tpl', '#rot', '#depth', '#width']) $(id).addEventListener('change', reset);
$('#go').addEventListener('click', () => {
  if (result) { reset(); }
  running = !running; $('#go').textContent = running ? '止める' : 'つづける';
  last = performance.now();
});
$('#again').addEventListener('click', reset);
$('#fuigo').addEventListener('click', () => { if (sim && sim.fuigo()) readout(); });
document.querySelectorAll('[data-speed]').forEach(b => b.addEventListener('click', () => {
  speed = +b.dataset.speed;
  document.querySelectorAll('[data-speed]').forEach(x => x.classList.toggle('on', x === b));
}));
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
  view = b.dataset.view;
  document.querySelectorAll('[data-view]').forEach(x => x.classList.toggle('on', x === b));
  draw();
}));

// 温度の色（仕様書「温度の色」）。明るさは温度とともに必ず上がる
const STOPS = [[300, 90, 13, 5], [500, 160, 26, 6], [700, 255, 90, 16], [900, 255, 176, 64], [1100, 255, 240, 192]];
function heatColor(t) {
  if (t < 300) return null;
  for (let j = 1; j < STOPS.length; j++) {
    if (t <= STOPS[j][0]) {
      const a = STOPS[j - 1], b = STOPS[j], u = (t - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u];
    }
  }
  return [255, 240, 192];
}
const WOOD_RGB = { sugi: [200, 154, 106], nara: [201, 173, 130], sugi_wet: [140, 112, 86] };

function draw() {
  if (!sim) return;
  const d = img.data, T = sim.T, base = sim.base, k = sim.kind, fuel = sim.fuel;
  const wood = WOOD_RGB[stage.log.species];
  for (let i = 0; i < NN; i++) {
    const o = i * 4;
    let r = 0, g = 0, b = 0, a = 0;
    const kind = k[i];
    if (view === 'base') {
      if (sim.log.inside[i]) { const v = base[i] / 100; r = 40 + 180 * v; g = 30 + 120 * v; b = 20 + 80 * v; a = 255; }
    } else if (kind === KIND.WOOD || kind === KIND.CHAR || kind === KIND.KNOT) {
      // 炭化：温度と燃料で暗くする
      let dark = 0;
      const t = T[i];
      if (t > 100) dark = Math.min(1, (t - 100) / 200);
      if (kind === KIND.CHAR) dark = Math.max(dark, 0.85);
      const base3 = kind === KIND.KNOT ? [110, 70, 40] : wood;
      r = base3[0] * (1 - dark) + 26 * dark; g = base3[1] * (1 - dark) + 19 * dark; b = base3[2] * (1 - dark) + 16 * dark;
      if (sim.moist[i] > 0.5 && t >= 99) { r = r * 0.8 + 60; g = g * 0.8 + 70; b = b * 0.8 + 80; }
      const hc = heatColor(t);
      if (hc) { const u = Math.min(1, (t - 300) / 500) * 0.9 + 0.1; r = r * (1 - u) + hc[0] * u; g = g * (1 - u) + hc[1] * u; b = b * (1 - u) + hc[2] * u; }
      if (view === 'oxy' && t >= sim.sp.Tign - 40 && sim.oxy[i] / (kind === KIND.CHAR ? P.oNeedChar : P.oNeedWood) < 0.6) { r = r * 0.4 + 30; g = g * 0.4 + 90; b = b * 0.4 + 200; }
      a = 255;
    } else if (kind === KIND.SLOT) {
      // 溝：炎の熱があれば明るく
      const fl = sim.flameIn[i];
      const u = Math.min(1, fl / 400);
      r = 12 + 240 * u; g = 9 + 120 * u; b = 8 + 30 * u; a = 255;
    }
    d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a;
  }
  octx.putImageData(img, 0, 0);
  const W = cv.width;
  ctx.clearRect(0, 0, W, W);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, W, W);
  // 弱ったブロックの輪郭
  if (view !== 'base') {
    const cs = W / N, bid = sim.tp.blockId, st = sim.blockStab;
    ctx.lineWidth = 2;
    for (let i = 0; i < NN; i++) {
      const kk = k[i];
      if (kk !== KIND.WOOD && kk !== KIND.CHAR && kk !== KIND.KNOT) continue;
      const q = bid[i]; if (q < 0) continue;
      const s = st && st[q];
      if (!(s < 1.6)) continue;
      const x = (i % N) * cs, y = ((i / N) | 0) * cs;
      ctx.strokeStyle = s < 1.3 ? '#ff4a3a' : 'rgba(255,74,58,0.5)';
      const nb = [[i - 1, x, y, x, y + cs], [i + 1, x + cs, y, x + cs, y + cs], [i - N, x, y, x + cs, y], [i + N, x, y + cs, x + cs, y + cs]];
      for (const [n, x0, y0, x1, y1] of nb) {
        if (bid[n] !== q || (k[n] !== KIND.WOOD && k[n] !== KIND.CHAR && k[n] !== KIND.KNOT)) { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
      }
    }
  }
}

function drawChart() {
  const W = chart.width, H = chart.height;
  cctx.clearRect(0, 0, W, H);
  const g = stage.goal, lim = g.limit;
  const X = t => 30 + (W - 40) * t / lim, Y = p => H - 20 - (H - 30) * p / 100;
  // 目標の帯・下限
  cctx.fillStyle = 'rgba(255,190,80,0.14)';
  if (g.type === 'band') cctx.fillRect(X(0), Y(g.high), X(lim) - X(0), Y(g.low) - Y(g.high));
  if (g.type === 'keep' || g.type === 'hold') cctx.fillRect(X(0), Y(100), X(lim) - X(0), Y(g.low) - Y(100));
  cctx.strokeStyle = 'rgba(255,255,255,0.15)'; cctx.lineWidth = 1;
  cctx.beginPath();
  for (let p = 0; p <= 100; p += 25) { cctx.moveTo(X(0), Y(p)); cctx.lineTo(X(lim), Y(p)); }
  cctx.stroke();
  cctx.fillStyle = 'rgba(255,255,255,0.55)'; cctx.font = '10px system-ui';
  for (let p = 0; p <= 100; p += 50) cctx.fillText(String(p), 4, Y(p) + 3);
  for (let t = 0; t <= lim; t += 60) cctx.fillText(`${t / 60}時間`, X(t) - 10, H - 5);
  const line = (arr, col, dash) => {
    if (!arr || !arr.length) return;
    cctx.strokeStyle = col; cctx.lineWidth = 2; cctx.setLineDash(dash || []);
    cctx.beginPath();
    arr.forEach((p, i) => { const x = X(i + 1), y = Y(p); i ? cctx.lineTo(x, y) : cctx.moveTo(x, y); });
    cctx.stroke(); cctx.setLineDash([]);
  };
  line(prevCurve, 'rgba(200,200,200,0.5)', [4, 4]);
  line(sim && sim.history.power, '#ff8a3a');
  // 出来事の印
  if (sim) for (const e of sim.events) {
    const x = X(e.t);
    const m = { wobble: ['#ffd24a', '▲'], collapse: ['#ff4a3a', '●'], extinguish: ['#aaa', '×'], clear: ['#ffd700', '★'], fuigo: ['#6ab0ff', '↑'] }[e.type];
    if (!m) continue;
    cctx.fillStyle = m[0]; cctx.font = '12px system-ui'; cctx.fillText(m[1], x - 4, 14);
  }
}

function fmtMin(t) { const m = Math.floor(t); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; }

function readout() {
  if (!sim) return;
  const g = stage.goal;
  let goalLine = '';
  if (g.type === 'boil' || g.type === 'smoke') goalLine = `沸騰 ${Math.min(100, 100 * sim.potHeat / goalNeedHeat(stage)).toFixed(0)}%`;
  if (g.type === 'keep' || g.type === 'hold') goalLine = `下限以上 ${tr.acc.toFixed(0)} / ${g.need}分`;
  if (g.type === 'band') goalLine = `帯の中 ${tr.accBand.toFixed(0)} / ${g.need}分`;
  if (g.type === 'smoke') goalLine += `・煙 ${(sim.smoke / P.smokeStd).toFixed(2)} / ${g.smokeMult}`;
  let minStab = Infinity; if (sim.blockStab) for (let q = 0; q < sim.tp.nBlocks; q++) if (sim.blockStab[q] < minStab) minStab = sim.blockStab[q];
  $('#read').innerHTML = `<b>${fmtMin(sim.t)}</b> / ${fmtMin(g.limit)}　火力 <b>${sim.power.toFixed(0)}</b>　${goalLine}<br>` +
    `残りの燃料 ${(sim.remaining * 100).toFixed(0)}%　崩壊 ${sim.collapses}　いちばん弱いブロックの安定度 ${isFinite(minStab) ? minStab.toFixed(2) : '—'}　ふいご 残り${sim.fuigoLeft}`;
}

function showResult() {
  const r = result;
  const stars = r.stars.map(s => s ? '★' : '☆').join('');
  let txt = `${r.cleared ? '達成' : '失敗'} ${stars}`;
  if (!r.cleared) txt += `　理由：${r.reasonName}　${r.hint}`;
  if (r.toStar3) txt += r.toStar3.kind === 'time' ? `　★3まであと ${Math.max(1, Math.ceil(r.toStar3.value))}分` : `　★3まであと ${r.toStar3.value.toFixed(2)}`;
  $('#result').textContent = txt;
  $('#go').textContent = 'もう一度';
}

function frame(now) {
  const dtReal = Math.min(0.1, (now - last) / 1000); last = now;
  if (running && sim && !tr.done) {
    acc += dtReal * speed / P.dt;
    let n = Math.floor(acc); acc -= n;
    if (n > 400) n = 400;
    for (let j = 0; j < n && !tr.done; j++) { sim.step(); trackStep(tr, stage, sim); }
    if (tr.done) { result = finish(tr, stage, sim); running = false; showResult(); }
    draw(); drawChart(); readout();
  }
  requestAnimationFrame(frame);
}

function fit() {
  const m = document.querySelector('main'), cs = getComputedStyle(m);
  const w = Math.min(m.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), 560);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = cv.height = Math.round(w * dpr / N) * N;
  cv.style.width = cv.style.height = w + 'px';
  chart.width = w; chart.height = 150;
  chart.style.width = w + 'px'; chart.style.height = '150px';
  draw(); drawChart();
}
window.addEventListener('resize', fit);
fit();
reset();
requestAnimationFrame(t => { last = t; frame(t); });
window.__check = { get sim() { return sim; }, get result() { return result; }, P };
// 端末間の一致確認用：同じ条件で燃やし、指定時刻の状態の要約値を返す
window.__check.hashRun = (stageId, tpl, rot, depth, width, tEnd) => {
  const st = STAGES.find(s => s.id === stageId);
  const lg = makeLog(st.log);
  const s2 = createSim(st.log, { depth, cuts: expandCuts(lg, templateCuts(tpl, rot), width) });
  while (!s2.ended && s2.t < tEnd) s2.step();
  return s2.hash().toString(16);
};
