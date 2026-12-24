// web/offline/state.js の、画面の移り方 (目次・一覧へ「開き直す」か「戻る」か) の単体テスト。実行: node app/src/test/js/offline-nav.test.mjs
// 開き直すと、履歴に同じ画面が 2 つ並び、端末の「戻る」で同じ画面がもう一度出る (アプリ内ページの同じ URL は BackNav が飛ばさない)
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const CODE = fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/offline/state.js', import.meta.url)), 'utf8');
const KEY = 'narou:n1';

// search の URL で開いた状態で state.js を読み込み、run (その文脈で動かす式) のあとの動きを返す ('back' か、置き換えた先の URL)
function after(search, run, length = 3) {
  const moves = [];
  const ctx = {
    NH: { load: () => ({}), splitKey: (k) => ({ site: k.split(':')[0], id: k.split(':')[1] }), off: {}, savedUrl: (w, ep) => 'offline.html?w=' + w + (ep == null ? '' : '&ep=' + ep) },
    location: { search, replace: (u) => moves.push(u) },
    history: { length, back: () => moves.push('back') },
    sessionStorage: {}, $: () => ({}), URLSearchParams,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(CODE.replace(/<!--#include .*?-->/g, '') + '\n;' + run, ctx, { filename: 'offline/state.js' });
  assert.equal(moves.length, 1);
  return moves[0];
}

const tests = [
  ['目次から開いた本文の「目次」は、開き直さずに戻る', () => assert.equal(after('?w=' + KEY + '&ep=3&up=toc', `toToc('${KEY}')`), 'back')],
  ['リストから開いた本文の「目次」は、目次に置き換える', () => assert.equal(after('?w=' + KEY + '&ep=3', `toToc('${KEY}')`), 'offline.html?w=' + KEY)],
  ['一覧から直接開いた本文の「目次」は置き換え、その目次から一覧へは戻る', () => {
    const toc = after('?w=' + KEY + '&ep=3&up=lib', `toToc('${KEY}')`);
    assert.equal(toc, 'offline.html?w=' + KEY + '&up=lib');
    assert.equal(after(toc.slice(toc.indexOf('?')), 'toLibrary()'), 'back');
  }],
  ['リストから開いた目次の「‹ オフライン」は、一覧に置き換える', () => assert.equal(after('?w=' + KEY, 'toLibrary()'), 'offline.html')],
  ['表示が落ちて開き直したとき (履歴が無い) は、戻らずに置き換える', () => {
    assert.equal(after('?w=' + KEY + '&ep=3&up=toc', `toToc('${KEY}')`, 1), 'offline.html?w=' + KEY + '&up=toc');
    assert.equal(after('?w=' + KEY + '&up=lib', 'toLibrary()', 1), 'offline.html');
  }],
  ['知らない up は無視する', () => assert.equal(after('?w=' + KEY + '&up=evil', 'toLibrary()'), 'offline.html')],
];
let failed = 0;
for (const [name, fn] of tests) { try { fn(); console.log('ok ' + name); } catch (e) { failed++; console.error('NG ' + name + '\n' + e.stack); } }
console.log(tests.length - failed + '/' + tests.length);
process.exitCode = failed ? 1 : 0;
