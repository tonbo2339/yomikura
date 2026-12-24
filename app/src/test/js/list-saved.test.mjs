// web/list/saved.js (リストの、オフライン保存した作品への入り口とカードのアイコン) の単体テスト。実行: node app/src/test/js/list-saved.test.mjs
// 上部のアイコンは保存した作品があるときだけ・帯は通信が無いときだけ・一覧は描き直しのたびに読まない、を確かめる。DOM は linkedom (無ければ飛ばす)
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runGroup } from './scripts.mjs';

function findLinkedom() {
  const bases = [process.env.NH_TEST_DEPS, fileURLToPath(new URL('../../../../', import.meta.url)), process.cwd()].filter(Boolean);
  for (const b of bases) {
    try { return createRequire(b.replace(/\/?$/, '/') + 'x.js')('linkedom'); } catch (e) { /* 次へ */ }
  }
  return null;
}
const linkedom = findLinkedom();
if (!linkedom) { console.log('skip list-saved.test.mjs: linkedom が見つかりません (npm i --no-save linkedom)'); process.exit(0); }

const read = (p) => fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/' + p, import.meta.url)), 'utf8');
const HTML = '<!doctype html><html><body><a id="savedEntry" hidden></a><a id="offlineBand" hidden><span id="offlineBandN"></span><span class="go"></span></a></body></html>';

// works = オフライン保存の一覧 (NHOffline.list の中身)。data = 保存データ。online = 通信できるか
function setup(works, data = {}, online = true) {
  const { document } = linkedom.parseHTML(HTML);
  const s = { raw: JSON.stringify({ readLater: [], ...data }), v: 0 };
  const on = {}; // window の addEventListener で登録された処理
  const calls = { list: 0, render: 0 };
  const ctx = {
    __nhT: 'tok', document, console, setTimeout, clearTimeout, URL,
    NHStore: { get: () => s.raw, set: (j) => { s.raw = j; s.v++; }, version: () => s.v, setIf: (j, v) => { if (v !== s.v) return false; s.raw = j; s.v++; return true; } },
    NHOffline: { list: () => { calls.list++; return JSON.stringify(ctx.works); } },
    navigator: { onLine: online },
    localStorage: { getItem: () => null, setItem: () => {} },
    location: { href: 'https://yomikura.local/list.html', hostname: 'yomikura.local', pathname: '/list.html', search: '', hash: '', origin: 'https://yomikura.local' },
    addEventListener: (type, fn) => { on[type] = fn; },
  };
  ctx.works = works;
  ctx.window = ctx;
  vm.createContext(ctx);
  runGroup(vm, ctx, 'core');
  // list.html の中の、saved.js が使う道具だけを用意する (app.js・state.js は読み込むと画面を触る)
  vm.runInContext("const $ = (id) => document.getElementById(id); const svg = (n) => '<svg data-n=\"' + n + '\"></svg>'; const load = () => NH.load(); let renderCount = 0; function render() { renderCount++; }", ctx);
  vm.runInContext(read('list/saved.js'), ctx, { filename: 'web/list/saved.js' });
  return { ctx, document, on, calls, renders: () => vm.runInContext('renderCount', ctx), isSaved: (k) => vm.runInContext('isSaved(' + JSON.stringify(k) + ')', ctx) };
}
const w = (site, id, epCount, extra) => ({ site, id, title: id, epCount, ...extra });

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('保存した作品が無いとき: 上部のアイコンも帯も出さない (通信が無くても)', () => {
  const t = setup([], {}, false);
  t.ctx.paintSaved(t.ctx.NH.load());
  assert.equal(t.document.getElementById('savedEntry').hidden, true);
  assert.equal(t.document.getElementById('offlineBand').hidden, true);
});

test('保存した作品があるとき: 上部のアイコンを出す。帯は通信が無いときだけ (数は話のある作品だけ)', () => {
  const t = setup([w('narou', 'n1', 3), w('kakuyomu', 'k1', 0), w('hameln', 'h1', 5)], {}, true);
  t.ctx.paintSaved(t.ctx.NH.load());
  assert.equal(t.document.getElementById('savedEntry').hidden, false);
  assert.equal(t.document.querySelector('#savedEntry svg').getAttribute('data-n'), 'offline');
  assert.equal(t.document.getElementById('offlineBand').hidden, true);
  // 通信が切れたら帯を出す (offline のイベント)。戻ったら消す
  t.ctx.navigator.onLine = false; t.on.offline();
  assert.equal(t.document.getElementById('offlineBand').hidden, false);
  assert.equal(t.document.getElementById('offlineBandN').textContent, '2');
  t.ctx.navigator.onLine = true; t.on.online();
  assert.equal(t.document.getElementById('offlineBand').hidden, true);
});

test('isSaved: 話のある保存した作品だけ true。一覧は 1 回だけ読む (描き直しのたびに読まない)', () => {
  const t = setup([w('narou', 'n1', 3), w('kakuyomu', 'k1', 0)]);
  assert.equal(t.isSaved('narou:n1'), true);
  assert.equal(t.isSaved('kakuyomu:k1'), false);
  assert.equal(t.isSaved('hameln:h1'), false);
  t.ctx.paintSaved(t.ctx.NH.load()); t.ctx.paintSaved(t.ctx.NH.load());
  assert.equal(t.calls.list, 1);
});

test('NSFW モードのとき: R18 の保存した作品は数えない (「オフライン」の画面の一覧と同じ)', () => {
  const t = setup([w('narou18', 'n9', 2), w('narou', 'n1', 1)], { settings: { nsfw: true } }, false);
  const d = t.ctx.NH.load();
  assert.equal(t.ctx.NH.nsfwHides(d, { site: 'narou18', id: 'n9' }), true, '前提: R18 の作品は NSFW モードで隠れる');
  t.ctx.paintSaved(d);
  assert.equal(t.document.getElementById('offlineBandN').textContent, '1');
});

test('NSFW モードのとき: ハーメルンの R18 (リスト・お気に入り・履歴の印でしか分からない) も数えない', () => {
  const r18 = { key: 'hameln:1', site: 'hameln', id: '1', url: 'https://syosetu.org/novel/1/', title: 'x', r18: true };
  for (const where of ['readLater', 'favorites', 'history']) {
    const t = setup([w('hameln', '1', 2), w('hameln', '2', 1)], { settings: { nsfw: true }, [where]: [{ ...r18, at: 1 }] }, false);
    const d = t.ctx.NH.load();
    assert.deepEqual(Array.from(t.ctx.NH.savedVisible(d, t.ctx.works), (x) => x.id), ['2'], where); // 「オフライン」の画面の一覧
    t.ctx.paintSaved(d);
    assert.equal(t.document.getElementById('offlineBandN').textContent, '1', where);
    const off = setup([w('hameln', '1', 2), w('hameln', '2', 1)], { settings: { nsfw: false }, [where]: [{ ...r18, at: 1 }] }, false);
    assert.equal(off.ctx.NH.savedVisible(off.ctx.NH.load(), off.ctx.works).length, 2, where + ' (モードがオフなら出す)');
  }
});

test('戻ってきたとき・アプリに戻ったとき: 一覧を読み直し、増減があったときだけ描き直す', () => {
  const t = setup([w('narou', 'n1', 3)]);
  t.ctx.paintSaved(t.ctx.NH.load());
  t.on.pageshow({ persisted: true }); // 変わっていない
  assert.equal(t.calls.list, 2);
  assert.equal(t.renders(), 0);
  t.ctx.works = []; // 「オフライン」の画面で削除してから戻った
  t.on.pageshow({ persisted: true });
  assert.equal(t.renders(), 1);
  assert.equal(t.isSaved('narou:n1'), false);
  t.on.pageshow({ persisted: false }); // 読み込み直したページ (最初から読む) は何もしない
  assert.equal(t.calls.list, 3);
  // アプリに戻ったとき (裏で保存が進んだ)
  t.ctx.works = [w('kakuyomu', 'k1', 4)];
  Object.defineProperty(t.document, 'visibilityState', { value: 'visible', configurable: true });
  t.document.dispatchEvent(new t.document.defaultView.Event('visibilitychange'));
  assert.equal(t.renders(), 2);
  assert.equal(t.isSaved('kakuyomu:k1'), true);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
if (failed) { console.log(failed + ' 件失敗'); process.exit(1); }
console.log('すべて合格 (' + tests.length + ' 件)');
