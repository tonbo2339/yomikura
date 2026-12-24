// リストのカードの見た目 A〜E (web/card-view.js) の単体テスト。実行: node app/src/test/js/card-view.test.mjs
// app.js は読み込むと画面を触るので、card-view.js が使う el / svg / iconBtn だけを用意して確かめる。DOM は linkedom (無ければ飛ばす)。
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const MAIN = (p) => fileURLToPath(new URL('../../main/assets/' + p, import.meta.url));
function findLinkedom() {
  const bases = [process.env.NH_TEST_DEPS, fileURLToPath(new URL('../../../../', import.meta.url)), process.cwd()].filter(Boolean);
  for (const b of bases) {
    try { return createRequire(b.replace(/\/?$/, '/') + 'x.js')('linkedom'); } catch (e) { /* 次へ */ }
  }
  return null;
}
const linkedom = findLinkedom();
if (!linkedom) { console.log('skip card-view.test.mjs: linkedom が見つかりません (npm i --no-save linkedom)'); process.exit(0); }

const { document, window } = linkedom.parseHTML('<!doctype html><html><body></body></html>');
const ctx = vm.createContext({ document, window, console, NHStore: undefined, localStorage: { getItem: () => null, setItem: () => {} } });
vm.runInContext(fs.readFileSync(MAIN('js/core/base.js'), 'utf8'), ctx);
const app = fs.readFileSync(MAIN('web/app.js'), 'utf8');
const pick = (re) => { const m = app.match(re); assert.ok(m, 'app.js に見つからない: ' + re); return m[0]; };
vm.runInContext([
  'const el = window.NH.el;',
  'const ICON_PATHS = new Proxy({}, { get: (_, k) => String(k) });',
  pick(/const svg = [^\n]*\n/),
  pick(/const SVG_NODES = [\s\S]*?\r?\n}\r?\n/),
  pick(/function iconBtn[\s\S]*?\r?\n}\r?\n/),
  fs.readFileSync(MAIN('web/card-view.js'), 'utf8'),
  'Object.assign(globalThis, { CARD_STYLES, cardStyleOf, cardGrouped, cardParts, pctText, stateView });',
].join('\n'), ctx);

const m = {
  site: 'narou', siteName: 'サイト名', status: 'serial', statusName: '連載中', tags: ['タグ'], title: '長い題名〜副題〜', memo: 'メモ',
  view: { main: '45 / 120話', note: '読んでいる話', pct: 0.386 }, fav: false, moreKey: 'narou:1',
};
assert.deepEqual([...ctx.CARD_STYLES], ['a', 'b', 'c', 'd', 'e']);
assert.equal(ctx.cardStyleOf('f'), 'a'); // 消した F は A になる
assert.equal(ctx.cardStyleOf('zz'), 'a');
assert.equal(ctx.cardStyleOf(undefined), 'a');
assert.equal(ctx.cardStyleOf('d'), 'd');
assert.equal(ctx.cardGrouped('d') && ctx.cardGrouped('e'), true);
assert.equal(ctx.cardGrouped('a') || ctx.cardGrouped('c'), false);
assert.equal(ctx.pctText(0.996), '99%');
// 読み具合の文 (リストのカード・保存した作品の一覧で共通)
const sv = (st) => ({ ...ctx.stateView({ short: false, total: 0, ep: null, epPct: 0, workPct: null, started: false, finished: false, fromSite: false, complete: false, ...st }) });
assert.deepEqual(sv({}), { main: 'まだ読んでいません', note: '', pct: null });
assert.deepEqual(sv({ total: 11 }), { main: '11 話', note: 'まだ読んでいません', pct: null });
assert.deepEqual(sv({ total: 11, ep: 3, started: true, workPct: 0.2 }), { main: '3 / 11 話', note: '', pct: 0.2 });
assert.deepEqual(sv({ total: 11, started: true, finished: true, complete: true }), { main: '11 話 読了', note: '', pct: 1 });
assert.deepEqual(sv({ ep: 4, started: true, epPct: 0.5 }), { main: '4 話', note: 'この話 50%', pct: null });
assert.deepEqual(sv({ short: true, started: true, epPct: 1 }), { main: '読了', note: '', pct: 1 });

for (const k of ctx.CARD_STYLES) {
  const box = document.createElement('div');
  ctx.cardParts(k, m).forEach((n) => box.appendChild(n));
  assert.ok(box.textContent.includes('長い題名'), k + ': 題名がない');
  assert.ok(box.textContent.includes('サイト名'), k + ': サイト名がない');
  assert.equal(box.querySelectorAll('.cv-more').length, 1, k + ': ⋯ が 1 つでない');
  assert.equal(box.querySelector('.cv-more').dataset.key, 'narou:1', k + ': ⋯ に目印がない');
  assert.equal(box.querySelectorAll('.cv-fav').length, 1, k + ': ☆ が 1 つでない');
  assert.equal(box.querySelectorAll('button').length, 2, k + ': ボタンは ☆ と ⋯ だけ (続きから・目次は無い)');
  assert.ok(!/続きから|目次|未読/.test(box.textContent), k + ': 消した文字が残っている');
  assert.ok(/38/.test(box.textContent), k + ': 割合がない (切り捨て 38)');
}
// ☆ を出さない設定
const noFav = document.createElement('div');
ctx.cardParts('a', { ...m, fav: undefined }).forEach((n) => noFav.appendChild(n));
assert.equal(noFav.querySelectorAll('.cv-fav').length, 0);
// 割合が無い (まだ読んでいない): 進みの棒・% を出さない / 丸は 0
const unread = document.createElement('div');
ctx.cardParts('a', { ...m, view: { main: '120話', note: 'まだ読んでいません', pct: null } }).forEach((n) => unread.appendChild(n));
assert.equal(unread.querySelectorAll('.pg-bar').length, 0);
assert.equal(unread.querySelectorAll('.pg-pct').length, 0);
const ring0 = document.createElement('div');
ctx.cardParts('b', { ...m, view: { main: '120話', note: '', pct: null } }).forEach((n) => ring0.appendChild(n));
assert.equal(ring0.querySelector('.cv-ring b').textContent, '0');
// D は題名の前半だけ (「〜」より前)
const d = document.createElement('div');
ctx.cardParts('d', m).forEach((n) => d.appendChild(n));
assert.equal(d.querySelector('.title').textContent, '長い題名');
// オフライン保存済みのアイコン: saved のときだけ、どの見た目でも 1 つ。サイト名と同じ行で、押せない (button ではない)・読み上げの名前つき
for (const k of ctx.CARD_STYLES) {
  const on = document.createElement('div');
  ctx.cardParts(k, { ...m, saved: true }).forEach((n) => on.appendChild(n));
  const icons = on.querySelectorAll('.cv-saved');
  assert.equal(icons.length, 1, k + ': 保存済みのアイコンが 1 つでない');
  assert.equal(icons[0].getAttribute('aria-label'), 'オフライン保存済み', k + ': 読み上げの名前がない');
  assert.ok(icons[0].parentNode.textContent.includes('サイト名'), k + ': サイト名の行にない');
  assert.equal(on.querySelectorAll('button').length, 2, k + ': ボタンが増えた');
  const off = document.createElement('div');
  ctx.cardParts(k, m).forEach((n) => off.appendChild(n));
  assert.equal(off.querySelectorAll('.cv-saved').length, 0, k + ': 保存していないのにアイコンがある');
}
// 見本 (preview) は button を作らない
const pv = document.createElement('div');
ctx.cardParts('c', { ...m, preview: true }).forEach((n) => pv.appendChild(n));
assert.equal(pv.querySelectorAll('button').length, 0);
console.log('card-view.test.mjs: ok');
