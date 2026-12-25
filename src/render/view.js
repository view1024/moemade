// 視点（実装計画 段階2の作業2、仕様書「視点と描き方」「斜め見下ろし」「崩壊の動き」）
// 真上 ⇄ 斜め見下ろし。天面（木目・状態・発光）を縦に k 倍に縮め、その下に側面の帯、地面、崩れた塊を描く。
import { N, C, KIND, DIR_X, DIR_Y } from '../core/grid.js';
import { logPath } from './wood.js';

export const K_OBLIQUE = 0.55;

export function createView(log, def) {
  const st = {
    W: 0, H: 0, dpr: 1, s: 1, cx: 0, H0: 0, groundY: 0,
    topCv: document.createElement('canvas'), sideCv: document.createElement('canvas'), sideKey: '',
    chunks: [], falling: [], outline: null, tilts: [], cook: 'pot',
  };
  const R = Math.max(log.a, log.b);
  // 左右の幅（楕円の丸太では R と違う）。地面の影に使う
  let RX = 0; for (let k = 0; k < 24; k++) RX = Math.max(RX, log.radius[k] * Math.abs(DIR_X[k]));
  let RY = 0; for (let k = 0; k < 24; k++) RY = Math.max(RY, log.radius[k] * Math.abs(DIR_Y[k]));
  RX += 1; RY += 1;

  function resize(W, H, dpr, fit = 0.74) {
    st.W = W; st.H = H; st.dpr = dpr;
    // 丸太の直径は切る画面と同じ考え方（幅の8割、縦が足りなければ縦に合わせる）。fit：幅に対する割合（タイトルは小さめ）
    const Dw = W * fit;
    // 斜めにしたときに、炎の空間・天面・側面・地面が収まるように縦も見る
    const Dh = (H * 0.9) / (K_OBLIQUE + 0.6 + 0.2);
    const D = Math.min(Dw, Dh, H * 0.92);
    st.s = D / (2 * R);
    st.cx = W / 2;
    st.H0 = D * 0.6;                                   // 側面の帯のはじめの高さ
    // 修正⑭：丸太は焚き火台の上。groundY は台の鉄板（丸太の下の縁の中心）、その下に台の脚と焚き火シート
    st.standH = st.H0 * 0.2;
    st.groundY = H * 0.58 + st.H0 * 0.5 - st.standH * 0.5;
    const px = Math.round(N * st.s * dpr);
    st.topCv.width = st.topCv.height = px;
    st.sideCv.width = Math.round(W * dpr); st.sideCv.height = Math.round(H * dpr);
    st.sideKey = ''; st.barkCv = null;
  }

  // obl：斜めの度合い（0＝真上、1＝斜め）。k は縦の縮み
  function frame(obl, remaining) {
    const k = 1 - (1 - K_OBLIQUE) * obl;
    const hb = st.H0 * (0.35 + 0.65 * remaining) * obl;  // 見えている側面の帯の高さ
    const topYobl = st.groundY - st.H0 * (0.35 + 0.65 * remaining);
    const topY = st.H / 2 + (topYobl - st.H / 2) * obl;  // 天面の中心
    return { k, hb, topY, obl };
  }

  // 格子の座標 → 画面の座標（天面の上）
  const toScreen = (f, gx, gy) => ({ x: st.cx + (gx - C) * st.s, y: f.topY + (gy - C) * st.s * f.k });

  // 天面を、画面へ直接、縦に縮めて描く（中間の画像を作らない）
  function drawTopDirect(ctx, f, woodImg, field, overlay) {
    const sz = N * st.s, S = st.s;
    if (st.pit) {
      // 修正⑫：崩れた所は穴にする（下の切り株と壁が見える）。別の絵に描いて、穴の形を抜いてから重ねる
      const px = Math.ceil(sz * Math.min(st.dpr, 2));
      const tc = st.topTmp || (st.topTmp = document.createElement('canvas'));
      if (tc.width !== px) { tc.width = tc.height = px; }
      const x = tc.getContext('2d'), k = px / sz;
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, px, px); x.setTransform(k, 0, 0, k, 0, 0);
      x.save(); logPath(x, def, S); x.clip();
      x.imageSmoothingEnabled = true;
      x.drawImage(woodImg, 0, 0, sz, sz);
      paintField(x, field, sz, S);
      if (overlay) overlay(x, S);
      x.restore();
      x.globalCompositeOperation = 'destination-out'; x.imageSmoothingEnabled = true;
      x.drawImage(st.pit.hole, 0, 0, sz, sz);
      x.globalCompositeOperation = 'source-over';
      ctx.save();
      ctx.translate(st.cx, f.topY); ctx.scale(1, f.k); ctx.translate(-C * S, -C * S);
      ctx.drawImage(tc, 0, 0, sz, sz);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.translate(st.cx, f.topY); ctx.scale(1, f.k); ctx.translate(-C * S, -C * S);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(woodImg, 0, 0, sz, sz);
    paintField(ctx, field, sz, S);
    if (overlay) { ctx.save(); logPath(ctx, def, S); ctx.clip(); overlay(ctx, S); ctx.restore(); }
    ctx.restore();
  }
  // 状態・炭・発光を重ねる（天面と、崩れたブロックの切り出しで共通）
  function paintField(ctx, field, sz, S) {
    // 軽い絵（省電力・自動で軽くしたとき）は56マスのまま
    ctx.drawImage(field.eco ? field.stateCv : field.stateUp, 0, 0, sz, sz);          // 状態と炭の模様（合わせた絵）
    ctx.globalCompositeOperation = 'lighter';
    const gm = st.glowMul ?? 1;   // 燃え終わり（修正⑨）：熾火の明滅と、水で消える
    const q = st.quench;
    if (q && q.r > 0) {
      // 修正⑩：水の当たった所から広がるように熾火を消す。光を別の画像に描いて、広がった形を抜いてから重ねる
      const pad = Math.ceil(S * 2), Wq = Math.ceil(sz + pad * 2);
      const m = st.qCv || (st.qCv = document.createElement('canvas'));
      if (m.width !== Wq) { m.width = m.height = Wq; }
      const x = m.getContext('2d');
      x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, Wq, Wq);
      x.globalCompositeOperation = 'lighter';
      x.globalAlpha = gm; x.drawImage(field.eco ? field.glowCv : field.glowUp, pad, pad, sz, sz);
      x.globalAlpha = 0.7 * gm; if (!st.eco) x.drawImage(field.bloomCv, pad - S * 2, pad - S * 2, sz + S * 4, sz + S * 4);
      x.globalAlpha = 1; x.globalCompositeOperation = 'destination-out';
      for (const [sc, a] of [[1.14, 0.3], [1.0, 0.55], [0.86, 0.97]]) {
        quenchPath(x, pad + C * S, pad + C * S, q.r * S * sc, q.ph); x.fillStyle = `rgba(0,0,0,${a})`; x.fill();
      }
      x.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1; ctx.drawImage(m, -pad, -pad, Wq, Wq);
      ctx.globalCompositeOperation = 'source-over';
      return;
    }
    ctx.globalAlpha = gm;
    ctx.drawImage(field.eco ? field.glowCv : field.glowUp, 0, 0, sz, sz);
    ctx.globalAlpha = 0.7 * gm;
    if (!st.eco) ctx.drawImage(field.bloomCv, -S * 2, -S * 2, sz + S * 4, sz + S * 4);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  // 修正⑩：水の広がり（ふちが不揃いな丸）。濡れた色と熾火の消え方で同じ形を使う
  function quenchPath(ctx, cx, cy, r, ph) {
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = i / 48 * 6.2832;
      const k = 1 + 0.13 * Math.sin(3 * a + ph[0]) + 0.08 * Math.sin(5 * a + ph[1]) + 0.05 * Math.sin(9 * a + ph[2]);
      const px = cx + Math.cos(a) * r * k, py = cy + Math.sin(a) * r * k;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath();
  }
  // 天面の形で切り抜いて、格子の画素の座標（0〜N*s）で描く
  function onTop(ctx, f, fn) {
    ctx.save();
    ctx.translate(st.cx, f.topY); ctx.scale(1, f.k); ctx.translate(-C * st.s, -C * st.s);
    logPath(ctx, def, st.s); ctx.clip();
    fn(st.s);
    ctx.restore();
  }

  // 天面の画像（真上から見た木目・状態・発光）を作る。崩れたブロックを切り出すときだけ使う
  function buildTop(woodImg, field) {
    const c = st.topCv, ctx = c.getContext('2d');
    const S = c.width / N;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.width);
    ctx.save();
    logPath(ctx, def, S); ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(woodImg, 0, 0, c.width, c.width);
    paintField(ctx, field, c.width, S);
    ctx.restore();
  }

  // 樹皮の縦の割れ目は、画面の大きさが決まったときに1回だけ描いておく
  // 樹皮（修正⑤）：縦に裂けた割れ目の間に、厚みのある板状の皮。スギは細長い繊維、ナラは短く深い割れ。
  // 左上からの光で板の左縁を明るく、右縁を暗く。最後に丸みの陰影を重ねる。最初に1回だけ作る
  function buildBark() {
    // 修正⑦：樹皮を1画素ずつの絵にする（高さを作って左からの光で陰影をつける）。面に入るときに1回だけ
    const c = document.createElement('canvas'); c.width = st.sideCv.width; c.height = st.sideCv.height;
    const ctx = c.getContext('2d'); ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    const nara = def.species === 'nara';
    const wet = def.species === 'sugi_wet';
    ctx.fillStyle = nara ? '#2a211b' : '#2c1d14'; ctx.fillRect(0, 0, st.W, st.H);
    const left = st.cx - R * st.s - 6, right = st.cx + R * st.s + 6;
    const sc = Math.max(0.6, st.s / 5.5);
    const q = Math.min(st.dpr, 1.25);
    const tw = Math.max(8, Math.ceil((right - left) * q)), th = Math.max(8, Math.ceil(st.H * q));
    const tex = document.createElement('canvas'); tex.width = tw; tex.height = th;
    const tctx = tex.getContext('2d'), img = tctx.createImageData(tw, th), d = img.data;
    const seed = nara ? 977 : wet ? 613 : 211;
    const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + seed * 2246822519 | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const noise = (x, y) => {
      const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const a = hash(ix, iy), b = hash(ix + 1, iy), c2 = hash(ix, iy + 1), e = hash(ix + 1, iy + 1);
      return (a + (b - a) * sx) * (1 - sy) + (c2 + (e - c2) * sx) * sy;
    };
    const H = new Float32Array(tw * th), A = new Float32Array(tw * th);   // 高さと、色の種類（0：皮 1：割れ目 2：剥がれ・地衣）
    const k = 1 / (q * sc);
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        const u = x * k, v = y * k, i = y * tw + x;
        const warp = (noise(u * 0.05, v * 0.01) - 0.5) * 14;
        let h, t = 0;
        if (nara) {
          // クヌギ・ナラ：縦にうねる深い割れ目が網のようにつながり、その間が厚い板になる。割れ目は等高線で作る
          const r1 = noise((u + warp) * 0.07, v * 0.0045), r2 = noise((u - warp) * 0.07 + 17, v * 0.0045 + 5);
          const c1 = Math.abs(r1 - 0.5), c2 = Math.abs(r2 - 0.5);
          const cr = Math.min(c1, c2);
          h = Math.min(1, cr / 0.11);
          h = h * h * (3 - 2 * h);
          // 板の上のざらつきと、ところどころの横の切れ目
          h *= 0.82 + noise(u * 0.5, v * 0.12) * 0.25;
          h += (noise(u * 1.8, v * 0.3) - 0.5) * 0.12;   // 板の上の細かい筋とざらつき
          if (noise(u * 0.09 + 41, v * 0.05) < 0.16) h *= 0.6;
          if (h < 0.3) t = 1;
          else if (noise(u * 0.14 + 7, v * 0.1) > 0.86 && h > 0.7) t = 2;
        } else {
          // スギ：縦に長く剥がれる繊維の帯。浅い溝と細い繊維、ところどころ明るい剥がれ
          const strip = noise((u + warp) * 0.16, v * 0.008), fib = noise(u * 0.9, v * 0.03);
          h = 0.35 + strip * 0.45 + (fib - 0.5) * 0.35 + (noise(u * 2.4, v * 0.12) - 0.5) * 0.14;   // 細い繊維の毛羽
          if (strip < 0.22) { h *= 0.6; t = 1; }
          else if (noise((u + warp) * 0.3 + 13, v * 0.02) > 0.82) t = 2;
        }
        H[i] = h; A[i] = t;
      }
    }
    const base = nara ? [108, 94, 78] : wet ? [84, 54, 38] : [122, 76, 52];
    const furrow = nara ? [34, 27, 22] : [52, 30, 20];
    const extra = nara ? [128, 130, 112] : [150, 102, 72];   // ナラは地衣類の灰緑、スギは剥がれた明るい皮
    for (let y = 0; y < th; y++) {
      for (let x = 0; x < tw; x++) {
        const i = y * tw + x, o = i * 4, h = H[i];
        const gx = (H[y * tw + Math.min(tw - 1, x + 1)] - H[y * tw + Math.max(0, x - 1)]);
        const gy = (H[Math.min(th - 1, y + 1) * tw + x] - H[Math.max(0, y - 1) * tw + x]);
        const shade = Math.max(0.3, 1 - gx * 2.8 - gy * 0.9) * (0.5 + 0.55 * h);
        const col = A[i] === 1 ? furrow : A[i] === 2 ? extra : base;
        const grain = (hash(x, y) - 0.5) * 14;
        d[o] = Math.max(0, Math.min(255, col[0] * shade + grain));
        d[o + 1] = Math.max(0, Math.min(255, col[1] * shade + grain * 0.85));
        d[o + 2] = Math.max(0, Math.min(255, col[2] * shade + grain * 0.7));
        d[o + 3] = 255;
      }
    }
    tctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tex, left, 0, right - left, st.H);
    // 湿った丸太は、ところどころ黒っぽい濡れ
    let sd = 7;
    const rr = () => { sd = (Math.imul(sd, 1103515245) + 12345) >>> 0; return sd / 4294967296; };
    if (wet) { for (let i = 0; i < 40; i++) { ctx.fillStyle = 'rgba(10,12,14,.18)'; ctx.beginPath(); ctx.ellipse(left + rr() * (right - left), rr() * st.H, 6 + rr() * 16, 10 + rr() * 30, 0, 0, 6.283); ctx.fill(); } }
    // 丸み：左から光、右は影。中ほどに弱い映り
    const g = ctx.createLinearGradient(left, 0, right, 0);
    g.addColorStop(0, 'rgba(0,0,0,.82)'); g.addColorStop(0.16, 'rgba(0,0,0,.3)'); g.addColorStop(0.36, 'rgba(255,225,190,.07)');
    g.addColorStop(0.55, 'rgba(0,0,0,.08)'); g.addColorStop(0.8, 'rgba(0,0,0,.42)'); g.addColorStop(1, 'rgba(0,0,0,.88)');
    ctx.fillStyle = g; ctx.fillRect(left, 0, right - left, st.H);
    st.barkCv = c;
    st.tmpCv = document.createElement('canvas'); st.tmpCv.width = c.width; st.tmpCv.height = c.height;
  }
  // 燃えているときの照り返し：天面の手前の縁から、側面の上と地面へ橙の光（加算、毎回描く）
  // 照り返しの光の玉は作り置きの絵を拡大して使う（毎フレーム色の段階を作らない）
  let glowSpr = null;
  function glowSprite() {
    if (glowSpr) return glowSpr;
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,120,40,1)'); g.addColorStop(0.5, 'rgba(255,90,30,.35)'); g.addColorStop(1, 'rgba(255,80,20,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    return (glowSpr = c);
  }
  function drawFireLight(ctx, f, power, now) {
    if (power < 2 || f.hb < 1 || st.lite) return;
    const a = Math.min(0.32, power / 100 * 0.32) * (0.9 + 0.1 * Math.sin(now * 7.7));
    const y = f.topY + R * st.s * f.k;
    const r = R * st.s * 1.15;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a;
    ctx.drawImage(glowSprite(), st.cx - r, y + r * 0.15 - r * 0.75, r * 2, r * 1.5);
    ctx.restore();
  }
  // 天面の形の左右の端（縦に k 倍に縮めた形の、いちばん左と右の点）
  function extremes(k) {
    const sh = def.shape || { type: 'circle', r: 26 };
    const a = sh.type === 'ellipse' ? sh.a : (sh.r || 26), b = sh.type === 'ellipse' ? sh.b : (sh.r || 26);
    const rot = sh.type === 'ellipse' ? (sh.rot || 0) * Math.PI / 180 : 0;
    let L = { x: Infinity, y: 0 }, Rt = { x: -Infinity, y: 0 };
    for (let j = 0; j < 180; j++) {
      const th = j * Math.PI / 90, ex = b * Math.cos(th), ey = a * Math.sin(th);
      const x = ex * Math.cos(rot) - ey * Math.sin(rot), y = (ex * Math.sin(rot) + ey * Math.cos(rot)) * k;
      if (x < L.x) L = { x, y }; if (x > Rt.x) Rt = { x, y };
    }
    return { L, R: Rt };
  }

  // 側面の帯。天面の形と、底の形と、その左右の端を結んだ四角の合わせた形で切り抜く。高さが1画素以上変わったときだけ作り直す
  function buildSide(f, mouths, depthH, kind) {
    // 修正⑫：くさびが崩れていれば、側面は「台座の切り株」と「残ったくさび」に分けて描く
    const pitKey = kind ? updatePitMasks(kind) : '';
    const key = `${Math.round(f.hb)}|${Math.round(f.k * 100)}|${Math.round(f.topY)}|${mouths.length}|${pitKey}|${depthH}`;
    if (key === st.sideKey) return;
    st.sideKey = key;
    if (st.pit) { buildPit(f, mouths, depthH); return; }
    if (!st.barkCv) buildBark();
    const c = st.sideCv, main = c.getContext('2d');
    main.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    main.clearRect(0, 0, st.W, st.H);
    groundBase(main, f);
    // 描いた範囲（画面に写すときはここだけ）：上は天面の上の縁、下は地面の広がり
    const gyy = f.topY + f.hb + (st.standH || 0) * f.obl, gr = R * st.s * 2.7 * Math.max(0.2, f.k * 0.9);
    st.sideBox = { y0: Math.max(0, f.topY - R * st.s * f.k - 2), y1: Math.min(st.H, gyy + gr + 2) };
    if (f.hb < 0.5) return;
    const tc = st.tmpCv, ctx = tc.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, tc.width, tc.height);
    ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    ctx.fillStyle = '#000';
    const shape = (dy) => { ctx.save(); ctx.translate(st.cx, f.topY + dy); ctx.scale(1, f.k); ctx.translate(-C * st.s, -C * st.s); logPath(ctx, def, st.s); ctx.restore(); ctx.fill(); };
    shape(0); shape(f.hb);
    const e = extremes(f.k), s = st.s;
    ctx.beginPath();
    ctx.moveTo(st.cx + e.L.x * s, f.topY + e.L.y * s); ctx.lineTo(st.cx + e.R.x * s, f.topY + e.R.y * s);
    ctx.lineTo(st.cx + e.R.x * s, f.topY + f.hb + e.R.y * s); ctx.lineTo(st.cx + e.L.x * s, f.topY + f.hb + e.L.y * s);
    ctx.closePath(); ctx.fill();
    // 樹皮を形の中だけに
    ctx.globalCompositeOperation = 'source-in';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(st.barkCv, 0, 0);
    ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    // 溝の筋：手前側に開いた口から、台座の上端まで
    // 修正⑨：台座の上端は、その口の真下の地面から測る（以前は丸太の中心線の地面から測っていたため、
    // 手前の口では溝が浅く見えていた。標準60%でも側面の2割ほどしか切れていないように見えた）
    ctx.fillStyle = 'rgba(8,5,3,.92)';
    for (const m of mouths) {
      const p = toScreen(f, m.x, m.y);
      const ground = f.topY + f.hb + (m.y - C) * st.s * f.k;
      const baseTop = ground - st.H0 * (1 - depthH) * f.obl;
      if (p.y >= baseTop) continue;
      ctx.fillRect(p.x - st.s * m.w / 2, p.y, st.s * m.w, baseTop - p.y);
    }
    ctx.globalCompositeOperation = 'source-over';
    main.setTransform(1, 0, 0, 1, 0, 0);
    main.drawImage(tc, 0, 0);
  }

  // ---------- 修正⑫：崩れた跡（くさびが落ちた所）----------
  // 立っているマス・手前の外周のマス・崩れた穴の3つを、56×56の小さな絵にしておく（崩れたときだけ作り直す）
  const RING = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x; if (!log.inside[i]) continue;
    let edge = false;
    for (let dy = -2; dy <= 2 && !edge; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N || !log.inside[yy * N + xx]) { edge = true; break; } }
    if (edge && y >= C - 1) RING[i] = 1;   // 外の樹皮が見えるのは手前半分だけ
  }
  function maskCanvas() { const c = document.createElement('canvas'); c.width = c.height = N; return c; }
  const LV = 6;
  const WALL_TINT = [[70, 27, 12], [56, 24, 13], [44, 21, 13], [34, 19, 13], [28, 17, 12], [24, 16, 12]];
  // st.burnHoles（最後まで燃やすときだけ）：はじめは溝でなかったのに燃え抜けたマスも、穴として見せる
  // 最後まで燃やすときは、はじめからの溝も穴（まわりが燃え落ちると宙に浮いて見えるため）
  // 燃え抜けた所は、中心から不揃いな輪で広がるように崩れ落ちる（st.burnHoles.r：広がった半径、マス）
  function isHole(kind, i) {
    if (!log.inside[i]) return false;
    if (kind[i] === KIND.OUT) return true;
    const bh = st.burnHoles; if (!bh || kind[i] !== KIND.SLOT) return false;
    // 修正⑭：はじめからの溝と、欠けた壁・崩れた所に面した溝は、すぐ穴にする（溝の線が宙に浮かないように）
    if (st.slot0 && st.slot0[i]) return true;
    const H = st.hgt;
    for (const n of [i - 1, i + 1, i - N, i + N]) if (kind[n] === KIND.OUT || (H && H[n] < 0.999 && kind[n] !== KIND.SLOT)) return true;
    // 修正⑱：穴の輪が広がりきったら、燃え抜けた溝はすべて穴にする（輪のゆらぎで外周の近くだけ残ると、縁が宙に浮く）
    if (bh.r >= C + 8) return true;
    const dx = i % N + 0.5 - C, dy = ((i / N) | 0) + 0.5 - C, a = Math.atan2(dy, dx);
    return Math.sqrt(dx * dx + dy * dy) < bh.r * (1 + 0.25 * Math.sin(3 * a + bh.ph[0]) + 0.12 * Math.sin(7 * a + bh.ph[1]));
  }
  // 穴の絵は、外周の外側のマスにも1マス広げる（天面の縁の画素が宙に残らないように）
  function holeOrEdge(kind, i) {
    if (isHole(kind, i)) return true;
    if (log.inside[i]) return false;
    const x = i % N, y = (i / N) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < N && yy < N && isHole(kind, yy * N + xx)) return true; }
    return false;
  }
  function updatePitMasks(kind) {
    let nOut = 0, nH = 0, hsh = 0;
    for (let i = 0; i < N * N; i++) {
      if (!log.inside[i]) continue;
      if (kind[i] === KIND.OUT) { nOut++; hsh = (hsh * 31 + i) | 0; }
      else if (st.burnHoles && kind[i] === KIND.SLOT && isHole(kind, i)) { nH++; hsh = (hsh * 17 + i) | 0; }
    }
    const hv = st.hgt ? st.hgtVer : 0, sv = st.stH ? st.stHVer : 0;
    if (!nOut && !nH && !hv) { st.pit = null; return ''; }
    const key = `${nOut}:${nH}:${hsh}:${hv}:${sv}`;
    if (st.pit && st.pit.key === key) return key;
    // 燃え抜けが少しずつ増えるだけのときは、0.3秒に1回だけ作り直す（崩れたときはすぐ）
    const tnow = performance.now();
    if (st.pit && st.pit.nOut === nOut && tnow - st.pit.t < 150) return st.pit.key;
    const pit = st.pit || { solid: maskCanvas(), rim: maskCanvas(), hole: maskCanvas(), tints: [], rims: [], caps: [] };
    if (!pit.tints.length) for (let k = 0; k < LV; k++) { pit.tints.push(maskCanvas()); pit.rims.push(maskCanvas()); pit.caps.push(maskCanvas()); }
    if (st.stH && !pit.sT) { pit.sT = []; pit.sR = []; pit.sC = []; for (let k = 0; k < LV; k++) { pit.sT.push(maskCanvas()); pit.sR.push(maskCanvas()); pit.sC.push(maskCanvas()); } }
    pit.key = key; pit.nOut = nOut; pit.t = tnow;
    const mk = (cv, fn, rgb) => {
      const x = cv.getContext('2d'), img = x.createImageData(N, N), d = img.data;
      for (let i = 0; i < N * N; i++) if (fn(i)) { const c = typeof rgb === 'function' ? rgb(i) : rgb; d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255; }
      x.putImageData(img, 0, 0);
    };
    // 修正⑭：台座のマスごとの高さ（灰になって沈む）。上面は灰の粉（マスごとに明るさのまだら、ときどき黒い炭）
    if (st.stH) {
      const SH = st.stH;
      for (let k = 0; k < LV; k++) {
        const lo = k / LV, hi = (k + 1) / LV;
        mk(pit.sT[k], (i) => log.inside[i] && SH[i] > lo + 1e-4, [30 + k * 2, 21 + k, 16]);
        mk(pit.sR[k], (i) => RING[i] && SH[i] > lo + 1e-4, [0, 0, 0]);
        mk(pit.sC[k], (i) => log.inside[i] && SH[i] > lo + 1e-4 && SH[i] <= hi + 1e-4, (i) => {
          const h = hashf(i * 1.7 + k), ash = 1 - SH[i];
          if (h < 0.12 + 0.2 * (1 - ash)) return [26, 18, 14];
          const v = 92 + ash * 58 + h * 42;
          return [v + 6, v, v - 8];
        });
      }
    }
    const solid = (i) => log.inside[i] && kind[i] !== KIND.OUT && kind[i] !== KIND.SLOT;
    const H = st.hgt;
    const hOf = (i) => H ? H[i] : 1;
    mk(pit.solid, solid, [0, 0, 0]);
    mk(pit.rim, (i) => RING[i] && solid(i), [0, 0, 0]);
    // 天面の穴：崩れた所・燃え抜けた所・上が欠けて低くなった所
    // 修正⑮：丸太の外側（樹皮の縁）も、となりの壁が無くなった所は一緒に抜く（縁だけが宙に残らないように）
    const holeIn = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) if (log.inside[i] && (holeOrEdge(kind, i) || (solid(i) && hOf(i) < 0.999))) holeIn[i] = 1;
    // 外側のマスは、近く（2マス）に立っている壁があるときだけ縁を残す
    const holeAt = (i) => {
      if (holeIn[i]) return true;
      if (log.inside[i]) return false;
      const x = i % N, y = (i / N) | 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
        const j = yy * N + xx; if (log.inside[j] && !holeIn[j]) return false;
      }
      return true;
    };
    mk(pit.hole, holeAt, [0, 0, 0]);
    // テスト用：外側の縁のうち、立っている壁がないのに残っているマスの数（0のはず）
    { let left = 0, any = false; for (let i = 0; i < N * N; i++) if (log.inside[i] && !holeIn[i]) { any = true; break; } if (!any) for (let i = 0; i < N * N; i++) if (!log.inside[i] && !holeAt(i)) left++; st.rimLeft = left; }
    // 修正⑬：壁はマスごとの高さまで積む。高さを LV 段に分け、段ごとの絵を作る（下ほど熾火に照らされて赤く、上は黒い）
    for (let k = 0; k < LV; k++) {
      const lo = k / LV, c = WALL_TINT[k];
      mk(pit.tints[k], (i) => solid(i) && hOf(i) > lo + 1e-4, c);
      mk(pit.rims[k], (i) => RING[i] && solid(i) && hOf(i) > lo + 1e-4, [0, 0, 0]);
      // 欠けた上面（この段で止まっているマス）：焦げに白い灰
      mk(pit.caps[k], (i) => solid(i) && hOf(i) < 0.999 && hOf(i) > lo + 1e-4 && hOf(i) <= (k + 1) / LV + 1e-4, k % 2 ? [112, 104, 96] : [70, 58, 50]);
    }
    st.pit = pit;
    return key;
  }
  // 格子の絵を、天面から dy 下げた高さに描く
  function gridAt(ctx, f, img, dy) {
    ctx.save(); ctx.translate(st.cx, f.topY + dy); ctx.scale(1, f.k); ctx.translate(-C * st.s, -C * st.s);
    ctx.imageSmoothingEnabled = true; ctx.drawImage(img, 0, 0, N * st.s, N * st.s); ctx.restore();
  }
  // 地面・台座の切り株（側面と上面）を側面の絵に、残ったくさびの壁と外の樹皮を壁の絵に作る
  function buildPit(f, mouths, depthH) {
    if (!st.barkCv) buildBark();
    // 台座が燃えて沈むときは buildStump（修正⑭：マスごとの高さ）。ここでは、もとの高さの台座を描く
    const D = f.hb * depthH, s = st.s, pit = st.pit;
    const Dw = f.hb * depthH;   // 壁の高さ（天面から台座の上まで）
    st.pitD = D;
    const c = st.sideCv, main = c.getContext('2d');
    main.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    main.clearRect(0, 0, st.W, st.H);
    groundBase(main, f);
    const gyy = f.topY + f.hb + (st.standH || 0) * f.obl, gr = R * s * 2.7 * Math.max(0.2, f.k * 0.9);
    st.sideBox = { y0: Math.max(0, f.topY - R * s * f.k - 2), y1: Math.min(st.H, gyy + gr + 2) };
    if (f.hb < 0.5) return;
    const tc = st.tmpCv, ctx = tc.getContext('2d');
    if (st.stH && pit.sT) { buildStump(main, f, Dw); buildWalls(f, mouths, Dw, Dw); return; }
    // 切り株の側面（樹皮）
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, tc.width, tc.height);
    ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0); ctx.fillStyle = '#000';
    const moundPath = (c2, dy) => { c2.save(); c2.translate(st.cx, f.topY + dy); c2.scale(1, f.k); c2.translate(-C * s, -C * s); logPath(c2, def, s); c2.restore(); };
    const shape = (dy) => { moundPath(ctx, dy); ctx.fill(); };
    shape(D); shape(f.hb);
    const e = extremes(f.k);
    ctx.beginPath();
    ctx.moveTo(st.cx + e.L.x * s, f.topY + D + e.L.y * s); ctx.lineTo(st.cx + e.R.x * s, f.topY + D + e.R.y * s);
    ctx.lineTo(st.cx + e.R.x * s, f.topY + f.hb + e.R.y * s); ctx.lineTo(st.cx + e.L.x * s, f.topY + f.hb + e.L.y * s);
    ctx.closePath(); ctx.fill();
    ctx.globalCompositeOperation = 'source-in';
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(st.barkCv, 0, 0); ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    // 切り株の上面：焦げた木口に灰
    ctx.globalCompositeOperation = 'source-over';
    moundPath(ctx, D);
    const g0 = ctx.createRadialGradient(st.cx, f.topY + D, 0, st.cx, f.topY + D, R * s);
    g0.addColorStop(0, '#2a1810'); g0.addColorStop(0.6, '#1e140e'); g0.addColorStop(1, '#171009');
    ctx.fillStyle = g0; ctx.fill();
    ctx.save(); ctx.clip();
    for (let j = 0; j < 140; j++) {   // 灰と炭の粒
      const a = hashf(j * 3.1) * 6.283, r = Math.sqrt(hashf(j * 7.7)) * R * s;
      ctx.fillStyle = hashf(j * 1.3) > 0.6 ? 'rgba(200,192,182,.35)' : 'rgba(8,6,5,.5)';
      ctx.fillRect(st.cx + Math.cos(a) * r, f.topY + D + Math.sin(a) * r * f.k, s * (0.5 + hashf(j) * 1.2), s * 0.4);
    }
    ctx.restore();
    main.setTransform(1, 0, 0, 1, 0, 0); main.drawImage(tc, 0, 0);
    buildWalls(f, mouths, D, Dw);
  }
  // 修正⑭：沈んでいく台座を、マスごとの高さで積み上げる（下から：焦げ色 → 段ごとの上面に灰の粉、手前の外周は焦げた樹皮）
  function buildStump(main, f, Dw) {
    const pit = st.pit, s = st.s, SH = st.stH, Hb = Math.max(1, f.hb - Dw);
    let sum = 0, n = 0; for (let i = 0; i < N * N; i++) if (log.inside[i]) { sum += SH[i]; n++; }
    const avg = n ? sum / n : 0, sunk = 1 - avg;
    st.pitD = f.hb - Hb * avg; st.pitDw = Dw;
    const tc = st.tmpCv, ctx = tc.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, tc.width, tc.height); ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    const step = 1.5, kAt = (d) => Math.min(LV - 1, Math.floor(((f.hb - d) / Hb) * LV));
    // 外周の樹皮（焦げ具合は沈んだ量で）
    for (let d = f.hb; d >= Dw; d -= step) gridAt(ctx, f, pit.sR[kAt(d)], d);
    ctx.globalCompositeOperation = 'source-in';
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(st.barkCv, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(14,9,6,${0.55 + 0.4 * Math.min(1, sunk * 2)})`; ctx.fillRect(0, 0, tc.width, tc.height);
    if (sunk > 0.4) { ctx.fillStyle = `rgba(150,142,132,${0.6 * (sunk - 0.4)})`; ctx.fillRect(0, 0, tc.width, tc.height); }
    ctx.globalCompositeOperation = 'destination-over'; ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    // 中身（焦げ色）と段ごとの上面（灰の粉）。樹皮の後ろに重ねる
    const lay = st.layCv || (st.layCv = document.createElement('canvas'));
    if (lay.width !== tc.width || lay.height !== tc.height) { lay.width = tc.width; lay.height = tc.height; }
    const lx = lay.getContext('2d');
    lx.setTransform(1, 0, 0, 1, 0, 0); lx.clearRect(0, 0, lay.width, lay.height); lx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    let lastK = -1;
    for (let d = f.hb; d >= Dw - 0.01; d -= step) {
      const k = kAt(d);
      if (lastK >= 0 && k !== lastK) gridAt(lx, f, pit.sC[lastK], d + step);
      gridAt(lx, f, pit.sT[k], d); lastK = k;
    }
    gridAt(lx, f, pit.sC[LV - 1], Dw);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over';
    // 樹皮は外周だけ見えればよいので、中身の上に樹皮を重ねる（樹皮のある画素だけ）
    lx.setTransform(1, 0, 0, 1, 0, 0); lx.drawImage(tc, 0, 0);
    main.setTransform(1, 0, 0, 1, 0, 0); main.drawImage(lay, 0, 0);
  }
  function buildWalls(f, mouths, D, Dw) {
    const pit = st.pit, s = st.s, c = st.sideCv;
    const tc = st.tmpCv, ctx = tc.getContext('2d');
    // 壁の絵：残ったくさびを切り株の上から天面まで積み上げる（暗い焦げ色）→ 手前の外周には樹皮
    const wv = st.wallsCv || (st.wallsCv = document.createElement('canvas'));
    if (wv.width !== c.width || wv.height !== c.height) { wv.width = c.width; wv.height = c.height; }
    const w = wv.getContext('2d');
    w.setTransform(1, 0, 0, 1, 0, 0); w.clearRect(0, 0, wv.width, wv.height); w.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    const step = 1.5;
    const lvAt = (d) => Math.min(LV - 1, Math.floor((1 - d / Math.max(1, Dw)) * LV));
    let lastK = -1;
    for (let d = D; d >= 0; d -= step) {
      const k = d > Dw ? 0 : lvAt(d);
      if (lastK >= 0 && k !== lastK) gridAt(w, f, pit.caps[lastK], d + step);   // ひとつ下の段で止まったマスの上面
      gridAt(w, f, pit.tints[k], d); lastK = k;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, tc.width, tc.height); ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    for (let d = D; d >= 0; d -= step) gridAt(ctx, f, pit.rims[d > Dw ? 0 : lvAt(d)], d);
    ctx.globalCompositeOperation = 'source-in';
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(st.barkCv, 0, 0); ctx.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = 'rgba(8,5,3,.92)';
    for (const m of mouths) { const p = toScreen(f, m.x, m.y); ctx.fillRect(p.x - s * m.w / 2, p.y, s * m.w, Dw); }
    ctx.globalCompositeOperation = 'source-over';
    w.setTransform(1, 0, 0, 1, 0, 0); w.drawImage(tc, 0, 0);
  }
  function hashf(x) { const v = Math.sin(x * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }
  // 切り株の上の熾火の明るさ（毎フレーム）と、中へ倒れた塊
  function drawPitFloor(ctx, f, glow, now) {
    if (!st.pit || f.hb < 0.5) return;
    const D = st.pitD || 0, s = st.s;
    ctx.save();
    ctx.translate(st.cx, f.topY + D); ctx.scale(1, f.k);
    ctx.beginPath(); ctx.arc(0, 0, R * s * 0.98, 0, 6.283); ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    const fl = 0.85 + 0.15 * Math.sin(now * 2.1) * Math.sin(now * 1.3);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R * s * 0.9);
    g.addColorStop(0, `rgba(255,110,40,${0.42 * glow * fl})`); g.addColorStop(0.5, `rgba(220,70,20,${0.22 * glow * fl})`); g.addColorStop(1, 'rgba(160,40,10,0)');
    ctx.fillStyle = g; ctx.fillRect(-R * s, -R * s, R * s * 2, R * s * 2);
    // 修正⑬：灰の間に点々と残る熾火（ゆっくり明滅）
    for (let j = 0; j < 46; j++) {
      const a = hashf(j * 5.3) * 6.283, r = Math.sqrt(hashf(j * 2.9)) * R * s * 0.85, ph = hashf(j * 8.1) * 6.283;
      const al = glow * (0.35 + 0.35 * Math.sin(now * (0.8 + hashf(j) * 1.6) + ph));
      if (al <= 0.02) continue;
      const rr = s * (0.5 + hashf(j * 4.4) * 1.3);
      const gg = ctx.createRadialGradient(Math.cos(a) * r, Math.sin(a) * r, 0, Math.cos(a) * r, Math.sin(a) * r, rr * 2.2);
      gg.addColorStop(0, `rgba(255,150,60,${al})`); gg.addColorStop(0.4, `rgba(230,70,20,${al * 0.6})`); gg.addColorStop(1, 'rgba(160,30,10,0)');
      ctx.fillStyle = gg; ctx.fillRect(Math.cos(a) * r - rr * 2.2, Math.sin(a) * r - rr * 2.2, rr * 4.4, rr * 4.4);
    }
    ctx.restore();
    if (!st.stH) for (const c of st.chunks) if (c.inward) drawChunk(ctx, st.cx - c.ux * R * s * 0.2, f.topY + D - c.uy * R * s * f.k * 0.2, c, now, 0.7);
  }
  function drawWalls(ctx) {
    if (!st.pit || !st.wallsCv) return;
    const b = st.sideBox || { y0: 0, y1: st.H }, d = st.dpr;
    const sy = Math.floor(b.y0 * d), sh = Math.max(1, Math.ceil((b.y1 - b.y0) * d));
    ctx.drawImage(st.wallsCv, 0, sy, st.wallsCv.width, sh, 0, sy / d, st.W, sh / d);
  }

  // 作り置いた地面と側面を画面に写す（描いた範囲だけ）
  function drawSide(ctx) {
    const b = st.sideBox || { y0: 0, y1: st.H }, d = st.dpr;
    const sy = Math.floor(b.y0 * d), sh = Math.max(1, Math.ceil((b.y1 - b.y0) * d));
    ctx.drawImage(st.sideCv, 0, sy, st.sideCv.width, sh, 0, sy / d, st.W, sh / d);
  }

  // 地面の土と接地の影（動かない部分。側面の帯と一緒に作り置く）
  // 修正⑭：焚き火シート・焚き火台（低い鉄の台）・足もと。丸太は台の鉄板の上にのる
  const PLATE_R = 1.36;   // 鉄板の半径（丸太の半径に対する倍率）
  function groundBase(ctx, f) {
    const py = f.topY + f.hb, rx = RX * st.s, ky = Math.max(0.2, f.k);
    const sh = (st.standH || 0) * f.obl, fy = py + sh;
    ctx.save();
    // 地面のほの暗さ
    ctx.save(); ctx.translate(st.cx, fy); ctx.scale(1, ky);
    const g = ctx.createRadialGradient(0, 0, rx * 0.6, 0, 0, rx * 2.6);   // 円で描いて、縦に k だけ縮める（丸太と同じ見え方）
    g.addColorStop(0, 'rgba(40,30,23,.95)'); g.addColorStop(0.55, 'rgba(28,21,16,.6)'); g.addColorStop(1, 'rgba(22,17,13,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rx * 2.6, 0, 6.283); ctx.fill();
    // 焚き火シート（耐熱の布）：銀ねずの織り目と、ふちの縫い目
    const sr = rx * 1.78;
    ctx.beginPath(); ctx.arc(0, 0, sr, 0, 6.283);
    const sg = ctx.createRadialGradient(-sr * 0.2, -sr * 0.2, 0, 0, 0, sr);
    sg.addColorStop(0, '#7a7672'); sg.addColorStop(0.7, '#5f5b57'); sg.addColorStop(1, '#46423f');
    ctx.fillStyle = sg; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.lineWidth = 1;
    for (let x = -sr; x < sr; x += st.s * 0.9) { ctx.beginPath(); ctx.moveTo(x, -sr); ctx.lineTo(x + sr * 0.3, sr); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(0,0,0,.08)';
    for (let x = -sr; x < sr; x += st.s * 0.9) { ctx.beginPath(); ctx.moveTo(x, -sr); ctx.lineTo(x - sr * 0.3, sr); ctx.stroke(); }
    ctx.restore();
    ctx.setLineDash([st.s * 0.8, st.s * 0.6]); ctx.strokeStyle = 'rgba(30,28,26,.7)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(0, 0, sr * 0.95, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
    // 台の影
    ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.arc(0, 0, rx * PLATE_R * 1.02, 0, 6.283); ctx.fill();
    ctx.restore();
    // 脚（奥→手前）
    const legs = [0.8, 2.35, 3.95, 5.5].map((a) => ({ a, x: st.cx + Math.cos(a) * rx * PLATE_R * 0.86, y: Math.sin(a) * rx * PLATE_R * 0.86 * ky }));
    const drawLeg = (L) => {
      const lw = Math.max(2, st.s * 1.1), top = py + L.y, bot = fy + L.y * 0.95;
      const lg = ctx.createLinearGradient(L.x - lw, 0, L.x + lw, 0);
      lg.addColorStop(0, '#1b1a19'); lg.addColorStop(0.5, '#3c3a37'); lg.addColorStop(1, '#151413');
      ctx.fillStyle = lg; ctx.fillRect(L.x - lw / 2, top, lw, Math.max(0, bot - top));
      ctx.fillStyle = '#111'; ctx.fillRect(L.x - lw * 0.8, bot - 1.5, lw * 1.6, 2.5);
    };
    legs.filter((L) => L.y < 0).forEach(drawLeg);
    legs.filter((L) => L.y >= 0).forEach(drawLeg);
    // 鉄板：厚みと縁、熱で青や茶に焼けた色
    ctx.save(); ctx.translate(st.cx, py); ctx.scale(1, ky);
    const pr = rx * PLATE_R, th = Math.max(2, st.s * 0.9) / ky;
    ctx.fillStyle = '#121110'; ctx.beginPath(); ctx.arc(0, th, pr, 0, 6.283); ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, pr, 0, 6.283);
    const pg = ctx.createRadialGradient(-pr * 0.3, -pr * 0.25, pr * 0.1, 0, 0, pr);
    pg.addColorStop(0, '#46413d'); pg.addColorStop(0.55, '#2f2c2a'); pg.addColorStop(0.85, '#3b332e'); pg.addColorStop(1, '#24211f');
    ctx.fillStyle = pg; ctx.fill();
    ctx.strokeStyle = 'rgba(150,140,130,.35)'; ctx.lineWidth = 1.2 / ky; ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.beginPath(); ctx.arc(0, 0, pr * 0.93, 0, 6.283); ctx.stroke();
    // 丸太の影
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.beginPath(); ctx.ellipse(0, 0, rx * 1.04, RY * st.s * 1.04, 0, 0, 6.283); ctx.fill();
    ctx.restore();
    ctx.restore();
  }
  // 修正⑭：消火用の水を入れたバケツ（シートの左手前）。water：水の残り（0〜1）
  // 地面：火の照り返し（毎フレーム）
  function drawGround(ctx, f, power) {
    const gy = f.topY + f.hb;   // 鉄板の高さ（火の照り返しは台とシートに）
    const rx = RX * st.s;
    ctx.save();
    ctx.translate(st.cx, gy);
    ctx.scale(1, Math.max(0.2, f.k * 0.9));
    if (power > 1) {
      const a = Math.min(0.5, power / 160);
      const e = ctx.createRadialGradient(0, 0, rx * 0.5, 0, 0, rx * 2.2);
      e.addColorStop(0, `rgba(255,110,40,${a})`); e.addColorStop(1, 'rgba(255,110,40,0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = e; ctx.beginPath(); ctx.arc(0, 0, rx * 2.2, 0, 6.283); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
  }

  // 輪郭：ブロックの縁（隣が同じブロックでない辺）を道にする
  function blockOutline(ctx, sim, test, f, jitter) {
    const bid = sim.tp.blockId, kind = sim.kind;
    const s = st.s;
    let any = false;
    ctx.save();
    ctx.translate(st.cx + jitter, f.topY); ctx.scale(1, f.k); ctx.translate(-C * s, -C * s);
    ctx.beginPath();
    for (let i = 0; i < N * N; i++) {
      const q = bid[i]; if (q < 0) continue;
      const kk = kind[i]; if (kk === KIND.SLOT || kk === KIND.OUT) continue;
      if (!test(q)) continue;
      any = true;
      const x = i % N, y = (i / N) | 0;
      const same = (j) => j >= 0 && j < N * N && bid[j] === q && kind[j] !== KIND.SLOT && kind[j] !== KIND.OUT;
      if (y === 0 || !same(i - N)) { ctx.moveTo(x * s, y * s); ctx.lineTo((x + 1) * s, y * s); }
      if (y === N - 1 || !same(i + N)) { ctx.moveTo(x * s, (y + 1) * s); ctx.lineTo((x + 1) * s, (y + 1) * s); }
      if (x === 0 || !same(i - 1)) { ctx.moveTo(x * s, y * s); ctx.lineTo(x * s, (y + 1) * s); }
      if (x === N - 1 || !same(i + 1)) { ctx.moveTo((x + 1) * s, y * s); ctx.lineTo((x + 1) * s, (y + 1) * s); }
    }
    ctx.restore();
    return any;
  }

  // 崩れたブロックの絵を、直前の天面から切り出す
  function startFall(ev, f) {
    const cells = ev.cells; if (!cells || !cells.length) return;
    let x0 = N, y0 = N, x1 = 0, y1 = 0;
    for (const i of cells) { const x = i % N, y = (i / N) | 0; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    const S = st.topCv.width / N;
    const w = (x1 - x0 + 1), h = (y1 - y0 + 1);
    const spr = document.createElement('canvas');
    spr.width = Math.max(1, Math.round(w * S)); spr.height = Math.max(1, Math.round(h * S));
    const sc = spr.getContext('2d');
    sc.drawImage(st.topCv, x0 * S, y0 * S, w * S, h * S, 0, 0, spr.width, spr.height);
    sc.globalCompositeOperation = 'destination-in';
    sc.fillStyle = '#000';
    // マスの形を1つの道にまとめて、1回で切り抜く（1マスずつ切り抜くと、前のマスが消える）
    sc.beginPath();
    for (const i of cells) { const x = i % N - x0, y = ((i / N) | 0) - y0; sc.rect(x * S - 0.5, y * S - 0.5, S + 1, S + 1); }
    sc.fill();
    // 側面用の暗い写し（厚みとして下へ重ねる）
    const dark = document.createElement('canvas'); dark.width = spr.width; dark.height = spr.height;
    const dc = dark.getContext('2d'); dc.drawImage(spr, 0, 0); dc.globalCompositeOperation = 'source-atop'; dc.fillStyle = 'rgba(36,24,16,.92)'; dc.fillRect(0, 0, dark.width, dark.height);
    // 倒れる向き：中心から見たブロックの重心の向き
    const sg = ev.inward ? -1 : 1;   // 修正⑫：中へ倒れることもある
    const dx = ev.gx - C, dy = ev.gy - C, L = Math.sqrt(dx * dx + dy * dy) || 1;
    // 修正⑰：落ちる時間は高さに合わせる。かけらは落ちる高さで0.22〜0.4秒、壁が倒れるのは0.5秒（軸まわりに倒れるぶん長い）
    const hb = f && f.hb ? f.hb : st.s * 20, fallH = ev.crumb ? Math.max(0, (ev.inward ? (st.pitD || hb * 0.6) : hb) - (ev.top || 0)) : 0;
    const dur = ev.crumb ? 0.22 + 0.18 * Math.min(1, fallH / hb) : 0.5;
    st.falling.push({ spr, dark, gx0: x0, gy0: y0, w, h, ux: sg * dx / L, uy: sg * dy / L, t: -(ev.delay || 0), dur, n: cells.length, thick: ev.thick || 0, inward: !!ev.inward, top: ev.top || 0, crumb: !!ev.crumb, tongs: !!ev.tongs, bo: !!ev.bo, lean: ev.lean || 0 });
  }

  // 段階B：傾くブロック。天面の絵を切り出し、外へ少しずつずらす。ずれた跡には根もとの割れ目の赤い光が見える
  function tiltSprite(tl) {
    const S = st.topCv.width / N, sc = tl.spr.getContext('2d');
    sc.globalCompositeOperation = 'source-over'; sc.clearRect(0, 0, tl.spr.width, tl.spr.height);
    sc.drawImage(st.topCv, tl.x0 * S, tl.y0 * S, tl.w * S, tl.h * S, 0, 0, tl.spr.width, tl.spr.height);
    sc.globalCompositeOperation = 'destination-in'; sc.fill(tl.path);
    tl.built = performance.now();
  }
  function startTilt(ev) {
    const cells = ev.cells; if (!cells || !cells.length) return;
    let x0 = N, y0 = N, x1 = 0, y1 = 0;
    for (const i of cells) { const x = i % N, y = (i / N) | 0; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    const S = st.topCv.width / N, w = x1 - x0 + 1, h = y1 - y0 + 1;
    const spr = document.createElement('canvas'); spr.width = Math.max(1, Math.round(w * S)); spr.height = Math.max(1, Math.round(h * S));
    const path = new Path2D();
    for (const i of cells) { const x = i % N - x0, y = ((i / N) | 0) - y0; path.rect(x * S - 0.5, y * S - 0.5, S + 1, S + 1); }
    // 割れ目の光（ブロックの形を熾火の色で塗った絵）
    const glow = document.createElement('canvas'); glow.width = spr.width; glow.height = spr.height;
    const gc = glow.getContext('2d'); gc.fillStyle = '#ff5a1e'; gc.fill(path);
    gc.globalCompositeOperation = 'source-atop'; gc.fillStyle = 'rgba(255,200,90,.55)'; gc.fillRect(0, glow.height * 0.35, glow.width, glow.height * 0.3);
    const dx = ev.gx - C, dy = ev.gy - C, L = Math.sqrt(dx * dx + dy * dy) || 1;
    const tl = { cells: new Set(cells), x0, y0, w, h, spr, glow, path, ux: dx / L, uy: dy / L, t0: ev.t, until: ev.until, built: 0, gx: ev.gx, gy: ev.gy };
    tiltSprite(tl);
    st.tilts.push(tl);
    return tl;
  }
  function stopTilt(cells) {
    if (!cells) { st.tilts.length = 0; return; }
    for (let j = st.tilts.length - 1; j >= 0; j--) { const tl = st.tilts[j]; if (cells.some(i => tl.cells.has(i))) st.tilts.splice(j, 1); }
  }
  // 傾き具合（0〜1、終わり近くで速まる）
  function tiltEase(p) { p = Math.max(0, Math.min(1, p)); return p * p * (0.35 + 0.65 * p); }
  function tiltShift(tl, simT) { return st.s * 1.3 * tiltEase((simT - tl.t0) / Math.max(0.001, tl.until - tl.t0)); }
  function drawTilts(ctx, f, simT, now, still) {
    if (!st.tilts.length) return;
    const S = st.topCv.width / N, pn = performance.now();
    for (const tl of st.tilts) {
      const p = Math.max(0, Math.min(1, (simT - tl.t0) / Math.max(0.001, tl.until - tl.t0)));
      if (pn - tl.built > 700) tiltSprite(tl);
      const p0 = toScreen(f, tl.x0 + tl.w / 2, tl.y0 + tl.h / 2);
      const bw = tl.w * st.s, bh = tl.h * st.s * f.k, bx = p0.x - bw / 2, by = p0.y - bh / 2;
      // 割れ目の光：だんだん強く、明滅も速くなる
      const flick = 0.75 + 0.25 * Math.sin(now * (5 + 9 * p));
      ctx.save();
      ctx.globalAlpha = Math.min(1, (0.25 + 0.75 * p) * flick);
      ctx.drawImage(tl.glow, bx, by, bw, bh);
      ctx.restore();
      if (still) { ctx.save(); ctx.globalAlpha = 0.25 + 0.35 * p; ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(tl.glow, bx, by, bw, bh); ctx.restore(); continue; }
      // 外へずれ、外側の縁を軸にわずかに回る（最後に約2.5°）
      const sh = tiltShift(tl, simT), ang = 0.0436 * tiltEase(p) * tl.ux;
      ctx.save();
      ctx.translate(p0.x + tl.ux * sh, p0.y + tl.uy * sh * f.k);
      ctx.rotate(ang);
      ctx.drawImage(tl.spr, -bw / 2, -bh / 2, bw, bh);
      ctx.restore();
    }
    void S;
  }
  // 火ばさみ（段階B）：右から伸びて、傾いた壁の上端をつかみ、中心へ引き倒して戻る
  function drawTongs(ctx, f, tg) {
    const T1 = 0.25, T2 = 0.35, T3 = 0.8, T4 = 1.1, t = tg.t;
    if (t >= T4) return false;
    const ease = (u) => 1 - (1 - u) * (1 - u);
    const grip = toScreen(f, tg.gx + tg.ux * 3, tg.gy + tg.uy * 3), cen = toScreen(f, C, C);
    const home = { x: st.W + st.s * 4, y: Math.max(-st.s * 10, grip.y - (st.W - grip.x) * 0.95) };   // 右上から斜めに差し入れる
    let tip, open;
    if (t < T1) { const u = ease(t / T1); tip = { x: home.x + (grip.x - home.x) * u, y: home.y + (grip.y - home.y) * u }; open = 1; }
    else if (t < T2) { tip = grip; open = 1 - (t - T1) / (T2 - T1); }
    else if (t < T3) { const u = ease((t - T2) / (T3 - T2)); tip = { x: grip.x + (cen.x - grip.x) * 0.45 * u, y: grip.y + (cen.y - grip.y) * 0.45 * u + (st.pitD || 0) * 0.5 * u }; open = 0; }
    else { const u = (t - T3) / (T4 - T3), from = { x: grip.x + (cen.x - grip.x) * 0.45, y: grip.y + (cen.y - grip.y) * 0.45 + (st.pitD || 0) * 0.5 }; tip = { x: from.x + (home.x - from.x) * u * u, y: from.y + (home.y - from.y) * u * u }; open = Math.min(1, u * 3); }
    // 2本の鉄の腕：持ち手側は1本にそろい、先から4割の所の留め具で開閉する。先は内向きに曲がった爪
    const dx = tip.x - home.x, dy = tip.y - home.y, L = Math.sqrt(dx * dx + dy * dy) || 1, ax = dx / L, ay = dy / L, nx = -ay, ny = ax;
    const len = Math.min(L, st.s * 46), hinge = { x: tip.x - ax * len * 0.42, y: tip.y - ay * len * 0.42 };
    const gap = st.s * (0.5 + 2.8 * open), wd = Math.max(2.2, st.s * 0.95);
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const arm = (side, col, w, off) => {
      const ex = tip.x + nx * gap * side, ey = tip.y + ny * gap * side;
      ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
      ctx.moveTo(home.x + off, home.y + off * 1.6); ctx.lineTo(hinge.x + nx * side * st.s * 0.35 + off, hinge.y + ny * side * st.s * 0.35 + off * 1.6); ctx.lineTo(ex + off, ey + off * 1.6);
      ctx.lineTo(ex - nx * side * st.s * 1.1 + ax * st.s * 0.9 + off, ey - ny * side * st.s * 1.1 + ay * st.s * 0.9 + off * 1.6);   // 爪
      ctx.stroke();
    };
    for (const side of [-1, 1]) arm(side, 'rgba(0,0,0,.4)', wd * 1.3, 2.5);           // 影
    for (const side of [-1, 1]) arm(side, '#34302c', wd, 0);
    for (const side of [-1, 1]) arm(side, 'rgba(220,210,196,.5)', Math.max(1, wd * 0.3), -0.6);   // 鉄の照り
    ctx.fillStyle = '#5c5650'; ctx.beginPath(); ctx.arc(hinge.x, hinge.y, wd * 1.1, 0, 6.283); ctx.fill();   // 留め具
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 + 0.3 * (1 - open);
    ctx.fillStyle = '#ff5a1e'; ctx.beginPath(); ctx.arc(tip.x, tip.y, st.s * 1.6, 0, 6.283); ctx.fill();     // 先の赤黒い焼け
    ctx.restore();
    return true;
  }

  // 崩れる動き（0.5秒で 0→80°、だんだん速く）と地面の塊。dt は実時間、gdt はゲーム秒
  function stepFalls(dt, gdt, onLand) {
    for (let j = st.falling.length - 1; j >= 0; j--) {
      const fa = st.falling[j];
      fa.t += dt;
      if (fa.t >= (fa.dur || 0.5)) {
        st.falling.splice(j, 1);
        if (fa.crumb && fa.n < 40) st.chunks.push({ ux: fa.ux, uy: fa.uy, n: Math.max(2, fa.n * 0.5), age: 0, seed: Math.random() * 6.28, inward: fa.inward, spread: 0.6 + Math.random() * 0.8 });
        else {
          // 修正⑰：炭はもろいので、大きな塊は着地で割れて、熾火のかけら数個になる（一部は灰になって舞う）
          const k = Math.max(2, Math.min(6, Math.round(Math.sqrt(fa.n) / 3))), a0 = Math.atan2(fa.uy, fa.ux);
          for (let m = 0; m < k; m++) {
            const a = a0 + (Math.random() - 0.5) * 0.7;
            st.chunks.push({ ux: Math.cos(a), uy: Math.sin(a), n: Math.max(2, fa.n * 0.6 / k * (0.5 + Math.random())), age: Math.random() * 6, seed: Math.random() * 6.28, inward: fa.inward, spread: 0.5 + Math.random() * 1.2 });
          }
        }
        while (st.chunks.length > 90) st.chunks.shift();
        onLand(fa);
      }
    }
    for (let j = st.chunks.length - 1; j >= 0; j--) { st.chunks[j].age += gdt; if (st.chunks[j].age > 90) st.chunks.splice(j, 1); }
  }
  function drawFalls(ctx, f) {
    for (const fa of st.falling) {
      if (fa.crumb) { drawCrumb(ctx, f, fa); continue; }
      // 段階B：火ばさみでつかむまでは、傾いた姿のまま待つ（t < 0）
      const u = Math.min(1, Math.max(0, fa.t) / (fa.dur || 0.5)), ang = (80 * Math.PI / 180) * u * u;
      // 外側の下の縁を軸に倒す：画面の上では、横向きは回転、前後は縦に倒れ込む
      const p0 = toScreen(f, fa.gx0 + fa.w / 2, fa.gy0 + fa.h / 2);
      const piv = { x: p0.x + fa.ux * fa.w * st.s * 0.5, y: f.topY + f.hb + (fa.gy0 + fa.h / 2 - C) * st.s * f.k * 0.3 };
      ctx.save();
      ctx.translate(piv.x, piv.y);
      ctx.rotate(ang * fa.ux);
      ctx.translate(-piv.x, -piv.y);
      const drop = (fa.inward ? (st.pitD || f.hb * 0.6) * 0.8 : f.hb) * u * u * (0.5 + 0.5 * Math.abs(fa.uy));
      ctx.translate(fa.ux * u * u * st.s * 6, drop * 0.6);
      if (fa.lean && u === 0) ctx.translate(-fa.ux * fa.lean, -fa.uy * fa.lean * f.k);   // 傾いていた分（外向きのずれ）
      const bx = p0.x - fa.w * st.s / 2, by = p0.y - fa.h * st.s * f.k / 2, bw = fa.w * st.s, bh = fa.h * st.s * f.k * (1 - 0.4 * u * Math.abs(fa.uy));
      // 厚み（台座の上までの高さ）を暗い写しで描いてから、天面を載せる
      const thick = fa.thick || st.pitD || f.hb * 0.55;   // 修正⑫：くさびの高さ（切り株の上から天面まで）。修正⑬：かけらは欠けた厚さだけ
      for (let d = thick; d > 0; d -= 2.5) ctx.drawImage(fa.dark, bx, by + d, bw, bh);
      ctx.drawImage(fa.spr, bx, by, bw, bh);
      ctx.restore();
    }
  }
  // 修正⑬：かけらは、欠けた所から外（または中）へ転がり落ちる
  function drawCrumb(ctx, f, fa) {
    const u = Math.min(1, Math.max(0, fa.t) / (fa.dur || 0.5)), e = u * u;
    const p0 = toScreen(f, fa.gx0 + fa.w / 2, fa.gy0 + fa.h / 2);
    const startY = p0.y + (fa.top || 0);
    const endY = fa.inward ? f.topY + (st.pitD || f.hb * 0.6) + (fa.gy0 + fa.h / 2 - C) * st.s * f.k * 0.4 : f.topY + f.hb + (fa.gy0 + fa.h / 2 - C) * st.s * f.k * 0.35 + st.s * 3;
    const x = p0.x + fa.ux * st.s * (fa.inward ? 3 : 9) * u, y = startY + (endY - startY) * e;
    const bw = fa.w * st.s, bh = fa.h * st.s * f.k;
    ctx.save(); ctx.translate(x, y); ctx.rotate(fa.ux * u * 1.6 + fa.uy * u * 0.6);
    const thick = fa.thick || st.s * 2;
    for (let d = thick; d > 0; d -= 2) ctx.drawImage(fa.dark, -bw / 2, -bh / 2 + d, bw, bh);
    ctx.drawImage(fa.spr, -bw / 2, -bh / 2, bw, bh);
    ctx.restore();
  }
  function drawChunks(ctx, f, now) {
    const gy = f.topY + f.hb, rx = R * st.s;
    for (const c of st.chunks) {
      if (c.inward) continue;
      const d = Math.min(rx * (PLATE_R - 0.08), rx * (1.02 + 0.12 * (c.spread || 1)) + Math.sqrt(c.n) * st.s * 0.6);   // 修正⑭：台の鉄板の上に落ちる
      drawChunk(ctx, st.cx + c.ux * d, gy + c.uy * d * f.k * 0.9, c, now, 1);
    }
  }
  function drawChunk(ctx, x, y, c, now, sc) {
    {
      const size = Math.sqrt(c.n) * st.s * 0.9 * sc;
      const life = Math.min(1, c.age / 90);
      const pulse = 0.5 + 0.5 * Math.sin(now * 1.6 + c.seed);
      ctx.save();
      ctx.translate(x, y); ctx.scale(1, 0.55);
      // 暗い赤でゆっくり明滅し、灰に変わる
      const r = Math.round(90 + 60 * pulse * (1 - life)), g = Math.round(24 + 10 * pulse * (1 - life) + 40 * life), b = Math.round(12 + 48 * life);
      const grd = ctx.createRadialGradient(0, 0, 0, 0, 0, size);
      grd.addColorStop(0, `rgba(${r},${g},${b},${0.95 - 0.5 * life})`); grd.addColorStop(0.7, `rgba(${Math.round(r * 0.4)},${Math.round(g * 0.5)},${b},${0.8 - 0.5 * life})`); grd.addColorStop(1, 'rgba(20,14,10,0)');
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(0, 0, size, 0, 6.283); ctx.fill();
      ctx.restore();
    }
  }

  // 炎の立ちのぼる光：にじみの画像を上へずらしながら重ねる
  // 炎の立ちのぼる光：にじみの画像を上へずらしながら3枚重ねる。
  // 大きな面に加算で何度も描くと重いので、同じ形を小さな画像（幅72）に描いてから1回だけ拡大する
  const plumeCv = document.createElement('canvas');
  function drawPlume(ctx, f, field, power) {
    if (power < 2) return;
    const a = Math.min(0.42, 0.07 + power / 240);
    const sz = N * st.s;
    const liftMax = 3 * st.s * 5 * (0.6 + power / 160);
    const x0 = st.cx - sz * 0.75, x1 = st.cx + sz * 0.75;
    const y0 = f.topY - liftMax - sz * 0.75, y1 = f.topY + sz * f.k * 0.25;
    const q = 72 / (x1 - x0);
    const pw = 72, ph = Math.max(8, Math.round((y1 - y0) * q));
    if (plumeCv.width !== pw || plumeCv.height !== ph) { plumeCv.width = pw; plumeCv.height = ph; }
    const pc = plumeCv.getContext('2d');
    pc.setTransform(1, 0, 0, 1, 0, 0); pc.clearRect(0, 0, pw, ph);
    pc.globalCompositeOperation = 'lighter'; pc.imageSmoothingEnabled = true;
    for (let j = 1; j <= 3; j++) {
      pc.globalAlpha = a * (1 - j / 4.5);
      const lift = j * st.s * 5 * (0.6 + power / 160), grow = j * st.s * 1.1;
      pc.setTransform(q, 0, 0, q, -x0 * q, -y0 * q);
      pc.translate(st.cx, f.topY - lift); pc.scale(1, f.k * (1 + j * 0.22)); pc.translate(-C * st.s, -C * st.s);
      if (!st.eco) pc.drawImage(field.bloomCv, -grow - st.s * 3, -grow - st.s * 3, sz + 2 * grow + st.s * 6, sz + 2 * grow + st.s * 6);
    }
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(plumeCv, x0, y0, x1 - x0, y1 - y0);
    ctx.restore();
  }

  // 鍋（湯を沸かす・煙を出さない面）。天面の中心、半径 r マス。pot.fall：落ちる動き（0〜1）と向き。
  // 毎フレームのグラデーションは重いので、視点の傾きと湯の温まりが少し変わったときだけ絵を作り直す
  // 鍋（修正⑤）：ふたと左右の取っ手のある黒い鉄鍋。胴・ふたは作り置きの絵（すすの段階ごと）、炎の照り返しだけ毎回描く
  const potCv = document.createElement('canvas'), lidCv = document.createElement('canvas'), potLitCv = document.createElement('canvas');
  let potKey = '';
  function potGeom(f, r) {
    const s = st.s;
    const rx = r * s, ry = r * s * f.k;
    const cook = st.cook || 'pot';
    let bodyH = r * s * 0.9 * (1 - f.k) / (1 - K_OBLIQUE) + r * s * 0.18;
    // 段階C：ダッチオーブンは背が低くずんぐり、スキレットは浅く平ら
    if (cook === 'dutch') bodyH *= 0.62; else if (cook === 'skillet') bodyH = r * s * 0.2 + r * s * 0.12 * (1 - f.k);
    const by = -ry * 0.15, top = by - bodyH;
    const lidH = cook === 'skillet' ? 0 : cook === 'dutch' ? bodyH * 0.1 + ry * 0.16 : bodyH * 0.16 + ry * 0.35;
    return { rx, ry, bodyH, by, top, lidH, cook };
  }
  // 胴の形の道（中心が原点、胴の下の楕円の中心が by）
  function bodyPath(ctx, g) {
    const { rx, ry, by, top } = g, rb = rx * (g.cook === 'skillet' ? 0.86 : 0.965);
    ctx.beginPath();
    ctx.moveTo(-rx, top);
    ctx.lineTo(-rx, by - ry * 0.25);
    ctx.quadraticCurveTo(-rx, by, -rb * 0.9, by + ry * 0.35);
    ctx.ellipse(0, by, rb, ry, 0, Math.PI - 0.62, 0.62, true);
    ctx.quadraticCurveTo(rx, by, rx, by - ry * 0.25);
    ctx.lineTo(rx, top);
    ctx.ellipse(0, top, rx, ry, 0, 0, Math.PI, true);
    ctx.closePath();
  }
  function potSprite(f, r, soot) {
    const dpr = st.dpr, g = potGeom(f, r);
    const { rx, ry, bodyH, by, top, lidH } = g;
    const sl = Math.min(3, Math.round(soot * 3));
    const cook = g.cook;
    const key = `${cook}|${Math.round(f.k * 100)}|${sl}|${Math.round(st.s * 10)}|${dpr}`;
    const W = Math.ceil(rx * (cook === 'skillet' ? 4.4 : 2.5) + 8), H = Math.ceil(ry * (cook === 'skillet' ? 3.4 : 2.6) + bodyH + 14);
    const LW = Math.ceil(rx * 2.2 + 8), LH = Math.ceil(ry * 2.6 + lidH + rx * 0.3 + 10);
    if (key !== potKey) {
      potKey = key;
      // 胴
      potCv.width = Math.ceil(W * dpr); potCv.height = Math.ceil(H * dpr);
      let ctx = potCv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(W / 2, H - ry * 1.25 - 4);
      // 取っ手（奥側の半分は胴に隠れるので先に描く）。ダッチオーブンは小さな耳、スキレットは胴のあとで長い柄
      const hy = top + bodyH * 0.2;
      if (cook === 'dutch') for (const sx of [-1, 1]) {
        ctx.fillStyle = '#121212';
        ctx.beginPath(); ctx.ellipse(sx * rx * 1.04, top + bodyH * 0.18, rx * 0.11, ry * 0.12 + 1.5, 0, 0, 6.283); ctx.fill();
        ctx.strokeStyle = 'rgba(160,160,165,.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(sx * rx * 1.04, top + bodyH * 0.18 - 1, rx * 0.09, ry * 0.08 + 1, 0, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      }
      if (cook === 'pot') for (const sx of [-1, 1]) {
        ctx.save(); ctx.translate(sx * rx, hy);
        ctx.strokeStyle = '#121212'; ctx.lineWidth = Math.max(2, rx * 0.07); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, -ry * 0.18); ctx.quadraticCurveTo(sx * rx * 0.2, -ry * 0.22, sx * rx * 0.2, ry * 0.05); ctx.quadraticCurveTo(sx * rx * 0.2, ry * 0.3, 0, ry * 0.26); ctx.stroke();
        ctx.strokeStyle = 'rgba(160,160,165,.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(sx * rx * 0.04, -ry * 0.16); ctx.quadraticCurveTo(sx * rx * 0.17, -ry * 0.18, sx * rx * 0.18, 0); ctx.stroke();
        ctx.restore();
      }
      // 天面に落ちる影（鍋の底のまわりの暗い輪）
      const sh = ctx.createRadialGradient(0, by, rx * 0.6, 0, by, rx * 1.22);
      sh.addColorStop(0, 'rgba(0,0,0,.55)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save(); ctx.translate(0, by); ctx.scale(1, ry / rx); ctx.translate(0, -by);
      ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(0, by, rx * 1.22, 0, 6.283); ctx.fill(); ctx.restore();
      // 胴：鉄の黒。左上から光、細い映り込みの帯
      const gb = ctx.createLinearGradient(-rx, 0, rx, 0);
      gb.addColorStop(0, '#060606'); gb.addColorStop(0.16, '#232221'); gb.addColorStop(0.3, '#4b4a48'); gb.addColorStop(0.36, '#2f2e2d');
      gb.addColorStop(0.62, '#1b1a19'); gb.addColorStop(0.88, '#0d0c0c'); gb.addColorStop(1, '#040404');
      ctx.fillStyle = gb; bodyPath(ctx, g); ctx.fill();
      // すす：下から上へ。段階ごとに濃く、まだらに
      ctx.save(); bodyPath(ctx, g); ctx.clip();
      const gs = ctx.createLinearGradient(0, by + ry, 0, top);
      gs.addColorStop(0, `rgba(0,0,0,${0.25 + 0.2 * sl})`); gs.addColorStop(0.5 + 0.1 * sl, `rgba(10,8,6,${0.08 * sl})`); gs.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gs; ctx.fillRect(-rx, top - ry, rx * 2, bodyH + ry * 3);
      let sd = 99;
      const rr = () => { sd = (Math.imul(sd, 1103515245) + 12345) >>> 0; return sd / 4294967296; };
      for (let i = 0; i < 18 * sl; i++) {
        const x = (rr() * 2 - 1) * rx, y = by - rr() * bodyH * (0.35 + 0.15 * sl);
        ctx.fillStyle = `rgba(0,0,0,${0.12 + rr() * 0.15})`;
        ctx.beginPath(); ctx.ellipse(x, y, 2 + rr() * rx * 0.12, 1 + rr() * ry * 0.18, 0, 0, 6.283); ctx.fill();
      }
      // 胴の上のふち（厚みのある口）
      ctx.restore();
      ctx.fillStyle = '#0b0b0b';
      ctx.beginPath(); ctx.ellipse(0, top, rx * 1.035, ry * 1.035 + 1.2, 0, 0, 6.283); ctx.fill();
      ctx.strokeStyle = 'rgba(190,190,195,.45)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.ellipse(0, top + 0.6, rx * 1.03, ry * 1.03 + 1, 0, 0.2, Math.PI - 0.2); ctx.stroke();
      // 底のふちの照り返し（下から火に当たっている）
      ctx.strokeStyle = 'rgba(255,120,40,.22)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(0, by, rx * (cook === 'skillet' ? 0.86 : 0.965), ry, 0, 0.35, Math.PI - 0.35); ctx.stroke();
      if (cook === 'skillet') {
        // 中：油のなじんだ黒い鉄。奥から手前へ浅いすり鉢、左上から照り
        const ix = rx * 0.94, iy = ry * 0.94;
        const gi = ctx.createRadialGradient(-ix * 0.25, top - iy * 0.15, ix * 0.1, 0, top, ix);
        gi.addColorStop(0, '#2b2724'); gi.addColorStop(0.55, '#141210'); gi.addColorStop(1, '#070606');
        ctx.fillStyle = gi; ctx.beginPath(); ctx.ellipse(0, top, ix, iy, 0, 0, 6.283); ctx.fill();
        // 油の照り（細い弧と、ぼんやりした光のたまり）
        ctx.save(); ctx.beginPath(); ctx.ellipse(0, top, ix, iy, 0, 0, 6.283); ctx.clip();
        const go = ctx.createRadialGradient(-ix * 0.3, top - iy * 0.25, 1, -ix * 0.3, top - iy * 0.25, ix * 0.55);
        go.addColorStop(0, 'rgba(210,190,150,.22)'); go.addColorStop(1, 'rgba(210,190,150,0)');
        ctx.fillStyle = go; ctx.fillRect(-ix, top - iy, ix * 2, iy * 2);
        ctx.strokeStyle = 'rgba(235,225,205,.22)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.ellipse(-ix * 0.08, top - iy * 0.05, ix * 0.7, iy * 0.62, 0, Math.PI * 1.05, Math.PI * 1.45); ctx.stroke();
        ctx.restore();
        // 内側の縁の影
        ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(0, top + 0.8, ix, iy, 0, Math.PI + 0.1, -0.1); ctx.stroke();
        // 柄：右手前へ長く、先に吊るす穴。根もとは太く
        const a0 = { x: rx * 0.9, y: top + ry * 0.38 }, a1 = { x: rx * 2.05, y: top + ry * 1.3 };
        const ux = a1.x - a0.x, uy = a1.y - a0.y, L = Math.hypot(ux, uy), nx = -uy / L, ny = ux / L, w0 = rx * 0.1, w1 = rx * 0.07;
        ctx.fillStyle = '#0d0d0d';
        ctx.beginPath(); ctx.moveTo(a0.x + nx * w0, a0.y + ny * w0); ctx.lineTo(a1.x + nx * w1, a1.y + ny * w1);
        ctx.arc(a1.x, a1.y, w1, Math.atan2(ny, nx), Math.atan2(-ny, -nx)); ctx.lineTo(a0.x - nx * w0, a0.y - ny * w0); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(175,175,180,.4)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a0.x + nx * w0 * 0.7, a0.y + ny * w0 * 0.7 - 0.5); ctx.lineTo(a1.x + nx * w1 * 0.7, a1.y + ny * w1 * 0.7 - 0.5); ctx.stroke();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath(); ctx.ellipse(a1.x - ux / L * w1 * 0.9, a1.y - uy / L * w1 * 0.9, w1 * 0.42, w1 * 0.3, Math.atan2(uy, ux), 0, 6.283); ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        // 反対側の小さな持ち手
        ctx.fillStyle = '#0d0d0d'; ctx.beginPath(); ctx.ellipse(-rx * 1.02, top + ry * 0.1, rx * 0.12, ry * 0.12 + 1.5, -0.2, 0, 6.283); ctx.fill();
      }

      // 炎の照り返し（胴の下から上へ、左右の縁）の絵。描くときに火力で濃さを変える
      potLitCv.width = potCv.width; potLitCv.height = potCv.height;
      const lc = potLitCv.getContext('2d');
      lc.setTransform(dpr, 0, 0, dpr, 0, 0); lc.translate(W / 2, H - ry * 1.25 - 4);
      lc.save(); bodyPath(lc, g); lc.clip();
      const gLit = lc.createLinearGradient(0, by + ry, 0, top + bodyH * 0.25);
      gLit.addColorStop(0, 'rgba(255,120,40,1)'); gLit.addColorStop(0.5, 'rgba(255,90,30,.35)'); gLit.addColorStop(1, 'rgba(255,80,20,0)');
      lc.fillStyle = gLit; lc.fillRect(-rx, top, rx * 2, bodyH + ry * 2);
      lc.globalCompositeOperation = 'lighter';
      const ge = lc.createLinearGradient(-rx, 0, rx, 0);
      ge.addColorStop(0, 'rgba(255,130,50,.7)'); ge.addColorStop(0.1, 'rgba(255,110,40,0)'); ge.addColorStop(0.9, 'rgba(255,110,40,0)'); ge.addColorStop(1, 'rgba(255,130,50,.7)');
      lc.fillStyle = ge; lc.fillRect(-rx, top, rx * 2, bodyH + ry * 2);
      lc.restore();

      // ふた：浅い丸みと、まん中のつまみ
      lidCv.width = Math.ceil(LW * dpr); lidCv.height = Math.ceil(LH * dpr);
      ctx = lidCv.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(LW / 2, LH - ry - 4);
      const lr = rx * (cook === 'dutch' ? 1.04 : 1.0), dome = lidH;
      const gl = ctx.createLinearGradient(-lr, -dome, lr, ry);
      gl.addColorStop(0, '#3e3d3b'); gl.addColorStop(0.35, '#232221'); gl.addColorStop(0.7, '#121111'); gl.addColorStop(1, '#070707');
      ctx.fillStyle = gl;
      ctx.beginPath();
      ctx.ellipse(0, 0, lr, ry, 0, 0, Math.PI, false);
      ctx.bezierCurveTo(-lr, -dome * 0.6, -lr * 0.55, -dome - ry * 0.4, 0, -dome - ry * 0.42);
      ctx.bezierCurveTo(lr * 0.55, -dome - ry * 0.4, lr, -dome * 0.6, lr, 0);
      ctx.closePath(); ctx.fill();
      // 光の当たる弧
      ctx.strokeStyle = 'rgba(220,220,225,.28)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.ellipse(-lr * 0.12, -dome * 0.55, lr * 0.62, ry * 0.5 + dome * 0.15, 0, Math.PI * 1.08, Math.PI * 1.55); ctx.stroke();
      // ふたのふち
      ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(0, 0, lr, ry, 0, 0.05, Math.PI - 0.05); ctx.stroke();
      ctx.strokeStyle = 'rgba(170,170,175,.35)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(0, -0.8, lr, ry, 0, 0.25, Math.PI - 0.25); ctx.stroke();
      if (cook === 'dutch') {
        // ダッチオーブン：ふたの縁が立ち上がった平らなふたと、まん中の輪の取っ手
        ctx.strokeStyle = '#0a0a0a'; ctx.lineWidth = Math.max(2, rx * 0.05);
        ctx.beginPath(); ctx.ellipse(0, -dome * 0.5, lr * 0.93, ry * 0.93, 0, Math.PI * 1.02, Math.PI * 1.98); ctx.stroke();
        const ly = -dome - ry * 0.3, lw = rx * 0.18, lh = rx * 0.14;
        ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(2, rx * 0.05); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-lw, ly); ctx.bezierCurveTo(-lw, ly - lh * 1.3, lw, ly - lh * 1.3, lw, ly); ctx.stroke();
        ctx.strokeStyle = 'rgba(180,180,185,.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-lw * 0.7, ly - lh * 0.6); ctx.bezierCurveTo(-lw * 0.5, ly - lh * 1.05, lw * 0.2, ly - lh * 1.05, lw * 0.4, ly - lh * 0.85); ctx.stroke();
      }
      // つまみ
      const ky = -dome - ry * 0.4, kr = Math.max(3, rx * 0.12);
      if (cook === 'pot') {
      ctx.fillStyle = '#0d0d0d';
      ctx.beginPath(); ctx.ellipse(0, ky, kr, kr * f.k * 0.8 + 1, 0, 0, Math.PI); ctx.lineTo(-kr, ky - kr * 0.7); ctx.ellipse(0, ky - kr * 0.7, kr, kr * f.k * 0.8 + 1, 0, Math.PI, 0, true); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3a3937';
      ctx.beginPath(); ctx.ellipse(0, ky - kr * 0.7, kr, kr * f.k * 0.8 + 1, 0, 0, 6.283); ctx.fill();
      }
    }
    return { W, H, LW, LH, g };
  }
  // 鍋が天面に落とす影（炎より先に描く）
  function drawPotShadow(ctx, f, r, pot) {
    return; // 修正⑤：影は鍋の絵に含めた（描く回数を減らすため）
    // eslint-disable-next-line no-unreachable
    if (pot && pot.fall > 0) return;
    const g = potGeom(f, r);
    const gr = ctx.createRadialGradient(st.cx, f.topY, g.rx * 0.5, st.cx, f.topY, g.rx * 1.25);
    gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.translate(0, f.topY); ctx.scale(1, f.k); ctx.translate(0, -f.topY);
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(st.cx, f.topY, g.rx * 1.25, 0, 6.283); ctx.fill();
    ctx.restore();
  }
  const easeOut = (u) => 1 - (1 - u) * (1 - u);
  const easeInOut = (u) => u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
  // 鍋の画面上の形（炎・粒の重なりに使う）
  function potScreen(f, r) {
    const g = potGeom(f, r);
    return { cx: st.cx, top: f.topY + g.top - g.ry - g.lidH, bottom: f.topY + g.by + g.ry, bodyH: g.bodyH, rx: g.rx * 1.05 };
  }
  // boil：沸騰の進み（0〜1）、soot：すす（0〜1）、light：炎の照り返し（0〜1）、now：秒
  function drawPot(ctx, f, r, boil, pot, soot = 0, light = 0, now = 0) {
    const s = st.s;
    const sp = potSprite(f, r, soot), g = sp.g;
    let cx = st.cx, cy = f.topY, ang = 0;
    const falling = pot && pot.fall > 0;
    // 点火のあと、上から下ろす（drop 0→1。終わりに少し弾む）
    if (pot && pot.drop !== undefined && pot.drop < 1) {
      const u = pot.drop, e = u < 0.85 ? (u / 0.85) * (u / 0.85) : 1 - Math.sin((u - 0.85) / 0.15 * Math.PI) * 0.03;
      cy -= (1 - e) * (f.topY + g.bodyH + 40);
    }
    // 修正⑩：燃え終わりに持ち上げて、丸太の右手前の地面へ下ろす（lift 0→1）
    // 修正⑭：持ち上げて右上へ運び、画面の外へ（トーチを眺める邪魔にならないように）
    if (pot && pot.lift > 0) {
      if (pot.lift >= 1) return { x: -9999, y: -9999, rx: 0 };
      const u = pot.lift, up = g.bodyH * 0.9 + 14;
      const tx = st.W + g.rx * 1.6, ty = -g.bodyH * 2.2;
      let ex, ey;
      if (u < 0.3) { const k = easeOut(u / 0.3); ex = 0; ey = -up * k; }
      else { const k = easeInOut((u - 0.3) / 0.7); ex = k; ey = -up * (1 - k); }
      cx = st.cx + (tx - st.cx) * ex; cy = f.topY + ey + (ty - f.topY) * ex;
      ang = Math.sin(Math.min(1, u) * Math.PI) * 0.08;
      light = 0;
    }
    if (falling) {
      const u = Math.min(1, pot.fall), e = u * u;
      cx += pot.ux * (R + r) * s * e;
      cy += (f.hb + R * s * f.k * 0.4) * e + pot.uy * R * s * f.k * 0.5 * e;
      ang = pot.ux * e * 1.2;
      // 落ちた鍋も、燃え終わりに入ったら拾って右上へ運び去る
      if (pot.carry > 0) {
        if (pot.carry >= 1) return { x: -9999, y: -9999, rx: 0 };
        const k = easeInOut(pot.carry);
        cx += (st.W + g.rx * 1.6 - cx) * k; cy += (-g.bodyH * 2.2 - cy) * k; ang *= 1 - k;
      }
    }
    ctx.save();
    ctx.translate(cx, cy); if (ang) ctx.rotate(ang);
    ctx.drawImage(potCv, -sp.W / 2, -(sp.H - g.ry * 1.25 - 4), sp.W, sp.H);
    // 炎の照り返し：作り置きの絵を、火力とゆらめきの濃さで加算
    if (light > 0.02 && !falling && !st.lite) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.5, light * 0.5) * (0.85 + 0.15 * Math.sin(now * 9.3) * Math.sin(now * 5.1));
      ctx.drawImage(potLitCv, -sp.W / 2, -(sp.H - g.ry * 1.25 - 4), sp.W, sp.H);
      ctx.restore();
    }
    // ふた：沸騰が近いと小刻みに揺れる
    let jy = 0, ja = 0;
    if (boil >= 0.85 && !falling) { jy = -Math.abs(Math.sin(now * 26)) * 1.4; ja = Math.sin(now * 19) * 0.012; }
    if (g.cook !== 'skillet') {
      ctx.save();
      ctx.translate(0, g.top + jy); if (ja) ctx.rotate(ja);
      ctx.drawImage(lidCv, -sp.LW / 2, -(sp.LH - g.ry - 4), sp.LW, sp.LH);
      ctx.restore();
    }
    ctx.restore();
    // ふたのすき間（湯気の出どころ）
    return { x: cx, y: cy + g.top, rx: g.rx, ry: g.ry };
  }

  // 天面を斜めに縮めて描く
  function drawTop(ctx, f) {
    ctx.save();
    ctx.translate(st.cx, f.topY); ctx.scale(1, f.k); ctx.translate(-C * st.s, -C * st.s);
    ctx.drawImage(st.topCv, 0, 0, N * st.s, N * st.s);
    ctx.restore();
  }

  function setCook(c) { st.cook = c || 'pot'; potKey = ''; }
  return { st, setCook, startTilt, stopTilt, drawTilts, tiltShift, drawTongs, resize, frame, PLATE_R, toScreen, buildTop, drawTopDirect, drawPitFloor, drawWalls, drawFireLight, drawPot, drawPotShadow, potScreen, quenchPath, onTop, drawSide, buildSide, drawGround, drawTop, drawPlume, blockOutline, startFall, stepFalls, drawFalls, drawChunks };
}

// 手前側（画面の下側）に開いた口：外周の溝のマス
export function frontMouths(log, kind) {
  const out = [];
  for (let y = C; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    if (kind[i] !== KIND.SLOT) continue;
    const edge = !log.inside[i - 1] || !log.inside[i + 1] || !log.inside[i + N] || !log.inside[i - N];
    if (edge) out.push({ x: x + 0.5, y: y + 0.5, w: 1.05 });
  }
  return out;
}
