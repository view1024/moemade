// 炎の舌（お渡し③の修正①、修正⑤で描き直し）：燃えている口や溝から、揺れる炎の形を立ちのぼらせる。
// 丸太を 4×4 マスの区画に分け、区画ごとの燃える勢いで炎の高さを決める。中心の煙突ができると丸太の直径くらいまで伸びる。
// 炎は芯（白っぽい黄）・中（橙）・外（暗い赤）の3層。熱いときは根元に少し青み。縁はうねり、先は揺れる。
// 鍋が載っているとき：鍋の下の炎は鍋の底に当たり、縁から外へあふれて側面をなめる（真上へは抜けない）。
//   奥の炎は鍋より先に描いて鍋に隠し、手前の炎は鍋のあとに、鍋の下のほう3割までの高さで描く。
// 重さを抑えるため、炎のある範囲だけを小さな画像に描いてから拡大して加算で重ねる。見た目だけなので Math.random を使う。
import { N, C, KIND } from '../core/grid.js';

const B = 4;                    // 区画の一辺（マス）
const NB = N / B;               // 区画の数（一辺）
const MAXT = 24;                // 一度に描く炎の数の上限

export function createFlames(view, log) {
  const cvBack = document.createElement('canvas'), cvFront = document.createElement('canvas');
  const level = new Float32Array(NB * NB);   // 区画ごとの炎の高さ（滑らかにした値、0〜1）
  const phase = new Float32Array(NB * NB), freq = new Float32Array(NB * NB);
  for (let i = 0; i < NB * NB; i++) { phase[i] = Math.random() * 6.283; freq[i] = 6 + Math.random() * 5; }
  // 修正⑬：区画ごとに炎の高さがゆっくり揺らぐ（風のいたずら・木のむら）。ときどき一か所がぼっと伸びる
  const gp1 = new Float32Array(NB * NB), gp2 = new Float32Array(NB * NB), gf1 = new Float32Array(NB * NB), gf2 = new Float32Array(NB * NB), flare = new Float32Array(NB * NB);
  for (let i = 0; i < NB * NB; i++) { gp1[i] = Math.random() * 6.283; gp2[i] = Math.random() * 6.283; gf1[i] = 0.9 + Math.random() * 2.2; gf2[i] = 3 + Math.random() * 4; }
  let tAcc = 0;
  const inten = new Float32Array(NB * NB), cx = new Float32Array(NB * NB), cy = new Float32Array(NB * NB), wsum = new Float32Array(NB * NB);
  // 描く位置（鍋の下の炎は縁へ移す）
  const bx = new Float32Array(NB * NB), by = new Float32Array(NB * NB), rim = new Uint8Array(NB * NB);
  const order = [];
  let scale = 1, potR = 0, simple = false;

  // sim から区画ごとの勢いを集める（外気か溝に面して燃えているマスと、溝の中の炎）
  function update(sim, dt) {
    inten.fill(0); cx.fill(0); cy.fill(0); wsum.fill(0);
    const k = sim.kind, rate = sim.rate, fl = sim.flameIn, inside = log.inside;
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      const i = y * N + x;
      if (!inside[i]) continue;
      const kk = k[i];
      let w = 0;
      if (kk === KIND.SLOT) w = fl[i] * 0.004;
      else if (kk !== KIND.OUT && rate[i] > 0) {
        const ex = k[i - 1] === KIND.SLOT || k[i + 1] === KIND.SLOT || k[i - N] === KIND.SLOT || k[i + N] === KIND.SLOT
          || k[i - 1] === KIND.OUT || k[i + 1] === KIND.OUT || k[i - N] === KIND.OUT || k[i + N] === KIND.OUT
          || !inside[i - 1] || !inside[i + 1] || !inside[i - N] || !inside[i + N];
        if (ex) w = rate[i];
      }
      if (w <= 0) continue;
      const b = ((y / B) | 0) * NB + ((x / B) | 0);
      inten[b] += w; cx[b] += (x + 0.5) * w; cy[b] += (y + 0.5) * w; wsum[b] += w;
    }
    let mx = 0;
    for (let b = 0; b < NB * NB; b++) if (inten[b] > mx) mx = inten[b];
    const pw = Math.min(1, sim.power / 100);
    const a = 1 - Math.exp(-dt * 5);           // 0.2秒ほどで追いつく
    tAcc += dt;
    if (order.length && Math.random() < dt * 0.6) { const b = order[(Math.random() * order.length) | 0]; flare[b] = 0.45 + Math.random() * 0.4; }
    for (let b = 0; b < NB * NB; b++) {
      flare[b] *= Math.exp(-dt * 1.6);
      let target = 0;
      if (mx > 0 && inten[b] > mx * 0.04) {
        const rel = inten[b] / mx;
        const gx = cx[b] / wsum[b] - C, gy = cy[b] / wsum[b] - C;
        const d = Math.sqrt(gx * gx + gy * gy);
        // 中心ほど高く（煙突）。火力が上がるほど全体も高く
        const center = 1 + 0.9 * Math.max(0, 1 - d / 11) * pw;
        const gust = 0.86 + 0.24 * Math.sin(tAcc * gf1[b] + gp1[b]) + 0.1 * Math.sin(tAcc * gf2[b] + gp2[b]);
        target = Math.min(1.3, Math.pow(pw, 0.7) * (0.3 + 0.7 * Math.sqrt(rel)) * center * gust * (1 + flare[b]));
        // 鍋の下：縁へ移し、少し弱める（底に当たって横へ広がる）
        if (potR > 0 && d < potR + 0.5) {
          const L = d > 0.3 ? d : 1, ux = d > 0.3 ? gx / L : Math.cos(phase[b]), uy = d > 0.3 ? gy / L : Math.sin(phase[b]);
          bx[b] = C + ux * (potR + 0.6); by[b] = C + uy * (potR + 0.6); rim[b] = 1;
          target *= 0.8;
        } else { bx[b] = cx[b] / wsum[b]; by[b] = cy[b] / wsum[b]; rim[b] = 0; }
      }
      level[b] += (target - level[b]) * a;
    }
    order.length = 0;
    for (let b = 0; b < NB * NB; b++) if (level[b] > 0.03 && wsum[b] > 0) order.push(b);
    order.sort((p, q) => level[q] - level[p]);
    const cap = Math.floor(MAXT * scale * (simple ? 0.6 : 1));
    if (order.length > cap) order.length = cap;
  }

  // 鍋の大きさ（マス）。0 なら鍋なし
  function setPot(r) { potR = r; }

  // pass：'back'（鍋より先に描く）か 'front'（鍋のあとに描く）。鍋がなければ 'back' だけで全部描く
  // pot：鍋の画面上の形 { cx, top, bottom, bodyH, rx }（top は胴の上、bottom は胴の手前の下）
  function draw(ctx, f, now, wind, pass = 'back', pot = null) {
    if (!order.length) return;
    const st = view.st, s = st.s;
    const D = 2 * Math.max(log.a, log.b) * s;
    const Hmax = D * 0.95;
    const items = [];
    for (const b of order) {
      const p = view.toScreen(f, bx[b], by[b]);
      if (st.hOff) p.y += st.hOff(bx[b], by[b]);   // 修正⑬：欠けて低くなった所の火は、その高さで燃える
      const lv = level[b];
      const flick = 1 + 0.13 * Math.sin(now * freq[b] + phase[b]) + 0.07 * Math.sin(now * freq[b] * 2.3 + phase[b] * 1.7);
      let H = Hmax * lv * flick;
      let bw = s * B * (0.9 + 0.4 * lv);
      let front = false;
      if (pot) {
        const overX = Math.abs(p.x - pot.cx) < pot.rx * 1.05;
        if (rim[b]) {
          // 縁からあふれる炎：奥は鍋の上の縁から少しのぞく高さ、手前は下3割まで
          if (by[b] > C) front = true;
          else H = Math.max(H * 0.85, (p.y - pot.top) + Hmax * lv * 0.25);
          bw *= 1.15;
        } else if (overX && by[b] > C && p.y > pot.bottom - pot.bodyH) front = true;
        if (front) H = Math.min(H, Math.max(0, p.y - (pot.bottom - pot.bodyH * 0.3)));
      }
      if ((pass === 'front') !== front) continue;
      if (H < 2) continue;
      items.push({ b, x: p.x, y: p.y, H, bw, lv });
    }
    if (!items.length) return;
    // 描く範囲を炎のあるところに絞る（大きな面に加算で写すのが重いため）
    let ex0 = Infinity, ex1 = -Infinity, ey1 = -Infinity, top = Infinity;
    for (const it of items) {
      if (it.x - it.bw < ex0) ex0 = it.x - it.bw; if (it.x + it.bw > ex1) ex1 = it.x + it.bw;
      if (it.y > ey1) ey1 = it.y; if (it.y - it.H * 1.4 < top) top = it.y - it.H * 1.4;
    }
    const padX = Hmax * 0.35;
    const x0 = Math.max(st.cx - D * 0.9, ex0 - padX), x1 = Math.min(st.cx + D * 0.9, ex1 + padX);
    const y0 = top - 4, y1 = ey1 + s * 2;
    const q = (simple ? 0.28 : 0.36) * Math.min(st.dpr, 1.5);
    const w = Math.max(8, Math.round((x1 - x0) * q)), h = Math.max(8, Math.round((y1 - y0) * q));
    const cv = pass === 'front' ? cvFront : cvBack;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h);
    c.setTransform(q, 0, 0, q, -x0 * q, -y0 * q);
    // 重なりは「スクリーン」で足す（加算だと真っ白に飛ぶ）
    c.globalCompositeOperation = 'screen';
    items.sort((p, r) => p.y - r.y);   // 奥（画面の上）から
    // 炎の絵は作り置き（4通りの形 × 熱いかどうか）。拡大・縦横の比・傾けで1本ずつ変える（毎回の色の段階づくりをやめて軽くする）
    if (!SPR) SPR = makeSprites();
    for (const it of items) {
      const b = it.b;
      const sway = Math.sin(now * 2.1 + phase[b]) * it.H * 0.1 + wind * it.H * 0.45;
      // 4通りの形を、となり合う2枚の重ね具合で少しずつ移す（形がぱっと切り替わらないように）
      const vf = now * freq[b] * 0.09 + phase[b], v0 = Math.floor(vf), fr = vf - v0;
      const base = it.lv > 0.45 && !simple ? 4 : 0;
      const sx = it.bw / SW, sy = it.H / SH, sh = -sway / SH;
      c.setTransform(q * sx, 0, q * sh, q * sy, (it.x - SX * sx + SB * -sh - x0) * q, (it.y - SB * sy - y0) * q);
      c.globalAlpha = 1 - fr; c.drawImage(SPR[base + (v0 & 3)], 0, 0);
      if (!simple) { c.globalAlpha = fr; c.drawImage(SPR[base + ((v0 + 1) & 3)], 0, 0); }
      c.globalAlpha = 1;
    }
    c.setTransform(q, 0, 0, q, -x0 * q, -y0 * q);
    c.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(cv, x0, y0, x1 - x0, y1 - y0);
    ctx.restore();
  }

  return { update, draw, setPot, setScale: (v) => { scale = v; }, setSimple: (v) => { simple = !!v; }, count: () => order.length };
}

// 炎の絵の大きさ：幅 SW の炎が、絵の (SX, SB) を根元に、高さ SH で立つ
const SW = 48, SH = 140, SX = 40, SB = 152;
let SPR = null;
function makeSprites() {
  const out = [];
  for (const hot of [false, true]) for (let v = 0; v < 4; v++) {
    const c = document.createElement('canvas'); c.width = 80; c.height = 160;
    const x = c.getContext('2d');
    x.globalCompositeOperation = 'screen';
    const wl = Math.sin(v * 1.9 + 0.4) * SW * 0.12, wr = Math.sin(v * 2.7 + 2.1) * SW * 0.12;
    drawLayer(x, SX, SB, SW, SH, 0, wl, wr, OUTER);
    drawLayer(x, SX, SB - SW * 0.04, SW * 0.64, SH * 0.74, 0, wl * 0.6, wr * 0.6, MID);
    drawLayer(x, SX, SB - SW * 0.06, SW * 0.32, SH * 0.36, 0, 0, 0, CORE);
    if (hot) { x.fillStyle = 'rgba(90,140,255,0.22)'; x.beginPath(); x.ellipse(SX, SB - SW * 0.06, SW * 0.3, SW * 0.12, 0, 0, 6.283); x.fill(); }
    out.push(c);
  }
  return out;
}
function drawLayer(c, x, y, bw, H, sway, wl, wr, stops) {
  const g = c.createLinearGradient(0, y + bw * 0.1, 0, y - H);
  for (const [o, col] of stops) g.addColorStop(o, col);
  c.fillStyle = g;
  const hb = bw * 0.5;
  c.beginPath();
  c.moveTo(x - hb * 0.55, y);
  c.bezierCurveTo(x - hb * 1.15 + wl, y - H * 0.12, x - hb * 1.0 + wl, y - H * 0.42, x - hb * 0.3 + sway * 0.45 + wl * 0.5, y - H * 0.7);
  c.quadraticCurveTo(x + sway * 0.85, y - H * 0.9, x + sway, y - H);
  c.quadraticCurveTo(x + sway * 0.8 + hb * 0.15, y - H * 0.86, x + hb * 0.3 + sway * 0.45 + wr * 0.5, y - H * 0.7);
  c.bezierCurveTo(x + hb * 1.0 + wr, y - H * 0.42, x + hb * 1.15 + wr, y - H * 0.12, x + hb * 0.55, y);
  c.quadraticCurveTo(x, y + hb * 0.45, x - hb * 0.55, y);
  c.closePath();
  c.fill();
}

// 層ごとの色（根元は薄く始めて、天面の燃える様子を隠さない）
const OUTER = [[0, 'rgba(255,120,35,0.3)'], [0.18, 'rgba(255,105,30,0.4)'], [0.5, 'rgba(225,62,16,0.3)'], [0.8, 'rgba(160,30,8,0.12)'], [1, 'rgba(120,15,5,0)']];
const MID = [[0, 'rgba(255,200,90,0.45)'], [0.2, 'rgba(255,178,70,0.5)'], [0.55, 'rgba(255,128,34,0.28)'], [1, 'rgba(255,90,20,0)']];
const CORE = [[0, 'rgba(255,250,232,0.7)'], [0.3, 'rgba(255,240,200,0.6)'], [0.7, 'rgba(255,215,140,0.25)'], [1, 'rgba(255,200,110,0)']];
