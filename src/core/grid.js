// 丸太の形と格子（仕様書「計算モデル：格子と配列」）
export const N = 56;
export const NN = N * N;
export const C = 28; // 丸太の中心（マスの角）

// 24方向（15°刻み、上が0、時計回り）の sin・cos を数字で書いた表（Math.sin を使わない）
const S7 = [0, 0.25881904510252074, 0.5, 0.7071067811865476, 0.8660254037844386, 0.9659258262890683, 1];
export const DIR_X = new Float64Array(24); // 画面右が正
export const DIR_Y = new Float64Array(24); // 画面下が正
for (let k = 0; k < 24; k++) {
  // sinθ, cosθ を対称性で組み立てる
  const q = Math.floor(k / 6), r = k % 6;
  let s, c;
  if (q === 0) { s = S7[r]; c = S7[6 - r]; }
  else if (q === 1) { s = S7[6 - r]; c = -S7[r]; }
  else if (q === 2) { s = -S7[r]; c = -S7[6 - r]; }
  else { s = -S7[6 - r]; c = S7[r]; }
  DIR_X[k] = s;
  DIR_Y[k] = -c;
}

// 開いた面の数 n に対する √n（斜めの壁は階段になり面が増えるので、√n で割り戻して向きによる差を消す）
export const SQ = [0, 1, 1.4142135623730951, 1.7320508075688772, 2];
export const SQN = [0, 1, 0.7071067811865476, 0.5773502691896257, 0.5]; // √n / n

export const KIND = { OUT: 0, WOOD: 1, CHAR: 2, SLOT: 3, KNOT: 4 };

// 丸太の定義 def = { species, shape:{type:'circle',r} | {type:'ellipse',a,b,rot}, knots:[{x,y,r}], wind:{from,strength} }
export function makeLog(def) {
  const sh = def.shape || { type: 'circle', r: 26 };
  const a = sh.type === 'ellipse' ? sh.a : (sh.r || 26);
  const b = sh.type === 'ellipse' ? sh.b : (sh.r || 26);
  const rk = sh.type === 'ellipse' ? (((sh.rot || 0) / 15) | 0) % 24 : 0;
  // 回転：楕円の長軸 a を「上向き rot」に合わせる。座標を -rot 回して判定する。
  const ux = DIR_X[rk], uy = DIR_Y[rk];        // 長軸の向き（上が0）
  const vx = -uy, vy = ux;                       // 直交方向
  const inside = new Uint8Array(NN);
  const dist = new Float32Array(NN);
  const knot = new Uint8Array(NN);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x + 0.5 - C, dy = y + 0.5 - C;
    const pa = dx * ux + dy * uy, pb = dx * vx + dy * vy;
    const q = (pa / a) * (pa / a) + (pb / b) * (pb / b);
    const i = y * N + x;
    if (q <= 1) { inside[i] = 1; dist[i] = Math.sqrt(q); }
  }
  for (const kn of (def.knots || [])) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (!inside[i]) continue;
      const dx = x + 0.5 - kn.x, dy = y + 0.5 - kn.y;
      if (dx * dx + dy * dy <= kn.r * kn.r) knot[i] = 1;
    }
  }
  // 方向 k の外周までの距離（楕円の式から）
  const radius = new Float64Array(24);
  for (let k = 0; k < 24; k++) {
    const pa = DIR_X[k] * ux + DIR_Y[k] * uy, pb = DIR_X[k] * vx + DIR_Y[k] * vy;
    radius[k] = 1 / Math.sqrt((pa / a) * (pa / a) + (pb / b) * (pb / b));
  }
  return { def, inside, dist, knot, radius, a, b };
}

// 吸着点：番号 = 段 j (0..13) × 24 + 方向 k。中心は 0 だけを使う。
export const RINGS = 13;
export function snapPoint(log, idx) {
  if (idx <= 0) return { x: C, y: C };
  const j = Math.floor(idx / 24), k = idx % 24;
  const r = log.radius[k] * j / RINGS;
  return { x: C + DIR_X[k] * r, y: C + DIR_Y[k] * r };
}
export function rimIndex(k) { return RINGS * 24 + (((k % 24) + 24) % 24); }
export function isRim(idx) { return Math.floor(idx / 24) === RINGS; }
