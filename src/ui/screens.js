// 画面の土台（実装計画 段階1の作業2）：画面の切り替え、履歴（戻る操作）、ページ内の確認の小窓、拡大とスクロールの抑止
const screens = {};
let current = null;
let backGuard = null; // 戻る操作を止めて確認したいときの関数（true を返すと戻るのをやめる）

export function register(name, def) { screens[name] = def; }
export function currentScreen() { return current; }

// 画面を移る。replace=true なら履歴を積まない（戻る操作の行き先を増やさない）
export function go(name, params = {}, replace = false) {
  if (current && screens[current.name].leave) screens[current.name].leave();
  for (const el of document.querySelectorAll('.screen')) el.classList.toggle('on', el.id === 's-' + name);
  current = { name, params };
  const st = { name, params };
  if (replace) history.replaceState(st, ''); else history.pushState(st, '');
  backGuard = null;
  screens[name].enter(params);
}

export function setBackGuard(fn) { backGuard = fn; }

window.addEventListener('popstate', (e) => {
  // 重ねて開いた窓（設定）は、戻る操作で閉じる
  if (overlay) { const o = overlay; overlay = null; o.close(); return; }
  if (backGuard && current) {
    // 履歴をいったん戻されたので、積み直してから確認する
    const keep = current;
    history.pushState({ name: keep.name, params: keep.params }, '');
    backGuard();
    return;
  }
  const st = e.state;
  if (!st || !screens[st.name]) return;
  if (current && screens[current.name].leave) screens[current.name].leave();
  for (const el of document.querySelectorAll('.screen')) el.classList.toggle('on', el.id === 's-' + st.name);
  current = { name: st.name, params: st.params };
  screens[st.name].enter(st.params, true);
  if (afterBack) { const f = afterBack; afterBack = null; f(); }
});
// n画面戻ってから、続けて何かをする（結果 → 面の選択 → 次の面、など）
let afterBack = null;
export function backThen(n, fn) { afterBack = fn; history.go(-n); }

// 戻る（画面の「‹」ボタンから）。履歴があれば戻る操作と同じ道を通す
export function back() { history.back(); }

// 確認の小窓（window.confirm は LINE などのアプリ内ブラウザで止められるため使わない）
const modal = () => document.getElementById('modal');
let modalResolve = null;
export function ask(message, yes, no) {
  return new Promise((resolve) => {
    if (modalResolve) modalResolve(false);
    modalResolve = resolve;
    document.getElementById('modal-msg').textContent = message;
    document.getElementById('modal-yes').textContent = yes;
    document.getElementById('modal-no').textContent = no;
    modal().classList.add('on');
    setTimeout(() => document.getElementById('modal-yes').focus(), 30);
  });
}
function closeModal(v) {
  modal().classList.remove('on');
  const r = modalResolve; modalResolve = null;
  if (r) r(v);
}

export function initShell() {
  document.getElementById('modal-yes').addEventListener('click', () => closeModal(true));
  document.getElementById('modal-no').addEventListener('click', () => closeModal(false));
  modal().addEventListener('click', (e) => { if (e.target === modal()) closeModal(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modalResolve) closeModal(false); });
  // 拡大の抑止（iOS の2本指の拡大、ダブルタップ）
  for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  // ダブルタップの拡大は CSS の touch-action: manipulation で止める（続けて押す「戻す」を取りこぼさないため、touchend は止めない）
  document.addEventListener('contextmenu', (e) => e.preventDefault());
}

// 重ねて開く窓（設定）。開くと履歴を1つ積み、戻る操作や閉じるボタンで閉じる
let overlay = null;
export function openOverlay(close) {
  overlay = { close };
  history.pushState({ name: current && current.name, params: current && current.params, overlay: true }, '');
}
export function closeOverlay() { if (overlay) history.back(); }
export function overlayOpen() { return !!overlay; }

// 画面の下に短く出す知らせ
let toastTimer = 0;
export function toast(msg, ms = 2200) {
  const el = document.getElementById('gtoast');
  el.textContent = msg; el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}
