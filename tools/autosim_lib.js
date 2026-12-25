// 自動試算の1回分（スレッドの中で動く）
import { createSim } from '../src/core/sim.js';
import { runStage } from '../src/core/eval.js';
import { stageById, potOf, potSpec } from '../src/data/stages.js';
import { makeDaily } from '../src/core/daily.js';

export function runOne(job) {
  const st = job.daily ? makeDaily(job.daily, job.relax || 0, job.variant || 0) : stageById(job.stageId);
  const t0 = performance.now();
  const sim = createSim(st.log, { depth: job.depth, cuts: job.cuts, ...potSpec(st) }, { kindling: globalThis.__KINDLING });
  const r = runStage(st, sim, { early: true, tend: !!globalThis.__TEND });
  return {
    cleared: r.cleared, stars: r.stars, reason: r.reason, reasonName: r.reasonName, metric: r.metric, better: r.better,
    maxPower: r.maxPower, collapses: r.collapses, tongs: r.tongs, twig: r.twig, ms: performance.now() - t0,
  };
}
