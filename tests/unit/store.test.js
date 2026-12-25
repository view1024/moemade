// 保存（仕様書「単体テスト：保存」）：書いて読んで同じになる。壊れた文字列から初期状態で始められる。使えないときはメモリだけ
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, KEY, KEY_BROKEN, parse, defaults } from '../../src/game/store.js';

function fakeLS(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
}

test('書いて読んで同じになる', () => {
  const ls = fakeLS();
  const a = createStore(ls);
  const r = a.stage('1-2');
  r.stars = [true, true, false]; r.tries = 3; r.speed = 2; r.lastCurve = [0, 5, 9];
  r.last = { depth: 2, width: 1, hands: [{ type: 'tpl', name: 'cross', rot: 1, cuts: [[0, 324, 2], [6, 330, 2, 20.5]] }] };
  r.best = { values: { boilTime: 44.8 }, cut: r.last };
  a.data.settings.volume = 40; a.data.settings.eco = true; a.data.seenGuide = ['1-1'];
  a.data.daily = { date: 20261222, pick: { relax: 0.1, variant: 2 }, best: { values: { smoke: 0.9 }, cut: null }, last: null };
  assert.ok(a.save());
  const b = createStore(ls);
  assert.deepEqual(b.data, a.data);
  assert.ok(b.hasRecord());
});

test('壊れた文字列は退避して初期状態で始める', () => {
  const ls = fakeLS({ [KEY]: '{"ver":1,"stages":' });
  const s = createStore(ls);
  assert.equal(s.broken, true);
  assert.deepEqual(s.data, defaults());
  assert.equal(ls.getItem(KEY_BROKEN), '{"ver":1,"stages":');
  // 版が違うものも壊れた扱い
  const s2 = createStore(fakeLS({ [KEY]: JSON.stringify({ ver: 9, stages: {} }) }));
  assert.equal(s2.broken, true);
});

test('おかしな値は捨てる', () => {
  const d = parse(JSON.stringify({ ver: 1, stages: { '1-1': { stars: [1, 0, 'x'], tries: 'a', speed: 40, last: { depth: 7, hands: [{ cuts: [[0, 'b', 2], [1, 2, 2]] }, { cuts: [] }] } }, 'evil': {} }, settings: { volume: 900, eco: 'yes' } }));
  assert.deepEqual(Object.keys(d.stages), ['1-1']);
  assert.deepEqual(d.stages['1-1'].stars, [true, false, true]);
  assert.equal(d.stages['1-1'].tries, 0);
  assert.equal(d.stages['1-1'].speed, null);
  assert.deepEqual(d.stages['1-1'].last, { depth: 1, width: 2, hands: [{ type: 'swipe', cuts: [[1, 2, 2]] }] });
  assert.equal(d.settings.volume, 100);
  assert.equal(d.settings.eco, false);
});

test('使えないときはメモリだけで遊べる', () => {
  const bad = { getItem() { throw new Error('x'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
  const s = createStore(bad);
  assert.equal(s.available, false);
  s.stage('1-1').tries = 1;
  assert.equal(s.save(), false);
  assert.equal(s.data.stages['1-1'].tries, 1);
});

test('記録を消す', () => {
  const ls = fakeLS();
  const s = createStore(ls);
  s.stage('1-1').stars = [true, false, false]; s.save();
  s.reset();
  assert.equal(ls.getItem(KEY), null);
  assert.equal(s.hasRecord(), false);
});
