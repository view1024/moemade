// 燃え尽きるまで：入口（お渡し⑤の完成候補。タイトル・面の選択・保存・設定・日替わり・画像を保存）
import { stageById } from '../data/stages.js';
import { register, go, initShell, back, backThen, currentScreen, toast, closeOverlay } from '../ui/screens.js';
import { initResult, enterResult, debugResult, resultMetrics } from '../ui/result.js';
import { initCut, enterCut, leaveCut, debugPoint, debugState, metrics, prewarm, setSeenGuide, setToolSource, setCutListener, setCutTutorial, shavingInfo, debugDust } from '../ui/cut.js';
import { TOOLS, toolById } from '../ui/tools.js';
import { setCareSeen, debugCare, debugCook, initBurn, enterBurn, leaveBurn, debugBurn, setSpeedDebug, perfStats, setEco, setTool, setAutoIgnite, debugIgnite, setGrowAssist, debugQuit, setTutorial, setShavings, debugEnding, setSkipEnding } from '../ui/burn.js';
import { initTutorial, tutorialActive, tutorialStep, tutorialHide, tutorialDone, restartTutorial, debugTutorial } from '../ui/tutorial.js';
import { initTitle, enterTitle, leaveTitle, setTitleEco, debugTitle } from '../ui/title.js';
import { initSettings, openSettings, debugSettings } from '../ui/settings.js';
import { renderSelect } from '../ui/select.js';
import { renderShareImage, saveImage } from '../ui/share.js';
import { makeDaily, dateNumber } from '../core/daily.js';
import { pickDaily } from './daily_runner.js';
import { createStore } from './store.js';
import * as audio from '../audio/audio.js';
import { runHashCheck } from './hashcheck.js';

const CHAPTERS = [
  { no: 1, name: '第一章　火を起こす', ids: ['1-1', '1-2', '1-3', '1-4'] },
  { no: 2, name: '第二章　しぶといナラ', ids: ['2-1', '2-2', '2-3', '2-4'] },
  { no: 3, name: '第三章　くせのある丸太', ids: ['3-1', '3-2', '3-3', '3-4'] },
];
const STAGE_IDS = CHAPTERS.flatMap(c => c.ids);
const q = new URLSearchParams(location.search);
const TEST = q.has('test');                 // 自動操作のテスト用：すべて開いた状態で面の選択から始める
// 段階5：?hash=1 で計算の一致を確かめる（期待値は組み立てのときに Node で出す）
if (q.has('hash')) runHashCheck(__HASH_EXPECT__);

// テストでは保存を使わない（?test=keep のときだけ保存する）
const store = createStore(TEST && q.get('test') !== 'keep' ? null : undefined);
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---------- 日替わりの丸太 ----------
const daily = { state: 'locked', date: dateNumber(), stage: null, picking: false };
function dailyLabel(n) { return `${+String(n).slice(4, 6)}/${+String(n).slice(6)}`; }
function remainingForDaily() { return STAGE_IDS.filter(id => !store.stage(id).stars[0]).length; }
function refreshDaily() {
  daily.date = dateNumber();
  if (!TEST && remainingForDaily() > 0) { daily.state = 'locked'; return; }
  const d = store.data.daily;
  if (d && d.date === daily.date && d.pick) {
    daily.stage = makeDaily(daily.date, d.pick.relax, d.pick.variant);
    daily.stage.wkey = 'daily' + daily.date;
    daily.stage.name = '日替わりの丸太'; daily.stage.label = dailyLabel(daily.date);
    daily.state = 'ready';
    return;
  }
  daily.state = 'busy';
  if (daily.picking) return;
  daily.picking = true;
  const forDate = daily.date;
  pickDaily(forDate, (pick, how) => {
    daily.picking = false; daily.how = how;
    const old = store.data.daily;
    store.data.daily = { date: forDate, pick, best: old && old.date === forDate ? old.best : null, last: old && old.date === forDate ? old.last : null };
    if (!old || old.date !== forDate) delete states.daily;
    store.save();
    refreshDaily();
    const c = currentScreen();
    if (c && c.name === 'select') enterSelect();
  });
}
function getStage(id) { return id === 'daily' ? daily.stage : stageById(id); }

// ---------- 面ごとの状態（切り方・前回の倍速） ----------
const states = {};
function recordOf(id) { return id === 'daily' ? null : store.stage(id); }
function stateOf(id) {
  if (!states[id]) {
    const saved = id === 'daily' ? (store.data.daily && store.data.daily.last) : store.stage(id).last;
    const rec = recordOf(id);
    states[id] = saved ? { hands: clone(saved.hands), depth: saved.depth, width: saved.width } : { hands: [], depth: 1, width: 2 };
    if (rec && rec.speed) states[id].speed = rec.speed;
  }
  return states[id];
}
function persistState(id) {
  if (!id || !states[id]) return;
  const s = states[id], cut = { depth: s.depth, width: s.width, hands: clone(s.hands) };
  if (id === 'daily') { if (store.data.daily) store.data.daily.last = cut; }
  else { const rec = store.stage(id); rec.last = cut; if ([1, 2, 5].includes(s.speed)) rec.speed = s.speed; }
  store.save();
}
function unlocked(id) {
  if (TEST) return true;
  const i = STAGE_IDS.indexOf(id);
  return i === 0 || (i > 0 && store.stage(STAGE_IDS[i - 1]).stars[0]);
}
function nextOf(id) { const i = STAGE_IDS.indexOf(id); return i >= 0 && i < STAGE_IDS.length - 1 ? STAGE_IDS[i + 1] : null; }

// ---------- 設定を反映 ----------
function applySettings(s) {
  audio.setVolumePct(s.volume);
  audio.setVibrate(s.vibrate);
  setEco(s.eco); setTitleEco(s.eco);
}

// ---------- 面の選択 ----------
let warmed = false, titleBelow = false;
function fmtBest(st, best) {
  if (!best || !best.values) return '';
  const v = best.values, g = st.goal.type;
  const min = (x) => `${Math.round(x * 10) / 10}分`;
  if (g === 'boil' && v.boilTime !== undefined) return `沸騰まで ${min(v.boilTime)}`;
  if (g === 'smoke' && v.smoke !== undefined) return `煙 ×${v.smoke.toFixed(2)}`;
  if (g === 'band' && v.bandTime !== undefined) return `帯の中 ${min(v.bandTime)}`;
  if (g === 'hold' && v.leftover !== undefined) return `燃え残り ${Math.round(v.leftover * 100)}%`;
  if (v.keepTime !== undefined) return `下限以上 ${min(v.keepTime)}`;
  return '';
}
function enterSelect() {
  if (!warmed) { warmed = true; prewarm(STAGE_IDS.map(stageById)); }
  refreshDaily();
  const db = store.data.daily && store.data.daily.date === daily.date ? store.data.daily.best : null;
  renderSelect({
    chapters: CHAPTERS, stageById, record: (id) => store.stage(id), unlocked,
    daily: { state: daily.state, stage: daily.stage, dateLabel: dailyLabel(daily.date), remaining: remainingForDaily(), best: daily.stage ? fmtBest(daily.stage, db) : '' },
    onPick: (id) => { audio.unlock(); go('cut', { id }); },
  });
}

// ---------- 画面の登録 ----------
const lastRun = {};
register('title', { enter: () => { tutorialHide(); enterTitle({ storageOk: store.available }); }, leave: leaveTitle });
register('select', { enter: () => { tutorialHide(); enterSelect(); } });
register('cut', {
  enter: (p) => {
    const st = getStage(p.id); if (!st) { go('select', {}, true); return; }
    const s = stateOf(p.id), rec = recordOf(p.id);
    const tut = tutorialActive(p.id);
    s.guideLines = !!(st.rules.guide && ((rec && rec.tries === 0) || tut));   // 1-1 の点線の目安は最初の挑戦（とチュートリアル中）だけ
    setCutTutorial(tut);
    enterCut(st, s);
    if (tut) cutTut(s.hands.length); else tutorialHide();
  },
  leave: () => { leaveCut(); const c = currentScreen(); if (c) persistState(c.params.id); },
});
function cutTut(n) { if (n >= 3) tutorialStep('fire'); else tutorialStep('cut', { done: n }); }
setCutListener((n) => { const c = currentScreen(); if (c && c.name === 'cut' && tutorialActive(c.params.id)) cutTut(n); });
register('burn', { enter: (p) => { setShavings(shavingInfo()); setTutorial(tutorialActive(p.id)); setTool(currentTool()); const rec = recordOf(p.id); setGrowAssist(!!rec && rec.tries > 1); enterBurn(getStage(p.id), stateOf(p.id)); }, leave: leaveBurn });
// 自動操作のテストでは点火をすぐ終える（?test=1&ignite=manual なら道具を操作する）
if (TEST && q.get('ignite') !== 'manual') setAutoIgnite(true);
if (TEST && q.get('ending') !== '1') setSkipEnding(true);
register('result', { enter: (p) => {
  if (!lastRun[p.id]) { history.back(); return; }
  enterResult(lastRun[p.id]);
  if (tutorialActive(p.id)) tutorialStep('result', { onOk: () => tutorialDone() }); else tutorialHide();
} });

initShell();
applySettings(store.data.settings);
setSeenGuide(store.data.seenGuide, (list) => { store.data.seenGuide = list; store.save(); });
setCareSeen(store.data.careSeen, (list) => { store.data.careSeen = list; store.save(); });
// 火をつける道具：星の合計で使えるようになる（テストではすべて使える）
function totalStars() { return STAGE_IDS.reduce((a, id) => a + store.stage(id).stars.filter(Boolean).length, 0); }
function toolStars() { return TEST ? 36 : totalStars(); }
function currentTool() { const t = toolById(store.data.tool); return toolStars() >= t.need ? t.id : 'flint'; }
setToolSource({ get: () => ({ stars: toolStars(), selected: currentTool() }), select: (id) => { store.data.tool = id; store.save(); } });
initTitle({
  start: () => {
    // 記録がない人は「はじめる」で1-1の切る画面へ直接入る（面の選択を下に積んでおき、戻ると面の選択）
    titleBelow = true;
    if (store.hasRecord()) go('select');
    else { go('select'); go('cut', { id: '1-1' }); }
  },
  settings: () => openSettings(),
});
initSettings({ store, apply: applySettings, onReset: () => location.reload() });
// 1-1 のチュートリアル（修正⑧）。自動操作のテストでは ?tutorial=1 のときだけ
initTutorial({ store, enabled: !TEST || q.get('tutorial') === '1' });
document.getElementById('set-tut').addEventListener('click', () => {
  restartTutorial(); closeOverlay();
  setTimeout(() => go('cut', { id: '1-1' }), 320);
});
document.getElementById('sel-settings').addEventListener('click', () => openSettings());
document.getElementById('sel-safety').addEventListener('click', () => openSettings('p-about'));   // 修正⑭：現実の注意の詳しい説明へ
document.getElementById('sel-back').addEventListener('click', () => { if (titleBelow) back(); else go('title', {}, true); });

initCut({
  fire: (id) => {
    const rec = recordOf(id);
    if (rec) rec.tries++;
    persistState(id);
    go('burn', { id });
  },
});
initBurn({
  // 燃え終わったら、燃やす画面を結果画面に置き換える（戻る操作で切る画面へ）
  result: (run) => {
    const id = run.stage.id, s = stateOf(id);
    run.hands = clone(s.hands); run.depth = s.depth;
    run.nextId = id === 'daily' ? null : nextOf(id);
    const curve = run.sim.history.power.map(v => Math.round(v));
    if (id === 'daily') {
      const d = store.data.daily;
      run.prevPower = lastRun.daily ? lastRun.daily.curve : null;
      if (!d.best) d.best = { values: {}, cut: null };
      run.bests = d.best.values;
    } else {
      const rec = store.stage(id);
      run.prevPower = rec.lastCurve && rec.lastCurve.length ? rec.lastCurve : null;
      rec.lastCurve = curve;
      rec.stars = rec.stars.map((v, i) => v || !!run.result.stars[i]);
      if ([1, 2, 5].includes(s.speed)) rec.speed = s.speed;
      if (!rec.best) rec.best = { values: {}, cut: null };
      run.bests = rec.best.values;
    }
    run.curve = curve;
    lastRun[id] = run;
    go('result', { id }, true);
    // 星の合計で新しい道具が使えるようになったら知らせる（1回だけ）
    if (!TEST) {
      const tot = totalStars();
      const fresh = TOOLS.filter(t => t.need > 0 && tot >= t.need && !store.data.toolsAnnounced.includes(t.id)).sort((a, b) => a.need - b.need);
      if (fresh.length) {
        for (const t of fresh) store.data.toolsAnnounced.push(t.id);
        store.data.tool = fresh[fresh.length - 1].id;
        // 同時に使えるようになったものは、まとめて知らせる
        setTimeout(() => toast(`${fresh.map(t => t.name).join('・')}が使えるようになりました（切る画面で選べます）`, 3600), 700);
      }
    }
    // 自己ベストを更新したら、その切り方も残す
    if (run.improved) {
      const cut = { depth: s.depth, width: s.width, hands: clone(s.hands) };
      if (id === 'daily') store.data.daily.best.cut = cut; else store.stage(id).best.cut = cut;
    }
    persistState(id);
  },
});
initResult({
  fix: () => { const id = curId(); stateOf(id).ghostOn = true; back(); },
  fresh: () => { const id = curId(); Object.assign(stateOf(id), { hands: [], ghostOn: false }); persistState(id); back(); },
  next: () => { const nx = nextOf(curId()); backThen(2, () => go('cut', { id: nx })); },
  select: () => history.go(-2),
  image: async () => {
    const id = curId(), run = lastRun[id];
    if (!run) return;
    try {
      const cv = renderShareImage({ stage: run.stage, result: run.result, snaps: run.snaps, hands: run.hands, depth: run.depth, metrics: resultMetrics(), daily: id === 'daily' });
      const name = id === 'daily' ? `moetsukiru_${run.stage.date}.png` : `moetsukiru_${id}.png`;
      const how = await saveImage(cv, name);
      if (how === 'download') toast('画像を保存しました');
    } catch (e) { toast('画像を作れませんでした'); }
  },
});
function curId() { const c = currentScreen(); return c && c.params.id; }
document.addEventListener('pointerdown', () => audio.unlock(), { capture: true });
// 画面が隠れたら、切りかけの切り方を保存する
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  const c = currentScreen();
  if (c && c.name === 'cut') persistState(c.params.id); else store.save();
});

// 最初の画面。?stage=1-2 で直接その面の切る画面から始める（確認用）
if (TEST) go('select', {}, true);
else go('title', {}, true);
if (q.get('stage') && (stageById(q.get('stage')))) { if (!TEST) { titleBelow = true; go('select'); } go('cut', { id: q.get('stage') }); }

// 自動操作のテスト用の窓口
const setState = (id, v) => { Object.assign(stateOf(id), v); };
window.__game = {
  setState, debugPoint, debugState, debugBurn, debugIgnite, debugQuit, debugTutorial, debugEnding, debugCare, debugCook, debugDust, debugResult, debugTitle, debugSettings, metrics, setSpeed: setSpeedDebug, perfStats, go,
  store: () => store.data, daily: () => ({ state: daily.state, date: daily.date, how: daily.how, stage: daily.stage && { relax: daily.stage.relax, variant: daily.stage.variant, goal: daily.stage.goal.type, species: daily.stage.log.species } }),
  shareImage: () => { const id = curId(), run = lastRun[id]; return renderShareImage({ stage: run.stage, result: run.result, snaps: run.snaps, hands: run.hands, depth: run.depth, metrics: resultMetrics(), daily: id === 'daily' }).toDataURL('image/png'); },
};
