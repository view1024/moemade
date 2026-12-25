// 木目（実装計画 段階1の作業3）：年輪・ひび・樹皮・節。樹種ごとの色。切り口の明るい色。
// 面の開始時に1回だけ描いて使い回す。見た目だけの絵なので、計算の決まり（同じ結果）には関わらない。
import { N, C, DIR_X, DIR_Y } from '../core/grid.js';
import { mulberry32 } from '../core/rng.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
// 仕様書「樹種の色（木目）」
// 修正⑦：スギは赤い心材と白っぽい辺材の差をはっきり、ナラは年輪の始まりに大きな道管の列（環孔材）と太い放射組織（虎斑）
const COLORS = {
  sugi: { sap: hex('#d4bb8f'), heart: hex('#9b5d3f'), ring: 0.24, spacing: 1.45, rays: 0.03, pores: 0, heartEdge: 0.1 },
  nara: { sap: hex('#ccb289'), heart: hex('#a98457'), ring: 0.16, spacing: 1.05, rays: 0.16, pores: 0.5, heartEdge: 0.14 },
};
export const CUT_FACE = '#e8c79a';

// 丸太の形（楕円の向きを含む）をキャンバスの道にする。s はマス1つの大きさ（px）
export function logPath(ctx, def, s, ox = 0, oy = 0, grow = 0) {
  const sh = def.shape || { type: 'circle', r: 26 };
  const a = (sh.type === 'ellipse' ? sh.a : (sh.r || 26)) + grow, b = (sh.type === 'ellipse' ? sh.b : (sh.r || 26)) + grow;
  const rot = sh.type === 'ellipse' ? ((sh.rot || 0) * Math.PI / 180) : 0;
  ctx.beginPath();
  // 長軸 a は「上向き rot」。キャンバスの楕円は radiusX が x 軸なので、横 b・縦 a で rot 回す
  ctx.ellipse(ox + C * s, oy + C * s, b * s, a * s, rot, 0, Math.PI * 2);
}

// 丸太の木口を描いた画像を返す。px：一辺の画素数。同じ面・同じ大きさなら描き直さない
const cache = new Map();
export function renderWood(log, def, px, seedKey = 'log') {
  const key = seedKey + '|' + px;
  if (cache.has(key)) return cache.get(key);
  const cv = drawWood(log, def, px, seedKey);
  cache.set(key, cv);
  if (cache.size > 6) cache.delete(cache.keys().next().value);
  return cv;
}
// 画面に入るときは、まず粗い絵をすぐ返し、細かい絵は次の描画のあとで作って onReady で渡す（画面を待たせない）
export function woodFor(log, def, px, seedKey, onReady) {
  const key = seedKey + '|' + px;
  if (cache.has(key)) return cache.get(key);
  const quick = drawWood(log, def, Math.max(64, Math.round(px / 3)), seedKey);
  setTimeout(() => onReady(renderWood(log, def, px, seedKey)), 50);
  return quick;
}
function drawWood(log, def, px, seedKey) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(px, px);
  const d = img.data;
  const sp = def.species === 'nara' ? COLORS.nara : COLORS.sugi;
  const wet = def.species === 'sugi_wet';
  let seed = 2166136261; for (const ch of seedKey) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619) >>> 0;
  const rnd = mulberry32(seed);
  // 年輪のゆらぎ：角度の正弦の重ね合わせ（位相は面ごとに変える）
  const wob = []; for (let i = 0; i < 4; i++) wob.push([1 + i + Math.floor(rnd() * 2), rnd() * 6.283, 0.36 / ((i + 1) * (i + 1))]);
  const offX = (rnd() - 0.5) * 1.6, offY = (rnd() - 0.5) * 1.6; // 髄は中心から少しずれる
  // 干割れ：樹皮の側から内へ向かって細くなる、浅い放射状のひび
  const cracks = []; const nc = 1 + Math.floor(rnd() * 3);
  for (let i = 0; i < nc; i++) cracks.push({ th: rnd() * 6.283, r0: 0.55 + rnd() * 0.25, r1: 1.0, w: 0.22 + rnd() * 0.2, bend: (rnd() - 0.5) * 0.25 });
  const knots = def.knots || [];
  const sh = def.shape || { type: 'circle', r: 26 };
  const rk = sh.type === 'ellipse' ? (((sh.rot || 0) / 15) | 0) % 24 : 0;
  const ux = DIR_X[rk], uy = DIR_Y[rk], vx = -uy, vy = ux;
  const A = log.a, B = log.b;
  const s = N / px;
  // 細かい揺らぎ用の値ノイズ（格子32×32）
  const G = 33, grid = new Float32Array(G * G); for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  const vnoise = (x, y) => {
    const fx = x * (G - 1), fy = y * (G - 1);
    const ix = Math.max(0, Math.min(G - 2, fx | 0)), iy = Math.max(0, Math.min(G - 2, fy | 0));
    const tx = fx - ix, ty = fy - iy;
    const a = grid[iy * G + ix], b = grid[iy * G + ix + 1], c = grid[(iy + 1) * G + ix], e = grid[(iy + 1) * G + ix + 1];
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + e * sx) * sy;
  };
  // 角度ごとの値は表にしておく（1画素ごとに正弦を何度も計算しない）
  const AT = 2048, wobT = new Float32Array(AT), ridgeT = new Float32Array(AT), rayT = new Float32Array(AT);
  for (let i = 0; i < AT; i++) {
    const th = (i / AT) * Math.PI * 2 - Math.PI;
    let w = 0; for (const [f, ph, amp] of wob) w += Math.sin(th * f + ph) * amp;
    wobT[i] = w;
    ridgeT[i] = Math.sin(th * 46);
    rayT[i] = Math.pow(Math.abs(Math.sin(th * 70)), 40);
  }
  // 年輪の幅の不揃い：1年ごとの幅を作り、半径から「何年目のどこか」を引く表にする（髄の近くは広め）
  const RT = 1024, RMAX = 40, ringF = new Float32Array(RT), ringI = new Int16Array(RT);
  { let r0 = 0, yr = 0, wPrev = 1;
    const widths = [];
    while (r0 < RMAX + 2) { const trend = 1 + 0.5 * Math.max(0, 1 - r0 / 8); const w = sp.spacing * trend * (0.55 * wPrev + 0.45 * (0.55 + rnd() * 0.95)); wPrev = w / (sp.spacing * trend); widths.push([r0, w]); r0 += w; yr++; }
    let k = 0;
    for (let i = 0; i < RT; i++) { const r = i / RT * RMAX; while (k < widths.length - 1 && widths[k + 1][0] <= r) k++; ringF[i] = (r - widths[k][0]) / widths[k][1]; ringI[i] = k; } }
  const ringAt = (rr) => { const i = Math.max(0, Math.min(RT - 1, (rr / RMAX * RT) | 0)); return i; };
  // チェーンソーの刃の跡：ゆるい弧を描く平行な筋（向きと曲がりは面ごと）
  const sawA = rnd() * Math.PI, sawC = Math.cos(sawA), sawS = Math.sin(sawA), sawBend = 0.012 + rnd() * 0.01;
  // 髄から出る小さな割れ（心割れ）
  const pithCracks = []; const npc = 1 + Math.floor(rnd() * 2);
  for (let i = 0; i < npc; i++) pithCracks.push({ th: rnd() * 6.283, len: 2 + rnd() * 3 });
  const angIdx = (th) => { const i = Math.floor((th + Math.PI) / (Math.PI * 2) * AT); return ((i % AT) + AT) % AT; };
  for (let py = 0; py < px; py++) {
    for (let pxi = 0; pxi < px; pxi++) {
      const gx = (pxi + 0.5) * s, gy = (py + 0.5) * s;
      const dx = gx - C, dy = gy - C;
      const pa = dx * ux + dy * uy, pb = dx * vx + dy * vy;
      const q = Math.sqrt((pa / A) * (pa / A) + (pb / B) * (pb / B));
      const o = (py * px + pxi) * 4;
      if (q > 1) { d[o + 3] = 0; continue; }
      const th = Math.atan2(dy, dx);
      // 外周までの距離（マス）
      const Rdir = q > 1e-6 ? Math.sqrt(dx * dx + dy * dy) / q : A;
      const fromRim = (1 - q) * Rdir;
      let r, g, b;
      const n1 = vnoise(gx / N, gy / N);
      if (fromRim < 1.7 + n1 * 0.6) {
        // 樹皮：暗い茶、縦のうねと細かいざらつき
        const ridge = 0.5 + 0.5 * ridgeT[angIdx(th + n1 * 0.19)];
        const k = 0.55 + 0.25 * ridge + 0.2 * vnoise(gx / 6 % 1, gy / 6 % 1);
        // スギの皮は薄く赤茶、ナラの皮は厚く灰色がかった茶。外ほど暗い
        const nara = def.species === 'nara', out = 1 - fromRim / (1.7 + n1 * 0.6);
        if (nara) { r = 74 * k; g = 64 * k; b = 54 * k; } else { r = 86 * k; g = 50 * k; b = 34 * k; }
        r *= 1 - out * 0.35; g *= 1 - out * 0.35; b *= 1 - out * 0.35;
        if (fromRim > 1.35 + n1 * 0.6) { r = r * 0.55 + 150 * 0.45; g = g * 0.55 + 112 * 0.45; b = b * 0.55 + 74 * 0.45; } // 形成層の明るい筋
      } else {
        const ddx = gx - (C + offX * (1 - q)), ddy = gy - (C + offY * (1 - q));
        let rr = Math.sqrt(ddx * ddx + ddy * ddy);
        const w = wobT[angIdx(th)];
        rr += w * (0.3 + rr * 0.05) + (vnoise(0.1 + gx / N * 0.3, 0.2 + gy / N * 0.3) - 0.5) * 1.1 + (n1 - 0.5) * 0.15;  // 年輪のゆがみは大きくゆるやかに
        const ri = ringAt(rr), f = ringF[ri], yearN = ringI[ri];
        // 晩材（年輪の濃い帯）は1年の終わりに細く出る
        // 早材から晩材へゆっくり濃くなり、年の境で急に明るく戻る
        const lu = (f - 0.55) / 0.45, late = f > 0.55 ? lu * lu * (f > 0.96 ? (1 - f) / 0.04 : 1) : 0;
        const heartT = Math.max(0, Math.min(1, (q - 0.55 - (vnoise(0.3 + gx / N * 0.25, 0.6 + gy / N * 0.25) - 0.5) * 0.12) / sp.heartEdge));
        const base = sp.heart.map((h, i) => h * (1 - heartT) + sp.sap[i] * heartT);
        const dark = sp.ring * late;
        // 年ごとの色の揺らぎ（同じ木でも年によって少し濃い・薄い）
        const yv = 1 + (((Math.imul(yearN + 7, 2654435761) >>> 24) / 255) - 0.5) * 0.08;
        r = base[0] * (1 - dark) * yv; g = base[1] * (1 - dark) * yv; b = base[2] * (1 - dark * 1.1) * yv;
        // 環孔材（ナラ）：年の始まりに大きな道管が並ぶ小さな暗い点
        if (sp.pores && f < 0.16) {
          let ph = Math.imul((pxi >> 1) * 2246822519 ^ (py >> 1) * 3266489917, 668265263) >>> 0; ph ^= ph >>> 15;
          if ((ph & 255) < 70 * sp.pores * (1 - f / 0.16)) { r *= 0.66; g *= 0.62; b *= 0.6; }
        }
        // 光の当たり方：晩材の帯はわずかに盛り上がり、光の側（左上）が明るく、反対側が暗い
        const radDot = rr > 0.01 ? -(ddx + ddy) / (rr * 1.414) : 0;
        const bump = (f > 0.55 ? (f > 0.96 ? -1 : 1) : 0) * radDot * 0.014;
        r *= 1 + bump; g *= 1 + bump; b *= 1 + bump;
        // ナラの放射組織（光る細い筋）
        if (sp.rays) { const ray = rayT[angIdx(th + n1 * 0.057)]; r += 60 * sp.rays * ray; g += 50 * sp.rays * ray; b += 34 * sp.rays * ray; }
        // 細かい繊維のざらつき：画素ごとの整数の攪拌（値ノイズより軽い）
        let hh = Math.imul(pxi * 374761393 + py * 668265263, 1274126177) >>> 0; hh ^= hh >>> 13;
        const fine = ((hh & 1023) / 1023 - 0.5) * 12;
        r += fine; g += fine * 0.85; b += fine * 0.7;
        // 切り口のけば立ち：中くらいの細かさのまだら（なめらかすぎる絵に見せない）
        const fz = (vnoise((gx * 0.43) % 1, (gy * 0.43) % 1) - 0.5) * 0.12 + (vnoise((gx * 1.7) % 1, (gy * 1.3) % 1) - 0.5) * 0.08;
        r *= 1 + fz; g *= 1 + fz; b *= 1 + fz;
        // チェーンソーの刃の跡（細い弧の筋が少し明るい・暗いを繰り返す）
        { const u = dx * sawC + dy * sawS, v = -dx * sawS + dy * sawC;
          const sw = Math.sin((u + v * v * sawBend) * 3.1 + n1 * 2.2);
          const sk = sw * sw * sw * 0.045; r *= 1 + sk; g *= 1 + sk; b *= 1 + sk; }
        // 髄
        if (rr < 0.6) { r *= 0.7; g *= 0.62; b *= 0.55; }
        // 心割れ：髄から短く伸びる細い割れ
        for (const c of pithCracks) {
          if (rr > c.len) continue;
          let dth = th - c.th; while (dth > Math.PI) dth -= 2 * Math.PI; while (dth < -Math.PI) dth += 2 * Math.PI;
          const off = Math.abs(dth) * rr, wid = 0.09 * (1 - rr / c.len) + 0.02;
          if (off < wid) { r *= 0.45; g *= 0.4; b *= 0.38; }
        }
        // ひび（外ほど開き、少し曲がる）
        for (const c of cracks) {
          if (q < c.r0 || q > c.r1) continue;
          let dth = th - c.th - c.bend * (q - c.r0); while (dth > Math.PI) dth -= 2 * Math.PI; while (dth < -Math.PI) dth += 2 * Math.PI;
          const u = (q - c.r0) / (c.r1 - c.r0);
          const wid = c.w * u * u + 0.03;
          const off = Math.abs(dth) * Math.sqrt(dx * dx + dy * dy) + (n1 - 0.5) * 0.25;
          if (off < wid) { const k = 0.58 + 0.34 * (off / wid); r *= k; g *= k; b *= k; }
          else if (off < wid + 0.35) { const k = 0.93 + 0.07 * (off - wid) / 0.35; r *= k; g *= k; b *= k; }
        }
      }
      // 節：渦と濃い芯
      for (const kn of knots) {
        const kx = gx - kn.x, ky = gy - kn.y, kd = Math.sqrt(kx * kx + ky * ky);
        if (kd > kn.r * 2.2) continue;
        if (kd <= kn.r) {
          const k = 0.45 + 0.15 * Math.sin(kd * 5); r = 92 * k + 10; g = 56 * k + 6; b = 34 * k + 4;
          if (kd > kn.r - 0.35) { r *= 0.6; g *= 0.6; b *= 0.6; }
        } else {
          const t = 1 - (kd - kn.r) / (kn.r * 1.2);
          const swirl = 0.5 + 0.5 * Math.sin(kd * 7 - Math.atan2(ky, kx) * 1.5);
          const k = 1 - 0.28 * t * swirl; r *= k; g *= k * 0.97; b *= k * 0.94;
        }
      }
      // 湿った丸太：暗く、彩度を落とす
      // 濡れた木は灰色にならず、暗く色が深くなる
      if (wet) { r *= 0.7; g *= 0.64; b *= 0.6; }
      // 光：左上からの弱い光と、外へ向かう陰り
      const light = 1.04 - 0.16 * q * q + 0.05 * (-(dx + dy) / (Math.sqrt(dx * dx + dy * dy) + 1)) * q;
      d[o] = Math.max(0, Math.min(255, r * light));
      d[o + 1] = Math.max(0, Math.min(255, g * light));
      d[o + 2] = Math.max(0, Math.min(255, b * light));
      // 縁を半画素ぶん柔らかく
      const edge = (1 - q) * Rdir / s;
      d[o + 3] = edge < 1 ? Math.max(0, edge) * 255 : 255;
    }
  }
  roughen(d, px, rnd, wet);
  ctx.putImageData(img, 0, 0);
  return cv;
}

// 修正⑧：木口の細かい凸凹・ザラザラ・木くず。色を塗ったあとで、高さの地図を作って左上からの光で陰影をつけ、木くずを載せる
function roughen(d, px, rnd, wet) {
  const n = px * px, H = new Float32Array(n);
  const hsh = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const vn = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hsh(ix, iy), b = hsh(ix + 1, iy), c = hsh(ix, iy + 1), e = hsh(ix + 1, iy + 1);
    return (a + (b - a) * sx) * (1 - sy) + (c + (e - c) * sx) * sy; };
  const k = px / 600;   // 画面の大きさに合わせて模様の細かさをそろえる
  const sa = rnd() * Math.PI, sc = Math.cos(sa), ss = Math.sin(sa);
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    const i = y * px + x; if (d[i * 4 + 3] < 128) continue;
    // ざらつき：細かい（約2画素）と中くらい（約6画素）の凸凹
    let h = (vn(x / (2 * k + 0.5), y / (2 * k + 0.5)) - 0.5) * 0.9 + (vn(x / (6 * k) + 50, y / (6 * k)) - 0.5) * 0.7;
    // チェーンソーの刃が引いた細い段（刃の向きに沿って細かく並ぶ）
    const u = (x * sc + y * ss) / (3.2 * k);
    h += (Math.abs(((u % 1) + 1) % 1 - 0.5) - 0.25) * 0.5 * (0.6 + vn(x / (20 * k), y / (20 * k)));
    // 繊維のけば（ところどころ白っぽく立った毛羽）と、えぐれた小さな穴
    const r = hsh(x * 3 + 7, y * 5 + 11);
    if (r < 0.012) h += 1.2; else if (r > 0.994) h -= 1.4;
    H[i] = h;
  }
  for (let y = 1; y < px - 1; y++) for (let x = 1; x < px - 1; x++) {
    const i = y * px + x, o = i * 4; if (d[o + 3] < 128) continue;
    const gx = H[i + 1] - H[i - 1], gy = H[i + px] - H[i - px];
    const sh = 1 - (gx + gy) * 0.16;               // 左上から光
    const fuzz = H[i] > 0.9 ? 1.12 : 1;              // 立った毛羽は明るい
    const m = Math.max(0.72, Math.min(1.28, sh * fuzz));
    d[o] = Math.min(255, d[o] * m); d[o + 1] = Math.min(255, d[o + 1] * m); d[o + 2] = Math.min(255, d[o + 2] * m);
  }
  // 木くず：不揃いな粒と、細長い削りくず（外周寄りと、ところどころの小さな固まり）。下に小さな影
  const flakes = Math.round(px * px / 1400);
  const cx = px / 2, cy = px / 2, R = px / 2;
  const put = (X, Y, c) => { if (X < 1 || Y < 1 || X >= px - 1 || Y >= px - 1) return; const o = (Y * px + X) * 4; if (d[o + 3] < 200) return;
    const so = ((Y + 1) * px + X + 1) * 4; d[so] *= 0.8; d[so + 1] *= 0.8; d[so + 2] *= 0.8;
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; };
  let clX = 0, clY = 0, clN = 0;
  for (let f = 0; f < flakes; f++) {
    let x0, y0;
    if (clN > 0) { x0 = clX + (rnd() - 0.5) * 18 * k; y0 = clY + (rnd() - 0.5) * 18 * k; clN--; }
    else {
      const a = rnd() * 6.283, rr = R * (1 - Math.pow(rnd(), 2.2) * 0.85) * 0.93;
      x0 = cx + Math.cos(a) * rr; y0 = cy + Math.sin(a) * rr;
      if (rnd() < 0.08) { clX = x0; clY = y0; clN = 6 + (rnd() * 10 | 0); }
    }
    const t = 0.75 + rnd() * 0.3, lt = (wet ? 0.72 : 1) * t;
    const c = [Math.min(255, 238 * lt), Math.min(255, 214 * lt), Math.min(255, 170 * lt)];
    if (rnd() < 0.3) {
      // 細長い削りくず
      const a = rnd() * 3.1416, L = (3 + rnd() * 5) * k;
      for (let j = 0; j < L; j++) put(Math.round(x0 + Math.cos(a) * j), Math.round(y0 + Math.sin(a) * j), c);
    } else {
      // 不揃いな粒：小さな歩きで形を作る
      let X = Math.round(x0), Y = Math.round(y0); const m = 2 + (rnd() * 5 * k | 0);
      for (let j = 0; j < m; j++) { put(X, Y, c); const r2 = rnd(); if (r2 < 0.25) X++; else if (r2 < 0.5) X--; else if (r2 < 0.75) Y++; else Y--; }
    }
  }
}
