// 日替わりの丸太（仕様書「日替わりの丸太」）
import { mulberry32 } from './rng.js';
import { STAGES } from '../data/stages.js';
import { DIR_X, DIR_Y } from './grid.js';

export function dateNumber(d = new Date()) {
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

const GOAL_TYPES = ['boil', 'keep', 'band', 'hold', 'smoke'];

function pickWeighted(rnd, items) {
  let tot = 0; for (const [, w] of items) tot += w;
  let r = rnd() * tot;
  for (const [v, w] of items) { if ((r -= w) < 0) return v; }
  return items[items.length - 1][0];
}

// お題の数値は、同じ種類・同じ樹種の面から取る（なければ同じ種類の面）
function goalFrom(type, species) {
  const same = STAGES.filter(s => s.goal.type === type);
  const exact = same.find(s => s.log.species === species) || same.find(s => (s.log.species === 'sugi_wet' ? 'sugi' : s.log.species) === species.replace('_wet', '')) || same[0];
  return { goal: { ...exact.goal }, star3: { ...exact.star3 }, star2: exact.star2 };
}

// relax：0, 0.1, 0.2（条件をゆるめる割合）
// variant：作り直しの番号。同じ日付・同じ番号なら、どの端末でも同じ丸太になる
export function makeDaily(dateNum, relax = 0, variant = 0) {
  const rnd = mulberry32((Math.imul(dateNum, 2654435761) + Math.imul(variant, 0x9E3779B9)) >>> 0);
  const species = pickWeighted(rnd, [['sugi', 4], ['nara', 4], ['sugi_wet', 2]]);
  let shape = { type: 'circle', r: 26 };
  if (rnd() < 0.3) shape = { type: 'ellipse', a: 26, b: 19 + Math.floor(rnd() * 5), rot: Math.floor(rnd() * 12) * 15 };
  const knots = [];
  const nk = Math.floor(rnd() * 4);
  for (let i = 0; i < nk; i++) {
    const k = Math.floor(rnd() * 24); // 方向は数表を使う（どの端末でも同じ丸太にするため）
    const rr = 8 + rnd() * 10;
    knots.push({ x: Math.round((28 + DIR_X[k] * rr) * 2) / 2, y: Math.round((28 + DIR_Y[k] * rr) * 2) / 2, r: 2 + Math.round(rnd() * 2) / 2 });
  }
  let wind;
  if (rnd() < 0.4) wind = { from: Math.floor(rnd() * 24) * 15, strength: Math.round((0.4 + rnd() * 0.5) * 10) / 10 };
  const type = GOAL_TYPES[Math.floor(rnd() * GOAL_TYPES.length)];
  const g = goalFrom(type, species);
  const blade = rnd() < 0.5 ? Infinity : 30;
  const fuel = 150 + Math.floor(rnd() * 6) * 10;
  const goal = g.goal;
  if (relax > 0) {
    if (goal.mult) goal.mult *= (1 - relax);
    if (goal.need) goal.need = Math.round(goal.need * (1 - relax));
    if (goal.smokeMult) goal.smokeMult *= (1 + relax);
  }
  return {
    id: 'daily', ch: 0, name: `日替わりの丸太 ${String(dateNum).slice(4, 6)}/${String(dateNum).slice(6)}`, date: dateNum, relax, variant,
    log: { species, shape, knots, wind },
    rules: { swipe: true, templates: [], depth: true, widths: [1, 2], blade, fuel },
    goal, star2: g.star2, star3: g.star3,
  };
}

export const DAILY_RELAX = [0, 0.1, 0.2];
export const DAILY_VARIANTS = 5;
// 解ける日替わりを決める（中間確認①で承認）：条件を1割・2割ゆるめ、それでも解けなければ丸太を作り直す。
// isSolvable(stage) は型12通り（4種×深さ3段）のどれかで★1を取れるかを返す。
// 解ける形が見つからない場合は、作り直し0番を2割ゆるめたものを返す（試算では起きていない）
export function resolveDaily(dateNum, isSolvable) {
  for (let v = 0; v < DAILY_VARIANTS; v++) for (const rx of DAILY_RELAX) {
    const st = makeDaily(dateNum, rx, v);
    if (isSolvable(st)) return st;
  }
  return makeDaily(dateNum, DAILY_RELAX[DAILY_RELAX.length - 1], 0);
}
