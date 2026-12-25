// 保存（実装計画 段階4の作業3、仕様書「保存と設定」）
// LocalStorage の1つのキー「moetsukiru_v1」に JSON で入れる。燃やしている途中の状態は保存しない。
// 読めない（壊れた）ときは、もとの文字列を「moetsukiru_v1_broken」に退避して初期状態で始める。
// LocalStorage が使えないとき（プライベートモードなど）は、メモリだけで遊べるようにする。
export const KEY = 'moetsukiru_v1';
export const KEY_BROKEN = 'moetsukiru_v1_broken';

export function defaults() {
  return {
    ver: 1,
    stages: {},
    daily: null,                                   // { date, pick: { relax, variant }, best: { values, cut }, last }
    settings: { volume: 70, eco: false, vibrate: true },
    seenHelp: false,                               // 遊び方を見たか
    seenGuide: [],                                 // 操作案内を見た面
    tool: 'flint',                                 // 火をつける道具（修正⑥）
    tutorial: '',                                  // 1-1 のチュートリアル：''（まだ）・'done'・'skipped'（修正⑧）
    toolsAnnounced: [],                            // 使えるようになったと知らせた道具
    careSeen: [],                                  // 段階B：世話の一行案内を見たか（care:tongs・care:twig）
  };
}

const isNum = (v) => typeof v === 'number' && isFinite(v);
// 切り方（手順のまま持つ。戻す操作の単位を保つため）：{ depth, width, hands: [{ type, cuts: [[a, b, w, lim?]] , ... }] }
function cleanCut(c) {
  if (!c || typeof c !== 'object' || !Array.isArray(c.hands)) return null;
  const hands = [];
  for (const h of c.hands) {
    if (!h || !Array.isArray(h.cuts)) continue;
    const cuts = h.cuts.filter(x => Array.isArray(x) && x.length >= 3 && x.length <= 4 && x.every(isNum));
    if (!cuts.length) continue;
    const o = { type: typeof h.type === 'string' ? h.type : 'swipe', cuts };
    if (typeof h.name === 'string') o.name = h.name;
    if (isNum(h.rot)) o.rot = h.rot;
    hands.push(o);
  }
  return { depth: [0, 1, 2].includes(c.depth) ? c.depth : 1, width: [1, 2].includes(c.width) ? c.width : 2, hands };
}
function cleanStage(s) {
  if (!s || typeof s !== 'object') return null;
  return {
    stars: Array.isArray(s.stars) && s.stars.length === 3 ? s.stars.map(Boolean) : [false, false, false],
    best: s.best && typeof s.best === 'object' && s.best.values && typeof s.best.values === 'object'
      ? { values: Object.fromEntries(Object.entries(s.best.values).filter(([, v]) => isNum(v))), cut: cleanCut(s.best.cut) } : null,
    last: cleanCut(s.last),
    lastCurve: Array.isArray(s.lastCurve) ? s.lastCurve.filter(isNum).slice(0, 2000) : null,
    tries: isNum(s.tries) ? s.tries : 0,
    speed: [1, 2, 5].includes(s.speed) ? s.speed : null,
  };
}
// 読んだものを形を確かめながら写す。形が違うものは捨てる（ver が違えば壊れた扱い）
export function parse(text) {
  const raw = JSON.parse(text);
  if (!raw || raw.ver !== 1 || typeof raw.stages !== 'object' || raw.stages === null) throw new Error('形が違う');
  const d = defaults();
  for (const [id, s] of Object.entries(raw.stages)) { if (/^\d-\d$/.test(id)) { const c = cleanStage(s); if (c) d.stages[id] = c; } }
  if (raw.daily && isNum(raw.daily.date)) {
    d.daily = {
      date: raw.daily.date,
      pick: raw.daily.pick && isNum(raw.daily.pick.relax) && isNum(raw.daily.pick.variant) ? { relax: raw.daily.pick.relax, variant: raw.daily.pick.variant } : null,
      best: raw.daily.best && raw.daily.best.values ? { values: Object.fromEntries(Object.entries(raw.daily.best.values).filter(([, v]) => isNum(v))), cut: cleanCut(raw.daily.best.cut) } : null,
      last: cleanCut(raw.daily.last),
    };
  }
  if (raw.settings) {
    const s = raw.settings;
    if (isNum(s.volume)) d.settings.volume = Math.max(0, Math.min(100, Math.round(s.volume)));
    if (typeof s.eco === 'boolean') d.settings.eco = s.eco;
    if (typeof s.vibrate === 'boolean') d.settings.vibrate = s.vibrate;
  }
  d.seenHelp = !!raw.seenHelp;
  if (Array.isArray(raw.seenGuide)) d.seenGuide = raw.seenGuide.filter(x => typeof x === 'string');
  if (['flint', 'match', 'ferro', 'lighter', 'burner'].includes(raw.tool)) d.tool = raw.tool;
  if (['', 'done', 'skipped'].includes(raw.tutorial)) d.tutorial = raw.tutorial;
  if (Array.isArray(raw.toolsAnnounced)) d.toolsAnnounced = raw.toolsAnnounced.filter(x => typeof x === 'string');
  if (Array.isArray(raw.careSeen)) d.careSeen = raw.careSeen.filter(x => typeof x === 'string');
  return d;
}

// ls：localStorage と同じ形のもの（テストでは偽物を渡す）
export function createStore(ls) {
  let storage = null;
  try {
    storage = ls === undefined ? window.localStorage : ls;
    const probe = KEY + '_probe';
    storage.setItem(probe, '1'); storage.removeItem(probe);
  } catch (e) { storage = null; }
  let data = defaults(), broken = false, frozen = false;
  if (storage) {
    let text = null;
    try { text = storage.getItem(KEY); } catch (e) { text = null; }
    if (text) {
      try { data = parse(text); } catch (e) {
        broken = true;
        try { storage.setItem(KEY_BROKEN, text); } catch (e2) { /* 退避できなくても始める */ }
        data = defaults();
      }
    }
  }
  function save() {
    if (!storage || frozen) return false;
    try { storage.setItem(KEY, JSON.stringify(data)); return true; } catch (e) { return false; }
  }
  // 記録を消したあとは、開き直すまで書かない（閉じるときの保存で初期状態を書き戻さないため）
  function reset() {
    data = defaults(); frozen = true;
    if (storage) { try { storage.removeItem(KEY); } catch (e) { /* 消せなくても画面は初期にする */ } }
  }
  function stage(id) {
    if (!data.stages[id]) data.stages[id] = cleanStage({});
    return data.stages[id];
  }
  return {
    get data() { return data; },
    available: !!storage,
    broken,
    save, reset, stage,
    hasRecord() { return Object.values(data.stages).some(s => s.tries > 0 || s.stars.some(Boolean)); },
  };
}
