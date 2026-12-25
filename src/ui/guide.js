// 最初の操作案内（実装計画 段階1の作業7）：1-1・1-2の初回だけ、手の絵の動きで操作を示す（文字は一言だけ）
let el = null, timer = 0, rafId = 0;
const HAND = `<svg class="hand" viewBox="0 0 44 54" aria-hidden="true">
  <circle class="ring" cx="14" cy="8" r="7" fill="none" stroke="#ffd2a0" stroke-width="2" opacity="0"/>
  <path d="M14 6c2.2 0 4 1.8 4 4v14.5l1.2-.3c2-.5 4 .8 4.4 2.8l.1.6 1.5-.4c2-.5 4 .8 4.4 2.8l.1.5 1-.2c2.1-.4 4 .9 4.4 3l1.6 9.4c.9 5.4-2.4 10.6-7.7 12l-6.2 1.6c-4 1-8.2-.4-10.7-3.7L4.2 38.8c-1.3-1.7-1-4.2.8-5.5 1.6-1.2 3.8-1.1 5.2.3l.8.8V10c0-2.2 1.8-4 4-4z" fill="#efe6da" stroke="#16110d" stroke-width="1.6" stroke-linejoin="round"/>
</svg>`;

export function showGuide(opt) {
  hideGuide();
  el = document.createElement('div');
  el.className = 'guide';
  el.style.position = 'fixed';
  el.innerHTML = HAND + (opt.text ? `<div class="tip">${opt.text}</div>` : '<div class="tip" hidden></div>');
  document.body.appendChild(el);
  const hand = el.querySelector('.hand'), ring = el.querySelector('.ring'), tip = el.querySelector('.tip');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 指先（手の絵の左上 14,8）を目標に合わせる
  const place = (x, y, sc = 1) => { hand.style.transform = `translate(${x - 14}px, ${y - 8}px) scale(${sc})`; hand.style.transformOrigin = '14px 8px'; };
  if (opt.kind === 'tap') {
    const r = opt.target.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    tip.style.top = (r.top - 46) + 'px';
    const t0 = performance.now();
    const loop = (now) => {
      const k = ((now - t0) % 1400) / 1400;
      const press = k < 0.25 ? 0 : k < 0.4 ? (k - 0.25) / 0.15 : k < 0.6 ? 1 : 0;
      place(x + 4, y + 6 - press * 4, 1 - press * 0.06);
      ring.setAttribute('opacity', String(k > 0.4 && k < 0.75 ? 1 - (k - 0.4) / 0.35 : 0));
      ring.setAttribute('r', String(Math.max(0.5, 6 + (k - 0.4) * 30)));
      if (!reduce) rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  } else {
    tip.style.top = opt.textY + 'px';
    const t0 = performance.now();
    const loop = (now) => {
      const k = ((now - t0) % 2000) / 2000;
      let m = 0;
      if (k < 0.15) m = 0; else if (k < 0.7) m = (k - 0.15) / 0.55; else m = 1;
      m = m < 0.5 ? 2 * m * m : 1 - Math.pow(-2 * m + 2, 2) / 2;
      const x = opt.from.x + (opt.to.x - opt.from.x) * m, y = opt.from.y + (opt.to.y - opt.from.y) * m;
      place(x, y);
      hand.style.opacity = k > 0.85 ? String(1 - (k - 0.85) / 0.15) : k < 0.08 ? String(k / 0.08) : '1';
      ring.setAttribute('opacity', k < 0.2 ? String(1 - k / 0.2) : '0');
      ring.setAttribute('r', String(6 + k * 40));
      if (!reduce) rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  }
  timer = setTimeout(() => el && el.classList.add('on'), 250);
}
export function hideGuide() {
  if (!el) return;
  cancelAnimationFrame(rafId); clearTimeout(timer);
  const e = el; el = null;
  e.classList.remove('on');
  setTimeout(() => e.remove(), 250);
}
