// ミュート・ブロックが大量にあるときの、判定の正しさと速さのテスト (core/mute.js)。実行: node app/src/test/js/mute-stress.test.mjs (Node 18 以上)
// 一覧 1 ページ (300 作品) を、ミュート・ブロック数千件で判定しても、結果が正しく、時間が許容の範囲に収まることを確かめる
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { runGroup } from './scripts.mjs';

// core の JS を、版付きの仮の置き場 (NHStore) で読み込む (core.test.mjs と同じ形)
function loadCore(initial) {
  const s = { raw: JSON.stringify(initial), v: 0 };
  const api = {
    get: (t) => (t === 'tok' ? s.raw : ''),
    set: (json, t) => { if (t === 'tok') { s.raw = json; s.v++; } },
    version: () => s.v,
    setIf: (json, v, t) => { if (t !== 'tok' || v !== s.v) return false; s.raw = json; s.v++; return true; },
  };
  const ctx = {
    __nhT: 'tok', NHStore: api,
    localStorage: { getItem: () => null, setItem: () => {} },
    location: { href: 'https://yomikura.local/list.html', hostname: 'yomikura.local', pathname: '/list.html' },
    document: { createElement: () => ({ textContent: '' }), head: { appendChild: () => {} }, documentElement: { appendChild: () => {} }, querySelectorAll: () => [] },
    setTimeout, clearTimeout, URL, console,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runGroup(vm, ctx, 'core');
  return { NH: ctx.NH, store: s };
}

// N 件のミュート (作者・キーワード) と、ブロック (作品・作者・キーワード) を持つ保存データ
const N = 3000;
const bigData = () => ({
  mute: {
    authors: Array.from({ length: N }, (_, i) => '作者' + i),
    words: Array.from({ length: N }, (_, i) => 'キーワード' + i + '号'), // 「号」で区切る (キーワード2 が キーワード2999 の一部にならないように)
    mode: 'hide',
    block: {
      works: Array.from({ length: N }, (_, i) => ({ key: 'narou:n' + i, title: '作品' + i })),
      authors: Array.from({ length: N }, (_, i) => 'ブロック作者' + i),
      words: Array.from({ length: N }, (_, i) => 'ブロック語' + i),
    },
  },
});
// 一覧の 300 作品 (どれにも一致しないもの + 一致するものを混ぜる)
const items = Array.from({ length: 300 }, (_, i) => ({ key: 'kakuyomu:' + i, title: 'ふつうの題名 ' + i, author: '誰か' + i, tags: ['異世界', 'ファンタジー', '恋愛'] }));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
// 1 回の判定にかかった時間 (ms)
const timeOf = (fn) => { const t = performance.now(); fn(); return performance.now() - t; };

test('一致の判定は件数が多くても正しい (末尾・全角半角・大小)', () => {
  const { NH } = loadCore(bigData());
  const d = NH.load();
  assert.equal(NH.muteReason(d, { title: 'x', author: '作者' + (N - 1), tags: [] }), '作者: 作者' + (N - 1));
  assert.equal(NH.muteReason(d, { title: 'ｷｰﾜｰﾄﾞ' + (N - 1) + '号を含む', author: '', tags: [] }), 'キーワード: キーワード' + (N - 1) + '号'); // 半角カナでも一致
  assert.equal(NH.muteReason(d, { title: 'x', author: '別人', tags: ['キーワード42号'] }), 'キーワード: キーワード42号');
  assert.equal(NH.muteReason(d, { title: 'x', author: '別人', tags: [] }), null);
  assert.equal(NH.blockReason(d, { key: 'narou:n' + (N - 1), title: 'x' }), 'この作品');
  assert.equal(NH.blockReason(d, { key: 'narou:zzz', title: 'ＢＬＯＣＫ語', author: 'ブロック作者7' }), '作者: ブロック作者7');
  assert.equal(NH.blockReason(d, { key: 'narou:zzz', title: 'ブロック語5です' }), 'キーワード: ブロック語5');
  assert.equal(NH.hasBlock(d), true);
});

test(`300 作品 × ミュート ${N}+${N} 件の判定が 300ms 以内 (前処理なしでは 700ms ほど。実機では数倍)`, () => {
  const { NH } = loadCore(bigData());
  const d = NH.load();
  const ms = timeOf(() => items.forEach((it) => NH.muteReason(d, it)));
  console.log('     ミュートの判定', ms.toFixed(0) + 'ms');
  assert.ok(ms < 300, `ミュートの判定に ${ms.toFixed(0)}ms かかった`);
});

test(`300 作品 × ブロック ${N}×3 件の判定が 300ms 以内 (前処理なしでは 700ms ほど。実機では数倍)`, () => {
  const { NH } = loadCore(bigData());
  const d = NH.load();
  const ms = timeOf(() => items.forEach((it) => NH.blockReason(d, it)));
  console.log('     ブロックの判定', ms.toFixed(0) + 'ms');
  assert.ok(ms < 300, `ブロックの判定に ${ms.toFixed(0)}ms かかった`);
});

test('大量にあっても、追加は重複を足さず、解除は 1 件だけ外す', () => {
  const { NH } = loadCore(bigData());
  NH.addMute('authors', '作者10'); // 既にある
  NH.addMute('words', 'ｷｰﾜｰﾄﾞ10号'); // 正規化すると既にある
  NH.addBlock('works', { key: 'narou:n5', title: '重複' });
  let d = NH.load();
  assert.equal(d.mute.authors.length, N);
  assert.equal(d.mute.words.length, N);
  assert.equal(d.mute.block.works.length, N);
  NH.removeMute('authors', '作者10');
  NH.removeBlock('works', 'narou:n5');
  d = NH.load();
  assert.equal(d.mute.authors.length, N - 1);
  assert.equal(d.mute.block.works.length, N - 1);
  assert.equal(NH.muteReason(d, { title: 'x', author: '作者10', tags: [] }), null);
  assert.equal(NH.blockReason(d, { key: 'narou:n5', title: 'x' }), null);
});

test('空・壊れた値が混ざっても、判定が落ちない', () => {
  const data = bigData();
  data.mute.words.push('', '   ', null);
  data.mute.authors.push(null);
  data.mute.block.works.push(null, { title: 'key なし' });
  const { NH } = loadCore(data);
  const d = NH.load();
  assert.equal(NH.muteReason(d, { title: 'ふつう', author: '', tags: [] }), null); // 空のキーワードは何にでも一致しない
  assert.equal(NH.blockReason(d, { key: 'x:1', title: 'ふつう' }), null);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
