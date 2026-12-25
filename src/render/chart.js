// 燃焼カルテ（段階3、仕様書「結果画面」）：横軸が物語の時間、縦軸が火力（0〜100）。
// 目標の帯、今回の線（橙）、前回の線（灰の破線）、出来事の印。印を押すと、その時刻へ飛ぶ。
const MARK = {
  wobble: { ch: '▲', color: '#ffd166' },
  collapse: { ch: '●', color: '#ff5a4a' },
  extinguish: { ch: '×', color: '#a8a29c' },
  clear: { ch: '★', color: '#ffd27a' },
  twig: { ch: '+', color: '#d9a066' },
  tongs: { ch: '◆', color: '#ff9a4a' },
};

export function createChart(canvas) {
  let data = null, cur = 0, marks = [];
  const pad = { l: 34, r: 10, t: 22, b: 22 };

  function set(d) { data = d; }
  function setTime(t) { cur = t; draw(); }

  function geom() {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const tMax = Math.max(data.limit, data.now.length, data.prev ? data.prev.length : 0, 10);
    const x = (t) => pad.l + (W - pad.l - pad.r) * t / tMax;
    const y = (p) => pad.t + (H - pad.t - pad.b) * (1 - Math.min(100, Math.max(0, p)) / 100);
    return { W, H, tMax, x, y };
  }

  function draw() {
    if (!data) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (canvas.width !== Math.round(W * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    const c = canvas.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const g = geom();
    // 目盛り
    c.font = '14px system-ui, sans-serif'; c.fillStyle = '#aa9c8e'; c.strokeStyle = 'rgba(239,230,218,.08)'; c.lineWidth = 1;
    c.textAlign = 'right'; c.textBaseline = 'middle';
    for (const p of [0, 50, 100]) { c.beginPath(); c.moveTo(pad.l, g.y(p)); c.lineTo(W - pad.r, g.y(p)); c.stroke(); c.fillText(String(p), pad.l - 6, g.y(p)); }
    c.textAlign = 'center'; c.textBaseline = 'top';
    const step = g.tMax > 150 ? 60 : 30;
    // 修正⑯：文字を大きくしたので、両端の目盛りは内側へ寄せて切れないように
    for (let t = 0; t <= g.tMax; t += step) {
      const s = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, x = g.x(t), hw = c.measureText(s).width / 2;
      c.fillText(s, Math.max(hw + 1, Math.min(W - hw - 1, x)), H - pad.b + 5);
    }
    // 目標の帯
    if (data.low !== undefined) {
      const hi = data.high !== undefined ? data.high : 100;
      c.fillStyle = 'rgba(255,210,122,.16)';
      c.fillRect(pad.l, g.y(hi), W - pad.l - pad.r, g.y(data.low) - g.y(hi));
      c.strokeStyle = 'rgba(255,210,122,.5)'; c.setLineDash([3, 3]);
      c.beginPath(); c.moveTo(pad.l, g.y(data.low)); c.lineTo(W - pad.r, g.y(data.low)); c.stroke();
      if (data.high !== undefined) { c.beginPath(); c.moveTo(pad.l, g.y(data.high)); c.lineTo(W - pad.r, g.y(data.high)); c.stroke(); }
      c.setLineDash([]);
    }
    // 上限の時刻
    c.strokeStyle = 'rgba(239,230,218,.25)'; c.beginPath(); c.moveTo(g.x(data.limit), pad.t); c.lineTo(g.x(data.limit), H - pad.b); c.stroke();
    // 前回の線
    if (data.prev && data.prev.length) {
      c.strokeStyle = '#9a928a'; c.lineWidth = 1.5; c.setLineDash([5, 4]);
      line(c, g, data.prev); c.setLineDash([]);
    }
    // 今回の線
    c.strokeStyle = '#ff7a2e'; c.lineWidth = 2.5; c.lineJoin = 'round';
    line(c, g, data.now);
    // いまの時刻
    c.strokeStyle = 'rgba(239,230,218,.8)'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(g.x(cur), pad.t - 4); c.lineTo(g.x(cur), H - pad.b); c.stroke();
    // 出来事の印（同じ種類が近いときは1つにまとめる）
    marks = [];
    c.font = '18px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const last = {};
    for (const e of data.events) {
      const m = MARK[e.type]; if (!m) continue;
      const x = g.x(e.t);
      if (last[e.type] !== undefined && x - last[e.type] < 10) continue;
      last[e.type] = x;
      marks.push({ x, t: e.t, type: e.type });
      c.fillStyle = m.color; c.fillText(m.ch, x, 10);
    }
  }
  function line(c, g, arr) {
    c.beginPath();
    for (let i = 0; i < arr.length; i++) { const X = g.x(i + 1), Y = g.y(arr[i]); if (i) c.lineTo(X, Y); else c.moveTo(X, Y); }
    c.stroke();
  }

  // 押した場所から時刻を返す（印の近くなら印の時刻）
  function hit(px) {
    if (!data) return null;
    let best = null, bd = 16;
    for (const m of marks) { const d = Math.abs(m.x - px); if (d < bd) { bd = d; best = m; } }
    if (best) return best.t;
    const g = geom();
    return Math.max(0, Math.min(data.now.length, (px - pad.l) / (g.W - pad.l - pad.r) * g.tMax));
  }
  return { set, setTime, draw, hit };
}
