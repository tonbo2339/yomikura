// ui/ui-list*.js (ランキング・検索の一覧に付ける「後で読む」「ミュート」のボタンと、ミュート・ブロックの反映) の単体テスト。
// 実行: node app/src/test/js/ui-list.test.mjs。HTML の見本は fixtures/narou_ranking.html。DOM は linkedom (無ければ飛ばす。dom.test.mjs と同じ)。
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runGroup, readJs } from './scripts.mjs';

// テスト用の HTML の見本 (fixtures/) の中身を文字列で読む。
const FIX = (name) => fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url)), 'utf8');

// linkedom を候補の場所から探して読み込む。見つからなければ null。
function findLinkedom() {
  const bases = [process.env.NH_TEST_DEPS, fileURLToPath(new URL('../../../../', import.meta.url)), process.cwd()].filter(Boolean);
  for (const b of bases) {
    try { return createRequire(b.replace(/\/?$/, '/') + 'x.js')('linkedom'); } catch (e) { /* 次へ */ }
  }
  return null;
}
// linkedom が無ければ、このテストは飛ばす (終了コードは 0)。
const linkedom = findLinkedom();
if (!linkedom) {
  console.log('skip ui-list.test.mjs: linkedom が見つかりません (npm i --no-save linkedom)');
  process.exit(0);
}

// 保存データの窓口の代わり
function makeStore(initial) {
  const s = { raw: JSON.stringify(initial), v: 0 };
  s.api = {
    get: () => s.raw, set: (json) => { s.raw = json; s.v++; }, version: () => s.v,
    setIf: (json, v) => { if (v !== s.v) return false; s.raw = json; s.v++; return true; },
  };
  return s;
}

// なろうのランキングのページを開いた状態で、アダプターと ui-list の部品を読み込み、NH_UI_LIST を動かす
function setup(initial = { readLater: [] }, html = FIX('narou_ranking.html')) { // html: 見本を差し替えるとき
  // 開いたページ (なろうのランキング) の URL。
  const href = 'https://yomou.syosetu.com/rank/daily/';
  const u = new URL(href);
  // 見本の HTML を解析する。
  const { document, window } = linkedom.parseHTML(html);
  // innerText は linkedom に無いので、textContent で代用する。
  Object.defineProperty(window.Element.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
  if (document.createElement('a').pathname === undefined) {
    Object.defineProperty(window.HTMLAnchorElement.prototype, 'pathname', { get() { return new URL(this.getAttribute('href'), href).pathname; }, configurable: true });
  }
  // linkedom に無い、レイアウトの計算 (囲みの大きさ) は、小さな囲みとして答える
  window.Element.prototype.getBoundingClientRect = () => ({ height: 100 });
  // 保存データの仮の窓口。initial を最初の中身にする。
  const store = makeStore(initial);
  const observers = [];
  // ui-list の大域 (NHStore・document・location・タイマーなど) の仮の物。
  const ctx = {
    __nhT: 'tok', NHStore: store.api, localStorage: { getItem: () => null, setItem: () => {} },
    location: { href, hostname: u.hostname, pathname: u.pathname, search: u.search, hash: '', origin: u.origin },
    document, DOMParser: window.DOMParser, setTimeout, clearTimeout, setInterval, URL, console, innerHeight: 800,
    MutationObserver: class { constructor(fn) { observers.push(fn); } observe() {} },
    // 連載状態の帯 (スクロールで出し入れ) が使う。動かさないので空の物 (requestAnimationFrame は、基準の位置を次のフレームで読むのに使う)
    // (requestAnimationFrame があると、押したときの動き (ui-list-burst.js) も動くので、時刻の performance も渡す)
    addEventListener() {}, removeEventListener() {}, scrollY: 0, requestAnimationFrame: (f) => setTimeout(f, 0), performance,
  };
  // window を自分自身にして、ページと同じ大域の形にする。
  ctx.window = ctx;
  vm.createContext(ctx);
  runGroup(vm, ctx, 'adapters');
  // ui-list の部品を決まった順に読み込む (ui-list.js が最後)。
  for (const f of ['ui/ui-list-burst.js', 'ui/ui-list-later.js', 'ui/ui-list-fav.js', 'ui/ui-list-block.js', 'ui/ui-list-view.js', 'ui/ui-list-sheet.js', 'ui/ui-list.js']) vm.runInContext(readJs(f), ctx, { filename: f });
  const NH = ctx.NH;
  // 一覧の画面を作る (後で読む・お気に入り・ミュートのボタンなど)。
  ctx.NH_UI_LIST({ adapter: NH.adapter(), mk: NH.el });
  // クリックを発生させる (ボタンの押下と同じ)。
  const click = (el) => el.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
  // 保存データを、そのときの中身で読み直す。
  const data = () => JSON.parse(store.raw);
  return { NH, document, click, data };
}

// テストの一覧 (名前と関数の組)。末尾でまとめて実行する。
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
// 作品ごとの行 (ボタンのまとまり .nh-chips) の一覧。
const rows = (document) => [...document.querySelectorAll('.nh-chips')];

test('一覧の作品ごとに「後で読む」「ミュート」のボタンと、読んだ印の欄が付く', () => {
  const { document } = setup();
  const r = rows(document);
  assert.equal(r.length, 2);
  assert.deepEqual([...r[0].children].map((c) => c.textContent), ['＋ 後で読む', '☆ お気に入り', 'ミュート', '']);
  assert.equal(r[0].children[3].hidden, true);
});

test('「後で読む」を押すと足され、もう一度押すと外れ (元に戻すで復活)、同じ作品のボタンの見た目もそろう', () => {
  const { document, click, data } = setup();
  const btn = () => rows(document)[0].children[0];
  click(btn());
  assert.equal(data().readLater.length, 1);
  assert.equal(data().readLater[0].key, 'narou:n1234ab');
  assert.equal(data().readLater[0].status, 'serial'); // 一覧に出ている連載状態も一緒に入る
  assert.equal(btn().textContent, '✓ リストに追加済み');
  click(btn());
  assert.equal(data().readLater.length, 0);
  assert.equal(btn().textContent, '＋ 後で読む');
  const undo = document.querySelector('.nh-toast button'); // 外したときは「元に戻す」が出る
  assert.equal(undo.textContent, '元に戻す');
  click(undo);
  assert.equal(data().readLater.length, 1);
  assert.equal(btn().textContent, '✓ リストに追加済み');
});

test('「☆ お気に入り」を押すと足され、もう一度押すと外れ (元に戻すで復活)。「後で読む」とは別', () => {
  const { document, click, data } = setup();
  const fav = () => rows(document)[0].children[1];
  assert.equal(fav().textContent, '☆ お気に入り');
  click(fav());
  assert.equal(data().favorites.length, 1);
  assert.equal(data().favorites[0].key, 'narou:n1234ab');
  assert.equal(data().readLater.length, 0); // 「後で読む」には入らない
  assert.equal(fav().textContent, '★ お気に入り');
  click(fav());
  assert.equal((data().favorites || []).length, 0);
  assert.equal(fav().textContent, '☆ お気に入り');
  click(document.querySelector('.nh-toast button')); // 元に戻す
  assert.equal(data().favorites.length, 1);
  assert.equal(fav().textContent, '★ お気に入り');
});

test('「更新」の作品は「追加済み」とは出ず、押すと「後で読む」へ移る', () => {
  const key = 'narou:n1234ab';
  const { document, click, data } = setup({ readLater: [{ key, site: 'narou', id: 'n1234ab', url: 'https://ncode.syosetu.com/n1234ab/', title: 't', kind: 'update', unread: 2 }] });
  const btn = rows(document)[0].children[0];
  assert.equal(btn.textContent, '＋ 後で読む');
  click(btn);
  assert.equal(data().readLater.length, 1);
  assert.equal(data().readLater[0].kind, 'later');
  assert.equal(btn.textContent, '✓ リストに追加済み');
});

test('ミュート: 作者をミュートすると、その作品が隠れ (nh-muted)、件数のボタンが出る', () => {
  const { NH, document, click, data } = setup();
  click(rows(document)[0].children[2]); // 「ミュート」
  const sheet = document.querySelector('.nh-sheet');
  assert.ok(sheet);
  const byAuthor = [...sheet.querySelectorAll('button')].find((b) => b.textContent.startsWith('作者「'));
  assert.ok(byAuthor);
  click(byAuthor);
  assert.deepEqual(data().mute.authors, ['山田 太郎']);
  assert.equal(document.querySelector('.nh-sheet'), null); // シートは閉じる
  const boxes = [...document.querySelectorAll('.p-ranklist-item')];
  assert.ok(boxes[0].classList.contains('nh-muted'));
  assert.ok(!boxes[1].classList.contains('nh-muted'));
  const pill = document.querySelector('.nh-mute-pill');
  assert.equal(pill.hidden, false);
  assert.equal(pill.textContent, '1 件をミュート中 ・ 表示する');
  assert.equal(NH.muteOf(NH.load()).authors.length, 1);
});

test('ブロック: 作品をブロックすると nh-blocked が付き、ミュートの件数に入らない', () => {
  const { document, click, data } = setup();
  click(rows(document)[1].children[2]);
  const sheet = document.querySelector('.nh-sheet');
  click([...sheet.querySelectorAll('.nh-sheet-seg button')].find((b) => b.textContent === 'ブロック'));
  const sheet2 = document.querySelector('.nh-sheet'); // 描き直される
  click([...sheet2.querySelectorAll('button')].find((b) => b.textContent === 'この作品をブロック'));
  assert.deepEqual(data().mute.block.works.map((w) => w.key), ['narou:n5678cd']);
  const boxes = [...document.querySelectorAll('.p-ranklist-item')];
  assert.ok(boxes[1].classList.contains('nh-blocked'));
  assert.ok(!boxes[1].classList.contains('nh-muted'));
  assert.equal(document.querySelector('.nh-mute-pill').hidden, true);
});

test('連載状態の絞り込み: 知らない値 (壊れたバックアップの "7" など) は「すべて」と同じで、作品を隠さない', () => {
  // 絞り込みの帯は、状態を読めた作品が 3 つ以上のページだけなので、見本に短編を 1 つ足す (連載中 1・短編 2)
  const html = FIX('narou_ranking.html').replace('</body>', '<div class="p-ranklist-item" id="r3">\n<h2 class="p-ranklist-item__title"><a href="https://ncode.syosetu.com/n9999zz/">三つ目</a></h2>\n<div>短編</div>\n</div></body>');
  const filtered = (doc) => [...doc.querySelectorAll('.p-ranklist-item')].filter((b) => b.classList.contains('nh-filtered')).length;
  const { document: bad } = setup({ readLater: [], settings: { statusFilter: '7' } }, html);
  assert.equal(filtered(bad), 0);
  const on = [...bad.querySelectorAll('.nh-filter button.on')].map((b) => b.textContent);
  assert.deepEqual(on, ['すべて']); // 帯も「すべて」を選んだ見た目
  // 知っている値は、これまでどおり絞り込む (連載中だけ = 短編 2 つが隠れる)
  const { document: good } = setup({ readLater: [], settings: { statusFilter: 'serial' } }, html);
  assert.equal(filtered(good), 2);
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.stack.split('\n').slice(0, 3).join('\n     ')); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
