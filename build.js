// 組み立て：src を esbuild でまとめ、HTML に埋め込んで単一HTMLを作る
import { build, transform } from 'esbuild';
import fs from 'node:fs';

const targets = {
  check: { entry: 'src/tune/tune.js', shell: 'src/tune/tune.html', out: 'dist/moetsukiru_check.html' },
  game: { entry: 'src/game/main.js', shell: 'src/game/shell.html', out: 'dist/moetsukiru.html' },
};
const which = process.argv[2] || 'all';
// 日替わりの丸太を選ぶ Web Worker：先に組み立てて文字列にし、本体に埋め込む
const wk = await build({ entryPoints: ['src/core/daily_worker.js'], bundle: true, format: 'iife', minify: true, write: false, target: ['es2020'], legalComments: 'none' });
const WORKER = wk.outputFiles[0].text;
// 段階5：?hash=1 の期待値（Node で燃やした要約値）
const { HASH_CASES, hashCase } = await import('./src/game/hashcheck.js');
const HASH_EXPECT = HASH_CASES.map(hashCase);
for (const t of which === 'all' ? Object.values(targets) : [targets[which]]) {
const r = await build({ entryPoints: [t.entry], bundle: true, format: 'iife', minify: true, write: false, target: ['es2020'], legalComments: 'none', define: { __DAILY_WORKER__: JSON.stringify(WORKER), __HASH_EXPECT__: JSON.stringify(HASH_EXPECT) } });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
// CSS も縮める（容量の方針：段階B・Cに備えて、本体の上限を350KBのまま保つ）
let shell = fs.readFileSync(t.shell, 'utf8');
const styles = [...shell.matchAll(/<style>([\s\S]*?)<\/style>/g)];
for (const m of styles) {
  const css = (await transform(m[1], { loader: 'css', minify: true })).code.trim();
  shell = shell.replace(m[0], () => `<style>${css}</style>`);
}
// タグの間の改行と字下げを詰める（pre や textarea は使っていない）
shell = shell.replace(/>\s*\n\s*</g, '><').replace(/<!--(?!\s*\/?SCRIPT)[\s\S]*?-->/g, '');
const html = shell.replace('/*SCRIPT*/', () => js);
fs.writeFileSync(t.out, html);
// 段階5：公開版。GitHub Pages は docs/ を配る（index.html・ogp.png・apple-touch-icon.png）
if (t === targets.game) { fs.mkdirSync('docs', { recursive: true }); fs.writeFileSync('docs/index.html', html); }
console.log(t.out, (Buffer.byteLength(html) / 1024).toFixed(1) + ' KB');
}
