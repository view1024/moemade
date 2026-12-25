import { createSim } from '../src/core/sim.js';
import { makeLog } from '../src/core/grid.js';
import { templateCuts, expandCuts } from '../src/core/cut.js';
const logDef = { species: 'sugi', shape: { type: 'circle', r: 26 } };
const log = makeLog(logDef);
let tot = 0, steps = 0;
for (let r = 0; r < 12; r++) {
  const tpl = ['cross','star','igeta','tri'][r%4];
  const sim = createSim(logDef, { depth: 1, cuts: expandCuts(log, templateCuts(tpl, r%3), 2) });
  const t0 = performance.now();
  while (!sim.ended && sim.t < 240) sim.step();
  const ms = performance.now() - t0;
  if (r >= 2) { tot += ms; steps += sim.steps; }
  console.log(tpl, ms.toFixed(0), 'ms', sim.steps, 'steps', (ms/sim.steps*1000).toFixed(0), 'us/step', 'h', sim.hash().toString(16));
}
console.log('avg us/step', (tot/steps*1000).toFixed(0));
