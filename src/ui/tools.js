// 火をつける道具（修正⑥・⑧）：火打ち石（最初から）・マッチ（★5）・メタルマッチ（★10）・ライター（★16）・バーナー（★26）
// 道具は見た目と操作だけが違い、点火の場所とタイミングは同じ（記録の公平さを保つため）
export const TOOLS = [
  { id: 'flint', name: '火打ち石', need: 0, hint: '下へはじいて3回打つ' },
  { id: 'match', name: 'マッチ', need: 5, hint: '横にこすって、中心へ運ぶ' },
  { id: 'ferro', name: 'メタルマッチ', need: 10, hint: '下へ擦り下ろして、火花を落とす' },
  { id: 'lighter', name: 'ライター', need: 16, hint: '下へはじいて火を出し、中心へ' },
  { id: 'burner', name: 'バーナー', need: 26, hint: '押し続けて、中心にあてる' },
];
// 火を育てる助け（修正⑦）：星で使えるようになる。燃やす画面で小枝をくべる前に置く
// 修正⑬：着火剤はなくした（燃やす画面の「着火剤を置く」と★9の知らせ）。保存の互換のため空の一覧だけ残す
export const toolById = (id) => TOOLS.find(t => t.id === id) || TOOLS[0];
export const unlockedTools = (stars) => TOOLS.filter(t => stars >= t.need);

// 選ぶところに出す小さな絵（線と面だけ）
export const TOOL_ICONS = {
  flint: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 22l5-9 8-2 6 5-2 8-9 2z" fill="#6f6a66" stroke="#2c2926" stroke-width="1.2"/><path d="M8 20l4-6 5-1" fill="none" stroke="#9a948e" stroke-width="1"/><path d="M19 6c5 0 8 2 8 5s-3 4-6 4" fill="none" stroke="#c9c4be" stroke-width="2.4" stroke-linecap="round"/><path d="M23 18l2 2M26 15l2 1M24 21l1 3" stroke="#ffd27a" stroke-width="1.4" stroke-linecap="round"/></svg>',
  ferro: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M6 26L20 9" stroke="#3a3b3e" stroke-width="3.4" stroke-linecap="round"/><path d="M6.6 24.6L19 10" stroke="#9a9ca0" stroke-width="0.9"/><path d="M20 9l5-6" stroke="#8a5a32" stroke-width="5" stroke-linecap="round"/><path d="M8 15l8 6" stroke="#c9ced3" stroke-width="2.6" stroke-linecap="round"/><g fill="#fff4c8"><circle cx="5" cy="29" r=".9"/><circle cx="8" cy="30" r=".7"/><circle cx="3" cy="27" r=".6"/></g></svg>',
  match: '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="3" y="18" width="20" height="10" rx="1.5" fill="#8a4a2a"/><rect x="3" y="18" width="20" height="2.6" fill="#3b2418"/><path d="M10 15L26 5" stroke="#e3c493" stroke-width="2.2" stroke-linecap="round"/><ellipse cx="26.5" cy="4.7" rx="2.4" ry="1.8" transform="rotate(-32 26.5 4.7)" fill="#b52a1e"/></svg>',
  lighter: '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="10" y="11" width="12" height="18" rx="2.5" fill="#c23a2c"/><rect x="10" y="7" width="12" height="5" rx="1" fill="#b9b6b2"/><circle cx="13.5" cy="6" r="2.2" fill="#77736f"/><path d="M19 6c0-3 2-4 2-4s2 2 2 4-1 3-2 3-2-1-2-3z" fill="#ffb347"/></svg>',
  burner: '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="4" y="15" width="11" height="14" rx="3" fill="#2f6db3"/><rect x="13" y="12" width="9" height="5" rx="1.5" fill="#9b9893"/><path d="M22 13h3l1 1.5-1 1.5h-3z" fill="#5c5956"/><path d="M26 14.5c3-1.4 5-.6 5 0s-2 1.4-5 0z" fill="#6fb0ff"/><path d="M26 14.5c1.6-.6 2.6-.3 2.6 0s-1 .6-2.6 0z" fill="#e8f4ff"/></svg>',
};

// ---------- 燃やす画面で描く道具（キャンバス） ----------
// 位置 (x, y) は道具の「火の出るところ」。s は大きさの目安（丸太の1マスの画面上の長さの数倍）
export function drawTool(ctx, id, x, y, s, st) {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (id === 'flint') drawFlint(ctx, s, st);
  else if (id === 'ferro') drawFerro(ctx, s, st);
  else if (id === 'match') drawMatch(ctx, s, st);
  else if (id === 'lighter') drawLighter(ctx, s, st);
  else drawBurner(ctx, s, st);
  ctx.restore();
}
export function flameShape(ctx, w, h, t, inner, outer, core) {
  const sw = Math.sin(t * 17) * w * 0.15;
  const g = ctx.createLinearGradient(0, 0, 0, -h);
  g.addColorStop(0, inner); g.addColorStop(0.5, outer); g.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-w * 0.5, 0); ctx.bezierCurveTo(-w * 0.7, -h * 0.35, -w * 0.25 + sw, -h * 0.7, sw, -h);
  ctx.bezierCurveTo(w * 0.25 + sw, -h * 0.7, w * 0.7, -h * 0.35, w * 0.5, 0);
  ctx.quadraticCurveTo(0, w * 0.4, -w * 0.5, 0); ctx.fill();
  if (core) { ctx.fillStyle = core; ctx.beginPath(); ctx.ellipse(0, -h * 0.2, w * 0.18, h * 0.2, 0, 0, 6.283); ctx.fill(); }
}
// ---------- 修正⑧：道具の絵を作り込む ----------
// 金属・木・樹脂の質感は、太さ方向のグラデーション（丸み）と細い映り込みで出す
function lin(ctx, x0, y0, x1, y1, stops) { const g = ctx.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) g.addColorStop(o, c); return g; }
const STEEL = [[0, '#3c3f43'], [0.18, '#9aa0a6'], [0.32, '#e9edf0'], [0.45, '#8d9399'], [0.75, '#55595e'], [1, '#2a2c2f']];
const BRASS = [[0, '#5a4313'], [0.25, '#c99a3a'], [0.4, '#f6dc8c'], [0.55, '#b5862c'], [1, '#4d3810']];
let seedN = 1;
const rnd = () => { seedN = (Math.imul(seedN, 1103515245) + 12345) >>> 0; return seedN / 4294967296; };
function speckle(ctx, x, y, w, h, n, col, sz) { ctx.fillStyle = col; for (let i = 0; i < n; i++) ctx.fillRect(x + rnd() * w, y + rnd() * h, sz, sz); }

// 火打ち石：石英の割れ口の石と、木の握りに鋼の刃をはめた火打ち金。st.swing 0〜1（打つと振り下ろす）
function drawFlint(ctx, s, st) {
  seedN = 7;
  // 石：貝殻状の割れ口。面ごとに明るさを変え、縁に細い光
  const P = [[-1.05, 0.62], [-0.78, 0.02], [-0.28, -0.2], [0.02, 0.02], [0.42, 0.06], [0.62, 0.48], [0.18, 0.78], [-0.5, 0.82]].map(([x, y]) => [x * s, y * s]);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = s * 0.25; ctx.shadowOffsetY = s * 0.08;
  ctx.fillStyle = lin(ctx, -s, -0.2 * s, 0.6 * s, 0.8 * s, [[0, '#d8d2c6'], [0.45, '#9d968b'], [1, '#4e4943']]);
  ctx.beginPath(); P.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.save(); ctx.beginPath(); P.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.clip();
  const facets = [
    [[-0.78, 0.02], [-0.28, -0.2], [-0.2, 0.25], [-0.62, 0.35], 'rgba(255,252,240,.30)'],
    [[-0.28, -0.2], [0.02, 0.02], [0.05, 0.32], [-0.2, 0.25], 'rgba(255,250,235,.18)'],
    [[0.02, 0.02], [0.42, 0.06], [0.5, 0.42], [0.05, 0.32], 'rgba(0,0,0,.12)'],
    [[-0.62, 0.35], [-0.2, 0.25], [0.05, 0.32], [-0.05, 0.75], [-0.5, 0.82], 'rgba(0,0,0,.2)'],
  ];
  for (const f of facets) { const col = f.pop(); ctx.fillStyle = col; ctx.beginPath(); f.forEach(([x, y], i) => i ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s)); ctx.closePath(); ctx.fill(); }
  // 割れ口のさざ波（貝殻状の筋）
  ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = Math.max(0.6, s * 0.012);
  for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(-0.35 * s, -0.05 * s, s * (0.12 + i * 0.07), 0.2, 1.4); ctx.stroke(); }
  speckle(ctx, -s, -0.2 * s, 1.6 * s, s, 60, 'rgba(40,34,30,.35)', Math.max(1, s * 0.015));
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,250,240,.55)'; ctx.lineWidth = Math.max(0.8, s * 0.02);
  ctx.beginPath(); ctx.moveTo(-0.78 * s, 0.02 * s); ctx.lineTo(-0.28 * s, -0.2 * s); ctx.lineTo(0.02 * s, 0.02 * s); ctx.stroke();
  // 打つ角：打ったばかりは赤く光る
  if (st.swing > 0.3) { ctx.save(); ctx.globalCompositeOperation = 'lighter'; const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 0.18); g.addColorStop(0, `rgba(255,210,140,${st.swing})`); g.addColorStop(1, 'rgba(255,120,40,0)'); ctx.fillStyle = g; ctx.fillRect(-s * 0.2, -s * 0.2, s * 0.4, s * 0.4); ctx.restore(); }
  // 火打ち金：上で構え、打つと石の角をこすって振り抜ける
  const a = -1.0 + (st.swing || 0) * 1.35;
  ctx.save(); ctx.translate(s * 0.05, -s * 0.12); ctx.rotate(a);
  ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = s * 0.18; ctx.shadowOffsetY = s * 0.06;
  // 木の握り（山形）
  ctx.fillStyle = lin(ctx, 0, -s * 0.62, 0, -s * 0.1, [[0, '#7a4a28'], [0.5, '#5a341b'], [1, '#3a2010']]);
  ctx.beginPath(); ctx.moveTo(-s * 0.05, -s * 0.12); ctx.quadraticCurveTo(s * 0.55, -s * 0.78, s * 1.15, -s * 0.12); ctx.closePath(); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(30,14,6,.5)'; ctx.lineWidth = Math.max(0.6, s * 0.012);
  for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(s * (0.08 + i * 0.07), -s * 0.14); ctx.quadraticCurveTo(s * 0.55, -s * (0.2 + i * 0.08), s * (1.02 - i * 0.07), -s * 0.14); ctx.stroke(); }
  // 鋼の刃（下の縁）
  ctx.fillStyle = lin(ctx, 0, -s * 0.16, 0, -s * 0.02, STEEL);
  ctx.beginPath(); ctx.moveTo(-s * 0.1, -s * 0.15); ctx.lineTo(s * 1.2, -s * 0.15); ctx.quadraticCurveTo(s * 1.26, -s * 0.08, s * 1.18, -s * 0.03); ctx.lineTo(-s * 0.08, -s * 0.03); ctx.quadraticCurveTo(-s * 0.16, -s * 0.09, -s * 0.1, -s * 0.15); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(s * 0.05, -s * 0.125, s * 0.9, Math.max(0.7, s * 0.012));
  // 鋲
  for (const x of [0.25, 0.85]) { ctx.fillStyle = lin(ctx, s * (x - 0.03), -s * 0.24, s * (x + 0.03), -s * 0.18, BRASS); ctx.beginPath(); ctx.arc(s * x, -s * 0.21, s * 0.035, 0, 6.283); ctx.fill(); }
  ctx.restore();
}

// マッチ：側薬のある箱の上で、木の軸と赤い頭薬。火がつくと頭は黒く、軸は根元へ向かって焦げる。st.t は秒
function drawMatch(ctx, s, st) {
  seedN = 11;
  // 箱（下に置いたまま）
  ctx.save(); ctx.translate(s * 0.35, s * 0.55); ctx.rotate(-0.12);
  ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = s * 0.2; ctx.shadowOffsetY = s * 0.06;
  ctx.fillStyle = lin(ctx, 0, -s * 0.3, 0, s * 0.3, [[0, '#d9c49a'], [1, '#b39a6a']]);
  ctx.beginPath(); ctx.roundRect(-s * 0.75, -s * 0.28, s * 1.5, s * 0.56, s * 0.04); ctx.fill();
  ctx.shadowColor = 'transparent';
  // 側薬（ざらざらの茶色の帯）
  ctx.fillStyle = '#4a2c1c'; ctx.fillRect(-s * 0.75, -s * 0.28, s * 1.5, s * 0.12);
  speckle(ctx, -s * 0.75, -s * 0.28, s * 1.5, s * 0.12, 140, 'rgba(150,100,70,.6)', Math.max(1, s * 0.012));
  // ラベル：作り物の意匠（炎の印と横線だけ）
  ctx.strokeStyle = 'rgba(140,40,30,.8)'; ctx.lineWidth = Math.max(1, s * 0.02);
  ctx.strokeRect(-s * 0.6, -s * 0.08, s * 1.2, s * 0.3);
  ctx.fillStyle = 'rgba(160,40,28,.85)'; ctx.beginPath(); ctx.moveTo(-s * 0.4, s * 0.17); ctx.quadraticCurveTo(-s * 0.5, s * 0.02, -s * 0.38, -s * 0.04); ctx.quadraticCurveTo(-s * 0.3, s * 0.05, -s * 0.4, s * 0.17); ctx.fill();
  ctx.fillStyle = 'rgba(80,50,30,.5)'; for (let i = 0; i < 3; i++) ctx.fillRect(-s * 0.2, -s * 0.02 + i * s * 0.07, s * 0.65, Math.max(1, s * 0.02));
  ctx.restore();
  // 軸
  ctx.save(); ctx.rotate(-0.55);
  const L = s * 1.7, w = s * 0.1;
  const burnt = st.lit ? Math.min(0.55, (st.t || 0) * 0.12) : 0;   // 焦げて黒くなった長さの割合
  ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = s * 0.12; ctx.shadowOffsetY = s * 0.05;
  ctx.fillStyle = lin(ctx, 0, -w / 2, 0, w / 2, [[0, '#f6e2b8'], [0.45, '#e2c48e'], [1, '#a9874f']]);
  ctx.fillRect(0, -w / 2, L, w);
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(150,110,60,.35)'; ctx.lineWidth = Math.max(0.5, s * 0.008);
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(s * 0.2, -w * 0.25 + i * w * 0.25); ctx.lineTo(L, -w * 0.2 + i * w * 0.25); ctx.stroke(); }
  if (burnt > 0) {
    const g = lin(ctx, 0, 0, L * burnt + s * 0.12, 0, [[0, '#1c1410'], [Math.max(0.01, 1 - 0.12 * s / (L * burnt + s * 0.12)), '#2a1c14'], [1, 'rgba(120,80,40,0)']]);
    ctx.fillStyle = g; ctx.fillRect(0, -w / 2 - 0.5, L * burnt + s * 0.12, w + 1);
    // 焦げた軸の先の赤い縁
    ctx.fillStyle = 'rgba(255,120,40,.5)'; ctx.fillRect(L * burnt - s * 0.01, -w / 2, s * 0.025, w);
  }
  // 頭薬
  ctx.fillStyle = st.lit ? lin(ctx, 0, -w, 0, w, [[0, '#4a3226'], [1, '#120c09']]) : lin(ctx, 0, -w, 0, w, [[0, '#e8664c'], [0.4, '#b4281c'], [1, '#5e120c']]);
  ctx.beginPath(); ctx.ellipse(-s * 0.02, 0, s * 0.17, s * 0.105, 0, 0, 6.283); ctx.fill();
  if (!st.lit) { ctx.fillStyle = 'rgba(255,220,200,.45)'; ctx.beginPath(); ctx.ellipse(-s * 0.06, -s * 0.04, s * 0.06, s * 0.025, -0.2, 0, 6.283); ctx.fill(); }
  ctx.restore();
  if (st.lit) {
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    flameShape(ctx, s * 0.42, s * 1.05, st.t, 'rgba(255,244,210,.95)', 'rgba(255,150,40,.72)', 'rgba(110,150,255,.4)');
    flameShape(ctx, s * 0.22, s * 0.6, st.t * 1.3, 'rgba(255,255,240,.8)', 'rgba(255,200,120,.5)', null);
    ctx.restore();
  }
}

// メタルマッチ：黒いフェロセリウムの棒（木の握り）と鋼のストライカー。擦り下ろすと白い火花が落ちる。st.swing 0〜1
function drawFerro(ctx, s, st) {
  seedN = 23;
  ctx.save(); ctx.rotate(-0.9);
  // 棒の先が火口のそば（原点より少し上）
  const L = s * 1.4, w = s * 0.13;
  ctx.translate(s * 0.05, 0);
  ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = s * 0.15; ctx.shadowOffsetY = s * 0.05;
  ctx.fillStyle = lin(ctx, 0, -w / 2, 0, w / 2, [[0, '#2a2a2c'], [0.3, '#76777a'], [0.45, '#a9aaad'], [0.6, '#4b4c4f'], [1, '#18181a']]);
  ctx.beginPath(); ctx.roundRect(0, -w / 2, L, w, w * 0.3); ctx.fill();
  ctx.shadowColor = 'transparent';
  speckle(ctx, 0, -w / 2, L * 0.7, w, 90, 'rgba(200,200,205,.35)', Math.max(0.8, s * 0.01));
  // 擦った跡（明るい筋）
  ctx.fillStyle = 'rgba(230,232,236,.5)'; ctx.fillRect(s * 0.1, -w * 0.15, L * 0.55, Math.max(0.8, w * 0.18));
  // 木の握りとひもの穴
  ctx.fillStyle = lin(ctx, 0, -w, 0, w, [[0, '#9a6a40'], [0.4, '#7a4e2c'], [1, '#3e2414']]);
  ctx.beginPath(); ctx.roundRect(L - s * 0.05, -w * 0.95, s * 0.75, w * 1.9, w * 0.5); ctx.fill();
  ctx.strokeStyle = 'rgba(40,20,8,.45)'; ctx.lineWidth = Math.max(0.6, s * 0.01);
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(L, -w * 0.5 + i * w * 0.5); ctx.lineTo(L + s * 0.65, -w * 0.45 + i * w * 0.5); ctx.stroke(); }
  ctx.fillStyle = '#1a120c'; ctx.beginPath(); ctx.arc(L + s * 0.58, 0, w * 0.28, 0, 6.283); ctx.fill();
  ctx.restore();
  // ストライカー：棒に沿って根元から先へ擦り下ろす
  const u = 1 - (st.swing || 0);   // 0：根元 1：先
  const sx = Math.cos(-0.9) * (s * 1.25 - u * s * 1.05), sy = Math.sin(-0.9) * (s * 1.25 - u * s * 1.05);
  ctx.save(); ctx.translate(sx, sy); ctx.rotate(-0.9 + Math.PI / 2 - 0.35);
  ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = s * 0.12; ctx.shadowOffsetY = s * 0.04;
  ctx.fillStyle = lin(ctx, -s * 0.3, 0, s * 0.3, 0, STEEL);
  ctx.beginPath(); ctx.moveTo(-s * 0.32, -s * 0.06); ctx.lineTo(s * 0.32, -s * 0.06); ctx.lineTo(s * 0.32, s * 0.12); ctx.lineTo(s * 0.05, s * 0.12); ctx.lineTo(0, s * 0.06); ctx.lineTo(-s * 0.05, s * 0.12); ctx.lineTo(-s * 0.32, s * 0.12); ctx.closePath(); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = 'rgba(20,20,22,.7)'; ctx.beginPath(); ctx.arc(s * 0.2, s * 0.03, s * 0.035, 0, 6.283); ctx.fill();
  ctx.restore();
}

// ライター：半透明の樹脂の胴（中の燃料の水面が見える）、金属の風防（穴あき）、ぎざぎざのやすり車、押し金。st.lit で炎
function drawLighter(ctx, s, st) {
  seedN = 31;
  const bw = s * 0.62, bh = s * 1.25, x0 = s * 0.12, y0 = s * 0.42;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = s * 0.2; ctx.shadowOffsetY = s * 0.06;
  ctx.fillStyle = lin(ctx, x0, 0, x0 + bw, 0, [[0, 'rgba(120,20,16,.95)'], [0.25, 'rgba(220,60,44,.85)'], [0.42, 'rgba(255,140,120,.75)'], [0.6, 'rgba(200,44,32,.85)'], [1, 'rgba(90,14,10,.95)']]);
  ctx.beginPath(); ctx.roundRect(x0, y0, bw, bh, s * 0.1); ctx.fill();
  ctx.shadowColor = 'transparent';
  // 燃料（液面と中の芯）
  const lv = y0 + bh * 0.42;
  ctx.fillStyle = 'rgba(255,210,180,.18)'; ctx.fillRect(x0 + s * 0.04, lv, bw - s * 0.08, bh - (lv - y0) - s * 0.05);
  ctx.strokeStyle = 'rgba(255,235,220,.55)'; ctx.lineWidth = Math.max(0.8, s * 0.015); ctx.beginPath(); ctx.moveTo(x0 + s * 0.05, lv); ctx.lineTo(x0 + bw - s * 0.05, lv); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.beginPath(); ctx.moveTo(x0 + bw * 0.5, y0 + s * 0.05); ctx.lineTo(x0 + bw * 0.5, y0 + bh - s * 0.08); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x0 + bw * 0.16, y0 + s * 0.08, s * 0.035, bh * 0.8);
  ctx.restore();
  // 風防（金属・穴）
  const hx = x0 + s * 0.02, hy = y0 - s * 0.36, hw = bw - s * 0.04, hh = s * 0.38;
  ctx.fillStyle = lin(ctx, hx, 0, hx + hw, 0, STEEL); ctx.beginPath(); ctx.roundRect(hx, hy, hw, hh, s * 0.03); ctx.fill();
  ctx.fillStyle = 'rgba(20,20,22,.85)';
  for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) { ctx.beginPath(); ctx.arc(hx + hw * (0.2 + c * 0.2), hy + hh * (0.35 + r * 0.32), s * 0.025, 0, 6.283); ctx.fill(); }
  // 押し金
  ctx.fillStyle = lin(ctx, 0, hy + hh * 0.6, 0, hy + hh * 1.2, [[0, '#d9dcdf'], [1, '#6b6f73']]);
  ctx.beginPath(); ctx.roundRect(hx + hw * 0.45, hy + hh * 0.72, hw * 0.6, hh * 0.42, s * 0.04); ctx.fill();
  // やすり車（ぎざぎざが回る）
  const wx = x0 + s * 0.12, wy = hy - s * 0.02, wr = s * 0.13;
  ctx.fillStyle = lin(ctx, wx - wr, wy, wx + wr, wy, STEEL); ctx.beginPath(); ctx.arc(wx, wy, wr, 0, 6.283); ctx.fill();
  ctx.strokeStyle = 'rgba(30,30,32,.8)'; ctx.lineWidth = Math.max(0.6, s * 0.012);
  for (let i = 0; i < 12; i++) { const a = (st.wheel || 0) * 2.4 + i * 0.5236; ctx.beginPath(); ctx.moveTo(wx + Math.cos(a) * wr * 0.55, wy + Math.sin(a) * wr * 0.55); ctx.lineTo(wx + Math.cos(a) * wr, wy + Math.sin(a) * wr); ctx.stroke(); }
  if (st.lit) {
    ctx.save(); ctx.translate(x0 + bw * 0.55, hy - s * 0.02); ctx.globalCompositeOperation = 'lighter';
    flameShape(ctx, s * 0.3, s * 0.95, st.t, 'rgba(255,246,220,.95)', 'rgba(255,165,60,.72)', 'rgba(90,140,255,.55)');
    flameShape(ctx, s * 0.14, s * 0.48, st.t * 1.4, 'rgba(255,255,245,.85)', 'rgba(255,210,140,.5)', null);
    ctx.restore();
  }
}

// バーナー：青いガス缶、真鍮の火口と調節のつまみ、点火の押し金。炎は青い円錐と白い芯（左下の中心へ噴く）
function drawBurner(ctx, s, st) {
  seedN = 41;
  ctx.save(); ctx.translate(s * 0.62, -s * 0.12);
  // 缶
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = s * 0.22; ctx.shadowOffsetY = s * 0.07;
  ctx.fillStyle = lin(ctx, s * 0.35, 0, s * 1.2, 0, [[0, '#0f2a52'], [0.2, '#2f68b0'], [0.38, '#8fb8ec'], [0.55, '#2c62a8'], [1, '#0c2244']]);
  ctx.beginPath(); ctx.roundRect(s * 0.35, -s * 0.05, s * 0.85, s * 1.45, s * 0.16); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = 'rgba(240,240,236,.9)'; ctx.fillRect(s * 0.35, s * 0.45, s * 0.85, s * 0.28);   // 帯（文字なし）
  ctx.fillStyle = 'rgba(200,60,40,.9)'; ctx.beginPath(); ctx.moveTo(s * 0.55, s * 0.66); ctx.quadraticCurveTo(s * 0.5, s * 0.52, s * 0.58, s * 0.48); ctx.quadraticCurveTo(s * 0.64, s * 0.56, s * 0.55, s * 0.66); ctx.fill();
  // 肩と首（銀）
  ctx.fillStyle = lin(ctx, s * 0.4, 0, s * 1.15, 0, STEEL); ctx.beginPath(); ctx.roundRect(s * 0.45, -s * 0.2, s * 0.65, s * 0.2, s * 0.05); ctx.fill();
  // 本体（黒い樹脂の握りと、つまみ）
  ctx.fillStyle = lin(ctx, 0, -s * 0.45, 0, -s * 0.15, [[0, '#4a4a4c'], [0.5, '#232325'], [1, '#0f0f10']]);
  ctx.beginPath(); ctx.roundRect(s * 0.25, -s * 0.48, s * 0.75, s * 0.32, s * 0.08); ctx.fill();
  ctx.fillStyle = lin(ctx, s * 0.95, 0, s * 1.15, 0, BRASS); ctx.beginPath(); ctx.roundRect(s * 0.98, -s * 0.44, s * 0.16, s * 0.24, s * 0.03); ctx.fill();
  ctx.strokeStyle = 'rgba(60,40,10,.7)'; ctx.lineWidth = Math.max(0.5, s * 0.008);
  for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(s * (1.0 + i * 0.03), -s * 0.43); ctx.lineTo(s * (1.0 + i * 0.03), -s * 0.21); ctx.stroke(); }
  // 点火の押し金（押すと下がる）
  ctx.fillStyle = st.lit ? '#c0392b' : '#e0533f'; ctx.beginPath(); ctx.roundRect(s * 0.5, -s * (st.lit ? 0.52 : 0.56), s * 0.18, s * 0.08, s * 0.03); ctx.fill();
  // 火口（真鍮の筒と、空気の穴）
  ctx.save(); ctx.translate(s * 0.3, -s * 0.32); ctx.rotate(Math.PI + 0.35);
  ctx.fillStyle = lin(ctx, 0, -s * 0.08, 0, s * 0.08, BRASS); ctx.fillRect(0, -s * 0.075, s * 0.55, s * 0.15);
  ctx.fillStyle = lin(ctx, 0, -s * 0.06, 0, s * 0.06, STEEL); ctx.fillRect(s * 0.5, -s * 0.06, s * 0.22, s * 0.12);
  ctx.fillStyle = 'rgba(15,15,15,.85)'; for (const x of [0.12, 0.24]) { ctx.beginPath(); ctx.arc(s * x, 0, s * 0.03, 0, 6.283); ctx.fill(); }
  ctx.restore();
  ctx.restore();
  if (st.lit) {
    // 炎：外の淡い青、内の明るい円錐、芯の白
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.rotate(-Math.PI / 2 - 0.35);
    const fl = 1 + 0.04 * Math.sin((st.t || 0) * 40);
    flameShape(ctx, s * 0.34, s * 1.25 * fl, st.t * 2, 'rgba(200,225,255,.85)', 'rgba(60,120,255,.55)', null);
    flameShape(ctx, s * 0.16, s * 0.62 * fl, st.t * 2.3, 'rgba(235,245,255,.95)', 'rgba(110,170,255,.7)', null);
    flameShape(ctx, s * 0.07, s * 0.28, st.t * 2.7, 'rgba(255,255,255,1)', 'rgba(200,230,255,.8)', null);
    ctx.restore();
  }
}
