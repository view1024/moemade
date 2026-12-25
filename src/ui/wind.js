// 風の向きの目印（段階3：第3章 3-4 横風）。切る画面と燃やす画面の両方に出す
import { DIR_X, DIR_Y } from '../core/grid.js';
export function showWind(el, stage) {
  const w = stage.log.wind;
  el.hidden = !w;
  if (!w) return;
  const k = ((w.from / 15) | 0) % 24;
  // 風は from の方角から吹いてきて、反対側へ流れる
  const deg = Math.atan2(-DIR_Y[k], -DIR_X[k]) * 180 / Math.PI;
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" style="transform: rotate(${deg.toFixed(1)}deg)"><path d="M3 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>風</span>`;
  el.setAttribute('aria-label', `風が${['上', '右上', '右', '右下', '下', '左下', '左', '左上'][Math.round(((w.from % 360) + 360) % 360 / 45) % 8]}から吹いています`);
}
