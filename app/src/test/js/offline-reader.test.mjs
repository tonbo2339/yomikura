// web/offline/reader.js (オフラインの本文の画面) の、DOM に依存しない部分 (読書位置と読書の統計の書き込み) の単体テスト。実行: node app/src/test/js/offline-reader.test.mjs
// 本文の描画・スクロールは DOM が要るので、実機で見る。ここでは core の本物の NH (統計・読書位置) と組み合わせて、数え方を確かめる
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runGroup } from './scripts.mjs';

// 確かめる対象の reader.js の中身。
const CODE = fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/offline/reader.js', import.meta.url)), 'utf8');

// core と reader.js を、偽の NHStore を持つ vm の文脈で読み込み、その文脈を返す (reader.js は、読み込むだけなら DOM に触らない)
function load() {
  const s = { raw: JSON.stringify({ readLater: [] }), v: 0 };
  const style = { textContent: '' };
  const ctx = {
    __nhT: 'tok',
    NHStore: {
      get: (t) => (t === 'tok' ? s.raw : ''),
      set: (json, t) => { if (t === 'tok') { s.raw = json; s.v++; } },
      version: () => s.v,
      setIf: (json, v, t) => { if (t !== 'tok' || v !== s.v) return false; s.raw = json; s.v++; return true; },
    },
    localStorage: { getItem: () => null, setItem: () => {} },
    location: { href: 'https://yomikura.local/offline.html', hostname: 'yomikura.local', pathname: '/offline.html' },
    document: { createElement: () => style, head: { appendChild: () => {} }, documentElement: { appendChild: () => {} }, querySelectorAll: () => [] },
    setTimeout, clearTimeout, URL, console,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runGroup(vm, ctx, 'core');
  vm.runInContext(CODE, ctx, { filename: 'offline/reader.js' });
  return ctx;
}

// テストの一覧 (名前と関数の組)。末尾でまとめて実行する。
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
// 統計の全期間の合計 (話数と文字数)
const total = (ctx, d) => { const a = ctx.NH.statsSummary(d).all; return { e: a.e, c: a.c }; };
// 読書位置の例 (話 ep を y まで読んだ)
const pos = (ep, y, done) => ({ url: 'https://ncode.syosetu.com/n1/' + ep + '/', ep, no: Number(ep), y, done, next: null });

test('putReadPos: 読書位置を書く。文字数を渡したときだけ、読書の統計に 1 話として数える', () => {
  const ctx = load();
  const d = { readLater: [] };
  ctx.putReadPos(d, 'narou:n1', pos('3', 0.4, false), null); // 読みかけ: 位置だけ
  assert.equal(d.progress['narou:n1'].ep, '3');
  assert.equal(d.progress['narou:n1'].done, false);
  assert.equal(d.readStats, undefined);
  ctx.putReadPos(d, 'narou:n1', pos('3', 1, true), 1234); // 初めて最後まで読んだ
  assert.equal(d.progress['narou:n1'].done, true);
  assert.deepEqual(total(ctx, d), { e: 1, c: 1234 });
  assert.equal(ctx.NH.statsSummary(d).top[0].key, 'narou:n1'); // サイトで読んだときと同じ作品のキーで数える
  ctx.putReadPos(d, 'narou:n1', pos('3', 0.9, true), null); // 読み返しで戻った: もう数えない
  assert.deepEqual(total(ctx, d), { e: 1, c: 1234 });
  ctx.putReadPos(d, 'narou:n1', pos('3', 1, true), 0); // 文字の無い話 (挿絵だけ) も、1 話として数える
  assert.deepEqual(total(ctx, d), { e: 2, c: 1234 });
});

test('putReadPos: 統計の設定がオフなら数えない (読書位置は書く)', () => {
  const ctx = load();
  const d = { readLater: [], settings: { stats: false } };
  ctx.putReadPos(d, 'narou:n1', pos('1', 1, true), 500);
  assert.equal(d.progress['narou:n1'].done, true);
  assert.equal(d.readStats, undefined);
});

test('putReadPos: 同じ話なら、サイトで控えた目次の番号 (no) を引き継ぐ。別の話なら渡した番号', () => {
  const ctx = load();
  const d = { readLater: [], progress: { 'kakuyomu:9': { url: 'u', ep: '16818', no: 7, y: 0.2, done: false, at: 1 } } };
  ctx.putReadPos(d, 'kakuyomu:9', { url: 'u', ep: '16818', no: undefined, y: 0.5, done: false, next: null }, null);
  assert.equal(d.progress['kakuyomu:9'].no, 7);
  ctx.putReadPos(d, 'kakuyomu:9', { url: 'u2', ep: '16819', no: 8, y: 0.1, done: false, next: null }, null);
  assert.equal(d.progress['kakuyomu:9'].no, 8);
});

// 本文の画面の write() と同じ組み立て: 開いたときの読書位置から NH.readOnce を作り、最後まで読んだ初めての時だけ文字数を渡す
test('サイトと重ねて数えない: 最後まで読んだ話を開き直しても数えず、次の話は数える', () => {
  const ctx = load();
  const d = { readLater: [] };
  // 話 ep を開いて、ys の順に読み進める (1 回の「開く」)
  const open = (ep, ys, chars) => {
    const saved = (d.progress || {})['narou:n1'];
    let sticky = !!(saved && saved.ep === ep && saved.done);
    const first = ctx.NH.readOnce(sticky);
    ys.forEach((y) => {
      const done = y >= 0.98 || sticky;
      if (done) sticky = true;
      ctx.putReadPos(d, 'narou:n1', pos(ep, y, done), first(done) ? chars : null);
    });
  };
  open('1', [0.3, 0.99, 1, 0.5, 1], 1000); // 最後まで読み、戻って、また最後まで: 1 回だけ
  assert.deepEqual(total(ctx, d), { e: 1, c: 1000 });
  open('1', [1], 1000); // 読み終えた話を開き直した
  assert.deepEqual(total(ctx, d), { e: 1, c: 1000 });
  // サイトで 2 話を最後まで読んだあと (ui-readpos.js が数えた)、オフラインで同じ話を開く
  d.progress['narou:n1'] = { url: 'https://ncode.syosetu.com/n1/2/', ep: '2', y: 1, done: true, at: 1 };
  ctx.NH.noteRead(d, 'narou:n1', 2000);
  open('2', [1], 2000);
  assert.deepEqual(total(ctx, d), { e: 2, c: 3000 });
  open('3', [0.2, 1], 500); // 次の話は数える
  assert.deepEqual(total(ctx, d), { e: 3, c: 3500 });
});

test('putReadPos: 履歴の行にも読み具合・何話目か・その日に読んだ話を写す (サイトの話ページと同じ NH.noteHistoryPos)', () => {
  const ctx = load();
  const d = { readLater: [], history: [{ key: 'narou:n1', site: 'narou', id: 'n1', title: '作品', ep: '4' }] };
  ctx.putReadPos(d, 'narou:n1', pos('4', 0.05, false), null); // 1 割未満: 読み具合だけ (その日の記録には足さない)
  const h = d.history[0];
  assert.equal(JSON.stringify(h.pr), JSON.stringify({ y: 0.05, done: false, ep: '4' }));
  assert.equal(h.epNo, 4);
  assert.equal(h.reads, undefined);
  ctx.putReadPos(d, 'narou:n1', pos('4', 0.5, false), null);
  assert.equal(JSON.stringify(Object.values(h.reads)), '[[4]]');
  ctx.putReadPos(d, 'hameln:9', { url: 'https://syosetu.org/novel/9/1.html', ep: '1', y: 1, done: true, next: null }, null); // 履歴に無い作品は、位置だけ
  assert.equal(d.progress['hameln:9'].done, true);
  assert.equal(d.history.length, 1);
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
