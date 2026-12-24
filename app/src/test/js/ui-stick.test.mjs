// ui-stick.js (状態バーに潜った、上に追従する部品を下げる) の単体テスト。実行: node app/src/test/js/ui-stick.test.mjs
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const JS = (name) => fileURLToPath(new URL('../../main/assets/js/' + name, import.meta.url));

// 仮の要素: style の setProperty / getPropertyValue / getPropertyPriority / removeProperty と、計算した top (cssTop)・position を持つ
function el(cssTop, inline = '', prio = '', position = 'fixed') {
  const props = new Map();
  if (inline) props.set('top', [inline, prio]);
  return {
    cssTop, position, isConnected: true,
    style: {
      setProperty: (k, v, p = '') => props.set(k, [v, p]),
      getPropertyValue: (k) => (props.get(k) || [''])[0],
      getPropertyPriority: (k) => (props.get(k) || ['', ''])[1],
      removeProperty: (k) => props.delete(k),
    },
    top: () => props.get('top') || null, // テスト用: いまの style の top
  };
}

// ホスト host のページとして sites.js → ui-stick.js を読む。pending = 読む前にアプリが置いた値。found = querySelectorAll が返す要素
function load(host, found, pending) {
  const ctx = {
    location: { hostname: host, pathname: '/' }, console,
    document: { querySelectorAll: () => found },
    getComputedStyle: (e) => ({ top: e.cssTop, position: e.position }),
    NH: { modules: {}, define(name, fn) { if (!this.modules[name]) { this.modules[name] = true; fn(this); } } },
  };
  ctx.window = ctx;
  if (pending !== undefined) ctx.__nhStatusTop = pending;
  vm.createContext(ctx);
  for (const f of ['site/sites.js', 'ui/ui-stick.js']) vm.runInContext(fs.readFileSync(JS(f), 'utf8'), ctx);
  return ctx;
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('潜った分だけ、元の top に足して下げる (!important)。0 で元に戻す', () => {
  const a = el('0px'), b = el('79px');
  const w = load('kakuyomu.jp', [a, b]);
  w.nhStatusTop(40);
  assert.deepEqual(a.top(), ['40px', 'important']);
  assert.deepEqual(b.top(), ['119px', 'important']);
  w.nhStatusTop(68); // 動いている途中の値が変わっても、元の top から測り直す (足し重ねない)
  assert.deepEqual(b.top(), ['147px', 'important']);
  w.nhStatusTop(0);
  assert.equal(a.top(), null);
  assert.equal(b.top(), null);
});

test('戻したあとにサイトが top を変えたら (画面の回転など)、次に下げるときは測り直した値から下げる', () => {
  const a = el('0px');
  const w = load('kakuyomu.jp', [a]);
  w.nhStatusTop(40);
  w.nhStatusTop(0);
  a.cssTop = '10px';
  w.nhStatusTop(40);
  assert.deepEqual(a.top(), ['50px', 'important']);
});

test('サイトが style に書いていた top は、0 に戻したときに元の書き方へ戻す', () => {
  const a = el('10px', '10px', '');
  const w = load('yomou.syosetu.com', [a]);
  w.nhStatusTop(30);
  assert.deepEqual(a.top(), ['40px', 'important']);
  w.nhStatusTop(0);
  assert.deepEqual(a.top(), ['10px', '']);
});

test('top が auto の部品 (下に付くものなど) は動かさない', () => {
  const a = el('auto');
  const w = load('kakuyomu.jp', [a]);
  w.nhStatusTop(50);
  assert.equal(a.top(), null);
});

test('固定・追従していない部品 (流れの中の同じ名前の部品) は動かさない。追従 (sticky) は動かす', () => {
  const flow = el('0px', '', '', 'relative'), stuck = el('79px', '', '', 'sticky');
  const w = load('kakuyomu.jp', [flow, stuck]);
  w.nhStatusTop(68);
  assert.equal(flow.top(), null);
  assert.deepEqual(stuck.top(), ['147px', 'important']);
});

test('ページの JS より先に届いた値 (__nhStatusTop) を、読み込んだときに使い、置き場は消す', () => {
  const a = el('0px');
  const w = load('yomou.syosetu.com', [a], 68);
  assert.deepEqual(a.top(), ['68px', 'important']);
  assert.ok(!('__nhStatusTop' in w) || w.__nhStatusTop === undefined);
});

test('ページの中の移動で外れた部品には、もう触らない', () => {
  const a = el('0px');
  const w = load('kakuyomu.jp', [a]);
  w.nhStatusTop(20);
  a.isConnected = false;
  w.nhStatusTop(0);
  assert.deepEqual(a.top(), ['20px', 'important'], '外れた部品の style は書き換えない');
});

test('追従する部品が無いサイト (ハーメルン) と、変な値では何もしない', () => {
  const a = el('0px');
  load('syosetu.org', [a]).nhStatusTop(40);
  assert.equal(a.top(), null);
  const w = load('kakuyomu.jp', [a]);
  w.nhStatusTop('x'); w.nhStatusTop(-5); w.nhStatusTop(undefined);
  assert.equal(a.top(), null);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
