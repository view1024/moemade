// 面の選択（実装計画 段階4の作業2、仕様書「面の選択」）
// 章ごとに2×2の札。札には面の番号と名前、丸太の小さな断面、星3つ。開く条件を満たさない札は薄くして錠を出す。
// 日替わりの丸太は12面すべてを★1で開く。上に星の合計（○ / 36）。
import { makeLog } from '../core/grid.js';
import { SPECIES } from '../core/params.js';
import { woodFor, logPath } from '../render/wood.js';
import { goalText } from '../data/stages.js';

const $ = (id) => document.getElementById(id);
const LOCK = '<svg class="lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>';

function drawThumb(cv, stage) {
  const css = cv.clientWidth || 48, dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const px = Math.round(css * dpr);
  cv.width = cv.height = px;
  const log = makeLog(stage.log);
  const paint = (img) => {
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, px, px);
    const R = Math.max(stage.log.shape.a || stage.log.shape.r, stage.log.shape.b || stage.log.shape.r);
    const s = px / (2 * R + 2);
    const o = px / 2 - 28 * s;
    ctx.save(); logPath(ctx, stage.log, s, o, o); ctx.clip();
    if (img) ctx.drawImage(img, o, o, 56 * s, 56 * s);
    ctx.restore();
    ctx.save(); logPath(ctx, stage.log, s, o, o); ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = Math.max(1, dpr); ctx.stroke(); ctx.restore();
  };
  paint(woodFor(log, stage.log, 160, stage.wkey || stage.id, paint));
}

const starHtml = (st) => st.map(x => x ? '★' : '<span class="off">☆</span>').join('');

// opts：{ chapters, stageById, record(id), unlocked(id), daily: { state, stage, best, remaining }, onPick(id) }
export function renderSelect(opts) {
  const body = $('sel-body');
  let total = 0;
  for (const ch of opts.chapters) for (const id of ch.ids) total += opts.record(id).stars.filter(Boolean).length;
  $('sel-total').innerHTML = `★ ${total} <small>/ 36</small>`;
  const d = opts.daily;
  const dailyHtml = () => {
    if (d.state === 'locked') return `<button class="daily" id="daily-card" disabled><canvas aria-hidden="true"></canvas><span><span class="d-h">日替わりの丸太</span><span class="d-m" style="display:block">12面すべてで★1を取ると開きます（あと${d.remaining}面）</span></span></button>`;
    if (d.state === 'busy') return `<button class="daily busy" id="daily-card" disabled><canvas aria-hidden="true"></canvas><span><span class="d-h">日替わりの丸太<small>${d.dateLabel}</small></span><span class="d-m" style="display:block">丸太を選んでいます</span></span></button>`;
    const st = d.stage, sp = SPECIES[st.log.species].name;
    const extra = [st.log.shape.type === 'ellipse' ? '楕円' : '', st.log.knots.length ? `節${st.log.knots.length}つ` : '', st.log.wind ? '横風' : ''].filter(Boolean).join('・');
    return `<button class="daily" id="daily-card" data-id="daily"><canvas aria-hidden="true"></canvas><span><span class="d-h">日替わりの丸太<small>${d.dateLabel}</small></span><span class="d-m" style="display:block">${sp}${extra ? '・' + extra : ''}　${goalText(st)}</span><span class="d-b" style="display:block">${d.best ? '今日の自己ベスト　' + d.best : 'まだ燃やしていません'}</span></span></button>`;
  };
  let html = '';
  if (d.state !== 'locked') html += `<section class="chap">${dailyHtml()}</section>`;
  for (const ch of opts.chapters) {
    const got = ch.ids.reduce((a, id) => a + opts.record(id).stars.filter(Boolean).length, 0);
    html += `<section class="chap"><h3>${ch.name}<small>★ ${got} / 12</small></h3><div class="cards">`;
    for (const id of ch.ids) {
      const st = opts.stageById(id), rec = opts.record(id), open = opts.unlocked(id);
      const isNew = open && rec.tries === 0 && !rec.stars[0];
      html += `<button class="card${isNew ? ' new' : ''}" data-id="${id}"${open ? '' : ' disabled'} aria-label="${id} ${st.name}${open ? '' : '（まだ開いていません）'}">`
        + `<canvas aria-hidden="true"></canvas>${open ? '' : LOCK}<span class="c-no">${id}</span><span class="c-st" aria-label="星${rec.stars.filter(Boolean).length}つ">${starHtml(rec.stars)}</span><span class="c-nm">${st.name}</span></button>`;
    }
    html += '</div></section>';
  }
  if (d.state === 'locked') html += `<section class="chap">${dailyHtml()}</section>`;
  body.innerHTML = html;
  for (const b of body.querySelectorAll('.card')) {
    drawThumb(b.querySelector('canvas'), opts.stageById(b.dataset.id));
    if (!b.disabled) b.addEventListener('click', () => opts.onPick(b.dataset.id));
  }
  const dc = $('daily-card');
  if (dc && d.stage) drawThumb(dc.querySelector('canvas'), d.stage);
  if (dc && !dc.disabled) dc.addEventListener('click', () => opts.onPick('daily'));
}
