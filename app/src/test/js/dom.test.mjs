// アダプターの DOM を読む部分 (rankingItems / statusOf / authorOf / tagsOf / parseHistory / workInfo / workTitle) の単体テスト。
// 実行: node app/src/test/js/dom.test.mjs。HTML の見本は fixtures/*.html (実サイトの形を小さく写したもの)。
// DOM は linkedom を使う。無ければこのテストは飛ばす (npm i --no-save linkedom。置き場所は NH_TEST_DEPS (node_modules のある場所) でも指定できる)。
// innerText は linkedom に無いので textContent で代用する。見本では、改行が要る所 (ハーメルンの「作者：」の行など) に実際の改行を入れてある。
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runGroup } from './scripts.mjs';

// app/src/main/assets/js/ の中の JS のパスを返す。
const JS = (name) => fileURLToPath(new URL('../../main/assets/js/' + name, import.meta.url));
// テスト用の HTML の見本 (fixtures/) の中身を文字列で読む。
const FIX = (name) => fs.readFileSync(fileURLToPath(new URL('./fixtures/' + name, import.meta.url)), 'utf8');

// linkedom を、候補の場所から順に探して読み込む。見つからなければ null。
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
  console.log('skip dom.test.mjs: linkedom が見つかりません (npm i --no-save linkedom)');
  process.exit(0);
}

// html のページを開いた状態でアダプターを読み込む
function page(href, html) {
  const u = new URL(href);
  // HTML を解析して、ページの document と window を作る。
  const { document, window } = linkedom.parseHTML(html);
  Object.defineProperty(window.Element.prototype, 'innerText', { get() { return this.textContent; }, configurable: true });
  // linkedom の <a> には pathname が無いので補う (kakuyomu の rankingItems が重複の判定に使う)
  if (document.createElement('a').pathname === undefined) {
    Object.defineProperty(window.HTMLAnchorElement.prototype, 'pathname', { get() { return new URL(this.getAttribute('href'), href).pathname; }, configurable: true });
  }
  // アダプターが使う大域 (location・document・localStorage など) を仮に作る。
  const ctx = {
    NHStore: undefined,
    localStorage: { getItem: () => null, setItem: () => {} },
    location: { href, hostname: u.hostname, pathname: u.pathname, search: u.search, hash: u.hash, origin: u.origin },
    document, DOMParser: window.DOMParser, setTimeout, setInterval, URL, console,
  };
  // window を自分自身にして、ページと同じ大域の形にする。
  ctx.window = ctx;
  vm.createContext(ctx);
  // adapters のグループ (JS の一覧) を、この仮のページの中で読み込む。
  runGroup(vm, ctx, 'adapters');
  // parse = 取ってきた別のページの HTML を、同じ window の DOMParser で document にする (innerText・pathname の補いが効く)
  return { NH: ctx.NH, adapter: ctx.NH.adapter(), document, win: ctx, parse: (h) => new window.DOMParser().parseFromString(h, 'text/html') };
}
// HTML の文字列から、解析済みの document だけを作る (parseHistory などへ渡す用)。
const docOf = (html) => linkedom.parseHTML(html).document;

// テストの一覧 (名前と関数の組)。末尾でまとめて実行する。
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
// JSON にして比べる (vm の中の配列・オブジェクトは、そのままでは比べられないため)。
const eq = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);

test('なろう rankingItems / authorOf / tagsOf / statusOf: ランキング', () => {
  const { adapter, document } = page('https://yomou.syosetu.com/rank/daily/', FIX('narou_ranking.html'));
  const items = adapter.rankingItems();
  eq(items.map((i) => [i.title, i.href]), [
    ['異世界で畑を耕す', 'https://ncode.syosetu.com/n1234ab/'],
    ['【完結済】タイトルに状態が入る短編', 'https://ncode.syosetu.com/n5678cd/'],
  ]);
  const box1 = document.getElementById('r1'), box2 = document.getElementById('r2');
  assert.equal(adapter.authorOf(box1), '山田 太郎'); // 作者ページへのリンク
  assert.equal(adapter.authorOf(box2), '鈴木 花子'); // 「作者：」の文字
  eq(adapter.tagsOf(box1), ['TS', '異世界']); // タグ検索のリンク
  eq(adapter.tagsOf(box2), ['恋愛', 'ほのぼの']); // 「キーワード：」の文字
  assert.equal(adapter.statusOf(box1), 'serial');
  assert.equal(adapter.statusOf(box2), 'short'); // タイトルの【完結済】には反応しない
});

test('なろう rankingItems: 検索結果 (smpnovel_list) はタイトルをリンクにし、R18 のランキングトップも拾う', () => {
  const { adapter, document } = page('https://yomou.syosetu.com/search.php', FIX('narou_search_legacy.html'));
  const items = adapter.rankingItems();
  eq(items.map((i) => i.title), ['R18ランキングの作品', '検索結果の作品']);
  const link = document.querySelector('.novel_h a');
  assert.ok(link, 'タイトルが作品トップへのリンクになる');
  assert.equal(link.getAttribute('href'), 'https://ncode.syosetu.com/n9999zz/');
  adapter.rankingItems(); // 2 回目で a を二重に作らない
  assert.equal(document.querySelectorAll('.novel_h a').length, 1);
});

test('なろう rankingItems: トップのカード (a.c-novel-item)・作者ページの一覧・横の一覧。ボタンはカードの中に置く', () => {
  const { adapter, document } = page('https://syosetu.com/', FIX('narou_top.html'));
  const items = adapter.rankingItems();
  eq(items.map((i) => [i.title, i.href]), [
    ['トップのランキングの作品', 'https://ncode.syosetu.com/n1111aa/'],
    ['新着の作品', 'https://ncode.syosetu.com/n2222bb/'],
    ['作者ページの作品', 'https://ncode.syosetu.com/n3333cc/'],
    ['横の一覧の作品', 'https://ncode.syosetu.com/n4444dd/'], // 「[全9エピソード] 作者名」は題名に入れない
  ]); // 作品でないカード (n.syosetu.com/info/) は拾わない
  // カード全体がリンクの 2 種類は、ボタンをリンクの中 (anchor の子孫) に置く。置き場所が外だと、ミュートでカードを隠してもボタンが残る
  items.filter((i) => i.after).forEach((i) => assert.ok(i.anchor.contains(i.after), i.title));
  assert.equal(items[0].after.className, 'c-novel-item__title');
  assert.equal(items[2].after, undefined); // 作者ページの一覧は見出しの親ブロックの後ろ (既定)
  assert.equal(adapter.authorOf(document.getElementById('t1')), '作者 甲');
  assert.equal(adapter.authorOf(document.getElementById('t2')), '作者 乙');
});

test('なろう (R18) rankingItems: 古い作りのトップの PickUp・イチオシレビュー。メニュー・話・小説情報のリンクは除く', () => {
  const { adapter, document } = page('https://noc.syosetu.com/top/top/', FIX('narou_r18_top.html'));
  const items = adapter.rankingItems();
  eq(items.map((i) => [i.title, i.href]), [
    ['ピックアップの作品', 'https://novel18.syosetu.com/n1111aa/'],
    ['題名に「・」が付く作品', 'https://novel18.syosetu.com/n2222bb/'], // 題名の前の「・」は除く
    ['ミッドナイトの作品', 'https://novel18.syosetu.com/n4444dd/'],
    ['レビューされた作品', 'https://novel18.syosetu.com/n5555ee/'],
  ]);
  items.forEach((i) => assert.equal(i.after, i.anchor)); // ボタンはリンクのすぐ後ろ = 囲みの中 (ミュートで一緒に隠れる)
  assert.equal(document.getElementById('menu1') && items.some((i) => i.anchor.id === 'menu1'), false);
});

// ノクターンの期間別ランキングは、削除された作品の枠の閉じタグがずれていて、その後ろの作品が .ranking_inbox の外に出る (2026-11-22 に実機で見つけた)
test('なろう (R18) rankingItems: 期間別ランキングで、削除された作品の後ろ (囲みの外) の作品も拾う', () => {
  const work = (n, code) => `<ul class="ranking" id="nav-${n}"><li class="title"><span class="ranking_number">${n}位 </span><a id="best${n}" href="https://novel18.syosetu.com/${code}/">作品${n}</a></li><li>作者：作者${n}</li></ul>`;
  const html = `<html><body><div class="ranking_inbox">${work(1, 'n1111aa')}<ul class="ranking" id="best2"><li class="deadlink-ranklist"><div class="deadlink">この作品は削除された、または非公開の可能性があります。</div></li></ul></div>${work(3, 'n3333cc')}${work(4, 'n4444dd')}</body></html>`;
  const { adapter } = page('https://noc.syosetu.com/rank/list/type/daily_total/', html);
  eq(adapter.rankingItems().map((i) => i.title), ['作品1', '作品3', '作品4']);
});

test('なろう parseHistory: 続きのリンクと全エピソード数。作品でないカードは除く', () => {
  const { adapter } = page('https://yomou.syosetu.com/rireki/list/', FIX('narou_history.html'));
  const items = adapter.parseHistory(adapter && docOf(FIX('narou_history.html')));
  eq(items.map(({ anchor, ...rest }) => rest), [
    { id: 'n1234ab', title: '履歴の作品A', url: 'https://ncode.syosetu.com/n1234ab/4/', total: 12 },
    { id: 'n5678cd', title: '履歴の作品B', url: 'https://ncode.syosetu.com/n5678cd/', total: null },
  ]);
  assert.equal(adapter.isHistoryPage({ hostname: 'yomou.syosetu.com', pathname: '/rireki/list/' }), true);
});

// 作品の情報は、詳細ページの取得 (NH.fetchListDoc) を見本に差し替えて確かめる。
test('なろう workInfo: 連載 (全話数・状態・掲載サイト) / 短編 / 読めない', async () => {
  const { NH, adapter } = page('https://ncode.syosetu.com/n1234ab/', '<html><body></body></html>');
  const w = { id: 'n1234ab', url: 'https://ncode.syosetu.com/n1234ab/' };
  NH.fetchListDoc = async () => docOf(FIX('narou_infotop_serial.html'));
  eq(await adapter.workInfo(w), { total: 45, status: 'serial', sub: 'mnlt' });
  NH.fetchListDoc = async () => docOf(FIX('narou_infotop_short.html'));
  eq(await adapter.workInfo(w), { total: 1, status: 'short', sub: '' });
  NH.fetchListDoc = async () => docOf('<html><body>何もない</body></html>');
  eq(await adapter.workInfo(w), { total: null, status: '', sub: '' });
});

test('なろう workTitle: 話ページは上の作品リンク、目次はタイトル。どちらも無ければ空', () => {
  assert.equal(page('https://ncode.syosetu.com/n1234ab/3/', FIX('narou_episode.html')).adapter.workTitle(), '作品の 名前');
  assert.equal(page('https://ncode.syosetu.com/n1234ab/', FIX('narou_episode.html')).adapter.workTitle(), '第3話 サブタイトル');
  assert.equal(page('https://ncode.syosetu.com/n1234ab/', '<html><head><title>エラー</title></head><body></body></html>').adapter.workTitle(), '');
});

test('なろう workTitle: ログインしていない話ページ (上の案内が「ログイン」のリンク) でも、作品名を返す', () => {
  const html = '<html><head><title>無職転生　- 異世界行ったら本気だす -</title></head><body>'
    + '<div class="c-announce c-announce--note">ブックマーク機能を使うには<a href="https://syosetu.com/login/input/?redirectlink=x" class="c-announce__emphasis">ログイン</a>してください。</div>'
    + '<div class="p-novel"><a href="/n1234ab/">無職転生　- 異世界行ったら本気だす -</a><h1 class="p-novel__title">第二話</h1></div></body></html>';
  assert.equal(page('https://ncode.syosetu.com/n1234ab/3/', html).adapter.workTitle(), '無職転生 - 異世界行ったら本気だす -');
});

test('ハーメルン rankingItems / authorOf / tagsOf / statusOf: 検索結果', () => {
  const { adapter, document } = page('https://syosetu.org/search/', FIX('hameln_search.html'));
  const items = adapter.rankingItems();
  eq(items.map((i) => i.title), ['ハーメルンの作品', '完結した作品']); // 「1位 」は除く
  const b1 = document.getElementById('h1'), b2 = document.getElementById('h2');
  assert.equal(adapter.authorOf(b1), '佐藤 次郎');
  eq(adapter.tagsOf(b1), ['オリジナル', 'R-18', 'ガールズラブ', '日常']); // 原作 + タグ
  eq(adapter.tagsOf(b2), []);
  assert.equal(adapter.statusOf(b1), 'serial');
  assert.equal(adapter.statusOf(b2), 'complete');
});

test('ハーメルン rankingItems / authorOf / tagsOf / statusOf: トップ・作者ページ (ul.entry > li > a)。話・お知らせのリンクは除く', () => {
  const { adapter, document } = page('https://syosetu.org/', FIX('hameln_top.html'));
  const items = adapter.rankingItems();
  eq(items.map((i) => [i.title, i.href]), [
    ['トップの作品', 'https://syosetu.org/novel/405603/'], // 題名のあとの .date の欄は入れない
    ['特殊タグの例', 'https://syosetu.org/novel/94624/'],
  ]);
  items.forEach((i) => assert.ok(i.anchor.contains(i.after) && i.after.className === 'date', i.title)); // ボタンはカードの中 (.date の後ろ)
  const h1 = document.getElementById('h1'), h2 = document.getElementById('h2');
  assert.equal(adapter.authorOf(h1), '作者 甲'); // 「連載：117話　作：作者 甲」
  assert.equal(adapter.authorOf(h2), ''); // 作者名の無いカード。「原作：」を作者にしない
  eq(adapter.tagsOf(h2), ['ポケットモンスター']);
  assert.equal(adapter.statusOf(h1), 'serial');
  assert.equal(adapter.statusOf(h2), 'short');
});

// 履歴と作品の情報。詳細ページの取得 (NH.fetchListDoc) は見本の HTML に差し替える。
test('ハーメルン parseHistory / workInfo', async () => {
  const { NH, adapter } = page('https://syosetu.org/?mode=rireki', '<html><body></body></html>');
  const items = adapter.parseHistory(docOf(FIX('hameln_history.html')));
  eq(items.map(({ anchor, ...rest }) => rest), [
    { id: '12345', title: '履歴の作品', url: 'https://syosetu.org/novel/12345/2.html', total: 16 },
    { id: '777', title: 'しおりなし', url: 'https://syosetu.org/novel/777/', total: null },
  ]);
  NH.fetchListDoc = async () => docOf(FIX('hameln_ssdetail.html'));
  eq(await adapter.workInfo({ id: '12345' }), { total: 8, status: 'serial', sub: '', r18: true });
  const detail = (v) => docOf('<html><body><table><tr><th>話数</th><td>' + v + '</td></tr></table></body></html>');
  NH.fetchListDoc = async () => detail('連載(完結) 16話');
  eq((await adapter.workInfo({ id: '2' })).status, 'complete');
  NH.fetchListDoc = async () => detail('短編 1話');
  eq((await adapter.workInfo({ id: '3' })).status, 'short');
  NH.fetchListDoc = async () => docOf('<html><body>空</body></html>');
  eq(await adapter.workInfo({ id: '1' }), { total: null, status: '', sub: '', r18: false });
});

// 小説情報のページ。見本は 2026-11-30 の実ページの作り (見出しは td.label、あらすじ・タグは見出しだけの行の次が中身、作者は表の外の「作：」) を、別の中身で小さく写したもの
test('ハーメルン detailOf: 小説情報のページから作品名・作者・原作とタグ・話数・連載状態・合計文字数', () => {
  const { adapter } = page('https://syosetu.org/', '<html><body></body></html>');
  const html = '<html><body><div id="maind"><a href="https://syosetu.org/user/9/">マイページ</a><h1>作品の題</h1>\n作：<a href="https://syosetu.org/user/1/">作者 乙</a><br><a href="#footer_menu">▼詳細メニューへ</a>'
    + '<table width="100%" class="table1">'
    + '<tr><td width="90" class="label">作品名</td><td><a href="https://syosetu.org/novel/123/">作品の題</a></td></tr>'
    + '<tr><td class="label">小説ID</td><td>123</td></tr>'
    + '<tr><td class="label">原作</td><td><a href="https://syosetu.org/search/?mode=search&amp;gensaku=x">原作の名</a></td></tr>'
    + '<tr><td class="label" colspan="2">あらすじ</td></tr><tr><td colspan="2"> あらすじの文 </td></tr>'
    + '<tr><td class="label" colspan="2">タグ</td></tr><tr><td colspan="2"><a class="alert_color">R-15</a> <a class="alert_color">オリ主</a> <a>原作の名</a> <a>日常</a> <a>ほのぼの</a> </td></tr>' // 原作と同じ名前のタグ (重ねない)
    + '<tr><td class="label">話数</td><td>連載(完結) 20話</td></tr><tr><td class="label">合計文字数</td><td>132,790文字</td></tr>'
    + '<tr><td class="label">お気に入り</td><td><a href="https://syosetu.org/?mode=ss_detail2&amp;nid=123">15,743件</a></td></tr>'
    + '</table></div></body></html>';
  eq(adapter.detailOf(docOf(html)), { title: '作品の題', author: '作者 乙', tags: ['原作の名', 'R-15', 'オリ主', '日常', 'ほのぼの'], status: 'complete', episodes: 20, chars: 132790, r18: false });
  assert.equal(adapter.detailUrl('123'), 'https://syosetu.org/?mode=ss_detail&nid=123');
  const tagPage = (tags) => docOf('<html><body><table><tr><td class="label" colspan="2">タグ</td></tr><tr><td colspan="2">' + tags + '</td></tr><tr><td class="label">話数</td><td>短編 1話</td></tr></table></body></html>');
  const r18 = adapter.detailOf(tagPage('<a>R-18</a> <a>恋愛</a>'));
  eq([r18.r18, r18.status, r18.episodes, r18.author, r18.tags], [true, 'short', 1, '', ['R-18', '恋愛']]); // 原作の行が無い・作者が分からない
  eq(adapter.detailOf(tagPage('R-18 <a>恋愛</a>')).r18, true); // リンクでない R-18
  eq(adapter.detailOf(tagPage('<a>R-15</a> <a>R-180</a>')).r18, false);
  assert.equal(adapter.detailOf(docOf('<html><body>空</body></html>')), null);
});

test('カクヨム detailOf: 作品のトップの埋め込みデータから、その作品の情報 (形は worksOf と同じ)。無ければ null', () => {
  const { adapter, parse } = page('https://kakuyomu.jp/', '<html><body></body></html>');
  const st = {
    'Work:111': { title: '作品', author: { __ref: 'UserAccount:9' }, tagLabels: ['現代ダンジョン', 'スローライフ'], serialStatus: 'COMPLETED', introduction: 'あらすじ', catchphrase: '一行', publicEpisodeCount: 36, totalCharacterCount: 129504, totalReviewPoint: 500, genre: 'ACTION', isSexual: true },
    'Work:333': { title: '関連の作品', author: { __ref: 'UserAccount:8' } }, // ページの「関連する作品」の分 (読まない)
    'UserAccount:9': { activityName: '作者 丙' },
  };
  const html = '<html><body><script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({ props: { pageProps: { __APOLLO_STATE__: st } } }) + '</script></body></html>';
  eq(adapter.detailOf(parse(html), '111'), { id: '111', title: '作品', author: '作者 丙', tags: ['現代ダンジョン', 'スローライフ'], status: 'complete', story: 'あらすじ', catchphrase: '一行', episodes: 36, chars: 129504, points: 500, genre: 'ACTION', sexual: true, r18: false });
  assert.equal(adapter.detailOf(parse(html), '222'), null);
  assert.equal(adapter.detailOf(parse('<html><body></body></html>'), '111'), null);
  assert.equal(adapter.detailUrl('111'), 'https://kakuyomu.jp/works/111');
});

test('ハーメルン workTitle: 短編・1 話の作品の作品トップ (本文つき。ページの題は「作品名 - 話名」) でも、見出しの作品名を返す', () => {
  const html = '<html><head><title>作品A - 話の題 - ハーメルン</title></head><body><h1 id="pagetitle"><a href="./">作品A</a></h1><div id="maind"><p>本文</p></div></body></html>';
  assert.equal(page('https://syosetu.org/novel/430424/', html).adapter.workTitle(), '作品A');
});

test('ハーメルン workTitle: 目次はページ名「作品名 - ハーメルン」から。削除された作品のエラーのページ (ページ名がサイト名のまま) は空', () => {
  assert.equal(page('https://syosetu.org/novel/1/', '<html><head><title>作品B - ハーメルン</title></head><body></body></html>').adapter.workTitle(), '作品B');
  // 2026-11-23 の実ページの形 (本文の囲みも見出しのリンクも無い)
  const err = '<html><head><title>ハーメルン - SS･小説投稿サイト-</title></head><body><div id="maind">エラー 投稿者が削除、もしくは間違ったアドレスを指定しています</div></body></html>';
  assert.equal(page('https://syosetu.org/novel/357599/', err).adapter.workTitle(), '');
});

test('ハーメルン statusOf: トップの「新着短編小説」の見出しの下の作品は、作品の欄に「短編」の字が無くても短編。連載の見出しの下は読み取らない', () => {
  const html = '<html><body><ul class="entry"><li class="id5"><strong>新着短編小説</strong></li>'
    + '<li><a id="s1" href="https://syosetu.org/novel/1/" class="id1">短編の作品<br><span class="date">オリジナル：恋愛<br>作：甲</span></a></li></ul>'
    + '<ul class="entry"><li class="id5"><strong>新着投稿作品</strong></li>'
    + '<li><a id="s2" href="https://syosetu.org/novel/2/" class="id1">別の作品<br><span class="date">オリジナル：恋愛<br>作：乙</span></a></li></ul></body></html>';
  const { adapter, document } = page('https://syosetu.org/', html);
  assert.equal(adapter.statusOf(document.getElementById('s1')), 'short');
  assert.equal(adapter.statusOf(document.getElementById('s2')), '');
});

test('カクヨム rankingItems / authorOf / statusOf: 重複・話へのリンク・今読んでいる作品の欄は除く', () => {
  const { adapter, document } = page('https://kakuyomu.jp/rankings/all/weekly', FIX('kakuyomu_ranking.html'));
  const items = adapter.rankingItems();
  eq(items.map((i) => i.title), ['カクヨムの作品', '完結作品']);
  assert.equal(adapter.authorOf(document.getElementById('r1')), '作者 一郎');
  assert.equal(adapter.statusOf(document.getElementById('r1')), 'serial');
  assert.equal(adapter.statusOf(document.getElementById('r3')), 'complete');
  assert.equal(adapter.statusOf(document.getElementById('r2')), '');
});

test('カクヨム workTitle / workInfo / pageStatus / parseHistory', () => {
  const { adapter } = page('https://kakuyomu.jp/works/111', FIX('kakuyomu_work.html'));
  assert.equal(adapter.workTitle(), '作品名');
  eq(adapter.workInfo(), { total: 44, status: 'serial', sub: '' });
  assert.equal(adapter.pageStatus(), 'serial');
  // 見出しが無いときはページ名「作品名（作者） - カクヨム」から。エラーのページ名は作品名にしない
  const t = page('https://kakuyomu.jp/works/111', '<html><head><title>話 - 別作品（誰か） - カクヨム</title></head><body></body></html>').adapter;
  assert.equal(t.workTitle(), '別作品');
  assert.equal(page('https://kakuyomu.jp/works/1', '<html><head><title>お探しのページは見つかりません</title></head><body></body></html>').adapter.workTitle(), '');
  const items = adapter.parseHistory(docOf(FIX('kakuyomu_history.html')));
  eq(items.map(({ anchor, ...rest }) => rest), [{ id: '111', title: '履歴の作品', url: 'https://kakuyomu.jp/works/111/resume_reading', total: 3 }]);
});

// 取ってきた一覧のページ (画面に出していない document) を読む。見本は 2026-11-30 に実機の WebView (スマホ版) で見た作りを小さく写したもの。
// 囲みとあらすじは sites.js の NH_LIST_ITEMS。今のページ (別のページ) には何もしない
test('なろう rankingItems(root): 取ってきたランキング・検索 (スマホ版) の作品と、囲みの作者・タグ・状態・あらすじ', () => {
  const { adapter, document, win, parse } = page('https://syosetu.com/favnovelmain/list/', '<html><body><p id="here">今のページ</p></body></html>');
  const sel = win.NH_LIST_ITEMS.narou;
  const rank = parse(FIX('narou_ranking_sp.html'));
  const items = adapter.rankingItems(rank);
  eq(items.map((i) => [i.title, i.href]), [
    ['手紙を読み上げる短編', 'https://ncode.syosetu.com/n1111aa/'],
    ['【完結済】終わった長編', 'https://ncode.syosetu.com/n2222bb/'],
  ]);
  const [b1, b2] = items.map((i) => i.anchor.closest(sel.box));
  assert.equal(adapter.authorOf(b1), '作者 一');
  eq(adapter.tagsOf(b1), ['婚約解消', 'ざまぁ']);
  assert.equal(adapter.statusOf(b1), 'short');
  assert.equal(adapter.statusOf(b2), 'complete'); // 「完結済(全7エピソード)」。タイトルの【完結済】ではなく情報の欄で
  assert.equal(b1.querySelector(sel.story).textContent.replace(/\s+/g, ''), '十年分の手紙を、燃やす前に読み上げる話。');
  assert.equal(document.getElementById('here').textContent, '今のページ'); // 今のページはそのまま
  const search = parse(FIX('narou_search_sp.html'));
  const s = adapter.rankingItems(search);
  eq(s.map((i) => [i.title, i.href]), [['七人の勇者の話', 'https://ncode.syosetu.com/n3333cc/']]);
  const box = s[0].anchor.closest(sel.box);
  // 作者名は「作者：〇〇<br>」の行末までを読むが、描いていない document では <br> が改行にならないので、ここでは見ない (改行を補うのは呼び出し側)
  eq(adapter.tagsOf(box), ['R15', '魔王']);
  assert.equal(adapter.statusOf(box), 'serial');
  assert.equal(box.querySelector(sel.story).textContent, '地上を取り返すために戦う者たちの話。');
});

test('ハーメルン rankingItems(root): 取ってきたランキング (スマホ版) の作品と、囲みの作者・タグ (原作を含む)・状態・あらすじ', () => {
  const { adapter, win, parse } = page('https://syosetu.org/?mode=siori2_view', '<html><body></body></html>');
  const sel = win.NH_LIST_ITEMS.hameln;
  const items = adapter.rankingItems(parse(FIX('hameln_ranking_sp.html')));
  eq(items.map((i) => i.title), ['剣の兄が街に来た話', 'R-18 のタグが付いた作品']); // 「1位 」は除く
  const [b1, b2] = items.map((i) => i.anchor.closest(sel.box));
  assert.equal(adapter.authorOf(b1), '作者 四');
  eq(adapter.tagsOf(b1), ['原作の作品', 'R-15', '残酷な描写', 'クロスオーバー', 'オリジナル設定']);
  assert.equal(adapter.statusOf(b1), 'serial');
  assert.equal(adapter.statusOf(b2), 'complete');
  assert.equal(b1.querySelector(sel.story).textContent, '妹思いの兄が来たら、物差しが壊れた話');
});

test('カクヨム worksOf: 一覧のページの埋め込みデータから作品の情報 (並びは見出しの順。データに無い作品は除く)', () => {
  const { adapter, parse } = page('https://kakuyomu.jp/my/antenna/works', '<html><body></body></html>');
  eq(adapter.worksOf(parse(FIX('kakuyomu_ranking_next.html'))), [
    { id: '1177000000000000001', title: '黒猫の配信事務所', author: '作者 六', tags: ['現代ダンジョン', '黒猫'], status: 'serial', story: '元賢者が\n配信事務所を経営する。', catchphrase: 'ただの猫にゃー', episodes: 66, chars: 216101, points: 4610, genre: 'ACTION', sexual: false },
    { id: '1177000000000000002', title: '完結した物語', author: '作者 七', tags: [], status: 'complete', story: '終わり。', catchphrase: '', episodes: 40, chars: 120000, points: 100, genre: 'FANTASY', sexual: true },
  ]);
  eq(adapter.worksOf(parse('<html><body><h3><a href="/works/1">データなし</a></h3></body></html>')), []); // 埋め込みデータが無ければ空
});

// 話の最後のカード (ui-next.js) の置き場所。短編は「前へ / 次へ」が無いので、連載でそれがある位置 (感想・おすすめより上)。
// 見本は 2026-11-23 の実ページの並びを小さく写したもの
test('なろう endCardAfter: 連載は最後の「前へ / 次へ」、短編は「ブックマークに追加・感想を書く」の行', () => {
  // 「ブックマークに追加」の行・「前へ / 次へ」は、本文の囲み (article.p-novel) の中ではなく、その後ろに並ぶ
  const serial = page('https://ncode.syosetu.com/n1234ab/5/', '<html><body><div class="l-container"><div class="c-pager" id="top"></div><article class="p-novel"><div class="p-novel__body"><div class="p-novel__text">本文</div></div></article>'
    + '<div class="p-bookmark-bar" id="bar1"></div><div class="c-pager" id="bottom"></div><div class="p-bookmark-bar" id="bar2"></div><div class="p-recommend"></div></div></body></html>');
  assert.equal(serial.adapter.endCardAfter().id, 'bottom');
  const short = page('https://ncode.syosetu.com/n1234ab/', '<html><body><div class="l-container"><div class="p-bookmark-bar" id="head"></div><article class="p-novel"><div class="p-novel__body"><div class="p-novel__text">本文</div></div></article>'
    + '<div class="p-bookmark-bar" id="bar1"></div><div class="p-bookmark-bar" id="bar2"></div><div class="p-recommend"></div></div></body></html>');
  assert.equal(short.adapter.endCardAfter().id, 'bar1'); // 本文より前の同じ名前の行 (#head) は選ばない
  // 目次 (本文も欄も無い) は null (ページの最後に置く。カードは本文のあるページにしか出ない)
  assert.equal(page('https://ncode.syosetu.com/n1234ab/', '<html><body><div class="p-eplist"></div></body></html>').adapter.endCardAfter(), null);
});

test('ハーメルン endCardAfter: 連載は最後の「<< 前の話 / 次の話 >>」の並び、短編は空の前後の話の欄 (#nextpage)', () => {
  const serial = page('https://syosetu.org/novel/1/2.html', '<html><body><ul id="up"><li class="novelnb"><a>次の話 >></a></li></ul><div id="honbun">本文</div>'
    + '<div id="nextpage" class="novelnavi"><ul id="down"><li class="novelnb"><a>次の話 >></a></li></ul></div></body></html>');
  assert.equal(serial.adapter.endCardAfter().id, 'down');
  const short = page('https://syosetu.org/novel/1/', '<html><body><div id="entry_box"><div><div id="honbun">本文</div></div><div id="nextpage" class="novelnavi"></div><span class="novel_menu">しおり</span></div></body></html>');
  assert.equal(short.adapter.endCardAfter().id, 'nextpage');
});

// しおり (ブックマーク・しおり・フォロー) の一覧のページ。見本は、各アダプターの一覧の作り (BM) に合わせて小さく作ったもの (実サイトの写しではない)。
// 取りに行く関数 (NH.fetchListDoc) を差し替えて、URL ごとの見本を返す。got = 取りに行った [URL, 通し番号]
function fakePages(win, parse, pages) {
  const got = [];
  win.NH.fetchListDoc = async (href, i) => {
    const url = new URL(href, win.location.href).href; // 本物と同じく、相対の URL は今のページから
    got.push([url, i]);
    if (pages[url] == null) throw new Error('見本の無いページ ' + url);
    return parse(pages[url]);
  };
  return got;
}

test('なろう ブックマーク: 未読の取り込み (未読のある作品だけ) と、全部の作品を読む readBookmarks (次のページ・中身のあるほかのカテゴリ)', async () => {
  const start = 'https://syosetu.com/favnovelmain/list/?nowcategory=1&order=newlist';
  const { adapter, win, parse } = page(start, '<html><body></body></html>');
  const row = (n, title, unread) => `<li class="p-up-bookmark-item"><div class="p-up-bookmark-item__title"><a href="https://ncode.syosetu.com/${n}/"><span class="c-label">連載</span>
    ${title}</a></div>` + (unread ? `<a class="c-button--primary" href="https://ncode.syosetu.com/${n}/5/">続き<span class="p-up-bookmark-item__unread-num">${unread}</span></a>` : '<span class="c-button--primary">最新</span>') + '</li>';
  const cats = '<select class="js-bookmark_list_form_select"><option value="?nowcategory=1">カテゴリ1(3)</option><option value="?nowcategory=3">カテゴリ3(1)</option><option value="?nowcategory=4">カテゴリ4(0)</option></select>';
  const p2 = 'https://syosetu.com/favnovelmain/list/?nowcategory=1&order=newlist&p=2';
  const got = fakePages(win, parse, {
    [start]: `<html><body>${cats}<ul class="p-up-bookmark-list">${row('n0001aa', '一つ目', 2)}${row('n0002bb', '二つ目', 0)}</ul><div class="c-pager__item--next"><a href="/favnovelmain/list/?nowcategory=1&order=newlist&p=2">次へ</a></div></body></html>`,
    [p2]: `<html><body><ul class="p-up-bookmark-list">${row('n0003cc', '三つ目', 1)}</ul></body></html>`,
  });
  const r = await adapter.collectUpdates(); // 既定はカテゴリ 1 だけ
  eq(r.items.map((x) => [x.id, x.title, x.url, x.unread, x.lastEp, x.cat]), [['n0001aa', '一つ目', 'https://ncode.syosetu.com/n0001aa/5/', 2, 6, 1], ['n0003cc', '三つ目', 'https://ncode.syosetu.com/n0003cc/5/', 1, 5, 1]]);
  eq([r.ok, r.truncated, got.map((g) => g[1])], [true, false, [0, 1]]);
  assert.equal(adapter.bookmarkUrl, start);
  const b = adapter.readBookmarks(parse(`<html><body>${cats}<ul class="p-up-bookmark-list">${row('n0001aa', '一つ目', 2)}${row('n0002bb', '二つ目', 0)}</ul><div class="c-pager__item--next"><a href="/favnovelmain/list/?nowcategory=1&order=newlist&p=2">次へ</a></div></body></html>`));
  eq(b, { ok: true, items: [{ id: 'n0001aa', title: '一つ目', r18: false }, { id: 'n0002bb', title: '二つ目', r18: false }], next: p2, lists: [start, 'https://syosetu.com/favnovelmain/list/?nowcategory=3&order=newlist'] });
  eq(adapter.readBookmarks(parse('<html><body><p>ログインしてください</p></body></html>')), { ok: false, items: [], next: null, lists: [] });
});

test('ハーメルン しおり: 未読の取り込み (未読のある作品だけ) と、readBookmarks (R-18 のホストの作品は r18。次のページ)', async () => {
  const { adapter, win, parse } = page('https://syosetu.org/?mode=siori2_view&type=2&filter=1', '<html><body></body></html>');
  const row = (host, id, title, read, total) => `<li id="siori-id${id}"><a href="https://${host}/novel/${id}/${read}.html">${title}<span>(更新)</span></a><div class="date">${read}話／全${total}話</div></li>`;
  const p1 = `<html><body><h2>しおり一覧(3)</h2><ul>${row('syosetu.org', '100', '読みかけ', 3, 5)}${row('h.syosetu.org', '200', '十八', 2, 2)}</ul><a href="?mode=siori2_view&type=2&filter=1&page=2">2</a></body></html>`;
  const p2 = `<html><body><h2>しおり一覧(3)</h2><ul>${row('syosetu.org', '300', '読み終えた', 9, 9)}</ul></body></html>`;
  const got = fakePages(win, parse, { [adapter.collectUrl]: p1, [adapter.collectUrl + '&page=2']: p2 });
  const r = await adapter.collectUpdates();
  eq(r.items.map((x) => [x.id, x.title, x.url, x.unread, x.lastEp]), [['100', '読みかけ', 'https://syosetu.org/novel/100/3.html#nh-next', 2, 5]]);
  eq([r.ok, r.truncated, r.stat.allRead, got.length], [true, false, 2, 2]);
  // 全部の作品は「すべて」(filter なし) を読む。未読の取り込みは「読みかけ」(filter=1)
  assert.equal(adapter.bookmarkUrl, 'https://syosetu.org/?mode=siori2_view&type=2');
  assert.match(adapter.collectUrl, /&filter=1$/);
  eq(adapter.readBookmarks(parse(p1), 1), { ok: true, items: [{ id: '100', title: '読みかけ', r18: false }, { id: '200', title: '十八', r18: true }], next: adapter.bookmarkUrl + '&page=2', lists: [] });
  eq(adapter.readBookmarks(parse(p2), 2).next, null);
});

test('カクヨム フォロー中の作品: 未読の取り込み (未読のある作品だけ) と、readBookmarks (全部の作品。次のページ)', async () => {
  const { adapter, win, parse } = page('https://kakuyomu.jp/my/antenna/works', '<html><body></body></html>');
  const row = (id, title, unread) => `<li class="widget-antennaList-item" data-is-unread="${unread ? 1 : 0}"><a class="widget-antennaList-workInfo" href="/works/${id}">
    <h3 class="widget-antennaList-title">${title}</h3></a>${unread ? `<p class="widget-antennaList-unreadEpisodeCount"><b>${unread}</b></p>` : ''}<ul class="widget-antennaList-event"><li>12話を公開</li></ul></li>`;
  const p1 = `<html><body><ul class="widget-antennaList">${row('111', 'ひとつ', 2)}${row('222', 'ふたつ', 0)}</ul><a href="/my/antenna/works?page=2">2</a></body></html>`;
  const p2 = `<html><body><ul class="widget-antennaList">${row('333', 'みっつ', 0)}</ul></body></html>`;
  const got = fakePages(win, parse, { [adapter.collectUrl]: p1, [adapter.collectUrl + '?page=2']: p2 });
  const r = await adapter.collectUpdates();
  eq(r.items.map((x) => [x.id, x.title, x.url, x.unread, x.lastEp]), [['111', 'ひとつ', 'https://kakuyomu.jp/works/111/resume_reading', 2, 12]]);
  eq([r.ok, r.truncated, got.length], [true, false, 2]); // 2 ページ目は未読の行が無いので、そこで止まる
  eq(adapter.readBookmarks(parse(p1), 1), { ok: true, items: [{ id: '111', title: 'ひとつ', r18: false }, { id: '222', title: 'ふたつ', r18: false }], next: 'https://kakuyomu.jp/my/antenna/works?page=2', lists: [] });
  eq(adapter.readBookmarks(parse(p2), 2), { ok: true, items: [{ id: '333', title: 'みっつ', r18: false }], next: null, lists: [] });
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + e.message); }
}
console.log(failed ? failed + ' 件失敗' : tests.length + ' 件すべて成功');
process.exit(failed ? 1 : 0);
