// 段階5：端末の確かめ（?hash=1）。決めた5つの切り方を燃やし、組み立てたときに Node で出した要約値と比べる。
// iPhone の Safari などで計算が同じになるか（同じ日の丸太で記録がずれないか）を、画面だけで確かめられる
import { createSim } from '../core/sim.js';
import { makeLog } from '../core/grid.js';
import { templateCuts, expandCuts } from '../core/cut.js';
import { STAGES } from '../data/stages.js';

export const HASH_CASES = [['1-1', 'cross', 0, 1, 2, 240], ['2-1', 'star', 3, 2, 1, 240], ['3-2', 'tri', 5, 0, 2, 240], ['3-3', 'igeta', 2, 1, 2, 240], ['3-4', 'cross', 7, 1, 3, 240]];

export function hashCase([id, tpl, rot, d, w, t]) {
  const st = STAGES.find(s => s.id === id), lg = makeLog(st.log);
  const s = createSim(st.log, { depth: d, cuts: expandCuts(lg, templateCuts(tpl, rot), w) });
  while (!s.ended && s.t < t) s.step();
  return s.hash().toString(16);
}

export function runHashCheck(expect) {
  const box = document.createElement('div');
  box.id = 'hashcheck';
  box.style.cssText = 'position:fixed;inset:0;z-index:99;background:#16110d;color:#efe6da;font:16px/1.7 system-ui,sans-serif;padding:24px;overflow:auto';
  box.innerHTML = '<h2 style="font-size:22px;margin:0 0 12px">計算の一致の確かめ</h2><p id="hc-st">計算しています…</p><ol id="hc-l" style="padding-left:1.4em"></ol>';
  document.body.appendChild(box);
  const list = box.querySelector('#hc-l'); let i = 0, ok = 0;
  const next = () => {
    if (i >= HASH_CASES.length) {
      box.querySelector('#hc-st').textContent = ok === HASH_CASES.length ? 'すべて一致しました' : `一致しないものがあります（${HASH_CASES.length - ok}件）`;
      box.dataset.done = ok === HASH_CASES.length ? 'ok' : 'ng';
      return;
    }
    const c = HASH_CASES[i], h = hashCase(c), same = h === expect[i];
    if (same) ok++;
    const li = document.createElement('li');
    li.textContent = `${c[0]}：${same ? '一致' : `不一致（${h} ／ 期待 ${expect[i]}）`}`;
    list.appendChild(li); i++;
    setTimeout(next, 30);
  };
  setTimeout(next, 60);
}
