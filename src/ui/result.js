// 結果画面（実装計画 段階3の作業1〜4、仕様書「結果画面」）
import { N, KIND, makeLog } from '../core/grid.js';
import { P } from '../core/params.js';
import { goalText, goalHtml } from '../data/stages.js';
import { woodFor } from '../render/wood.js';
import { createSnapView } from '../render/snap.js';
import { createChart } from '../render/chart.js';

const $ = (id) => document.getElementById(id);
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
let shareRows = [];
export function resultMetrics() { return shareRows; }
let run = null, snapView = null, chart = null, woodImg = null, mark = null, handlers = {};

function star2Text(stage) { return stage.star2 === 'noFuigo' ? '世話なし（燃えている間に小枝を足さない）で達成する' : '火ばさみを使わずに、崩さずに達成する'; }
function star3Text(stage) {
  const s = stage.star3;
  if (s.boilWithin !== undefined) return `${s.boilWithin}分以内に沸かす`;
  if (s.keep !== undefined) return `下限以上を合計${s.keep}分保つ`;
  if (s.band !== undefined) return `帯の中に合計${s.band}分いる`;
  if (s.leftover !== undefined) return `燃え残りを${Math.round(s.leftover * 100)}%以下にする`;
  if (s.smoke !== undefined) return `煙を基準の${s.smoke}倍以下にする`;
  return '';
}
// 段階B：★3は火ばさみを使わずに
function star3Full(stage) { return `${star3Text(stage)}（火ばさみを使わずに）`; }
function toStar3Text(v) {
  if (!v) return '';
  if (v.kind === 'time') return `★3まで、あと${Math.ceil(v.value)}分`;
  if (v.kind === 'smoke') return `★3まで、煙をあと${Math.ceil(v.value * 100)}%減らす`;
  if (v.kind === 'tongs') return '★3は、火ばさみを使わずに届く切り方で';
  return `★3まで、燃え残りをあと${Math.ceil(v.value * 100)}%減らす`;
}

// 指標の表：その面のお題に関係するもの＋どのお題でも出すもの
function metricRows(stage, r, tr, sim) {
  const g = stage.goal, rows = [];
  const min = (v) => (v === null || v === undefined || !isFinite(v)) ? '—' : `${Math.round(v * 10) / 10}分`;
  if (g.type === 'boil' || g.type === 'smoke') rows.push({ key: 'boilTime', label: '沸騰までの時間', v: tr.boilT, fmt: min, better: 'low' });
  if (g.type === 'smoke') rows.push({ key: 'smoke', label: '煙の総量（基準比）', v: sim.smoke / P.smokeStd, fmt: (v) => `×${v.toFixed(2)}`, better: 'low' });
  if (g.type === 'keep' || g.type === 'hold') rows.push({ key: 'keepTime', label: '下限以上の累計', v: tr.acc, fmt: min, better: 'high' });
  if (g.type === 'band') rows.push({ key: 'bandTime', label: '帯の中の累計', v: tr.accBand, fmt: min, better: 'high' });
  if (g.type === 'hold') rows.push({ key: 'leftover', label: '燃え残り', v: r.metric, fmt: (v) => `${Math.round(v * 100)}%`, better: 'low' });
  rows.push({ label: '最大の火力', v: r.maxPower, fmt: (v) => String(Math.round(v)) });
  rows.push({ label: '崩壊の数', v: r.collapses, fmt: (v) => `${v}回` });
  // 段階B：世話（ふいご・燃焼中の小枝・火ばさみ）の回数をまとめて1行に
  rows.push({ label: '世話', v: r.twig, fmt: () => `小枝${r.twig || 0}・火ばさみ${r.tongs || 0}` });
  return rows;
}

// 崩壊・酸欠のときだけ、断面図にその場所の印を付ける
function findMark(stage, r, sim, snaps) {
  if (r.reason === 'collapse' || r.reason === 'potFell') {
    const all = sim.events.filter(x => x.type === 'collapse');
    const e = (r.reason === 'potFell' && all.find(x => x.potFell)) || all.pop();
    if (e) return { gx: e.gx, gy: e.gy, r: 6, color: '#ff5a4a', label: `${r.reason === 'potFell' ? r.reasonName : '崩壊'} ${clock(e.t)}`, t: e.t };
  }
  if ((r.reason === 'oxygen' || r.reason === 'smoke') && snaps.length) {
    // 消える前の30秒を後ろから見て、熱いのに酸素が足りないマスがいちばん多い時刻の場所
    let best = null;
    for (let j = snaps.length - 1; j >= Math.max(0, snaps.length - 30); j--) {
      const s = snaps[j];
      let sx = 0, sy = 0, n = 0;
      for (let i = 0; i < N * N; i++) {
        const k = s.kind[i]; if (k !== KIND.WOOD && k !== KIND.CHAR) continue;
        const need = k === KIND.CHAR ? P.oNeedChar : P.oNeedWood;
        if (s.temp[i] * 5 >= 150 && s.oxy[i] / 255 / need < 0.6) { sx += i % N; sy += (i / N) | 0; n++; }
      }
      if (n && (!best || n > best.n)) best = { n, gx: sx / n + 0.5, gy: sy / n + 0.5 };
    }
    if (best) return { gx: best.gx, gy: best.gy, r: 7, color: '#7fb2ff', label: '酸欠', t: 0 };
  }
  // 段階B：火ばさみで内側へ倒した場所
  const tg = sim.events.find(x => x.type === 'tongs');
  if (tg) return { gx: tg.gx, gy: tg.gy, r: 6, color: '#ff9a4a', label: `火ばさみ ${clock(tg.t)}`, t: tg.t };
  return null;
}

function drawSnap(t) {
  if (!run || !run.snaps.length) return;
  const i = Math.max(0, Math.min(run.snaps.length - 1, Math.round(t) - 1));
  const cv = $('r-snap');
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const size = cv.clientWidth;
  if (cv.width !== Math.round(size * dpr)) { cv.width = cv.height = Math.round(size * dpr); }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  snapView.draw(ctx, run.snaps[i], woodImg, size, mark && t >= Math.floor(mark.t) ? mark : null);
  $('r-time').textContent = clock(t);
  chart.setTime(t);
}

export function initResult(h) {
  handlers = h;
  chart = createChart($('r-chart'));
  const sl = $('r-slider');
  sl.addEventListener('input', () => drawSnap(+sl.value));
  $('r-chart').addEventListener('pointerdown', (e) => {
    const r = $('r-chart').getBoundingClientRect();
    const t = chart.hit(e.clientX - r.left);
    if (t === null) return;
    sl.value = String(Math.round(t)); drawSnap(+sl.value);
  });
  $('r-fix').addEventListener('click', () => handlers.fix());
  $('r-fresh').addEventListener('click', () => handlers.fresh());
  $('r-next').addEventListener('click', () => handlers.next());
  $('res-back').addEventListener('click', () => handlers.select());
  $('r-image').addEventListener('click', () => handlers.image());
  window.addEventListener('resize', () => { if (run && $('s-result').classList.contains('on')) { chart.draw(); drawSnap(+sl.value); } });
}

// data：{ stage, result, tr, sim, snaps, prevPower, nextId }
export function enterResult(data) {
  run = data;
  const { stage, result: r, tr, sim } = data;
  const log = makeLog(stage.log);
  snapView = createSnapView(log, stage.log);
  if (data.snaps && data.snaps.length) snapView.setOrigin(data.snaps[0]);
  woodImg = woodFor(log, stage.log, 600, stage.wkey || stage.id, (img) => { woodImg = img; drawSnap(+$('r-slider').value); });
  const daily = stage.id === 'daily';
  $('res-name').innerHTML = `<small>${stage.label || stage.id}</small>${stage.name}`;
  // 日替わりの丸太は★がなく、その日の自己ベストだけを記録する
  $('r-stars').hidden = daily; $('r-starlist').hidden = daily;
  $('res-goal').innerHTML = goalHtml(stage);
  const v = $('r-verdict');
  v.textContent = r.cleared ? '達成' : '失敗';
  v.classList.toggle('fail', !r.cleared);
  $('r-stars').innerHTML = r.stars.map(x => x ? '★' : '<span class="off">☆</span>').join('');
  const conds = [goalText(stage), star2Text(stage), star3Full(stage)];
  $('r-starlist').innerHTML = conds.map((c, i) => `<li class="${r.stars[i] ? 'got' : ''}"><span class="s">${r.stars[i] ? '★' : '☆'}</span><span>${c}</span><span class="ok">${r.stars[i] ? '達成' : ''}</span></li>`).join('');
  $('r-reason').hidden = r.cleared;
  if (!r.cleared) { $('r-why').textContent = r.reasonName; $('r-hint').textContent = r.hint; }
  let n3 = '';
  if (r.cleared && !r.stars[1]) n3 = `★２は、${star2Text(stage)}こと。`;
  else if (r.cleared && !r.stars[2]) n3 = toStar3Text(r.toStar3);
  else if (r.cleared) n3 = 'すべての星を取りました。';
  $('r-next3').textContent = daily ? '' : n3;
  // 指標と自己ベスト（クリアした挑戦の中で、お題の指標だけ）
  const rows = metricRows(stage, r, tr, sim);
  const b = data.bests;
  data.improved = false;
  let html = `<thead><tr><th></th><th>今回</th><th>${daily ? '今日の自己ベスト' : '自己ベスト'}</th></tr></thead><tbody>`;
  shareRows = [];
  for (const row of rows) {
    let mark = '', best = '';
    if (row.key) {
      const prev = b[row.key];
      const ok = r.cleared && row.v !== null && row.v !== undefined && isFinite(row.v);
      const improved = ok && (prev === undefined || (row.better === 'low' ? row.v < prev : row.v > prev));
      if (improved) { b[row.key] = row.v; mark = '<span class="best">更新</span>'; data.improved = true; }
      best = b[row.key] !== undefined ? row.fmt(b[row.key]) : '—';
    }
    html += `<tr><th>${row.label}</th><td class="v">${row.fmt(row.v)}${mark}</td><td>${best}</td></tr>`;
    shareRows.push([row.label, row.fmt(row.v)]);
  }
  // 修正⑦：種火の育て方（上手なら燃え始めが少し早い）
  if (data.kindling) html += `<tr><th>種火</th><td class="v">${data.kindling === 'good' ? '上手に育てた' : '普通'}</td><td></td></tr>`;
  $('r-metrics').innerHTML = html + '</tbody>';
  $('r-next').hidden = !(r.cleared && data.nextId);
  // 断面図とカルテ
  mark = findMark(stage, r, sim, data.snaps);
  const g = stage.goal;
  chart.set({ now: sim.history.power, prev: data.prevPower, events: sim.events, limit: g.limit, low: g.low, high: g.high });
  $('r-legend-prev').style.display = data.prevPower ? '' : 'none';
  $('r-legend-band').style.display = g.low !== undefined ? '' : 'none';
  const sl = $('r-slider');
  sl.max = String(Math.max(1, data.snaps.length));
  sl.value = sl.max;
  $('res-scroll').scrollTop = 0;
  requestAnimationFrame(() => { chart.draw(); drawSnap(+sl.value); });
}
export function debugResult() {
  return run && { verdict: $('r-verdict').textContent, reason: $('r-why').textContent, hint: $('r-hint').textContent, snaps: run.snaps.length, mark: mark && mark.label, next3: $('r-next3').textContent, best: !!document.querySelector('#r-metrics .best') };
}
