// 日替わりの丸太が解けるか（型4種×深さ3段の12通りのどれかで★1を取れるか）。自動試算の条件6と同じ手順
import { makeLog } from './grid.js';
import { templateCuts, expandCuts } from './cut.js';
import { createSim } from './sim.js';
import { runStage } from './eval.js';
import { potOf, potSpec } from '../data/stages.js';
import { resolveDaily } from './daily.js';

export function dailyJobs(st) {
  const log = makeLog(st.log), jobs = [];
  for (const tpl of ['cross', 'star', 'tri', 'igeta']) for (const depth of [0, 1, 2]) {
    const cuts = expandCuts(log, templateCuts(tpl, 0), 2, st.rules.blade);
    if (cuts) jobs.push({ depth, cuts });
  }
  return jobs;
}
export function runDailyJob(st, job) {
  return runStage(st, createSim(st.log, { depth: job.depth, cuts: job.cuts, ...potSpec(st) }), { early: true, stopOnClear: true }).cleared;
}
export function isSolvable(st) { return dailyJobs(st).some(j => runDailyJob(st, j)); }
export function pickDailySync(date) { const st = resolveDaily(date, isSolvable); return { relax: st.relax, variant: st.variant }; }
