// 切り込み（仕様書「切る画面」「線分を溝にする」「型」）
import { N, C, DIR_X, DIR_Y, KIND, snapPoint, rimIndex, isRim, RINGS } from './grid.js';

const EXT = 1.5;               // 外周の外へ延ばす長さ（燃料には数えない）
const EPS_X = 0.001, EPS_Y = 0.0007; // 境界上のマスの扱いを一方に寄せるためのずれ
const SUB = [0.1, 0.3, 0.5, 0.7, 0.9];

function segGeom(log, a, b, lenLimit) {
  const pr = snapPoint(log, rimIndex(a));
  let pe = snapPoint(log, b);
  const dx0 = pe.x - pr.x, dy0 = pe.y - pr.y;
  const full = Math.sqrt(dx0 * dx0 + dy0 * dy0);
  if (full < 1e-6) return null;
  const ux = dx0 / full, uy = dy0 / full;
  let len = full;
  if (lenLimit !== undefined && lenLimit < len) len = lenLimit;
  // 始点は外周の外へ EXT 延ばす（外へ確実に口を開ける）
  const sx = pr.x - ux * EXT + EPS_X, sy = pr.y - uy * EXT + EPS_Y;
  // 終点が外周の吸着点で、長さを縮めていなければ外へ延ばす
  const extEnd = (isRim(b) && len === full) ? EXT : 0;
  return { sx, sy, ux, uy, L: len + EXT + extEnd, len, full, pr };
}

// 線分の帯に入るマスを返す（[マス番号, 外周からの距離] の配列）
function rasterize(log, g, w) {
  const half = w / 2;
  const ex = g.sx + g.ux * g.L, ey = g.sy + g.uy * g.L;
  const x0 = Math.max(0, Math.floor(Math.min(g.sx, ex) - 2)), x1 = Math.min(N - 1, Math.floor(Math.max(g.sx, ex) + 2));
  const y0 = Math.max(0, Math.floor(Math.min(g.sy, ey) - 2)), y1 = Math.min(N - 1, Math.floor(Math.max(g.sy, ey) + 2));
  const out = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * N + x;
    if (!log.inside[i]) continue;
    let cnt = 0;
    for (let sy = 0; sy < 5; sy++) for (let sx = 0; sx < 5; sx++) {
      const px = x + SUB[sx] - g.sx, py = y + SUB[sy] - g.sy;
      const t = px * g.ux + py * g.uy;
      if (t < 0 || t > g.L) continue;
      const pp = px * -g.uy + py * g.ux;
      if (pp <= half && pp >= -half) cnt++;
    }
    if (cnt >= 13) {
      const cx = x + 0.5 - g.sx, cy = y + 0.5 - g.sy;
      out.push([i, cx * g.ux + cy * g.uy - EXT]);
    }
  }
  return out;
}

// 1本の切り込みを kind に刻む。戻り値：使った燃料（マス）、節で止まったか、溝になったマス
// cut = [入口の方向 a, 吸着点 b, 刃の幅 w, 長さの上限 lim（省略可）]。
// lim は刃の長さや残りの燃料で途中までしか切れないとき（画面では超えた分を赤い破線で見せる）
export function applyCut(log, kind, cut) {
  const [a, b, w, lim] = cut;
  let g = segGeom(log, a, b, lim);
  if (!g) return { used: 0, knot: false, cells: [] };
  let cells = rasterize(log, g, w);
  let tStop = Infinity;
  for (const [i, t] of cells) if (log.knot[i] && t < tStop) tStop = t;
  let knotHit = false;
  if (tStop < Infinity) {
    knotHit = true;
    const L = Math.max(0, Math.min(tStop - 1.0, g.len));
    g = segGeom(log, a, b, L);
    cells = L > 0 ? rasterize(log, g, w) : [];
  }
  if (w <= 1 && cells.length > 1) cells = connect4(cells, g);
  if (w <= 1 && cells.length) cells = openEnds(log, cells, g, isRim(b) && g.len === g.full);
  const made = [];
  for (const [i] of cells) {
    if (log.knot[i]) continue;
    if (kind[i] === KIND.WOOD) { kind[i] = KIND.SLOT; made.push(i); }
  }
  return { used: g.len, knot: knotHit, cells: made, full: g.full };
}

// 刻まずに結果だけを見る（切る画面の予告用）。scratch は kind と同じ大きさの作業用配列
export function previewCut(log, kind, cut, scratch) {
  scratch.set(kind);
  return applyCut(log, scratch, cut);
}

// 細い刃の斜めの線は8近傍でしかつながらないので、段差のマスを足して4近傍でつなぐ
function connect4(cells, g) {
  const sorted = cells.slice().sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  const out = [sorted[0]];
  const have = new Set([sorted[0][0]]);
  for (let j = 1; j < sorted.length; j++) {
    const prev = out[out.length - 1][0], cur = sorted[j][0];
    const px = prev % N, py = (prev / N) | 0, cx = cur % N, cy = (cur / N) | 0;
    if (Math.abs(px - cx) === 1 && Math.abs(py - cy) === 1) {
      const a = py * N + cx, b = cy * N + px;
      const da = Math.abs((cx + 0.5 - g.sx) * -g.uy + (py + 0.5 - g.sy) * g.ux);
      const db = Math.abs((px + 0.5 - g.sx) * -g.uy + (cy + 0.5 - g.sy) * g.ux);
      const add = da <= db ? a : b;
      if (!have.has(add)) { out.push([add, sorted[j][1] - 0.5]); have.add(add); }
    }
    if (!have.has(cur)) { out.push(sorted[j]); have.add(cur); }
  }
  return out;
}

// 細い刃の線の端が、外の空気と斜めにしか接していなければ、外に接するマスを1つ足す
function openEnds(log, cells, g, bothEnds) {
  const sorted = cells.slice().sort((p, q) => p[1] - q[1]);
  const ends = bothEnds ? [sorted[0], sorted[sorted.length - 1]] : [sorted[0]];
  const have = new Set(cells.map(c => c[0]));
  const out = cells.slice();
  const touchesOut = i => !log.inside[i - 1] || !log.inside[i + 1] || !log.inside[i - N] || !log.inside[i + N];
  for (const [i, t] of ends) {
    if (touchesOut(i)) continue;
    let best = -1, bd = Infinity;
    for (const n of [i - 1, i + 1, i - N, i + N]) {
      if (!log.inside[n] || have.has(n) || !touchesOut(n)) continue;
      const x = (n % N) + 0.5 - g.sx, y = ((n / N) | 0) + 0.5 - g.sy;
      const d = Math.abs(x * -g.uy + y * g.ux);
      if (d < bd) { bd = d; best = n; }
    }
    if (best >= 0) { out.push([best, t]); have.add(best); }
  }
  return out;
}

// 外周の吸着点 a から吸着点 b までの長さ（マス）
export function cutLength(log, a, b) {
  const p = snapPoint(log, rimIndex(a)), q = snapPoint(log, b);
  return Math.sqrt((p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y));
}

// 刃の長さを超える線を、両側から切る2本に分ける。分けられなければ null
export function splitForBlade(log, a, b, bladeLen) {
  if (cutLength(log, a, b) <= bladeLen + 1e-9) return [[a, b]];
  if (!isRim(b)) return null;
  const kb = b % 24;
  const p = snapPoint(log, rimIndex(a)), q = snapPoint(log, rimIndex(kb));
  const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
  // 中点にいちばん近い吸着点
  let best = 0, bd = (mx - C) * (mx - C) + (my - C) * (my - C);
  for (let j = 1; j < RINGS; j++) for (let k = 0; k < 24; k++) {
    const s = snapPoint(log, j * 24 + k);
    const d = (s.x - mx) * (s.x - mx) + (s.y - my) * (s.y - my);
    if (d < bd - 1e-9) { bd = d; best = j * 24 + k; }
  }
  if (cutLength(log, a, best) > bladeLen + 1e-9 || cutLength(log, kb, best) > bladeLen + 1e-9) return null;
  return [[a, best], [kb, best]];
}

// 型（回転 rot は 15° 単位の整数）。[a, b] の組を返す
export const TEMPLATES = {
  cross:  { name: '十字',   lines: [[0, 12], [6, 18]] },
  star:   { name: '米字',   lines: [[0, 12], [3, 15], [6, 18], [9, 21]] },
  tri:    { name: '三つ割り', lines: [[0, -1], [8, -1], [16, -1]] },
  igeta:  { name: '井桁',   lines: [[1, 11], [23, 13], [19, 5], [17, 7]] },
};
export function templateCuts(name, rot = 0) {
  const t = TEMPLATES[name];
  return t.lines.map(([a, b]) => {
    const aa = (a + rot + 24) % 24;
    const bb = b < 0 ? 0 : rimIndex(b + rot);
    return [aa, bb];
  });
}

// 型や切り込みの並びを、刃の長さに合わせて切り分け、幅を付けた cut の配列にする
export function expandCuts(log, pairs, w, bladeLen = Infinity) {
  const out = [];
  for (const [a, b] of pairs) {
    const parts = splitForBlade(log, a, b, bladeLen);
    if (!parts) return null;
    for (const [pa, pb] of parts) out.push([pa, pb, w]);
  }
  return out;
}

// 切り方全体（cuts の配列）を新しい kind に刻む。燃料の合計を返す
export function carve(log, kind, cuts) {
  let used = 0, knots = 0;
  for (const c of cuts) {
    const r = applyCut(log, kind, c);
    used += r.used;
    if (r.knot) knots++;
  }
  return { used, knots };
}

export { DIR_X, DIR_Y };
