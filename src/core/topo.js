// 連結成分（仕様書「連結成分」）：溝・口・ブロックを幅優先で数える
import { N, NN, C, KIND, SQ } from './grid.js';

export function makeTopo() {
  return {
    queue: new Int32Array(NN),
    slotId: new Int16Array(NN),
    blockId: new Int16Array(NN),
    mouthMark: new Uint8Array(NN), seen: new Uint8Array(NN),
    solid: new Int32Array(NN), nSolid: 0,
    slotCells: new Int32Array(NN), nSlotCells: 0,
    inside: null,
    // 溝ごと
    nSlots: 0,
    slotArea: new Float64Array(NN), slotPerim: new Float64Array(NN),
    slotMouths: new Int32Array(NN), slotWindMouths: new Float64Array(NN),
    slotCenter: new Uint8Array(NN),
    // ブロックごと
    nBlocks: 0, blockSize: new Int32Array(NN),
    mouthDirs: [], // [{slot, dx, dy}]
  };
}

function isSolid(k) { return k === KIND.WOOD || k === KIND.CHAR || k === KIND.KNOT; }

// windFrom: 風が来る向きの単位ベクトル（なければ null）
export function computeTopo(tp, kind, windFrom) {
  const q = tp.queue, sid = tp.slotId, bid = tp.blockId;
  sid.fill(-1); bid.fill(-1); tp.mouthMark.fill(0);
  tp.mouthDirs = [];
  // 固体マスの一覧
  let ns = 0;
  for (let i = 0; i < NN; i++) if (isSolid(kind[i])) tp.solid[ns++] = i;
  tp.nSolid = ns;

  // 溝
  let nsc = 0;
  for (let i = 0; i < NN; i++) if (kind[i] === KIND.SLOT) tp.slotCells[nsc++] = i;
  tp.nSlotCells = nsc;
  let nSlots = 0;
  for (let i0 = 0; i0 < NN; i0++) {
    if (kind[i0] !== KIND.SLOT || sid[i0] >= 0) continue;
    const s = nSlots++;
    let head = 0, tail = 0, area = 0, perim = 0, center = 0;
    q[tail++] = i0; sid[i0] = s;
    while (head < tail) {
      const i = q[head++];
      area++;
      const x = i % N, y = (i / N) | 0;
      const dx = x + 0.5 - C, dy = y + 0.5 - C;
      if (dx * dx + dy * dy <= 4.0) center = 1;
      const nb0 = i - 1, nb1 = i + 1, nb2 = i - N, nb3 = i + N;
      for (let t = 0; t < 4; t++) {
        const n = t === 0 ? nb0 : t === 1 ? nb1 : t === 2 ? nb2 : nb3;
        const kn = kind[n];
        if (kn === KIND.SLOT) { if (sid[n] < 0) { sid[n] = s; q[tail++] = n; } }
        else if (kn !== KIND.OUT) { /* 壁との境（長さは下で向きに依らない形で数える） */ }
        else tp.mouthMark[i] = 1;
      }
    }
    tp.slotArea[s] = area; tp.slotPerim[s] = 0; tp.slotCenter[s] = center;
    tp.slotMouths[s] = 0; tp.slotWindMouths[s] = 0;
  }
  tp.nSlots = nSlots;
  // 壁の長さ：壁マスごとに、その溝に開いた面の数 n の √n を足す（斜めの階段でも長さが合う）
  for (let j = 0; j < ns; j++) {
    const i = tp.solid[j];
    let sa = -1, ca = 0, sb = -1, cb = 0;
    const nbs = [i - 1, i + 1, i - N, i + N];
    for (let t = 0; t < 4; t++) {
      const n = nbs[t];
      if (kind[n] !== KIND.SLOT) continue;
      const s = sid[n];
      if (s === sa || sa < 0) { sa = s; ca++; } else if (s === sb || sb < 0) { sb = s; cb++; }
    }
    if (sa >= 0) tp.slotPerim[sa] += SQ[ca];
    if (sb >= 0) tp.slotPerim[sb] += SQ[cb];
  }

  // 口：外に接する溝マスを8近傍でまとめる
  const seen = tp.seen; seen.fill(0);
  for (let i0 = 0; i0 < NN; i0++) {
    if (!tp.mouthMark[i0] || seen[i0]) continue;
    let head = 0, tail = 0, sx = 0, sy = 0, cnt = 0;
    q[tail++] = i0; seen[i0] = 1;
    while (head < tail) {
      const i = q[head++];
      const x = i % N, y = (i / N) | 0;
      sx += x + 0.5 - C; sy += y + 0.5 - C; cnt++;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const n = i + oy * N + ox;
        if (n >= 0 && n < NN && tp.mouthMark[n] && !seen[n]) { seen[n] = 1; q[tail++] = n; }
      }
    }
    const s = sid[i0];
    tp.slotMouths[s]++;
    const len = Math.sqrt(sx * sx + sy * sy) || 1;
    const dx = sx / len, dy = sy / len;
    tp.mouthDirs.push({ slot: s, dx, dy });
    if (windFrom && dx * windFrom.x + dy * windFrom.y > 0) tp.slotWindMouths[s]++;
  }

  // ブロック
  let nb = 0;
  for (let j = 0; j < ns; j++) {
    const i0 = tp.solid[j];
    if (bid[i0] >= 0) continue;
    const b = nb++;
    let head = 0, tail = 0;
    q[tail++] = i0; bid[i0] = b;
    while (head < tail) {
      const i = q[head++];
      let n = i - 1; if (bid[n] < 0 && isSolid(kind[n])) { bid[n] = b; q[tail++] = n; }
      n = i + 1; if (bid[n] < 0 && isSolid(kind[n])) { bid[n] = b; q[tail++] = n; }
      n = i - N; if (bid[n] < 0 && isSolid(kind[n])) { bid[n] = b; q[tail++] = n; }
      n = i + N; if (bid[n] < 0 && isSolid(kind[n])) { bid[n] = b; q[tail++] = n; }
    }
    tp.blockSize[b] = tail;
  }
  tp.nBlocks = nb;
  return tp;
}
