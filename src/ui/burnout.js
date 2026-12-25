// 最後まで燃やすときの崩れ方（修正⑫〜⑭）。燃やす画面とタイトルで共通に使う。
// ・くさびはクッキーのように上から欠ける（view.st.hgt：マスごとの壁の高さ）。残った木は燃え続ける
// ・燃え抜けた所は中心から不揃いな輪で穴になる（view.st.burnHoles）。はじめからの溝はすぐ穴（view.st.slot0）
// ・壁が崩れきったら、台座もマスごとに違う速さで沈み、ところどころ崩れて灰の粉が舞う（view.st.stH）
// ・見るためだけの続き。sim.dropCells / clearRest は通常のプレイと自動試算では使わない
import { N, C, KIND } from '../core/grid.js';

export function createBurnout(o) {
  // o = { sim, log, view, frame: () => f, top: () => ({ woodImg, field }), parts, audio, Dw, slot0, species }
  const { sim, log, view } = o;
  const st = view.st;
  const quiet = { creak() {}, crumble() {} };
  const au = o.audio || quiet;
  const f0 = Float32Array.from(sim.fuel);
  const cand = [];
  let cool = 0.8, cleared = false;
  const fallen = { inward: 0, outward: 0, crumbIn: 0, crumbOut: 0, bigIn: 0, bigOut: 0 };   // 内側・外側に落ちた数（確かめ用）。修正⑰：かけらと大きな塊に分けて数える
  sim.dropBlock(-1);
  st.burnHoles = { r: 0, ph: [Math.random() * 6.28, Math.random() * 6.28] };
  st.slot0 = o.slot0 || null;
  st.hgt = new Float32Array(N * N).fill(1); st.hgtVer = 1;
  st.stH = null; st.stHVer = 0;
  st.hOff = flameDrop;

  function solidAt(i) { const k = sim.kind[i]; return log.inside[i] && k !== KIND.SLOT && k !== KIND.OUT; }
  // むき出しの度合い：となり4マスのうち、無い・低いものの数（0〜4）。細く立った柱ほど大きい
  function exposedAt(i) {
    const H = st.hgt, h = H[i];
    let e = 0;
    for (const n of [i - 1, i + 1, i - N, i + N]) if (!log.inside[n] || !solidAt(n) || H[n] < h - 0.05) e++;
    return e;
  }
  function crumbEvent(cells, inward, thick, top, crumb) {
    let fx = 0, fy = 0;
    for (const i of cells) { fx += i % N + 0.5; fy += ((i / N) | 0) + 0.5; }
    fallen[inward ? 'inward' : 'outward']++; fallen[(crumb ? 'crumb' : 'big') + (inward ? 'In' : 'Out')]++;
    return { cells, gx: fx / cells.length, gy: fy / cells.length, inward, thick, top, crumb, bo: true };
  }
  function buildTop() { const t = o.top(); view.buildTop(t.woodImg, t.field, null); }
  // 炎の位置：欠けて低くなった壁の上で燃える火は、その高さに下げて描く
  function flameDrop(gx, gy) {
    const H = st.hgt; if (!H) return 0;
    const x0 = Math.floor(gx), y0 = Math.floor(gy);
    let s = 0, n = 0;
    for (let y = y0 - 1; y <= y0 + 1; y++) for (let x = x0 - 1; x <= x0 + 1; x++) { const i = y * N + x; if (i >= 0 && i < N * N && solidAt(i)) { s += H[i]; n++; } }
    return n ? (1 - s / n) * o.Dw : (st.pitD || o.Dw);
  }

  // 燃え抜けた所が中心から広がる速さ
  function growHoles(dt) {
    if (st.burnHoles) st.burnHoles.r = Math.min(C + 8, st.burnHoles.r + dt * (C + 8) / (sim.remaining < 0.1 ? 3 : 6));
  }

  // 修正⑮：支えのない細い柱は立っていられない。まわり8マスのうち、同じくらいの高さの壁が2つ以下なら倒れる
  let toppleCool = 0;
  function topple(dt) {
    toppleCool -= dt;
    if (toppleCool > 0 || st.falling.length >= 6) return;
    const H = st.hgt;
    const weak = (i) => {
      if (!solidAt(i) || H[i] < 0.3) return false;
      let sup = 0;
      for (const n of [i - 1, i + 1, i - N, i + N, i - N - 1, i - N + 1, i + N - 1, i + N + 1]) if (log.inside[n] && solidAt(n) && H[n] >= H[i] * 0.6) sup++;
      return sup <= 2;
    };
    let seed = -1;
    for (let i = 0; i < N * N; i++) if (weak(i)) { seed = i; break; }
    if (seed < 0) return;
    // となり合う細い柱はまとめて1本として倒す
    const cells = [seed], inB = new Set(cells);
    for (let j = 0; j < cells.length && cells.length < 12; j++) for (const n of [cells[j] - 1, cells[j] + 1, cells[j] - N, cells[j] + N]) if (!inB.has(n) && weak(n)) { inB.add(n); cells.push(n); }
    let hs = 0; for (const i of cells) hs += H[i];
    buildTop();
    // 修正⑰：細い柱は内側から痩せて重心が外へ寄るので、7割は外へ開くように倒れる
    const ev = crumbEvent(cells, Math.random() < 0.3, o.Dw * hs / cells.length, 0, false);
    sim.dropCells(cells, ev.inward); sim.events.pop();
    for (const i of cells) H[i] = 0;
    view.startFall(ev, o.frame()); st.hgtVer++;
    toppleCool = 0.18 + Math.random() * 0.25;
  }

  // かけらを1つ欠く。壁が残っていれば true
  function crumble(dt, late) {
    topple(dt);
    cool -= dt;
    if (cool > 0 || st.falling.length >= 4) return true;
    if (sim.topoDirty) sim.dropBlock(-1);
    const H = st.hgt;
    let tot = 0, nSolid = 0;
    cand.length = 0;
    for (let i = 0; i < N * N; i++) {
      if (!solidAt(i)) continue;
      nSolid++;
      const ex = exposedAt(i);
      if (!ex) continue;
      const burnt = f0[i] > 0 ? 1 - sim.fuel[i] / f0[i] : 1;
      const w = (0.05 + burnt * burnt * 2 + (late ? 1 : 0)) * (ex >= 3 ? 6 : ex >= 2 ? 2 : 1) * (0.4 + H[i]);
      cand.push(i, w); tot += w;
    }
    if (!nSolid) { if (late && !cleared) { cleared = true; sim.clearRest(); } return false; }
    if (!cand.length) { if (late) { cleared = true; sim.clearRest(); st.hgtVer++; } return !late; }
    let r = Math.random() * tot, seed = cand[0];
    for (let j = 0; j < cand.length; j += 2) { r -= cand[j + 1]; if (r <= 0) { seed = cand[j]; break; } }
    // まるごと倒れる：くさび全体がよく燃えていて、くじに当たったとき（まれ）
    const q = sim.tp.blockId[seed];
    if (q >= 0 && !late && Math.random() < 0.06) {
      let F = 0, F1 = 0, hs = 0, hn = 0;
      const cells = [];
      for (let i = 0; i < N * N; i++) if (sim.tp.blockId[i] === q && solidAt(i)) { F += sim.fuel[i]; F1 += f0[i]; hs += H[i]; hn++; cells.push(i); }
      if (F1 > 0 && F / F1 < 0.35) {
        buildTop();
        // 修正⑰：くさびまるごとも、7割は外へ開くように倒れる（実物も最後は開いてばらける）
        const ev = crumbEvent(cells, Math.random() < 0.3, o.Dw * (hn ? hs / hn : 1), 0, false);
        sim.dropCells(cells, ev.inward); sim.events.pop();
        view.startFall(ev, o.frame()); au.crumble(Math.min(20, cells.length / 8));
        cool = 0.8 + Math.random() * 1.6; st.hgtVer++;
        return true;
      }
    }
    // かけらの大きさ：ほとんどは小さく、ときどき大きい（対数正規）
    let gauss = 0; for (let j = 0; j < 4; j++) gauss += Math.random(); gauss = (gauss - 2) * 1.73;
    const size = Math.max(3, Math.min(late ? 140 : 90, Math.round(Math.exp(Math.log(late ? 20 : 12) + 0.8 * gauss))));
    const dh = late ? 1 : 0.22 + Math.random() * 0.5;    // どれだけ上から欠けるか
    const blob = [seed], inB = new Set([seed]);
    for (let j = 0; j < blob.length && blob.length < size; j++) {
      const i = blob[j];
      for (const n of [i - 1, i + 1, i - N, i + N, i - N - 1, i - N + 1, i + N - 1, i + N + 1]) {
        if (blob.length >= size || inB.has(n) || !solidAt(n)) continue;
        const burnt = f0[n] > 0 ? 1 - sim.fuel[n] / f0[n] : 1;
        if (Math.random() < 0.6 + 0.35 * burnt) { blob.push(n); inB.add(n); }
      }
    }
    // 細く取り残される柱（三方が無い・低い）もいっしょに落とす
    for (const i of [...blob]) for (const n of [i - 1, i + 1, i - N, i + N, i - 2, i + 2, i - 2 * N, i + 2 * N]) {
      if (n < 0 || n >= N * N || inB.has(n) || !solidAt(n)) continue;
      let low = 0;
      for (const m of [n - 1, n + 1, n - N, n + N]) if (inB.has(m) || !log.inside[m] || !solidAt(m) || H[m] < H[n] - 0.25) low++;
      if (low >= 3) { blob.push(n); inB.add(n); }
    }
    const sx = seed % N + 0.5 - C, sy = ((seed / N) | 0) + 0.5 - C, sd = Math.sqrt(sx * sx + sy * sy);
    const gone = [], cells = [];
    let topOff = 1;
    for (const i of blob) {
      const h0 = H[i], h1 = h0 - dh * (0.7 + 0.3 * Math.random());
      topOff = Math.min(topOff, 1 - h0);
      cells.push(i);
      if (h1 < 0.12) { H[i] = 0; gone.push(i); }
      else { H[i] = h1; sim.fuel[i] *= h1 / h0; }   // 欠けた分だけ燃えるものも減る
    }
    buildTop();
    // 修正⑯⑰：壁は炎のある内側（溝の側）から痩せ、はがれる炭や熾火は多くが内側（切り株の上）へ落ちる
    const inward = Math.random() < (sd < C * 0.45 ? 0.85 : 0.8);
    const ev = crumbEvent(cells, inward, Math.max(st.s * 1.5, o.Dw * Math.min(1, dh)), o.Dw * topOff, true);
    if (gone.length) { sim.dropCells(gone, inward); sim.events.pop(); }
    view.startFall(ev, o.frame());
    st.hgtVer++;
    au.crumble(blob.length);   // 修正⑰：きしみではなく、炭が崩れる軽い音
    const mean = late ? 0.35 : 0.75;
    cool = Math.random() < 0.22 ? 0.08 + Math.random() * 0.2 : -Math.log(1 - Math.random()) * mean;
    return true;
  }

  // ---------- 台座が沈んで灰になる（修正⑭）----------
  // マスごとに、沈む先（中ほどが少し高い灰の山＋まだら）と速さ（縁ほど速い・まだら）を決め、
  // ところどころで一気に崩れて灰の粉が舞う
  let stump = null;
  function startStump() {
    const H = new Float32Array(N * N), tgt = new Float32Array(N * N), rate = new Float32Array(N * N);
    const ph = [Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28];
    const T = o.species === 'nara' ? 9 : 7;
    for (let i = 0; i < N * N; i++) {
      if (!log.inside[i]) continue;
      const x = i % N + 0.5 - C, y = ((i / N) | 0) + 0.5 - C, d = Math.sqrt(x * x + y * y) / C, a = Math.atan2(y, x);
      const nz = 0.5 + 0.25 * Math.sin(3 * a + ph[0] + d * 4) + 0.25 * Math.sin(x * 0.7 + ph[1]) * Math.sin(y * 0.6 + ph[2]);
      H[i] = 1;
      tgt[i] = 0.04 + 0.2 * Math.max(0, 1 - d) ** 1.3 + 0.07 * nz;
      rate[i] = (0.5 + nz) * (1 + 0.6 * (1 - d)) / T;   // 修正⑰：熾火がたまる中心から燃え進み、すり鉢状に。樹皮側の外周が最後まで残る
    }
    stump = { H, tgt, rate, cool: 0.3 };
    st.stH = H; st.stHVer = 1;
  }
  // 沈みきったら true
  function sinkStump(dt) {
    if (!stump) startStump();
    const { H, tgt, rate } = stump;
    let left = 0;
    for (let i = 0; i < N * N; i++) {
      if (!log.inside[i] || H[i] <= tgt[i]) continue;
      H[i] = Math.max(tgt[i], H[i] - rate[i] * dt * (0.4 + Math.random() * 1.2));
      if (H[i] > tgt[i] + 0.01) left++;
    }
    // 修正⑱：すり鉢の縁は、内側のとなりより0.12までしか高く残さない（段差の側面は描かないので、奥の縁が宙に浮いて見えないように）。縁は内側を追って崩れていく
    for (let i = 0; i < N * N; i++) {
      if (!log.inside[i]) continue;
      let m = 1;
      for (const n of [i - 1, i + 1, i - N, i + N]) if (log.inside[n] && H[n] < m) m = H[n];
      if (H[i] > m + 0.12) H[i] = Math.max(tgt[i], m + 0.12);
    }
    // ところどころで一気に崩れる
    stump.cool -= dt;
    if (stump.cool <= 0 && left) {
      stump.cool = -Math.log(1 - Math.random()) * 0.32;
      let seed = -1;
      for (let k = 0; k < 30 && seed < 0; k++) { const i = (Math.random() * N * N) | 0; if (log.inside[i] && H[i] > tgt[i] + 0.12) seed = i; }
      if (seed >= 0) {
        const n = 6 + ((Math.random() * 28) | 0), dh = 0.12 + Math.random() * 0.25;
        const blob = [seed], inB = new Set(blob);
        for (let j = 0; j < blob.length && blob.length < n; j++) for (const m of [blob[j] - 1, blob[j] + 1, blob[j] - N, blob[j] + N]) {
          if (blob.length < n && !inB.has(m) && log.inside[m] && Math.random() < 0.7) { blob.push(m); inB.add(m); }
        }
        for (const i of blob) H[i] = Math.max(tgt[i], H[i] - dh);
        // 灰の粉がふわっと舞う
        const f = o.frame(), p = view.toScreen(f, seed % N + 0.5, ((seed / N) | 0) + 0.5);
        const y = p.y + f.hb - (f.hb - (st.pitDw || o.Dw)) * H[seed];
        if (o.parts && f.obl > 0.5) {
          for (let k = 0; k < 4 + blob.length / 4; k++) o.parts.spawn(6, p.x + (Math.random() - 0.5) * st.s * 4, y, 0, 10);
          if (Math.random() < 0.6) o.parts.spawn(2, p.x, y, 0, 0);
          if (Math.random() < 0.5) o.parts.spawn(1, p.x, y, (Math.random() - 0.5) * 30, -20);
        }
        au.crumble(blob.length);
      }
    }
    st.stHVer++;
    return left === 0;
  }
  // 片付け：中心 (gx, gy) から半径 r の灰をすくう
  function scoop(gx, gy, r) {
    if (!stump) return;
    for (let i = 0; i < N * N; i++) {
      if (!log.inside[i]) continue;
      const x = i % N + 0.5 - gx, y = ((i / N) | 0) + 0.5 - gy;
      if (x * x + y * y < r * r) stump.H[i] = 0;
    }
    st.stHVer++;
  }
  function clearAll() { if (stump) { stump.H.fill(0); st.stHVer++; } }

  function dispose() {
    st.burnHoles = null; st.slot0 = null; st.hgt = null; st.hgtVer = 0; st.stH = null; st.stHVer = 0; st.hOff = null;
  }
  return { crumble, growHoles, sinkStump, scoop, clearAll, dispose, flameDrop, fallen, get stump() { return stump; } };
}
