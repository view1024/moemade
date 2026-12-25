// 画像を保存（実装計画 段階4の作業6、仕様書「画像を保存」）
// 1080×1350の PNG。暗い背景に題字、面の名前（日替わりは日付）、最後の断面図と切り込みの線（白）、星、主な指標。
// 端末がファイルの共有に対応していれば共有の画面を開き、対応していなければダウンロードする。
import { N, C, makeLog, rimIndex, snapPoint } from '../core/grid.js';
import { applyCut } from '../core/cut.js';
import { KIND } from '../core/grid.js';
import { logPath } from '../render/wood.js';
import { createSnapView } from '../render/snap.js';
import { woodFor } from '../render/wood.js';

const W = 1080, H = 1350;
const MINCHO = '"Hiragino Mincho ProN", "Yu Mincho", "YuMincho", "Noto Serif JP", "Noto Serif CJK JP", serif';
const GOTHIC = 'system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';

// 実際に刻まれた長さ（節で止まった分も含む）で、切り込みの線を求める
function cutLines(stage, hands, depth) {
  const log = makeLog(stage.log);
  const kind = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) kind[i] = log.inside[i] ? KIND.WOOD : KIND.OUT;
  const lines = [];
  for (const h of hands) for (const c of h.cuts) {
    const r = applyCut(log, kind, c);
    const s = snapPoint(log, rimIndex(c[0])), e = snapPoint(log, c[1]);
    const dx = e.x - s.x, dy = e.y - s.y, L = Math.hypot(dx, dy) || 1;
    const u = Math.min(1, r.used / L);
    lines.push({ x0: s.x, y0: s.y, x1: s.x + dx * u, y1: s.y + dy * u, w: c[2] });
  }
  return { log, lines };
}

// run：結果画面に渡したもの（stage, result, snaps など）、hands/depth：燃やした切り方、metrics：[[名前, 値の文字列]]
export function renderShareImage({ stage, result, snaps, hands, depth, metrics, daily }) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  // 背景：夜の地面と、下からのぼる熾火の色
  ctx.fillStyle = '#16110d'; ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W / 2, H * 0.95, 40, W / 2, H * 0.95, H * 0.8);
  g.addColorStop(0, 'rgba(255,122,46,.22)'); g.addColorStop(1, 'rgba(255,122,46,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // 題字（縦書き、右上）
  ctx.fillStyle = '#efe6da'; ctx.font = `600 64px ${MINCHO}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const title = '燃え尽きるまで';
  for (let i = 0; i < title.length; i++) ctx.fillText(title[i], W - 110, 80 + i * 78);
  // 面の名前
  ctx.textAlign = 'left';
  ctx.fillStyle = '#aa9c8e'; ctx.font = `500 34px ${GOTHIC}`;
  ctx.fillText(daily ? '日替わりの丸太' : `第${stage.id[0]}章　${stage.id}`, 84, 92);
  ctx.fillStyle = '#efe6da'; ctx.font = `600 60px ${MINCHO}`;
  ctx.fillText(daily ? `${String(stage.date).slice(0, 4)}年${+String(stage.date).slice(4, 6)}月${+String(stage.date).slice(6)}日` : stage.name, 84, 142);
  // 断面図
  const size = 720, ox = 84, oy = 250;
  const { log, lines } = cutLines(stage, hands, depth);
  const sv = createSnapView(log, stage.log);
  if (snaps.length) sv.setOrigin(snaps[0]);
  const snap = snaps[snaps.length - 1];
  const tmp = document.createElement('canvas'); tmp.width = tmp.height = size;
  const wood = woodFor(log, stage.log, 600, stage.wkey || stage.id);
  if (snap) sv.draw(tmp.getContext('2d'), snap, wood, size, null);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 16;
  ctx.drawImage(tmp, ox, oy);
  ctx.restore();
  // 切り込みの線（白）
  const s = size / N;
  ctx.save(); ctx.translate(ox, oy);
  logPath(ctx, stage.log, s); ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.lineCap = 'round';
  for (const l of lines) { ctx.lineWidth = Math.max(3, l.w * s * 0.42); ctx.beginPath(); ctx.moveTo(l.x0 * s, l.y0 * s); ctx.lineTo(l.x1 * s, l.y1 * s); ctx.stroke(); }
  ctx.restore();
  // 判定と星
  const by = oy + size + 70;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = result.cleared ? '#efe6da' : '#ffb4a8'; ctx.font = `600 64px ${MINCHO}`;
  ctx.fillText(result.cleared ? '達成' : '失敗', 84, by + 40);
  if (!daily) {
    ctx.font = `64px ${GOTHIC}`; ctx.textAlign = 'right';
    let x = W - 84;
    for (let i = 2; i >= 0; i--) { ctx.fillStyle = result.stars[i] ? '#ffd27a' : 'rgba(170,156,142,.45)'; ctx.fillText(result.stars[i] ? '★' : '☆', x, by + 40); x -= 78; }
    ctx.textAlign = 'left';
  }
  if (!result.cleared) { ctx.fillStyle = '#d4c7b8'; ctx.font = `500 34px ${GOTHIC}`; ctx.fillText(result.reasonName, 84, by + 100); }
  // 主な指標
  let my = by + (result.cleared ? 110 : 160);
  ctx.font = `400 32px ${GOTHIC}`;
  for (const [k, v] of metrics.slice(0, 3)) {
    ctx.fillStyle = '#aa9c8e'; ctx.textAlign = 'left'; ctx.fillText(k, 84, my);
    ctx.fillStyle = '#efe6da'; ctx.textAlign = 'right'; ctx.font = `600 34px ${GOTHIC}`; ctx.fillText(v, W - 84, my);
    ctx.font = `400 32px ${GOTHIC}`;
    ctx.strokeStyle = 'rgba(239,230,218,.12)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(84, my + 20); ctx.lineTo(W - 84, my + 20); ctx.stroke();
    my += 62;
  }
  return cv;
}

// 共有の画面を開くか、ダウンロードする。戻り値：'share' | 'download' | 'cancel'
export async function saveImage(cv, name) {
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  if (!blob) throw new Error('画像を作れません');
  try {
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: '燃え尽きるまで' }); return 'share'; }
      catch (e) { if (e && e.name === 'AbortError') return 'cancel'; }
    }
  } catch (e) { /* File が作れない端末はダウンロードへ */ }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'download';
}
