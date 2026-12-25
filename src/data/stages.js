import { POT_BY_SPECIES, COOKWARE } from "../core/params.js";
// 12面の定義（仕様書「12面の定義と日替わりの丸太」）。数値は段階0の自動試算（ランダム3000通り／面）で調整済み。★3は上位約2〜2.5%が届く値。
// 時間はゲーム秒（＝物語の分）。boil の mult は沸騰の基準量の倍率、smoke の smokeMult は煙の基準量の倍率。
const CIRCLE = { type: 'circle', r: 26 };
// 修正⑥：型（十字・米字・三つ割り・井桁）はなくし、どの面も指でなぞって切るだけ。型の形は裏側（日替わりの確かめ・タイトル）でだけ使う。
// 1-1 は「なぞって切る」最初の面。guide は初回だけ薄く出す点線の目安 [入口, 吸着点]

export const STAGES = [
  {
    id: '1-1', ch: 1, name: 'はじめての火',
    log: { species: 'sugi', shape: CIRCLE },
    rules: { swipe: true, templates: [], depth: false, widths: [2], blade: Infinity, fuel: 220, guide: [[0, 0], [8, 0], [16, 0]] },
    goal: { type: 'boil', mult: 1.0, limit: 90 },
    star2: 'noFuigo', star3: { boilWithin: 41.5 },
  },
  {
    id: '1-2', ch: 1, name: '手早く沸かす',
    log: { species: 'sugi', shape: CIRCLE },
    rules: { swipe: true, templates: [], depth: false, widths: [2], blade: Infinity, fuel: 140 },
    goal: { type: 'boil', mult: 1.2, limit: 60 },
    star2: 'noFuigo', star3: { boilWithin: 46.5 },
  },
  {
    id: '1-3', ch: 1, name: '深さを選ぶ',
    log: { species: 'sugi', shape: CIRCLE },
    rules: { swipe: true, templates: [], depth: true, widths: [2], blade: Infinity, fuel: 140 },
    goal: { type: 'keep', low: 25, need: 150, limit: 180 },
    star2: 'noCollapse', star3: { keep: 165 },
  },
  {
    id: '1-4', ch: 1, name: '崩さずに',
    log: { species: 'sugi', shape: CIRCLE },
    rules: { swipe: true, templates: [], depth: true, widths: [2], blade: Infinity, fuel: 200 },
    goal: { type: 'hold', low: 20, need: 60, limit: 180 },
    star2: 'noFuigo', star3: { leftover: 0.25 },
  },
  {
    id: '2-1', ch: 2, name: 'しぶといナラ',
    log: { species: 'nara', shape: CIRCLE },
    rules: { swipe: true, templates: [], depth: true, widths: [1, 2], blade: Infinity, fuel: 160 },
    goal: { type: 'boil', mult: 1.5, limit: 95 },
    star2: 'noFuigo', star3: { boilWithin: 75 },
  },
  {
    id: '2-2', ch: 2, name: '熾火で焼く',
    log: { species: 'nara', shape: CIRCLE },
    rules: { swipe: true, templates: [], depth: true, widths: [1, 2], blade: Infinity, fuel: 90 },
    goal: { type: 'band', low: 20, high: 45, need: 90, limit: 240 },
    star2: 'noCollapse', star3: { band: 187 },
  },
  {
    id: '2-3', ch: 2, name: '刃が届かない',
    log: { species: 'nara', shape: CIRCLE },
    rules: { swipe: true, templates: [], depth: true, widths: [1, 2], blade: 30, fuel: 180 },
    goal: { type: 'keep', low: 20, need: 150, limit: 240 },
    star2: 'noCollapse', star3: { keep: 202 },
  },
  {
    id: '2-4', ch: 2, name: '煙を出さない',
    log: { species: 'nara', shape: CIRCLE },
    rules: { swipe: true, templates: [], depth: true, widths: [1, 2], blade: Infinity, fuel: 160 },
    goal: { type: 'smoke', mult: 1.2, smokeMult: 1.75, limit: 150 },
    star2: 'noFuigo', star3: { smoke: 1.3 },
  },
  {
    id: '3-1', pot: 1000, ch: 3, name: '湿った丸太',
    log: { species: 'sugi_wet', shape: CIRCLE },
    rules: { swipe: true, templates: [], depth: true, widths: [1, 2], blade: Infinity, fuel: 160 },
    goal: { type: 'boil', mult: 1.0, limit: 60 },
    star2: 'noFuigo', star3: { boilWithin: 50.5 },
  },
  {
    id: '3-2', ch: 3, name: '節のある丸太',
    log: { species: 'nara', shape: CIRCLE, knots: [{ x: 28, y: 15, r: 2.5 }, { x: 41, y: 28, r: 2.5 }, { x: 18, y: 38, r: 2 }] },
    rules: { swipe: true, templates: [], depth: true, widths: [1, 2], blade: Infinity, fuel: 160 },
    goal: { type: 'band', low: 20, high: 45, need: 90, limit: 240 },
    star2: 'noCollapse', star3: { band: 203 },
  },
  {
    id: '3-3', ch: 3, name: '楕円の丸太',
    log: { species: 'nara', shape: { type: 'ellipse', a: 26, b: 20, rot: 0 } },
    rules: { swipe: true, templates: [], depth: true, widths: [1, 2], blade: Infinity, fuel: 160 },
    goal: { type: 'hold', low: 20, need: 80, limit: 240 },
    star2: 'noFuigo', star3: { leftover: 0.46 },
  },
  {
    id: '3-4', pot: 1350, ch: 3, name: '横風',
    log: { species: 'sugi', shape: CIRCLE, wind: { from: 90, strength: 0.8 } },
    rules: { swipe: true, templates: [], depth: true, widths: [1, 2], blade: Infinity, fuel: 130 },
    goal: { type: 'boil', mult: 1.3, limit: 60 },
    star2: 'noFuigo', star3: { boilWithin: 44.5 },
  },
];

export const GOAL_NAMES = { boil: '湯を沸かす', keep: '夜通し灯す', band: '熾火で焼く', hold: '重い鍋を載せ続ける', smoke: '煙を出さない' };

export function stageById(id) { return STAGES.find(s => s.id === id); }

// 修正⑪：鍋の水の量（沸騰の基準量の倍率1.0＝約3L、0.5L刻み）。実物はコップ1杯なら数分で沸くので、量を見せて時間の長さに筋を通す
export function potLiters(g) { return Math.round(3 * (g.mult || 1) * 2) / 2; }
// お題の一文
export function goalText(st) {
  const g = st.goal;
  switch (g.type) {
    case 'boil': return `${g.limit}分以内に、大鍋（約${potLiters(g)}L）の湯を沸かす`;
    case 'keep': return `火力${g.low}以上を${g.need}分保つ（${g.limit}分まで）`;
    case 'band': return `スキレットを載せて、火力${g.low}〜${g.high}を${g.need}分保つ（${g.limit}分まで）`;
    case 'hold': return `崩さずに、ダッチオーブンを載せて火力${g.low}以上を${g.need}分保つ（${g.limit}分まで）`;
    case 'smoke': return `煙を出しすぎずに、${g.limit}分以内に大鍋（約${potLiters(g)}L）の湯を沸かす`;
  }
  return '';
}

// 画面用：括弧の中は改行しない
export function goalHtml(stage) {
  return goalText(stage).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/（[^）]*）/g, (m) => `<span class="nw">${m}</span>`);
}

// 段階C：載せる調理器具。沸かす・煙は大鍋、焼く（帯）はスキレット、崩さずに（hold）はダッチオーブン、灯す（keep）は器具なし
export function cookwareOf(stage) {
  if (stage.cookware !== undefined) return stage.cookware;
  const t = stage.goal.type;
  return t === 'boil' || t === 'smoke' ? 'pot' : t === 'band' ? 'skillet' : t === 'hold' ? 'dutch' : null;
}
export function cookInfo(stage) { const c = cookwareOf(stage); return c ? { id: c, ...COOKWARE[c] } : null; }
export function usesPot(stage) { return !!cookwareOf(stage); }
// 器具の重さ（面に pot があればそれ、なければ樹種の目安）×器具の倍率
export function potOf(stage) { const c = cookInfo(stage); return c ? (stage.pot ?? POT_BY_SPECIES[stage.log.species] ?? 1600) * c.k : 0; }
export function potROf(stage) { const c = cookInfo(stage); return c ? c.r : 0; }
// 計算に渡す形（createSim の cutSpec に広げる）
export function potSpec(stage) { return { pot: potOf(stage), potR: potROf(stage) }; }
