// 種付き乱数（mulberry32）。日替わりの丸太など、計算に関わる乱数はこれだけを使う。
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 32bit FNV-1a。状態のハッシュに使う。
export function fnv1a(u32arrays) {
  let h = 0x811c9dc5;
  for (const arr of u32arrays) {
    for (let i = 0; i < arr.length; i++) {
      let v = arr[i];
      for (let b = 0; b < 4; b++) {
        h ^= v & 0xff;
        h = Math.imul(h, 0x01000193) >>> 0;
        v >>>= 8;
      }
    }
  }
  return h >>> 0;
}
