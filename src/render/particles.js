// 粒（実装計画 段階2の作業3、仕様書「粒」）：炎・火の粉・煙・湯気。合計300まで、省電力では半分。
// 使い回しの配列で持ち、毎フレーム新しい物を作らない。見た目だけなので Math.random を使う。
const TYPES = { flame: 0, spark: 1, smoke: 2, steam: 3, cloud: 4, water: 5, ash: 6 };
const CAP = { 0: 150, 1: 60, 2: 70, 3: 34, 4: 56, 5: 110, 6: 40 };   // 修正⑩：水をかけたときの湯気・しぶき・灰を増やした
const MAX = 300;

// 炎の粒は、柔らかい光の玉の絵を色ごとに先に作っておき、加算で重ねる
function makeSprites() {
  const out = [];
  for (let j = 0; j < 8; j++) {
    const k = j / 7, c = document.createElement('canvas'); c.width = c.height = 32;
    const x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    const gg = Math.round(80 + 150 * k), bb = Math.round(12 + 90 * k * k);
    g.addColorStop(0, `rgba(255,${Math.min(255, gg + 40)},${bb + 40},1)`); g.addColorStop(0.35, `rgba(255,${gg},${bb},.55)`); g.addColorStop(1, `rgba(255,${gg},${bb},0)`);
    x.fillStyle = g; x.fillRect(0, 0, 32, 32); out.push(c);
  }
  return out;
}
let SPR = null;
let PUFF = null;
function makePuffs() {
  return [['138,130,122', 0.9], ['236,241,245', 1]].map(([rgb, a]) => {
    const c = document.createElement('canvas'); c.width = c.height = 48;
    const x = c.getContext('2d'), g = x.createRadialGradient(24, 24, 0, 24, 24, 24);
    g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.45, `rgba(${rgb},${a * 0.55})`); g.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = g; x.fillRect(0, 0, 48, 48);
    return c;
  });
}
export function createParticles(cap = MAX) { // cap：省電力では150
  if (!SPR) SPR = makeSprites();
  if (!PUFF) PUFF = makePuffs();
  const x = new Float32Array(MAX), y = new Float32Array(MAX), vx = new Float32Array(MAX), vy = new Float32Array(MAX);
  const life = new Float32Array(MAX), max = new Float32Array(MAX), size = new Float32Array(MAX), seed = new Float32Array(MAX);
  const type = new Int8Array(MAX).fill(-1);
  const count = [0, 0, 0, 0, 0, 0, 0];
  let scale = 1; // 省電力で 0.5

  function spawn(t, px, py, ox = 0, oy = 0, lifeOverride = 0) {
    if (count[t] >= CAP[t] * scale) return false;
    let i = -1;
    for (let j = 0; j < cap; j++) if (type[j] < 0) { i = j; break; }
    if (i < 0) return false;
    type[i] = t; count[t]++;
    x[i] = px; y[i] = py; life[i] = 0; seed[i] = Math.random() * 6.283;
    if (t === 0) { vx[i] = (Math.random() - 0.5) * 16 + ox; vy[i] = -(60 + Math.random() * 70) + oy; max[i] = 0.6 + Math.random() * 0.5; size[i] = 12; }
    else if (t === 1) { const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.4; const v = 90 + Math.random() * 120; vx[i] = Math.cos(a) * v + ox; vy[i] = Math.sin(a) * v + oy; max[i] = 1.0 + Math.random() * 0.5; size[i] = 1 + Math.random(); }
    else if (t === 2) { vx[i] = (Math.random() - 0.5) * 10 + ox * 0.6; vy[i] = -(15 + Math.random() * 15); max[i] = 4; size[i] = 10; }
    else if (t === 3) { vx[i] = (Math.random() - 0.5) * 12; vy[i] = -(28 + Math.random() * 20); max[i] = 0.9 + Math.random() * 0.5; size[i] = 6; }
    // 修正⑨：水をかけたあとの大きな湯気の玉（ふくらみながらゆっくり上る）
    // 修正⑩：oy で噴き上がる勢い、lifeOverride で長さを変えられる
    else if (t === 4) { vx[i] = (Math.random() - 0.5) * 30 + ox; vy[i] = -(35 + Math.random() * 40) + oy; max[i] = lifeOverride || 2.0 + Math.random() * 0.8; size[i] = 34 + Math.random() * 26; }
    // 修正⑩：灰のかけら（舞い上がってから、ひらひら落ちる）
    else if (t === 6) { vx[i] = (Math.random() - 0.5) * 70 + ox; vy[i] = -(60 + Math.random() * 110) + oy; max[i] = 1.2 + Math.random() * 0.9; size[i] = 1.2 + Math.random() * 1.6; }
    // 修正⑨：水の滴（ox, oy が初速。落ちて消える）
    else { vx[i] = ox; vy[i] = oy; max[i] = lifeOverride || 0.5 + Math.random() * 0.15; size[i] = 1.4 + Math.random() * 1.8; }
    return true;
  }

  // wind：画面の横方向の流れ（px/秒）
  function step(dt, wind = 0) {
    for (let i = 0; i < MAX; i++) {
      const t = type[i]; if (t < 0) continue;
      life[i] += dt;
      if (life[i] >= max[i]) { type[i] = -1; count[t]--; continue; }
      if (t === 0) { vx[i] += (Math.sin(life[i] * 9 + seed[i]) * 40 + wind * 0.8 - vx[i] * 0.5) * dt; }
      else if (t === 1) { vy[i] += 70 * dt; vx[i] += (wind * 0.5 - vx[i] * 0.3) * dt; }
      else if (t === 2) { vx[i] += (Math.sin(life[i] * 1.3 + seed[i]) * 6 + wind - vx[i] * 0.3) * dt; }
      else if (t === 3) { vx[i] += (wind * 0.6) * dt; }
      else if (t === 4) { vx[i] += (wind * 0.3 - vx[i] * 0.4) * dt; vy[i] *= Math.pow(0.6, dt); }
      else if (t === 6) { vy[i] += (55 - vy[i] * 0.9) * dt; vx[i] += (Math.sin(life[i] * 7 + seed[i]) * 40 + wind * 0.4 - vx[i] * 0.8) * dt; }
      else { vy[i] += 900 * dt; }
      x[i] += vx[i] * dt; y[i] += vy[i] * dt;
    }
  }

  // 煙と湯気（普通の合成）を先に、炎と火の粉（加算合成）をあとに描く
  function draw(ctx, sat = 1) {
    ctx.save();
    for (let i = 0; i < MAX; i++) {
      const t = type[i]; if (t !== 2 && t !== 3 && t !== 4 && t !== 5 && t !== 6) continue;
      const k = life[i] / max[i];
      if (t === 6) {
        // 灰：くるくる回る薄い灰色の欠片
        ctx.globalAlpha = 0.75 * (1 - k);
        const w = size[i] * 1.6, h = size[i] * (0.4 + 0.6 * Math.abs(Math.sin(life[i] * 9 + seed[i])));
        ctx.fillStyle = seed[i] > 3.1 ? '#bdb6ad' : '#8f8981';
        ctx.fillRect(x[i] - w / 2, y[i] - h / 2, w, h);
        continue;
      }
      if (t === 4) {
        ctx.globalAlpha = 0.5 * (1 - k) * Math.min(1, k * 5);
        const r = size[i] * (1 + 3.2 * k);
        ctx.drawImage(PUFF[1], x[i] - r / 2, y[i] - r / 2, r, r);
        continue;
      }
      if (t === 5) {
        // 水の滴：進む向きに伸びた明るい筋
        ctx.globalAlpha = 0.85 * (1 - k * 0.5);
        const sp = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]) || 1, L = Math.min(14, 3 + sp * 0.018);
        ctx.strokeStyle = 'rgba(205,228,245,1)'; ctx.lineWidth = size[i];
        ctx.beginPath(); ctx.moveTo(x[i], y[i]); ctx.lineTo(x[i] - vx[i] / sp * L, y[i] - vy[i] / sp * L); ctx.stroke();
        continue;
      }
      // 煙と湯気は、ふちのぼけた作り置きの玉を広げながら薄くする（修正⑥：縁のくっきりした円をやめた）
      if (t === 2) ctx.globalAlpha = 0.22 * Math.sin(Math.PI * Math.min(1, k * 1.4 + 0.05));
      else ctx.globalAlpha = 0.3 * (1 - k) * Math.min(1, k * 6);
      const r = t === 2 ? 14 + 46 * k : 8 + 18 * k;
      ctx.drawImage(t === 2 ? PUFF[0] : PUFF[1], x[i] - r / 2, y[i] - r / 2, r, r);
    }
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < MAX; i++) {
      const t = type[i]; if (t !== 0 && t !== 1) continue;
      const k = life[i] / max[i];
      if (t === 0) {
        // 橙 → 黄 → 透明。芯の大きさ 12 → 4px（お渡し③の修正で2倍。まわりの光を含めて描く）
        const sz = (12 - 8 * k) * 2.8;
        ctx.globalAlpha = (1 - k) * 0.8 * sat;
        ctx.drawImage(SPR[Math.min(7, (k * 8) | 0)], x[i] - sz / 2, y[i] - sz / 2, sz, sz);
      } else {
        // 火の粉：動く向きに短く伸びた光の筋
        ctx.globalAlpha = (1 - k * k) * sat;
        ctx.strokeStyle = k < 0.5 ? '#ffe7a8' : '#ffb35a';
        ctx.lineWidth = Math.max(1, size[i] * 0.7);
        const sp = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]) || 1, L = Math.min(7, 1.5 + sp * 0.03);
        ctx.beginPath(); ctx.moveTo(x[i], y[i]); ctx.lineTo(x[i] - vx[i] / sp * L, y[i] - vy[i] / sp * L); ctx.stroke();
      }
    }
    ctx.restore();
  }

  function clear() { type.fill(-1); count.fill(0); }
  return { spawn, step, draw, clear, count, TYPES, setScale: (v) => { scale = v; }, alive: () => count[0] + count[1] + count[2] + count[3] };
}
export { TYPES };
