// 巻き戻しの断面図（段階3）：1ゲーム秒ごとの記録（種類・燃料・温度/5・酸素・台座）から、真上の断面を描く
import { N, KIND } from '../core/grid.js';
import { logPath } from './wood.js';
import { ASH, ASH_BED, ASH_OUT, ashOf } from './ash.js';

const STOPS = [[300, 0x5a, 0x0d, 0x05], [500, 0xa0, 0x1a, 0x06], [700, 0xff, 0x5a, 0x10], [900, 0xff, 0xb0, 0x40], [1100, 0xff, 0xf0, 0xc0]];
function heat(t) {
  if (t < 300) return null;
  for (let i = 1; i < STOPS.length; i++) {
    if (t <= STOPS[i][0]) { const a = STOPS[i - 1], c = STOPS[i], k = (t - a[0]) / (c[0] - a[0]); return [a[1] + (c[1] - a[1]) * k, a[2] + (c[2] - a[2]) * k, a[3] + (c[3] - a[3]) * k]; }
  }
  return [0xff, 0xf0, 0xc0];
}

export function createSnapView(log, def) {
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; return c; };
  const st = mk(), gl = mk(), bl = document.createElement('canvas'); bl.width = bl.height = 14;
  const sImg = st.getContext('2d').createImageData(N, N), gImg = gl.getContext('2d').createImageData(N, N);
  // 56マスをそのまま大きくすると階段が目立つので、2倍ずつなめらかに広げる（112→224→448）
  const ups = [112, 224, 448].map(n => { const c = document.createElement('canvas'); c.width = c.height = n; return c; });
  const upsG = [112, 224, 448].map(n => { const c = document.createElement('canvas'); c.width = c.height = n; return c; });
  function upscale(src, chain) {
    let prev = src;
    for (const c of chain) { const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(prev, 0, 0, c.width, c.height); prev = c; }
    return prev;
  }

  let orig = null;   // はじめから溝だったマス（最初の記録から）
  function setOrigin(snap0) { orig = new Uint8Array(N * N); for (let i = 0; i < N * N; i++) orig[i] = snap0.kind[i] === KIND.SLOT ? 1 : 0; }
  function build(snap) {
    const sd = sImg.data, gd = gImg.data;
    for (let i = 0; i < N * N; i++) {
      const o = i * 4;
      if (!log.inside[i]) { sd[o + 3] = 0; gd[o + 3] = 0; continue; }
      const k = snap.kind[i], t = snap.temp[i] * 5;
      let sr = 0, sg = 0, sb = 0, sa = 0, gr = 0, gg = 0, gb = 0, ga = 0;
      if (k === KIND.SLOT) { if (!orig || orig[i]) { sr = 10; sg = 7; sb = 5; sa = 240; } else { [sr, sg, sb] = ASH_BED; sa = 240; } }
      else if (k === KIND.OUT) { [sr, sg, sb] = ASH_OUT; sa = 225; }
      else {
        let dark = t > 100 ? Math.min(1, (t - 100) / 200) : 0;
        if (k === KIND.CHAR) dark = Math.max(dark, 0.92);
        sr = 22; sg = 15; sb = 12; sa = dark * 236;
        const ash = k === KIND.CHAR ? ashOf(snap.fuel[i]) : 0;
        if (ash > 0) { const w = ash * 0.82; sr += (ASH[0] - sr) * w; sg += (ASH[1] - sg) * w; sb += (ASH[2] - sb) * w; sa = 236; }
        const c = heat(t);
        if (c) { gr = c[0]; gg = c[1]; gb = c[2]; ga = Math.min(255, 70 + (t - 300) * 0.5) * (1 - ash * 0.4); }
      }
      sd[o] = sr; sd[o + 1] = sg; sd[o + 2] = sb; sd[o + 3] = sa;
      gd[o] = gr; gd[o + 1] = gg; gd[o + 2] = gb; gd[o + 3] = ga;
    }
    st.getContext('2d').putImageData(sImg, 0, 0);
    gl.getContext('2d').putImageData(gImg, 0, 0);
    const bc = bl.getContext('2d'); bc.clearRect(0, 0, 14, 14); bc.imageSmoothingEnabled = true; bc.drawImage(gl, 0, 0, 14, 14);
  }

  // ctx に、一辺 size の正方形で描く。mark：{ gx, gy, color } の印（崩壊・酸欠の場所）
  function draw(ctx, snap, woodImg, size, mark) {
    build(snap);
    const s = size / N;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    logPath(ctx, def, s); ctx.clip();
    ctx.imageSmoothingEnabled = true;
    if (woodImg) ctx.drawImage(woodImg, 0, 0, size, size);
    ctx.imageSmoothingQuality = 'high';
    // マスの角をさらにぼかす（ぼかしに対応したブラウザだけ）
    const blur = 'filter' in ctx ? `blur(${(s * 0.35).toFixed(1)}px)` : '';
    if (blur) ctx.filter = blur;
    ctx.drawImage(upscale(st, ups), 0, 0, size, size);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(upscale(gl, upsG), 0, 0, size, size);
    if (blur) ctx.filter = 'none';
    ctx.globalAlpha = 0.6; ctx.drawImage(bl, -s * 2, -s * 2, size + s * 4, size + s * 4);
    ctx.restore();
    // 樹皮の縁
    ctx.save(); logPath(ctx, def, s); ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
    if (mark) {
      const x = mark.gx * s, y = mark.gy * s, r = Math.max(10, (mark.r || 5) * s);
      ctx.save();
      ctx.strokeStyle = mark.color; ctx.lineWidth = 3;
      ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 6;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.font = `600 ${Math.round(Math.max(15, size / 20))}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      const ty = y - r - 8 < 14 ? y + r + 18 : y - r - 8;
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(12,9,7,.85)'; ctx.strokeText(mark.label, x, ty);
      ctx.fillStyle = mark.color; ctx.fillText(mark.label, x, ty);
      ctx.restore();
    }
  }
  return { draw, setOrigin };
}
