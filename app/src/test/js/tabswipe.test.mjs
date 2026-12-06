// web/list/tabswipe.js (タブの切り替えの動き) の、スワイプの判定の単体テスト。実行: node app/src/test/js/tabswipe.test.mjs
import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const web = (p) => fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/' + p, import.meta.url)), 'utf8');
// 画面には触らない仮の大域 (宣言と、指の受け口の登録だけが動く)
const ctx = { matchMedia: () => ({ matches: false }), addEventListener() {}, document: { addEventListener() {} } };
vm.createContext(ctx);
vm.runInContext(web('spring.js'), ctx);
vm.runInContext(web('list/tabswipe.js'), ctx);
const tabDragOffset = vm.runInContext('tabDragOffset', ctx);
const tabReleaseTarget = vm.runInContext('tabReleaseTarget', ctx);

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const W = 400;
const next = { from: 1, step: 1, has: true }; // 2 つ目のタブから、次のタブへ
const prev = { from: 1, step: -1, has: true };
const edge = { from: 0, step: -1, has: false }; // 先頭のタブで、前へ (隣が無い)
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' ≠ ' + b);

test('隣との間は、指の動きのまま (左へ 100px = 次のタブへ 1/4)', () => {
  close(tabDragOffset(-100, W, next), .25);
  close(tabDragOffset(-400, W, next), 1);
  close(tabDragOffset(200, W, prev), -.5);
});
test('隣より先・反対の向きへは、0.35 倍の重さ', () => {
  close(tabDragOffset(-600, W, next), 1 + .5 * .35);
  close(tabDragOffset(100, W, next), -.25 * .35);
});
test('隣が無い向き (端のタブ) は、はじめから重い', () => {
  close(tabDragOffset(200, W, edge), -.5 * .35);
});
test('離したとき: 半分を越えていれば隣、越えていなければ元', () => {
  assert.equal(tabReleaseTarget(next, 1.6, 0), 2);
  assert.equal(tabReleaseTarget(next, 1.4, 0), 1);
  assert.equal(tabReleaseTarget(prev, .4, 0), 0);
  assert.equal(tabReleaseTarget(prev, .6, 0), 1);
});
test('離したとき: 速く払えば、半分に届かなくても隣へ (逆へ払えば元へ)', () => {
  assert.equal(tabReleaseTarget(next, 1.1, -.2), 2); // 左へ払った = 次のタブ
  assert.equal(tabReleaseTarget(next, 1.9, .2), 1);  // 越えていても、右へ払えば戻る
  assert.equal(tabReleaseTarget(prev, .9, .2), 0);
  assert.equal(tabReleaseTarget(next, 1.3, -.1), 1); // 0.11px/ms より遅いのは払ったことにしない
});
test('隣が無ければ、いつも元のタブ', () => {
  assert.equal(tabReleaseTarget(edge, -.3, 1), 0);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ' + name); } catch (e) { failed++; console.log('NG  ' + name + '\n    ' + e.message); }
}
if (failed) { console.log(failed + ' 件失敗'); process.exit(1); }
console.log(tests.length + ' 件すべて合格');
