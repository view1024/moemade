// 面ごとに型 × 深さ × 幅 × 回転 を燃やして、結果の分布をざっと見る
import { createSim } from '../src/core/sim.js';
import { makeLog } from '../src/core/grid.js';
import { templateCuts, expandCuts } from '../src/core/cut.js';
import { runStage } from '../src/core/eval.js';
import { STAGES } from '../src/data/stages.js';
const only = process.argv[2];
for (const st of STAGES) {
  if (only && st.id !== only) continue;
  const log = makeLog(st.log);
  const rows = [];
  for (const tpl of st.rules.templates) for (const depth of (st.rules.depth ? [0, 1, 2] : [1])) for (const w of st.rules.widths) for (const rot of [0, 1]) {
    const cuts = expandCuts(log, templateCuts(tpl, rot), w, st.rules.blade);
    if (!cuts) continue;
    const sim = createSim(st.log, { depth, cuts });
    if (sim.fuelUsed > st.rules.fuel + 1e-6) continue;
    const r = runStage(st, sim);
    rows.push(`${tpl}/d${depth}/w${w}/r${rot}:${r.stars.map(x => x ? '★' : '☆').join('')}${r.cleared ? '' : '(' + r.reasonName + ')'} m=${typeof r.metric === 'number' ? r.metric.toFixed(r.metricName === 'leftover' || r.metricName === 'smoke' ? 2 : 0) : r.metric} pk=${r.maxPower.toFixed(0)} c=${r.collapses}`);
  }
  console.log(`== ${st.id} ${st.name} (${st.goal.type})`);
  for (const r of rows) console.log('  ' + r);
}
