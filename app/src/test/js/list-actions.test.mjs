// web/list/actions.js (リストの画面のデータ操作) の単体テスト。実行: node app/src/test/js/list-actions.test.mjs
// DOM は使わない (お知らせ・描き直し・動きは仮の関数で、呼ばれたかだけを見る)。
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runGroup } from './scripts.mjs';

// NHStore の代わり (版付きの置き場)。raw = 最初の中身 (JSON の文字列)
function makeStore(raw) {
  const s = { raw, v: 0 };
  s.api = {
    get: () => s.raw, set: (json) => { s.raw = json; s.v++; }, version: () => s.v,
    setIf: (json, v) => { if (v !== s.v) return false; s.raw = json; s.v++; return true; },
  };
  return s;
}

// core と actions.js を読み込む。戻り値: {ctx, store, snacks (出したお知らせ), bursts (動きを見せたボタン)}
function setup(raw) {
  const store = makeStore(raw);
  const snacks = [], bursts = [];
  const ctx = {
    __nhT: 'tok', NHStore: store.api, localStorage: { getItem: () => null, setItem: () => {} },
    location: { href: 'https://yomikura.local/list.html', hostname: 'yomikura.local', pathname: '/list.html', search: '', hash: '', origin: 'https://yomikura.local' },
    setTimeout, clearTimeout, URL, console,
    snack: (m) => snacks.push(m), hideSnack: () => {}, render: () => {}, burstAdd: (btn) => bursts.push(btn),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runGroup(vm, ctx, 'core');
  vm.runInContext(fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/list/actions.js', import.meta.url)), 'utf8'), ctx, { filename: 'web/list/actions.js' });
  return { ctx, store, snacks, bursts };
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('addLaterFrom: 履歴の項目を「後で読む」に足し、追加のお知らせと動きを出す (掲載サイト sub も引き継ぐ)', () => {
  const { ctx, store, snacks, bursts } = setup(JSON.stringify({ readLater: [] }));
  const btn = {};
  ctx.addLaterFrom({ key: 'narou18:n1', site: 'narou18', id: 'n1', title: 'T', siteUrl: 'https://novel18.syosetu.com/n1/', sub: 'noc' }, btn);
  const d = JSON.parse(store.raw);
  assert.equal(d.readLater.length, 1);
  assert.equal(d.readLater[0].sub, 'noc');
  assert.deepEqual(snacks, ['後で読むに追加しました']);
  assert.equal(bursts[0], btn);
});

test('addLaterFrom: 保存データを読めないときは書かず、「追加しました」も動きも出さない', () => {
  const broken = '{"readLater":[{"key":"narou:a"'; // 途中で切れた
  const { ctx, store, snacks, bursts } = setup(broken);
  ctx.addLaterFrom({ key: 'narou:n1', site: 'narou', id: 'n1', title: 'T', url: 'https://ncode.syosetu.com/n1/' }, {});
  assert.equal(store.raw, broken);
  assert.equal(snacks.length, 1);
  assert.notEqual(snacks[0], '後で読むに追加しました');
  assert.equal(bursts.length, 0);
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
