// 面ごとに★1を取れる切り方を1つずつ探す（通しの自動テスト用）。試算の結果から、最後まで燃やして確かめたものだけ
// 使い方：node tools/clear_cases.js > tests/e2e/clear_cases.json
import fs from 'node:fs';
import { createSim } from '../src/core/sim.js';
import { runStage } from '../src/core/eval.js';
import { stageById, potOf, potSpec } from '../src/data/stages.js';
import { cutLength } from '../src/core/cut.js';
import { makeLog } from '../src/core/grid.js';
const out = {};
for (const f of fs.readdirSync('out/autosim_v22').filter(f => /^\d-\d\.csv$/.test(f)).sort()) {
  const id = f.replace('.csv', '');
  const st = stageById(id), log = makeLog(st.log);
  const lines = fs.readFileSync('out/autosim_v22/' + f, 'utf8').trim().split('\n');
  const head = lines[0].split(',');
  const iK = head.indexOf('key'), iS = head.indexOf('src');
  for (const ln of lines.slice(1)) {
    const cols = ln.split(',');
    if (iS >= 0 && cols[iS] !== 'ランダム') continue;          // 指でなぞった切り方（型ではないもの）を使う
    const key = cols.slice(iK).join(',');
    const m = key.match(/^d(\d)\|w(\d)\|(.+)$/); if (!m) continue;
    const depth = +m[1], w = +m[2];
    const cuts = m[3].split(',').map(p => { const [a, b] = p.split('-').map(Number); return [a, b, w]; });
    // 刃の長さと燃料の制約を守っているものだけ
    let fuel = 0, ok = true;
    for (const [a, b] of cuts) { const L = cutLength(log, a, b); fuel += L; if (L > st.rules.blade + 1e-6) ok = false; }
    if (!ok || fuel > st.rules.fuel + 1e-6) continue;
    if (!st.rules.depth && depth !== 1) continue;
    if (!(st.rules.widths || [2]).includes(w)) continue;
    const r = runStage(st, createSim(st.log, { depth, cuts, ...potSpec(st) }));
    if (!r.cleared) continue;
    out[id] = { depth, width: w, cuts, stars: r.stars };
    break;
  }
}
process.stdout.write(JSON.stringify(out, null, 1));
