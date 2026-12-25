// 定数（仕様書「定数と樹種・丸太のデータ」）。値はすべて初期値で、段階0の自動試算で調整する。
// 計算で使う演算は四則・大小比較・Math.sqrt だけ（同じ切り方なら同じ結果にするため）。

export const P = {
  dt: 0.1,             // 1ステップ（ゲーム秒）。仕様書の0.05から変更（計算量を半分に。どの係数も安定の範囲内）
  Ta: 15,              // 外気温（℃）
  tMax: 1100,          // 温度の上限（℃）

  // 通気
  kd: 1.6,
  gW: [1, 0.35, 2, 0.70, 3, 0.90, 4, 1.0], // 幅 w → g(w) の折れ線（w, g の組）
  fuigoD: 0.3,         // ふいご：溝の通気に足す
  fuigoOut: 0.1,       // ふいご：外気の酸素に足す
  fuigoTime: 3,        // ふいごの効果時間（ゲーム秒）

  // 酸素
  oOut: 0.25, oWindUp: 0.3, oWindDown: 0.15,
  windMouth: 0.6,      // 風上に開いた口1つあたりの通気の上乗せ（× 風の強さ）
  windLoss: 2.5,       // 風上側の外気への放熱の上乗せ（× 風の強さ）
  oSlotBase: 0.15, oSlotD: 0.6,

  // 燃焼
  ksBase: 8,
  oNeedWood: 0.5, oNeedChar: 0.25,
  kWood: 1.0, kChar: 0.5, kKnot: 0.3,
  smokeP: 0.3,         // 酸欠時の燻り p = smokeP × ks × κ × φ × (1 − a)
  charAt: 60,          // 燃料がこれ未満で木 → 炭

  // 熱
  aWood: 0.6, aChar: 0.4, aKnot: 0.5,   // 伝導（/秒）。木の熱拡散率と時間の縮め方（1秒＝1分）から。1ステップでは × dt
  beta: 2.0, kOut: 0.8, kSlot: 0.15,
  fFlame: 0.5,         // 燃えるマスの熱のうち、溝の中の炎（ガス）に渡す割合
  flamePasses: 2,      // 炎の熱を溝に沿って広げる回数
  hSeed: 1.0, seedTemp: 800, seedTime: 20, seedR: 6,   // 火種：中心近くのマスを seedTemp へ近づける（速さ hSeed /秒 × 距離の重み）
  goodSeedR: 1.1, goodSeedTime: 1.12,                 // 上手に育てた種火（修正⑦）：半径と続く時間の倍率
  // 修正⑬：木のむら（燃える速さ±35%・片側の偏り±22%・火のつく温度±35℃・水分±15%）と通気の揺らぎ（±45%、2.5ゲーム秒ごと）
  varyRate: 0.35, varyLin: 0.22, varyTign: 35, varyMoist: 0.15, gustAmp: 0.45, gustPeriod: 2.5,
  evap: 0.10,          // 100℃を超えた分 e に対して水分を evap × e 減らす

  // 台座と崩壊
  kb: 1.2, kb2: 8, emberRef: 2, centerEmber: 0.3, centerR: 4,   // 熾火：溝ごとの壁の燃える速さの和 ÷ 溝のマス数 ÷ emberRef
  K: 9, wobble: 1.3, collapse: 1.0, leanGrace: 0.5,
  // 鍋（お渡し③の修正④）：湯を沸かす・煙を出さない面では、天面の中心に鍋が載る。
  // 半径 potR マスの中にあるブロックが、その面積の割合で鍋の重さ（面ごとに決める）を分けて支える。potScale は調整用の倍率
  potR: 18, creakAt: 1.6, potScale: 1,
  // 段階C：器具が上の出口をふさぐ。溝ごとに器具の下にあるマスの割合（覆い率）× potBlock だけ通気を減らす
  potBlock: 0.35,
  minBlock: 12, supportMin: 20,
  // 段階B：世話。傾く間（崩壊の線を下回ってから外へ崩れるまで、ゲーム秒）、火ばさみと小枝の回数
  tiltTime: 15, tongsN: 2, twigN: 2,
  // 火ばさみで内側へ倒したブロックの燃料は、中心の台座で熾火の山になる（毎秒 pileK の割合で燃える）
  pileK: 0.022, pileRef: 3000, hPile: 0.3, pileTemp: 700, pilePot: 0.8,
  // 燃焼中に足す小枝：種火と同じ範囲を twigTime ゲーム秒だけ、強さ hTwig で種火の温度へ近づける
  twigTime: 3, hTwig: 0.8,
  // 修正⑯：面が終わったあとの熾火（smolder）。燃え始めた面のマスを smolderT へ温め続け、燃え尽きるまで消さない
  smolderT: 480, hSmolder: 0.6, smolderFrom: 20,

  // 集計と終わる条件
  Pref: 124000,         // 火力の表示 100 に当たる ΣQ。1-1を十字で燃やした最大がおよそ70になる値
  boilStd: 9.6e5,      // 沸騰の基準量（鍋に届く熱）。1-1を十字で燃やすと約40分で届く値
  smokeStd: 980,     // 煙の基準量。2-4を十字で燃やし、沸騰（×1.2）までに出る量
  extP: 2, extTime: 10, extAfter: 30,
  burntOut: 0.03,
};

export const SPECIES = {
  sugi:     { name: 'スギ',       spread: 1.4, E: 70,  rho: 0.7, sigma: 0.7, Tign: 260, moistOut: 15, moistIn: 15 },
  nara:     { name: 'ナラ・クヌギ', spread: 0.7, E: 100, rho: 1.0, sigma: 1.3, Tign: 300, moistOut: 15, moistIn: 15 },
  sugi_wet: { name: '湿ったスギ',   spread: 1.4, E: 70,  rho: 0.7, sigma: 0.6, Tign: 260, moistOut: 55, moistIn: 70 },
};

export const DEPTHS = [0.50, 0.72, 0.85]; // 浅い・標準・深い（段階C：実物に寄せた。修正⑥は 0.40・0.60・0.80、もとは 0.50・0.67・0.75）
export const DEPTH_NAMES = ['浅い', '標準', '深い'];

// 定数を初期値に戻す・書き換えるための写し
export const P_DEFAULT = JSON.parse(JSON.stringify(P));
export function setParams(obj) {
  for (const k of Object.keys(obj)) if (k in P) P[k] = obj[k];
}

// 鍋の重さ（樹種ごとの目安。日替わりの丸太で使う。面は stages.js で個別に決める）
export const POT_BY_SPECIES = { sugi: 1600, nara: 3000, sugi_wet: 1100 };
// 段階C：調理器具。重さは樹種の目安（または面の pot）に掛ける倍率、r は載る範囲の半径（マス）
export const COOKWARE = {
  // 修正⑱：実物の比率に（丸太を直径30cmとして、大鍋は直径約21cm＝3〜4.5L、スキレットとダッチオーブンは10インチ前後）
  pot: { name: '大鍋', k: 1.0, r: 18 },
  skillet: { name: 'スキレット', k: 0.7, r: 21 },
  dutch: { name: 'ダッチオーブン', k: 1.3, r: 20 },
};
