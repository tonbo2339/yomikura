// web/list/drag.js の dragTarget (長押しで持ち上げた作品が入る位置の判定) の単体テスト。実行: node app/src/test/js/drag.test.mjs
import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

// 確かめる対象の drag.js の中身。
const src = fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/list/drag.js', import.meta.url)), 'utf8');
// drag.js を動かす仮の大域 (関数と定数を読むだけ)。
const ctx = {};
vm.createContext(ctx);
vm.runInContext(src, ctx); // 関数と定数の宣言だけ (画面には触らない)
// 読み込んだ dragTarget (入る位置の判定) を、テストから呼べるように取り出す。
const dragTarget = vm.runInContext('dragTarget', ctx);

// テストの一覧 (名前と関数の組)。末尾でまとめて実行する。
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// A (高さ 100) → B (100) → C (200)。間は 10。上端は 0 / 110 / 220
const tops = [0, 110, 220];
const hs = [100, 100, 200];

test('動かさなければ、そのまま', () => {
  for (let i = 0; i < 3; i++) assert.equal(dragTarget(tops, hs, i, 0), i);
});

test('背の高い作品 (C) を、いちばん上まで動かすと、先頭に入る (中心どうしで比べると 1 つ手前で止まっていた)', () => {
  assert.equal(dragTarget(tops, hs, 2, -220), 0); // C の上端が A の上端に着いた = いちばん上
});

test('背の低い作品 (A) を、いちばん下まで動かすと、末尾に入る', () => {
  assert.equal(dragTarget(tops, hs, 0, 320), 2); // A の下端が C の下端に着いた = いちばん下
});

test('小さな動きでは動かない。半分を越えたら 1 つ入れ替わる', () => {
  assert.equal(dragTarget(tops, hs, 2, -40), 2); // C の上端 180 > B の中心 160
  assert.equal(dragTarget(tops, hs, 2, -70), 1); // 150 < 160: B の前
});

test('下へ動かすとき、下端が下の作品の中心を越えたら、その作品の後に入る', () => {
  assert.equal(dragTarget(tops, hs, 0, 50), 0); // 下端 150 < B の中心 160
  assert.equal(dragTarget(tops, hs, 0, 70), 1); // 下端 170 > 160
});

test('作品が 1 つ・2 つでも壊れない', () => {
  assert.equal(dragTarget([0], [100], 0, 500), 0);
  assert.equal(dragTarget([0, 110], [100, 100], 1, -110), 0);
  assert.equal(dragTarget([0, 110], [100, 100], 0, 110), 1);
});

// 並べ替えの関数 (orderedList・restoreOrder) を、同じ大域から取り出す。
const orderedList = vm.runInContext('orderedList', ctx);
const restoreOrder = vm.runInContext('restoreOrder', ctx);
// テスト用の作品リスト: key だけを持つ項目を、渡した順に作る。
const mk = (...ks) => ks.map((k) => ({ key: k }));
const keysOf = (l) => Array.from(l, (x) => x.key); // vm の中で作った配列は、deepEqual で別物扱いになるので、こちら側の配列にする

test('orderedList: 表示中の作品の並びを新しい順にし、見えていない作品の位置は変えない', () => {
  const list = mk('a', 'x', 'b', 'y', 'c'); // x・y は絞り込みで見えていない
  assert.deepEqual(keysOf(orderedList(list, ['c', 'a', 'b'])), ['c', 'x', 'a', 'y', 'b']);
});

test('orderedList: keys に同じ作品が 2 回あっても、作品を増やさず並びを壊さない', () => {
  const out = orderedList(mk('a', 'b', 'c'), ['c', 'a', 'a', 'b']);
  assert.deepEqual(keysOf(out), ['c', 'a', 'b']);
  assert.equal(out.length, 3);
});

test('orderedList: 動かしているあいだに消えた作品が keys にあっても、空の項目を入れず、ほかの作品を消さない', () => {
  const list = mk('a', 'c'); // b は消えた
  const out = orderedList(list, ['c', 'b', 'a']);
  assert.deepEqual(keysOf(out), ['c', 'a']);
  assert.ok(out.every((x) => x && typeof x.key === 'string'));
});

test('orderedList: 動かしているあいだに増えた作品 (keys に無い) は、そのまま残る', () => {
  const list = mk('a', 'b', 'new');
  assert.deepEqual(keysOf(orderedList(list, ['b', 'a'])), ['b', 'a', 'new']);
});

test('restoreOrder: 元の並びへ戻し、そのあとに増えた作品を続ける (消えた作品は飛ばす)', () => {
  assert.deepEqual(keysOf(restoreOrder(mk('c', 'a', 'b'), ['a', 'b', 'c'])), ['a', 'b', 'c']);
  assert.deepEqual(keysOf(restoreOrder(mk('c', 'a', 'new'), ['a', 'b', 'c'])), ['a', 'c', 'new']); // b は消えた・new は増えた
});

// sort.js は別の大域で読み、保存データの読み込みの回数を数えて確かめる。
test('sortItems: 並べ替えの値は作品ごとに 1 回だけ求め、保存データの読み込みは 1 回だけ (比べるたびに読み込まない)', () => {
  let loads = 0;
  const sctx = { NH: { readState: (d, x) => ({ unread: x.u }), siteLabel: (x) => x.site, flag: () => true }, load: () => { loads++; return {}; } };
  vm.createContext(sctx);
  vm.runInContext(fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/list/sort.js', import.meta.url)), 'utf8'), sctx);
  const items = Array.from({ length: 50 }, (_, i) => ({ key: 'k' + i, u: i % 7, title: 't' + (50 - i) }));
  const out = vm.runInContext('sortItems', sctx)(items, 'unread');
  assert.equal(loads, 1);
  assert.equal(out[0].u, 6); // 未読が多い順
  assert.equal(out[out.length - 1].u, 0);
  assert.deepEqual(vm.runInContext('sortItems', sctx)(items, 'manual'), items); // 手動の並びはそのまま
});

// 持ち上げ中の自動のスクロール。画面の高さ 800 (上は 150 まで・下は 710 から流れる)
test('autoScrollStep: 端の近くで長押ししただけでは流れない (指を端の向きへ動かしてから)', () => {
  const step = vm.runInContext('autoScrollStep', ctx);
  assert.equal(step(100, 100, 800), 0); // 上の方の作品を長押ししたまま (動かしていない)
  assert.equal(step(90, 100, 800), 0); // 10px だけ上へ (16px に届かない)
  assert.ok(step(80, 100, 800) < 0); // 20px 上へ動かした: 上へ流れる
  assert.equal(step(120, 100, 800), 0); // 下へ動かした: 上へは流さない
  assert.equal(step(750, 750, 800), 0); // 下の方の作品を長押ししたまま
  assert.ok(step(770, 750, 800) > 0); // 下へ動かした: 下へ流れる
  assert.equal(step(400, 100, 800), 0); // 端から離れた所
});
test('autoScrollStep: 端に近いほど速い (6〜22px)', () => {
  const step = vm.runInContext('autoScrollStep', ctx);
  assert.ok(step(0, 400, 800) <= -21.9 && step(0, 400, 800) >= -22);
  assert.ok(step(140, 400, 800) > step(10, 400, 800)); // 上: 端に近い方が大きく負
  assert.ok(step(799, 100, 800) > step(720, 100, 800));
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
