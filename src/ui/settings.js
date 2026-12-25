// 設定（実装計画 段階4の作業4、仕様書「設定（重ねて開く）」）
// 音量・省電力・振動・遊び方（4枚）・このゲームについて（もとにしたもの・簡略化・安全の注記・記録を消す）
import { openOverlay, closeOverlay, ask, toast } from './screens.js';
import * as audio from '../audio/audio.js';

const $ = (id) => document.getElementById(id);
export const VERSION = '1.0';

// 遊び方の4枚。絵は線だけの小さな図（文字は入れない）
const WOOD = '#8a5a34', CUT = '#16110d', EMB = '#ff7a2e', INK = '#efe6da';
const HELP = [
  {
    h: '切る',
    p: '外周から中心へ、指でなぞって切り込みを入れます。深く切るほど空気が通りますが、下に残る台座が薄くなって崩れやすくなります。',
    svg: `<svg viewBox="0 0 300 170" aria-hidden="true"><circle cx="110" cy="88" r="68" fill="${WOOD}"/><circle cx="110" cy="88" r="60" fill="none" stroke="#a36b3f" stroke-width="2"/><circle cx="110" cy="88" r="40" fill="none" stroke="#a36b3f" stroke-width="1.5"/><path d="M110 22v132M44 88h132" stroke="${CUT}" stroke-width="9" stroke-linecap="round"/><path d="M180 52l-58 30" stroke="#e8c79a" stroke-width="3" stroke-dasharray="6 6" stroke-linecap="round"/><path d="M196 40c6 4 10 10 10 17l0 22c0 6-5 10-11 10h-10l-14-9c-3-2-3-6 0-8 2-1 5-1 7 0l6 4V44c0-4 4-7 7-6z" fill="${INK}" opacity=".9"/></svg>`,
  },
  {
    h: '燃やす',
    p: '丸太は焚き火台の上。道具で火口に火をつけ、炎が大きくなって小枝のボタンが光ったらくべて育てます（スギ3本・ナラ4本・湿ったスギ5本）。光っているうちにくべると、種火が大きくなります。火が移ったら、面に合わせて大鍋・スキレット・ダッチオーブンを載せます。広い器具ほど上の出口をふさぎ、空気が通りにくくなります。',
    svg: `<svg viewBox="0 0 300 170" aria-hidden="true"><ellipse cx="150" cy="150" rx="90" ry="14" fill="#000" opacity=".4"/><path d="M80 92v46c0 10 31 18 70 18s70-8 70-18V92" fill="#5a3a22"/><ellipse cx="150" cy="92" rx="70" ry="30" fill="${WOOD}"/><path d="M150 64v56M84 92h132" stroke="#3a1a0a" stroke-width="7"/><path d="M150 90c-16-18-6-36 0-54 6 18 16 36 0 54z" fill="${EMB}"/><path d="M150 88c-7-10-3-20 0-28 3 8 7 18 0 28z" fill="#ffd27a"/><rect x="40" y="16" width="220" height="8" rx="4" fill="#3a2e26"/><rect x="40" y="16" width="140" height="8" rx="4" fill="${EMB}"/></svg>`,
  },
  {
    h: '世話と速さ',
    p: '火が切り込みに移ったら、あとは眺めるだけです。右下で速さを1×・2×・5×に切り替えます。火が弱ると小枝（2本まで）、壁が外へ傾くと火ばさみ（2回まで）のボタンが下に出ます。傾いた壁を火ばさみで内側へ倒すと、崩れずに燃え続けます（★3は火ばさみを使わずに）。',
    svg: `<svg viewBox="0 0 300 170" aria-hidden="true"><path d="M60 70l70 18-70 18c-12 3-22-6-22-18s10-21 22-18z" fill="#7a5a40"/><path d="M130 84h40" stroke="#aa9c8e" stroke-width="6" stroke-linecap="round"/><path d="M182 76c10 4 10 12 0 16M196 68c18 8 18 24 0 32M210 60c26 12 26 36 0 48" fill="none" stroke="#7fb2ff" stroke-width="3" stroke-linecap="round"/><g transform="translate(150 140)"><rect x="-70" y="-16" width="44" height="32" rx="16" fill="none" stroke="${INK}" stroke-width="2"/><text x="-48" y="6" fill="${INK}" font-size="16" text-anchor="middle" font-family="system-ui">1×</text><rect x="-22" y="-16" width="44" height="32" rx="16" fill="none" stroke="#aa9c8e" stroke-width="1.5"/><text x="0" y="6" fill="#aa9c8e" font-size="16" text-anchor="middle" font-family="system-ui">2×</text><rect x="26" y="-16" width="44" height="32" rx="16" fill="none" stroke="#aa9c8e" stroke-width="1.5"/><text x="48" y="6" fill="#aa9c8e" font-size="16" text-anchor="middle" font-family="system-ui">5×</text></g></svg>`,
  },
  {
    h: '結果の見方',
    p: '失敗したときは理由とヒントが出ます。断面の巻き戻しで崩れた場所や酸欠の場所を見て、「この切り方を直す」で切り直しましょう。',
    svg: `<svg viewBox="0 0 300 170" aria-hidden="true"><circle cx="76" cy="80" r="52" fill="#2a1a10"/><path d="M76 28v104M24 80h104" stroke="#0a0705" stroke-width="7"/><circle cx="96" cy="60" r="16" fill="none" stroke="#ff5a4a" stroke-width="3"/><rect x="24" y="146" width="104" height="5" rx="2.5" fill="#3a2e26"/><circle cx="96" cy="148.5" r="8" fill="${EMB}"/><path d="M152 130l28-40 24 18 28-62 24 30" fill="none" stroke="${EMB}" stroke-width="3" stroke-linejoin="round"/><path d="M152 130l28-30 24 10 28-40 24 20" fill="none" stroke="#9a928a" stroke-width="2" stroke-dasharray="5 4"/><text x="232" y="38" fill="#ff5a4a" font-size="16" text-anchor="middle">●</text></svg>`,
  },
];

let store, applyFn, onReset, page = 0, isOpen = false;

function setSwitch(el, on) { el.setAttribute('aria-checked', on ? 'true' : 'false'); }
function show(panel) { for (const p of ['p-main', 'p-help', 'p-about']) $(p).classList.toggle('on', p === panel); $('settings').querySelector('.sheet-in').scrollTop = 0; }
function renderHelp() {
  for (const [i, el] of [...$('help-cards').children].entries()) el.classList.toggle('on', i === page);
  $('help-pg').textContent = `${page + 1} / ${HELP.length}`;
  $('help-prev').disabled = page === 0;
  $('help-next').textContent = page === HELP.length - 1 ? '閉じる' : '次へ';
}
function sync() {
  const s = store.data.settings;
  $('set-vol').value = String(s.volume); $('set-vol-o').textContent = String(s.volume);
  setSwitch($('set-eco'), s.eco); setSwitch($('set-vib'), s.vibrate);
  $('row-vib').hidden = !audio.canVibrate();
  $('help-dot').hidden = store.data.seenHelp;
  $('about-ver').textContent = `版 ${VERSION}`;
  $('about-store').textContent = store.available
    ? '星と切り方は、この端末のブラウザに保存しています。'
    : 'この端末では保存できないため、記録はページを閉じると消えます。';
}
function changed() { applyFn(store.data.settings); store.save(); }

export function initSettings(opts) {
  store = opts.store; applyFn = opts.apply; onReset = opts.onReset;
  $('help-cards').innerHTML = HELP.map(c => `<section class="hcard">${c.svg}<h3>${c.h}</h3><p>${c.p}</p></section>`).join('');
  $('set-close').addEventListener('click', () => closeOverlay());
  $('settings').addEventListener('click', (e) => { if (e.target === $('settings')) closeOverlay(); });
  $('set-vol').addEventListener('input', () => { store.data.settings.volume = +$('set-vol').value; $('set-vol-o').textContent = $('set-vol').value; applyFn(store.data.settings); });
  $('set-vol').addEventListener('change', () => { store.save(); audio.tick(1200); });
  $('set-eco').addEventListener('click', () => { store.data.settings.eco = !store.data.settings.eco; setSwitch($('set-eco'), store.data.settings.eco); changed(); });
  $('set-vib').addEventListener('click', () => { store.data.settings.vibrate = !store.data.settings.vibrate; setSwitch($('set-vib'), store.data.settings.vibrate); changed(); if (store.data.settings.vibrate) audio.vibrate(20); });
  $('set-help').addEventListener('click', () => { page = 0; renderHelp(); show('p-help'); store.data.seenHelp = true; store.save(); $('help-dot').hidden = true; });
  $('set-about').addEventListener('click', () => show('p-about'));
  $('help-back').addEventListener('click', () => show('p-main'));
  $('about-back').addEventListener('click', () => show('p-main'));
  $('help-prev').addEventListener('click', () => { if (page > 0) { page--; renderHelp(); } });
  $('help-next').addEventListener('click', () => { if (page < HELP.length - 1) { page++; renderHelp(); } else show('p-main'); });
  $('about-reset').addEventListener('click', async () => {
    const yes = await ask('星と切り方の記録をすべて消します。元に戻せません。', '消す', 'やめる');
    if (!yes) return;
    store.reset();
    applyFn(store.data.settings);
    closeOverlay();
    toast('記録を消しました');
    setTimeout(() => onReset(), 60);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen && !document.getElementById('modal').classList.contains('on')) closeOverlay(); });
}
export function openSettings(panel = 'p-main') {
  sync(); show(panel);
  $('settings').hidden = false; isOpen = true;
  openOverlay(() => { $('settings').hidden = true; isOpen = false; });
  setTimeout(() => $('set-close').focus(), 30);
}
export function debugSettings() { return { open: isOpen, settings: store.data.settings }; }
