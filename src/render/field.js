// 状態と発光の層（実装計画 段階2の作業1、仕様書「層の構成」「温度の色」）
// 56×56 の小さな画像を毎フレーム作り、拡大して重ねる。見た目の揺らぎに使う乱数は計算には関わらない。
import { N, KIND } from '../core/grid.js';
import { ASH, ASH_BED, ASH_OUT, ashOf } from './ash.js';

const NN = N * N;
// 温度の色（明るさは温度とともに必ず上がる）
const STOPS = [[300, 0x5a, 0x0d, 0x05], [500, 0xa0, 0x1a, 0x06], [700, 0xff, 0x5a, 0x10], [900, 0xff, 0xb0, 0x40], [1100, 0xff, 0xf0, 0xc0]];
const LUT = new Uint8Array(1101 * 3); // 0〜1100℃ を1℃刻みで引く表
for (let t = 0; t <= 1100; t++) {
  let r = 0, g = 0, b = 0;
  if (t >= 300) {
    for (let i = 1; i < STOPS.length; i++) {
      if (t <= STOPS[i][0]) {
        const a = STOPS[i - 1], c = STOPS[i], k = (t - a[0]) / (c[0] - a[0]);
        r = a[1] + (c[1] - a[1]) * k; g = a[2] + (c[2] - a[2]) * k; b = a[3] + (c[3] - a[3]) * k; break;
      }
    }
  }
  LUT[t * 3] = r; LUT[t * 3 + 1] = g; LUT[t * 3 + 2] = b;
}

export function createField(log, species) {
  const mk = (n) => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
  const stateCv = mk(N), glowCv = mk(N), bloomCv = mk(14), charCv = mk(N), ashCv = mk(N);
  // 修正⑤：56マスのままでは角が目立つので、2倍ずつなめらかに広げた絵（112→224）を使う
  const U = 224;
  const s112 = mk(112), g112 = mk(112), c112 = mk(112), stateUp = mk(U), glowUp = mk(U), charUp = mk(U), a112 = mk(112), ashUp = mk(U);
  // 炭の亀甲割れ（鱗のような割れ目）と、割れ目の奥で光る熾火。最初に1回だけ作る
  const { charTex, crackTex, ashTex } = makeCharTextures(U);
  const charLayer = mk(U), crackLayer = mk(112), ashLayer = mk(U);
  // 割れ目の光は112で足りる（発光と合わせて1回で写す）
  const crack112 = mk(112); crack112.getContext('2d').drawImage(crackTex, 0, 0, 112, 112);
  const chctx = charCv.getContext('2d'), cImg = chctx.createImageData(N, N);
  const actx = ashCv.getContext('2d'), aImg = actx.createImageData(N, N);
  let orig = null;   // はじめから溝だったマス（燃え抜けた穴と見分ける）
  let eco = false, frame = 0, force = true;
  const sctx = stateCv.getContext('2d'), gctx = glowCv.getContext('2d'), bctx = bloomCv.getContext('2d');
  const sImg = sctx.createImageData(N, N), gImg = gctx.createImageData(N, N);
  // 炭の明滅：マスごとに周期 0.8〜1.6秒、位相をずらす
  const freq = new Float32Array(NN), phase = new Float32Array(NN);
  let s = 0x9e3779b9;
  const rnd = () => { s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5) >>> 0; return s / 4294967296; };
  for (let i = 0; i < NN; i++) { freq[i] = (Math.PI * 2) / (0.8 + rnd() * 0.8); phase[i] = rnd() * 6.283; }
  const inside = log.inside;

  // sim の配列を読んで、状態と発光の画像を作る。now は秒（見た目の時計）
  function update(sim, now) {
    const sd = sImg.data, gd = gImg.data, cd = cImg.data, ad = aImg.data, T = sim.T, k = sim.kind, fl = sim.flameIn, moist = sim.moist, fuel = sim.fuel;
    let anyAsh = false;
    if (!orig) { orig = new Uint8Array(NN); for (let i = 0; i < NN; i++) orig[i] = k[i] === KIND.SLOT ? 1 : 0; }
    for (let i = 0; i < NN; i++) {
      const o = i * 4;
      if (!inside[i]) { sd[o + 3] = 0; gd[o + 3] = 0; cd[o + 3] = 0; ad[o + 3] = 0; continue; }
      let ca = 0, aa = 0;
      const kk = k[i];
      let sa = 0, sr = 0, sg = 0, sb = 0, ga = 0, gr = 0, gg = 0, gb = 0;
      if (kk === KIND.SLOT) {
        if (orig[i]) { sr = 10; sg = 7; sb = 5; sa = 240; }
        else { sr = ASH_BED[0]; sg = ASH_BED[1]; sb = ASH_BED[2]; sa = 240; aa = 120; }   // 燃え抜けた穴の底の灰
        const f = fl[i];
        if (f > 8) {
          const t = Math.min(1100, 450 + f * 1.1) | 0;
          gr = LUT[t * 3]; gg = LUT[t * 3 + 1]; gb = LUT[t * 3 + 2]; ga = Math.min(255, f * 0.9);
        }
      } else if (kk === KIND.OUT) {
        sr = ASH_OUT[0]; sg = ASH_OUT[1]; sb = ASH_OUT[2]; sa = 225; // 崩れ落ちた跡の灰
      } else {
        const t = T[i];
        let dark = t > 100 ? Math.min(1, (t - 100) / 200) : 0;
        if (kk === KIND.CHAR) { dark = Math.max(dark, 0.92); ca = 255; }
        else if (dark > 0.6) ca = (dark - 0.6) / 0.4 * 200;
        sr = 22; sg = 15; sb = 12; sa = dark * 236;
        // 灰の膜：炭が燃え進むほど白っぽい灰がかかる。炭の鱗の模様は灰の下に沈む
        const ash = kk === KIND.CHAR ? ashOf(fuel[i]) : 0;
        if (ash > 0) {
          const w = ash * 0.82;
          sr = sr + (ASH[0] - sr) * w; sg = sg + (ASH[1] - sg) * w; sb = sb + (ASH[2] - sb) * w; sa = Math.max(sa, 236);
          ca *= 1 - ash * 0.85; aa = ash * 255;
        }
        if (moist[i] > 0.5 && t >= 98) { sr = 120; sg = 128; sb = 136; sa = Math.max(sa, 46); } // 乾きかけの湿り
        if (t >= 300) {
          const ti = t > 1100 ? 1100 : t | 0;
          let m = 1;
          if (kk === KIND.CHAR) m = 1 + 0.12 * Math.sin(now * freq[i] + phase[i]);
          gr = Math.min(255, LUT[ti * 3] * m); gg = Math.min(255, LUT[ti * 3 + 1] * m); gb = Math.min(255, LUT[ti * 3 + 2] * m);
          ga = Math.min(255, (70 + (t - 300) * 0.5) * m);
          if (ash > 0) ga *= 1 - ash * 0.4;   // 灰の下で透ける熾火
        }
      }
      sd[o] = sr; sd[o + 1] = sg; sd[o + 2] = sb; sd[o + 3] = sa;
      gd[o] = gr; gd[o + 1] = gg; gd[o + 2] = gb; gd[o + 3] = ga;
      cd[o] = 255; cd[o + 1] = 255; cd[o + 2] = 255; cd[o + 3] = ca;
      ad[o] = 255; ad[o + 1] = 255; ad[o + 2] = 255; ad[o + 3] = aa;
      if (aa > 0) anyAsh = true;
    }
    // 発光は毎フレーム（熾火の明滅）。112に広げ、割れ目の光（3フレームに1回作る）を足して1枚にする
    gctx.putImageData(gImg, 0, 0);
    if (eco) { sctx.putImageData(sImg, 0, 0); bloom(); return; }   // 軽い絵：56マスのまま使う（広げない）
    up1(glowCv, g112);
    if (!eco) { const x = g112.getContext('2d'); x.globalCompositeOperation = 'lighter'; x.globalAlpha = 0.85; x.drawImage(crackLayer, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; }
    // 状態（焦げ・灰）と炭の模様はゆっくりしか変わらないので3フレームに1回、割れ目の光も3フレームに1回
    frame++;
    if (frame % 3 === 1 || force) {
      sctx.putImageData(sImg, 0, 0);
      up1(stateCv, s112); up1(s112, stateUp);
      if (!eco) {
        chctx.putImageData(cImg, 0, 0);
        up1(charCv, c112); up1(c112, charUp);
        mask(charLayer, charTex, charUp);
        const x = stateUp.getContext('2d'); x.drawImage(charLayer, 0, 0);
        // 灰の粉っぽい模様（鱗の割れ目が灰色に残る）。灰がまだなければ省く
        if (anyAsh) {
          actx.putImageData(aImg, 0, 0);
          up1(ashCv, a112); up1(a112, ashUp);
          mask(ashLayer, ashTex, ashUp);
          x.drawImage(ashLayer, 0, 0);
        }
      }
    }
    if (!eco && frame % 3 === 2) maskN(crackLayer, crack112, glowCv);
    force = false;
    bloom();
  }
  // にじみ：1/4 に縮めたものを広げて重ねる
  function bloom() {
    bctx.clearRect(0, 0, 14, 14);
    bctx.imageSmoothingEnabled = true;
    bctx.drawImage(glowCv, 0, 0, 14, 14);
  }

  function up1(a, b) {
    const x = b.getContext('2d'); x.clearRect(0, 0, b.width, b.height);
    x.imageSmoothingEnabled = true; x.drawImage(a, 0, 0, b.width, b.height);
  }
  function maskN(dst, tex, m) {
    const x = dst.getContext('2d'), n = dst.width;
    x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, n, n);
    x.drawImage(tex, 0, 0);
    x.globalCompositeOperation = 'destination-in'; x.imageSmoothingEnabled = true; x.drawImage(m, 0, 0, n, n);
    x.globalCompositeOperation = 'source-over';
  }
  function mask(dst, tex, m) {
    const x = dst.getContext('2d');
    x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, U, U);
    x.drawImage(tex, 0, 0);
    x.globalCompositeOperation = 'destination-in'; x.drawImage(m, 0, 0);
    x.globalCompositeOperation = 'source-over';
  }
  return { update, stateCv, glowCv, bloomCv, species, stateUp, glowUp: g112, charLayer, crackLayer, refresh: () => { force = true; }, setEco: (v) => { if (eco && !v) force = true; eco = !!v; }, get eco() { return eco; } };
}

// 炭の模様：点のまわりの領域（ボロノイ）で鱗状の割れ目を作る。割れ目は暗く、熾火の層では光る
function makeCharTextures(U) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = U; return c; };
  const charTex = mk(), crackTex = mk();
  const G = 18, cell = U / G;
  let sd = 0x2545f491;
  const rnd = () => { sd = (Math.imul(sd ^ (sd >>> 15), 2246822519) + 0x6d2b79f5) >>> 0; return sd / 4294967296; };
  const px = new Float32Array(G * G), py = new Float32Array(G * G), tone = new Float32Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const q = j * G + i;
    // 横に少し長い鱗（木の繊維の向きに割れる）
    px[q] = (i + 0.15 + rnd() * 0.7) * cell; py[q] = (j + 0.15 + rnd() * 0.7) * cell; tone[q] = rnd();
  }
  const ashTex = mk();
  // なめらかなまだら：粗い格子の乱数を双一次でつなぐ
  const MG = 9, mg = new Float32Array(MG * MG); for (let q = 0; q < MG * MG; q++) mg[q] = rnd();
  const mott = (x, y) => {
    const fx = x / U * MG, fy = y / U * MG, i0 = fx | 0, j0 = fy | 0, tx = fx - i0, ty = fy - j0;
    const g = (i, j) => mg[(j % MG) * MG + (i % MG)];
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return (g(i0, j0) * (1 - sx) + g(i0 + 1, j0) * sx) * (1 - sy) + (g(i0, j0 + 1) * (1 - sx) + g(i0 + 1, j0 + 1) * sx) * sy;
  };
  const a = charTex.getContext('2d').createImageData(U, U), b = crackTex.getContext('2d').createImageData(U, U), c = ashTex.getContext('2d').createImageData(U, U);
  const ad = a.data, bd = b.data, cd = c.data;
  for (let y = 0; y < U; y++) for (let x = 0; x < U; x++) {
    const ci = (x / cell) | 0, cj = (y / cell) | 0;
    let d1 = 1e9, d2 = 1e9, n1 = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = (ci + di + G) % G, jj = (cj + dj + G) % G, q = jj * G + ii;
      let dx = px[q] - x, dy = py[q] - y;
      if (dx > U / 2) dx -= U; if (dx < -U / 2) dx += U; if (dy > U / 2) dy -= U; if (dy < -U / 2) dy += U;
      const d = Math.sqrt(dx * dx * 0.8 + dy * dy * 1.25);
      if (d < d1) { d2 = d1; d1 = d; n1 = q; } else if (d < d2) d2 = d;
    }
    const e = d2 - d1, o = (y * U + x) * 4;
    // 鱗：中ほどにわずかな艶。割れ目に近いほど暗い
    const sheen = Math.max(0, 1 - d1 / (cell * 0.75)) * 0.5;
    const v = 18 + tone[n1] * 12 + sheen * 18;
    const edge = e < 1.7 ? 0.15 + 0.85 * (e / 1.7) : 1;
    ad[o] = v * 1.08 * edge; ad[o + 1] = v * 0.86 * edge; ad[o + 2] = v * 0.74 * edge; ad[o + 3] = 255;
    // 灰：鱗の形を残した白っぽい粉。割れ目は灰色に沈み、粒のざらつきを少し
    const gr = (Math.imul(x * 73856093 ^ y * 19349663, 0x5bd1e995) >>> 24) / 255;
    const mot = mott(x, y);   // 大きなまだら（灰の厚い・薄い）
    const av = 150 + mot * 56 + tone[n1] * 16 + sheen * 10 + gr * 16 - (e < 1.2 ? (1 - e / 1.2) * 38 : 0);
    cd[o] = av * 1.02; cd[o + 1] = av; cd[o + 2] = av * 0.95; cd[o + 3] = 255;
    if (e < 2.2) { const k = 1 - e / 2.2; bd[o] = 255; bd[o + 1] = 160 + 70 * k; bd[o + 2] = 70 + 60 * k; bd[o + 3] = 255 * k; }
  }
  charTex.getContext('2d').putImageData(a, 0, 0);
  crackTex.getContext('2d').putImageData(b, 0, 0);
  ashTex.getContext('2d').putImageData(c, 0, 0);
  return { charTex, crackTex, ashTex };
}
