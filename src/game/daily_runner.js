// 日替わりの丸太を選ぶ（仕様書「日替わりの丸太」）：Blob から作った Web Worker で、画面を止めずに計算する。
// Worker が使えないときは、1通りずつ間を空けて本体で計算する（フレームを分ける）
import { makeDaily, DAILY_RELAX, DAILY_VARIANTS } from '../core/daily.js';
import { dailyJobs, runDailyJob } from '../core/daily_check.js';

/* global __DAILY_WORKER__ */
export function pickDaily(date, done) {
  let finished = false;
  const fin = (pick, how) => { if (finished) return; finished = true; done(pick, how); };
  try {
    if (typeof Worker === 'undefined' || typeof __DAILY_WORKER__ === 'undefined') throw new Error('Worker なし');
    const url = URL.createObjectURL(new Blob([__DAILY_WORKER__], { type: 'text/javascript' }));
    const w = new Worker(url);
    w.onmessage = (e) => { fin(e.data.pick, 'worker'); w.terminate(); URL.revokeObjectURL(url); };
    w.onerror = (e) => { e.preventDefault && e.preventDefault(); w.terminate(); URL.revokeObjectURL(url); slow(date, fin); };
    w.postMessage({ date });
  } catch (e) { slow(date, fin); }
}
// 本体で、1通りずつ setTimeout で区切って計算する
function slow(date, fin) {
  const order = [];
  for (let v = 0; v < DAILY_VARIANTS; v++) for (const rx of DAILY_RELAX) order.push({ v, rx });
  let oi = 0, st = null, jobs = null, ji = 0;
  const tick = () => {
    if (!st) {
      if (oi >= order.length) { fin({ relax: DAILY_RELAX[DAILY_RELAX.length - 1], variant: 0 }, 'main'); return; }
      st = makeDaily(date, order[oi].rx, order[oi].v); jobs = dailyJobs(st); ji = 0;
    }
    if (ji < jobs.length) {
      if (runDailyJob(st, jobs[ji++])) { fin({ relax: st.relax, variant: st.variant }, 'main'); return; }
    } else { st = null; oi++; }
    setTimeout(tick, 0);
  };
  setTimeout(tick, 0);
}
