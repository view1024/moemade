// 音の土台（実装計画 段階1の作業8）：最初のタップで始める仕組み、雑音の素材、チェーンソー・カンッの音。
// すべて WebAudio でその場で作り、音源ファイルは使わない（仕様書「音」）。
let ac = null, master = null, noiseBuf = null, volume = 0.8;
let idle = null; // 指を置いているあいだのエンジン音

export function unlock() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -18; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.2;
  master = ac.createGain(); master.gain.value = volume;
  master.connect(comp); comp.connect(ac.destination);
  // 2秒の白色雑音（起動時に1回だけ作って使い回す）
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const ch = noiseBuf.getChannelData(0);
  let s = 12345;
  for (let i = 0; i < ch.length; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; ch[i] = (s / 4294967296) * 2 - 1; }
}
export function setVolume(v) { volume = v; if (master) master.gain.value = v; }
// 設定の音量（0〜100）。初期の70でこれまでの大きさ（0.8）になる
export function setVolumePct(p) { setVolume(Math.max(0, p) / 70 * 0.8); }
export function ready() { return !!ac && ac.state === 'running'; }

// チェーンソー：110Hz ののこぎり波と倍音に、12Hz のうなり
function saw(level, dur) {
  const t = ac.currentTime;
  const out = ac.createGain(); out.gain.value = 0; out.connect(master);
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800; lp.Q.value = 0.7; lp.connect(out);
  const o1 = ac.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 110;
  const o2 = ac.createOscillator(); o2.type = 'square'; o2.frequency.value = 220.7;
  const g2 = ac.createGain(); g2.gain.value = 0.25;
  const trem = ac.createOscillator(); trem.frequency.value = 12;
  const tg = ac.createGain(); tg.gain.value = 0.35;
  const am = ac.createGain(); am.gain.value = 0.65;
  trem.connect(tg); tg.connect(am.gain);
  o1.connect(am); o2.connect(g2); g2.connect(am); am.connect(lp);
  const nz = ac.createBufferSource(); nz.buffer = noiseBuf; nz.loop = true;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.8;
  const ng = ac.createGain(); ng.gain.value = 0.08; nz.connect(bp); bp.connect(ng); ng.connect(out);
  for (const o of [o1, o2, trem, nz]) o.start(t);
  return { out, o1, o2, lp, ng, nodes: [o1, o2, trem, nz], level, dur };
}

export function engineStart() {
  if (!ready() || idle) return;
  idle = saw(0.12);
  const t = ac.currentTime;
  idle.out.gain.setTargetAtTime(0.11, t, 0.03);
}
export function engineStop() {
  if (!idle) return;
  const v = idle; idle = null;
  const t = ac.currentTime;
  v.out.gain.setTargetAtTime(0, t, 0.05);
  for (const n of v.nodes) n.stop(t + 0.3);
}
// 切ったとき：0.4秒、回転を上げて木を噛む音
export function cutSound(strength = 1, depth = 1) {
  if (!ready()) return;
  const v = saw(0.3 + depth * 0.08), t = ac.currentTime;
  // 修正⑥：深いほど低く長く。最後に刃が木から抜ける「コッ」と、細かい木くずの音
  const dl = 0.4 + depth * 0.12;
  setTimeout(() => { if (!ready()) return; const t2 = ac.currentTime; woodKnock(t2, 1 - depth * 0.12); for (let i = 0; i < 5; i++) grainTick(t2 - 0.25 + Math.random() * 0.25); }, dl * 1000 - 60);
  const fk = 1 - depth * 0.1;
  v.o1.frequency.setValueAtTime(130 * fk, t); v.o1.frequency.linearRampToValueAtTime(165 * fk, t + 0.12); v.o1.frequency.linearRampToValueAtTime(120 * fk, t + dl);
  v.o2.frequency.setValueAtTime(262, t); v.o2.frequency.linearRampToValueAtTime(333, t + 0.12);
  v.lp.frequency.setValueAtTime(2400, t);
  v.ng.gain.setValueAtTime(0.35, t); v.ng.gain.linearRampToValueAtTime(0.05, t + dl);
  v.out.gain.setValueAtTime(0, t); v.out.gain.linearRampToValueAtTime(0.3 * strength, t + 0.03); v.out.gain.setTargetAtTime(0, t + dl - 0.1, 0.05);
  for (const n of v.nodes) n.stop(t + dl + 0.2);
}
function woodKnock(t, k) {
  const o = ac.createOscillator(); o.type = 'triangle';
  o.frequency.setValueAtTime(420 * k, t); o.frequency.exponentialRampToValueAtTime(180 * k, t + 0.07);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.14);
}
function grainTick(t) {
  const b = ac.createBufferSource(); b.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2500 + Math.random() * 2500; bp.Q.value = 2;
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0003, t + 0.025);
  b.connect(bp); bp.connect(g); g.connect(master); b.start(t, Math.random()); b.stop(t + 0.03);
}
// 節に当たった：2.4kHz の正弦波、0.08秒
export function kan() {
  if (!ready()) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = 2400;
  const o2 = ac.createOscillator(); o2.type = 'sine'; o2.frequency.value = 3770;
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
  const g2 = ac.createGain(); g2.gain.value = 0.3;
  o.connect(g); o2.connect(g2); g2.connect(g); g.connect(master);
  o.start(t); o2.start(t); o.stop(t + 0.1); o2.stop(t + 0.1);
}
// 小さな「カチ」（型を置く・戻す）
export function tick(freq = 900) {
  if (!ready()) return;
  const t = ac.currentTime;
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 6;
  const g = ac.createGain(); g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
  s.connect(bp); bp.connect(g); g.connect(master);
  s.start(t, Math.random()); s.stop(t + 0.06);
}
// 燃やす（簡易表示）用のパチパチ。power 0〜100
// パチパチ（修正⑥で作り直し）：3つの層を重ねる。
//  ① チリチリ：細かく高い粒（2〜6ms）。火力に応じて秒に最大40回
//  ② パチパチ：3〜6回まとまって鳴る房。木の中の水分や樹脂がはぜる音。房の中は 15〜60ms 間隔、音は明るく少し長い
//  ③ パチッ：ときどきの大きな破裂。低めの胴鳴り（共鳴）つきで、火の粉の弾ける感じ
//  湿った丸太（wet が大きい）では、ジュッという短い蒸気のはぜを混ぜる
let crackleNext = 0, clusterNext = 0, snapNext = 0;
function grain(t, freq, q, len, amp, hp = 0) {
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = q;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(amp, t + 0.0012); g.gain.exponentialRampToValueAtTime(0.0005, t + len);
  let node = bp;
  if (hp) { const h = ac.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = hp; bp.connect(h); node = h; }
  s.connect(bp); node.connect(g); g.connect(master);
  s.start(t, Math.random() * 1.9); s.stop(t + len + 0.02);
}
export function crackle(power, now, wet = 0, sp = null) {
  if (!ready() || power < 1) return;
  const t = ac.currentTime, p = Math.min(1, power / 100);
  const kr = sp ? sp.rate : 1, ks = sp ? sp.snap : 1;   // 修正⑪：樹種（スギはよくはぜ、ナラは静か）
  // ① チリチリ
  if (now >= crackleNext) {
    const rate = (3 + 37 * p) * kr;
    crackleNext = now + (1 / rate) * (0.3 + Math.random() * 1.4);
    grain(t, 3000 + Math.random() * 4000, 1.5, 0.002 + Math.random() * 0.004, 0.08 + 0.22 * p, 1500);
  }
  // ② パチパチの房
  if (now >= clusterNext) {
    clusterNext = now + (0.25 + Math.random() * 1.2) / ((0.25 + p * 1.5) * kr);
    const n = 3 + ((Math.random() * 4) | 0);
    let tt = t + 0.01;
    for (let i = 0; i < n; i++) {
      grain(tt, 1400 + Math.random() * 2600, 2.5, 0.006 + Math.random() * 0.012, (0.25 + 0.45 * p) * (0.6 + Math.random() * 0.4));
      tt += 0.015 + Math.random() * 0.045;
    }
  }
  // ③ 大きなパチッ（胴鳴りつき）
  if (now >= snapNext) {
    snapNext = now + (1.2 + Math.random() * 3.5) / ((0.3 + p) * ks);
    if (p > 0.15) {
      grain(t + 0.02, 2200 + Math.random() * 1500, 1.2, 0.02, 0.55 + 0.35 * p);
      const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(700 + Math.random() * 500, t + 0.02); o.frequency.exponentialRampToValueAtTime(240, t + 0.09);
      const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t + 0.02); g.gain.exponentialRampToValueAtTime(0.18 * p + 0.05, t + 0.024); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.1);
      o.connect(g); g.connect(master); o.start(t + 0.02); o.stop(t + 0.12);
    }
  }
  // 湿った木のジュッ
  if (wet > 6 && Math.random() < 0.02 * Math.min(1, wet / 40)) {
    const s2 = ac.createBufferSource(); s2.buffer = noiseBuf;
    const f2 = ac.createBiquadFilter(); f2.type = 'highpass'; f2.frequency.value = 3500;
    const g2 = ac.createGain(); g2.gain.setValueAtTime(0.0001, t); g2.gain.exponentialRampToValueAtTime(0.12, t + 0.02); g2.gain.exponentialRampToValueAtTime(0.0005, t + 0.35);
    s2.connect(f2); f2.connect(g2); g2.connect(master); s2.start(t, Math.random()); s2.stop(t + 0.4);
  }
}

// ---------- 火をつける道具の音（修正⑥） ----------
// 火打ち石：石と鋼がこすれる「カチッ」と、火花のジャリッ
export function flint() {
  if (!ready()) return;
  const t = ac.currentTime;
  grain(t, 4200, 4, 0.025, 0.55);
  grain(t + 0.004, 7000, 2, 0.06, 0.25, 4000);
  const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = 2900;
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.04);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.05);
}
// 水をかけたジュッ（修正⑨）：強く始まり、1.5秒で弱まる。はぜる粒を散らす
export function sizzle(len = 1.5) {
  if (!ready()) return;
  const t = ac.currentTime;
  const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.setValueAtTime(2600, t); hp.frequency.linearRampToValueAtTime(4200, t + len);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.42, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0005, t + len);
  src.connect(hp); hp.connect(g); g.connect(master); src.start(t, Math.random()); src.stop(t + len + 0.05);
  for (let i = 0; i < 22; i++) grain(t + Math.pow(Math.random(), 1.8) * len, 3000 + Math.random() * 4000, 2, 0.02, 0.1, 2500);
}
// 水を注ぐ音
export function pour(len = 0.8) {
  if (!ready()) return;
  const t = ac.currentTime;
  const src = ac.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 1.4;
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16, t + 0.08); g.gain.setValueAtTime(0.16, t + len * 0.7); g.gain.linearRampToValueAtTime(0.0001, t + len);
  src.connect(bp); bp.connect(g); g.connect(master); src.start(t, Math.random()); src.stop(t + len + 0.05);
}
// 小枝が着いた「コトッ」（修正⑨）
export function twigLand() { if (!ready()) return; woodKnock(ac.currentTime, 1.25); }
// 削りくずが寄るさらさらという音（修正⑨）
export function rustle() {
  if (!ready()) return;
  const t = ac.currentTime;
  const src = ac.createBufferSource(); src.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3800; bp.Q.value = 0.7;
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.09, t + 0.15); g.gain.linearRampToValueAtTime(0.0001, t + 0.55);
  src.connect(bp); bp.connect(g); g.connect(master); src.start(t, Math.random()); src.stop(t + 0.6);
  for (let i = 0; i < 6; i++) grain(t + Math.random() * 0.5, 5000 + Math.random() * 3000, 2, 0.012, 0.08, 3000);
}
// メタルマッチ：鋼で棒を擦り下ろす「ジャッ」と、火花のはぜるチリチリ（修正⑧）
export function ferro() {
  if (!ready()) return;
  const t = ac.currentTime;
  const src = ac.createBufferSource(); src.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
  bp.frequency.setValueAtTime(5200, t); bp.frequency.linearRampToValueAtTime(3200, t + 0.22);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.38, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.26);
  src.connect(bp); bp.connect(g); g.connect(master); src.start(t, Math.random()); src.stop(t + 0.3);
  for (let i = 0; i < 9; i++) grain(t + 0.05 + Math.random() * 0.35, 6000 + Math.random() * 3000, 2, 0.02, 0.12, 3500);
}
// マッチ：箱のやすりをこする「シュッ」から、火がつく「ボッ」
export function matchStrike() {
  if (!ready()) return;
  const t = ac.currentTime;
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
  bp.frequency.setValueAtTime(1800, t); bp.frequency.linearRampToValueAtTime(4200, t + 0.14);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.45, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.18);
  s.connect(bp); bp.connect(g); g.connect(master); s.start(t, 0.3); s.stop(t + 0.2);
  whoosh(t + 0.12, 0.35, 0.4);
}
// ライター：やすりの「チッ」と、炎の小さな「フッ」
export function lighterClick() {
  if (!ready()) return;
  const t = ac.currentTime;
  grain(t, 5200, 3, 0.012, 0.5);
  grain(t + 0.03, 3800, 3, 0.01, 0.3);
  whoosh(t + 0.05, 0.25, 0.22);
}
function whoosh(t, len, amp) {
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(400, t); lp.frequency.exponentialRampToValueAtTime(1600, t + len * 0.3); lp.frequency.exponentialRampToValueAtTime(500, t + len);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(amp, t + len * 0.25); g.gain.exponentialRampToValueAtTime(0.0005, t + len);
  s.connect(lp); lp.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + len + 0.05);
}
// バーナー：押している間「ゴーッ」と鳴り続ける
let burnerNode = null;
export function burner(on) {
  if (!ready()) return;
  const t = ac.currentTime;
  if (on && !burnerNode) {
    const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.6;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.08);
    const g2 = ac.createGain(); g2.gain.value = 0.12;
    s.connect(bp); bp.connect(g); s.connect(hp); hp.connect(g2); g2.connect(g); g.connect(master);
    s.start(t, Math.random());
    burnerNode = { s, g };
    grain(t, 5000, 3, 0.012, 0.4);
  } else if (!on && burnerNode) {
    const n = burnerNode; burnerNode = null;
    n.g.gain.setTargetAtTime(0.0001, t, 0.06); n.s.stop(t + 0.4);
  }
}
// 火が入った「ボウッ」
export function ignite() { if (ready()) { whoosh(ac.currentTime, 0.7, 0.6); } }
// 鍋を下ろした「ゴトッ」と、鉄の「カン」。level：地面に置くときは弱め（修正⑩）
export function potDown(level = 1) {
  if (!ready()) return;
  const t = ac.currentTime;
  const L = level;
  const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.15);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * L, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.22);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.25);
  for (const [f, a0, d] of [[523, 0.07, 0.6], [1311, 0.04, 0.4], [2140, 0.025, 0.25]]) {
    const a = a0 * L;
    const m = ac.createOscillator(); m.type = 'sine'; m.frequency.value = f;
    const mg = ac.createGain(); mg.gain.setValueAtTime(0.0001, t + 0.01); mg.gain.exponentialRampToValueAtTime(a, t + 0.014); mg.gain.exponentialRampToValueAtTime(0.0002, t + d);
    m.connect(mg); mg.connect(master); m.start(t + 0.01); m.stop(t + d + 0.05);
  }
}
let vibOn = true;
export function setVibrate(v) { vibOn = !!v; }
export function canVibrate() { return typeof navigator !== 'undefined' && 'vibrate' in navigator; }
export function vibrate(p) { if (!vibOn) return; try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* 対応しない端末 */ } }

// ---------- 燃やす画面の音（実装計画 段階2の作業6） ----------
// ゴォー（通気）・シュー（蒸発）・沸騰は鳴らし続け、毎フレーム強さだけを変える
let bed = null;
function loopNoise(type, freq, q) {
  const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ac.createGain(); g.gain.value = 0;
  s.connect(f); f.connect(g); g.connect(master);
  s.start(ac.currentTime, Math.random() * 1.5);
  return { s, f, g };
}
export function burnStart() {
  if (!ready() || bed) return;
  bed = { roar: loopNoise('lowpass', 260, 0.9), hiss: loopNoise('bandpass', 5000, 1.5), boil: loopNoise('bandpass', 800, 3), boost: 0 };
  // 沸騰の秒6回の強弱
  const lfo = ac.createOscillator(); lfo.frequency.value = 6;
  const lg = ac.createGain(); lg.gain.value = 0.5;
  bed.boilAmp = ac.createGain(); bed.boilAmp.gain.value = 0.5;
  bed.boil.g.disconnect(); bed.boil.g.connect(bed.boilAmp); bed.boilAmp.connect(master);
  lfo.connect(lg); lg.connect(bed.boilAmp.gain); lfo.start();
  bed.lfo = lfo;
}
// vent：通気の合計（0〜1くらい）、steam：蒸発（0〜1）、boil：沸騰ゲージ（0〜1）
export function burnUpdate(vent, steam, boil) {
  if (!bed) return;
  const t = ac.currentTime;
  const boost = bed.boostUntil && t < bed.boostUntil ? 1.8 : 1;
  // 炎の「息づかい」：ゆっくりした強弱を2つ重ねる
  const breath = 1 + 0.16 * Math.sin(t * 1.3) + 0.09 * Math.sin(t * 3.7 + 1.1);
  bed.roar.g.gain.setTargetAtTime(Math.min(0.5, 0.06 + vent * 0.35) * boost * breath, t, 0.15);
  // 沸騰が近いと、泡のはじける音と、ふたのカタカタ
  if (boil >= 0.7 && Math.random() < (boil - 0.6) * 0.5) bubble(t, boil);
  if (boil >= 0.85 && Math.random() < 0.14) lidTick(t);
  bed.roar.f.frequency.setTargetAtTime(200 + 300 * Math.min(1, vent), t, 0.3);
  bed.hiss.g.gain.setTargetAtTime(Math.min(0.12, steam * 0.12), t, 0.2);
  bed.boil.g.gain.setTargetAtTime(boil >= 0.9 ? 0.25 * Math.min(1, (boil - 0.9) / 0.1 + 0.3) : 0, t, 0.2);
}
function bubble(t, boil) {
  const o = ac.createOscillator(); o.type = 'sine';
  const f0 = 260 + Math.random() * 380;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 1.8, t + 0.04);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05 + 0.06 * boil, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0003, t + 0.06);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.08);
}
function lidTick(t) {
  for (const [f, a] of [[1900 + Math.random() * 400, 0.05], [3600 + Math.random() * 500, 0.025]]) {
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0002, t + 0.07);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.09);
  }
}
export function roarBoost() { if (bed) bed.boostUntil = ac.currentTime + 0.8; }
export function burnStop() {
  if (!bed) return;
  const b = bed; bed = null;
  const t = ac.currentTime;
  for (const n of [b.roar, b.hiss, b.boil]) { n.g.gain.setTargetAtTime(0, t, 0.08); n.s.stop(t + 0.5); }
  b.lfo.stop(t + 0.5);
}
// ミシッ：短い雑音＋80Hz ののこぎり波、0.15秒
export function creak() {
  if (!ready()) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(80, t); o.frequency.linearRampToValueAtTime(62, t + 0.15);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
  o.connect(lp); lp.connect(g); g.connect(master); o.start(t); o.stop(t + 0.18);
  tick(420);
}
// ドスッ：55Hz の正弦波を0.4秒で減衰＋雑音
export function thud() {
  if (!ready()) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.4);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.45);
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
  const ng = ac.createGain(); ng.gain.setValueAtTime(0.5, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
  s.connect(lp); lp.connect(ng); ng.connect(master); s.start(t, Math.random()); s.stop(t + 0.3);
}
// 修正⑰：炭の塊が熾火の上に落ちる「ザッ」。軽くもろいので、低い衝撃音ではなく、こもった雑音が短く鳴る
export function settle(k = 0.5) {
  if (!ready()) return;
  const t = ac.currentTime, d = 0.16 + 0.2 * k;
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = 700 + 500 * (1 - k);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12 + 0.18 * k, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  s.connect(bp); bp.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + d + 0.05);
}
// 修正⑰：面の途中で壁が崩れて失敗したときの合図。小さな「ドサッ」
export function softThud() {
  if (!ready()) return;
  const t = ac.currentTime;
  const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(62, t + 0.22);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.3);
  settle(0.8);
}
// ふいご：雑音を低域だけ通し、300→1,200Hz を0.6秒で動かす
export function bellows() {
  if (!ready()) return;
  const t = ac.currentTime;
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2; lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(1200, t + 0.6);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
  s.connect(lp); lp.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + 0.75);
}

// 節のやにがはぜる「パチッ」（段階3）。続けて鳴りすぎないよう間を空ける
let lastPop = 0;
export function pop() {
  if (!ready()) return;
  const t = ac.currentTime;
  if (t - lastPop < 0.12) return;
  lastPop = t;
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1800;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t, Math.random() * 1.5, 0.1);
}

// ---------- 修正⑩：鍋を持ち上げる・水で火を消す ----------
// 鍋の取っ手が鳴る小さな「カチャ」
// 段階B：火ばさみの鉄がカチッと噛み合う音
// 段階C：スキレットの油が小さくはぜる音（短い高音のノイズ）
export function oilPop() {
  if (!ready() || !noiseBuf) return;
  const t = ac.currentTime, src = ac.createBufferSource(); src.buffer = noiseBuf;
  const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3200 + Math.random() * 2500;
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06 + Math.random() * 0.05, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0002, t + 0.03 + Math.random() * 0.04);
  src.connect(hp); hp.connect(g); g.connect(master); src.start(t, Math.random() * 0.5); src.stop(t + 0.1);
}
export function tongsClick() {
  if (!ready()) return;
  const t = ac.currentTime;
  for (const [f, a, d, dt] of [[2950, 0.05, 0.07, 0], [4410, 0.025, 0.05, 0.004], [1620, 0.03, 0.12, 0.012]]) {
    const m = ac.createOscillator(); m.type = 'triangle'; m.frequency.value = f;
    const mg = ac.createGain(); mg.gain.setValueAtTime(0.0001, t + dt); mg.gain.exponentialRampToValueAtTime(a, t + dt + 0.002); mg.gain.exponentialRampToValueAtTime(0.0002, t + dt + d);
    m.connect(mg); mg.connect(master); m.start(t + dt); m.stop(t + dt + d + 0.03);
  }
}
export function potLift() {
  if (!ready()) return;
  const t = ac.currentTime;
  for (const [f, a, d, dt] of [[1780, 0.035, 0.18, 0], [2630, 0.02, 0.12, 0.05], [1450, 0.025, 0.15, 0.09]]) {
    const m = ac.createOscillator(); m.type = 'sine'; m.frequency.value = f;
    const mg = ac.createGain(); mg.gain.setValueAtTime(0.0001, t + dt); mg.gain.exponentialRampToValueAtTime(a, t + dt + 0.003); mg.gain.exponentialRampToValueAtTime(0.0002, t + dt + d);
    m.connect(mg); mg.connect(master); m.start(t + dt); m.stop(t + dt + d + 0.03);
  }
}
// ボフッ → ジュッ → シューッと長く → ときどきパチッ
export function quench(len = 2.8) {
  if (!ready()) return;
  const t = ac.currentTime;
  // ボフッ：湯気が一気に立つ低い音
  const s0 = ac.createBufferSource(); s0.buffer = noiseBuf;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(200, t + 0.3);
  const g0 = ac.createGain(); g0.gain.setValueAtTime(0.0001, t); g0.gain.exponentialRampToValueAtTime(0.5, t + 0.015); g0.gain.exponentialRampToValueAtTime(0.0005, t + 0.35);
  s0.connect(lp); lp.connect(g0); g0.connect(master); s0.start(t, Math.random()); s0.stop(t + 0.4);
  // ジュッ：強い高い音がすぐ弱まる
  const s1 = ac.createBufferSource(); s1.buffer = noiseBuf; s1.loop = true;
  const hp1 = ac.createBiquadFilter(); hp1.type = 'highpass'; hp1.frequency.value = 2000;
  const g1 = ac.createGain(); g1.gain.setValueAtTime(0.0001, t); g1.gain.exponentialRampToValueAtTime(0.42, t + 0.02); g1.gain.exponentialRampToValueAtTime(0.0005, t + 0.7);
  s1.connect(hp1); hp1.connect(g1); g1.connect(master); s1.start(t, Math.random()); s1.stop(t + 0.75);
  // シューッ：細く長く、少しふるえながら消える
  const s2 = ac.createBufferSource(); s2.buffer = noiseBuf; s2.loop = true;
  const hp2 = ac.createBiquadFilter(); hp2.type = 'highpass'; hp2.frequency.setValueAtTime(3800, t); hp2.frequency.linearRampToValueAtTime(5200, t + len);
  const g2 = ac.createGain(); g2.gain.setValueAtTime(0.0001, t); g2.gain.exponentialRampToValueAtTime(0.16, t + 0.25); g2.gain.exponentialRampToValueAtTime(0.0005, t + len);
  const lfo = ac.createOscillator(); lfo.frequency.value = 7; const lg = ac.createGain(); lg.gain.value = 0.04; lfo.connect(lg); lg.connect(g2.gain);
  s2.connect(hp2); hp2.connect(g2); g2.connect(master); s2.start(t, Math.random()); s2.stop(t + len + 0.05); lfo.start(t); lfo.stop(t + len + 0.05);
  // はぜる粒と、ときどきのパチッ
  for (let i = 0; i < 26; i++) grain(t + Math.pow(Math.random(), 1.6) * len * 0.8, 3000 + Math.random() * 4000, 2, 0.015, 0.09, 2500);
  for (let i = 0; i < 3; i++) grain(t + 0.3 + Math.random() * len * 0.6, 2000 + Math.random() * 1500, 1.2, 0.02, 0.32);
}
// ポタッ：しずくが落ちる音
export function drip() {
  if (!ready()) return;
  const t = ac.currentTime + Math.random() * 0.05;
  const o = ac.createOscillator(); o.type = 'sine';
  const f0 = 500 + Math.random() * 300;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 2.6, t + 0.035);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.07);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.09);
}

// 修正⑪：節に当たってチェーンソーの刃が跳ね返る「ガツッ」と、チェーンが空転する音
export function kickback() {
  if (!ready()) return;
  const t = ac.currentTime;
  grain(t, 900, 1.5, 0.05, 0.6);
  const o = ac.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(320, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.12);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
  o.connect(lp); lp.connect(g); g.connect(master); o.start(t); o.stop(t + 0.18);
  const s = ac.createBufferSource(); s.buffer = noiseBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(2600, t + 0.03); bp.frequency.exponentialRampToValueAtTime(900, t + 0.4); bp.Q.value = 1.2;
  const g2 = ac.createGain(); g2.gain.setValueAtTime(0.0001, t + 0.03); g2.gain.exponentialRampToValueAtTime(0.12, t + 0.06); g2.gain.exponentialRampToValueAtTime(0.0005, t + 0.45);
  s.connect(bp); bp.connect(g2); g2.connect(master); s.start(t + 0.03, Math.random()); s.stop(t + 0.5);
}

// 修正⑬：炭のかけらが崩れ落ちる「パラパラ」（大きさで粒の数を変える）
export function crumble(n = 6) {
  if (!ready()) return;
  const t = ac.currentTime, k = Math.min(14, 2 + Math.round(Math.sqrt(n) * 1.6));
  for (let j = 0; j < k; j++) grain(t + Math.random() * (0.08 + k * 0.025), 700 + Math.random() * 2600, 0.7 + Math.random() * 0.6, 0.012 + Math.random() * 0.02, 0.18);
}
