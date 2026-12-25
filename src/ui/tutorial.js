// 1-1 のチュートリアル（修正⑧）：その時にすることを一つずつ案内する。いつでも「チュートリアルをとばす」
// 切る → 火をつける → 火口に火 → 小枝をくべる → ふいごと速さ → 結果の見方 の6段。案内が出ている間は燃やす時間を止める
import { showGuide, hideGuide } from './guide.js';

let store = null, enabled = true, step = null, okCb = null, skipCbs = [], focused = [];
const $ = (id) => document.getElementById(id);
const TOTAL = 6;

export function initTutorial(opts) {
  store = opts.store; enabled = opts.enabled !== false;
  $('tut-skip').addEventListener('click', skip);
  $('tut-ok').addEventListener('click', () => { const f = okCb; okCb = null; if (f) f(); });
  window.addEventListener('resize', () => { if (step) place(); });
}
// いま 1-1 でチュートリアル中か
export function tutorialActive(stageId) {
  return enabled && !!store && stageId === '1-1' && !store.data.tutorial;
}
export function onTutorialSkip(fn) { skipCbs.push(fn); }
export function restartTutorial() { if (store) { store.data.tutorial = ''; store.save(); } }

function unfocus() { for (const el of focused) el.classList.remove('tut-focus'); focused = []; }
// 置き場所：切る画面は「火をつける」の列のすぐ上（丸太と点線を隠さない）、ほかは画面の上の帯の下
function place() {
  const box = $('tut'), anchor = step && $(step.anchor);
  if (!anchor) return;
  const r = anchor.getBoundingClientRect();
  if (step.below) {
    const b = document.querySelector(step.below).getBoundingClientRect();
    box.style.top = Math.max(8, b.top - box.offsetHeight - 8) + 'px';
  } else box.style.top = Math.max(8, r.top + 8) + 'px';
}
// 段を出す。d は段ごとの数（切った本数など）
export function tutorialStep(id, d = {}) {
  if (!store || store.data.tutorial || !enabled) return;
  const def = STEPS[id]; if (!def) return;
  const s = typeof def === 'function' ? def(d) : def;
  step = { id, ...s };
  unfocus();
  $('tut').hidden = false;
  $('tut-step').textContent = `チュートリアル ${s.n} / ${TOTAL}`;
  $('tut-text').textContent = s.text;
  $('tut-ok').hidden = !s.ok;
  okCb = s.ok ? (d.onOk || null) : null;
  for (const sel of s.focus || []) { const el = document.querySelector(sel); if (el) { el.classList.add('tut-focus'); focused.push(el); } }
  place();
  // 押す場所を手で示す（ボタン）
  if (s.tapHand && !d.noHand) { const el = document.querySelector(s.tapHand); if (el && el.offsetParent) showGuide({ kind: 'tap', target: el, text: '' }); }
  else if (s.clearHand) hideGuide();
}
export function tutorialHide() { step = null; unfocus(); okCb = null; const t = $('tut'); if (t) t.hidden = true; }
export function tutorialDone() {
  if (!store || store.data.tutorial) return;
  store.data.tutorial = 'done'; store.save();
  tutorialHide(); hideGuide();
}
function skip() {
  if (!store) return;
  store.data.tutorial = 'skipped'; store.save();
  tutorialHide(); hideGuide();
  for (const f of skipCbs) f();
}
export function debugTutorial() { return { step: step && step.id, n: step && step.n, text: step && step.text, ok: step ? !!step.ok : false, state: store ? store.data.tutorial : null }; }

const STEPS = {
  cut: (d) => ({ n: 1, anchor: 'cut-area', below: '.firerow', text: `点線を外から中心へ指でなぞって、切り込みを入れよう（${d.done || 0} / 3 本）`, clearHand: false }),
  fire: { n: 2, anchor: 'cut-area', below: '.firerow', text: '3本切れた。「火をつける」を押そう', focus: ['#fire'], tapHand: '#fire' },
  ignite: (d) => ({ n: 3, anchor: 'burn-area', text: `${d.tool || '火打ち石'}を下へはじいて、中心の火口に火をつけよう。タップでもよい（${d.strikes || 0} / ${d.need || 3} 回）`, clearHand: true }),
  grow: (d) => d.ready
    ? { n: 4, anchor: 'burn-area', text: 'いま！ 炎が一番大きい。「小枝をくべる」を押そう', focus: ['#twigbtn'], tapHand: '#twigbtn' }
    : { n: 4, anchor: 'burn-area', text: `火口の炎が育つのを待って、一番大きくなったら小枝をくべよう（${d.fed || 0} / ${d.need || 3} 本）`, clearHand: true },
  run: { n: 5, anchor: 'burn-area', text: '火が切り込みに移った。あとは眺めるだけ。右下の速さで早送りできる。火が弱ったり壁が傾いたりしたら、下に世話のボタンが出る', focus: ['#speedbtn'], ok: true, clearHand: true },
  result: { n: 6, anchor: 'res-scroll', below: '.ractions', text: '★の条件と理由を見よう。「この切り方を直す」で切り込みを直して、★3をめざそう', focus: ['#r-fix'], ok: true, clearHand: true },
};
