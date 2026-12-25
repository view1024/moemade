// 1つの面で、型・放射・ランダムを燃やして指標の分布を見る（お題の数値を差し替えて）
import { createSim } from '../src/core/sim.js';
import { makeLog, rimIndex } from '../src/core/grid.js';
import { templateCuts, expandCuts, cutLength } from '../src/core/cut.js';
import { runStage } from '../src/core/eval.js';
import { stageById } from '../src/data/stages.js';
import { mulberry32 } from '../src/core/rng.js';
import { P, SPECIES, setParams } from '../src/core/params.js';
const [id, goalJson = '{}', nRand = '80', paramJson = '{}', specJson = '{}'] = process.argv.slice(2);
setParams(JSON.parse(paramJson));
Object.assign(SPECIES, JSON.parse(specJson));
const base = stageById(id);
const st = { ...base, goal: { ...base.goal, ...JSON.parse(goalJson) } };
const log = makeLog(st.log);
const res = [];
const run = (pairs, w, depth, src) => {
  const cuts = expandCuts(log, pairs, w, st.rules.blade); if (!cuts) return;
  let f = 0; for (const [a, b] of cuts) f += cutLength(log, a, b); if (f > st.rules.fuel + 1e-6) return;
  const r = runStage(st, createSim(st.log, { depth, cuts }), { early: true });
  res.push({ src: `${src}/d${depth}/w${w}`, r });
};
for (const tpl of st.rules.templates) for (const d of [0,1,2]) for (const w of st.rules.widths) run(templateCuts(tpl, 0), w, d, '型' + tpl);
for (let n = 2; n <= 8; n++) for (const d of [0,1,2]) for (const w of st.rules.widths) { const p=[]; for (let k=0;k<n;k++) p.push([Math.round(24*k/n)%24,0]); run(p, w, d, '放射' + n); }
const rnd = mulberry32(7);
for (let k = 0; k < +nRand; k++) {
  const n = 1 + Math.floor(rnd()*6), w = st.rules.widths[Math.floor(rnd()*st.rules.widths.length)], d = Math.floor(rnd()*3);
  const p = []; for (let j=0;j<n;j++){ const a=Math.floor(rnd()*24); const u=rnd(); let b; if(u<0.4)b=0; else if(u<0.7){let kb=Math.floor(rnd()*24); if(kb===a)kb=(kb+12)%24; b=rimIndex(kb);} else b=(3+Math.floor(rnd()*10))*24+Math.floor(rnd()*24); p.push([a,b]); }
  run(p, w, d, 'ランダム' + n);
}
const better = res[0].r.better;
res.sort((x, y) => (better === 'low' ? x.r.metric - y.r.metric : y.r.metric - x.r.metric));
const cl = res.filter(x => x.r.cleared);
console.log(`${id} n=${res.length} cleared=${cl.length} (${(100*cl.length/res.length).toFixed(0)}%)`);
const fmt = x => `${x.src}:${x.r.cleared?'◯':'×'}${typeof x.r.metric==='number'?x.r.metric.toFixed(2):x.r.metric}`;
console.log('top:', res.slice(0, 12).map(fmt).join(' '));
const tp = res.filter(x => x.src.startsWith('型'));
console.log('templates:', tp.slice(0, 8).map(fmt).join(' '));
const ms = res.map(x => x.r.metric).filter(Number.isFinite).sort((a,b)=>a-b);
console.log('quantiles', [0,0.05,0.25,0.5,0.75,0.95,1].map(q => ms[Math.floor(q*(ms.length-1))]?.toFixed(2)).join(' '));
const reasons={}; for (const x of res) if(!x.r.cleared) reasons[x.r.reasonName]=(reasons[x.r.reasonName]||0)+1; console.log('reasons', JSON.stringify(reasons));
