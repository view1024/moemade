// 失敗の理由ごとに、その理由になる切り方を1つずつ探す（結果画面の自動テスト用）
// 使い方：node tools/reason_cases.js > tests/e2e/reason_cases.json
import fs from 'node:fs';
import { createSim } from '../src/core/sim.js';
import { runStage } from '../src/core/eval.js';
import { stageById, potOf, potSpec } from '../src/data/stages.js';
const want = {}; const found = {};
for (const f of fs.readdirSync('out/autosim_v22').filter(f => f.endsWith('.csv')).sort()) {
  const id = f.replace('.csv', '');
  const lines = fs.readFileSync('out/autosim_v22/' + f, 'utf8').trim().split('\n');
  const head = lines[0].split(',');
  const iR = head.indexOf('reason'), iK = head.indexOf('key');
  for (const ln of lines.slice(1)) {
    const cols = ln.split(',');
    const reason = cols[iR]; if (!reason || found[reason]) continue;
    const key = cols.slice(iK).join(',');
    const m = key.match(/^d(\d)\|w(\d)\|(.*)$/); if (!m) continue;
    const depth = +m[1], w = +m[2];
    const cuts = m[3] ? m[3].split(',').map(p => { const [a, b] = p.split('-').map(Number); return [a, b, w]; }) : [];
    const st = stageById(id);
    const r = runStage(st, createSim(st.log, { depth, cuts, ...potSpec(st) }));
    if (r.reasonName !== reason || r.cleared) continue;   // 最後まで燃やしても同じ理由になるものだけ
    found[reason] = { stage: id, depth, cuts, reasonName: r.reasonName, hint: r.hint };
  }
}
process.stdout.write(JSON.stringify(found, null, 1));
