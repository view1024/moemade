// 日替わりの丸太を裏で選ぶ（Web Worker の中で動く。組み立てで文字列にして本体に埋め込む）
import { pickDailySync } from './daily_check.js';
self.onmessage = (e) => {
  const t0 = Date.now();
  const pick = pickDailySync(e.data.date);
  self.postMessage({ date: e.data.date, pick, ms: Date.now() - t0 });
};
