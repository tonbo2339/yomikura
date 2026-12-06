// アプリ内ページの <!--#include 名前--> (Kotlin の Includes と同じ決まり) の参照が、切れていないか・使われない部品が残っていないかを確かめる。
// 実行: node app/src/test/js/includes.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// アプリ内ページの場所 (app/src/main/assets/web)。
const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../main/assets/web');
// <!--#include 名前--> の書き方 (名前は英数字と . _ / -)。
const INCLUDE = /<!--#include ([A-Za-z0-9._/-]+)-->/g;
// 版によってだけあるファイル (その版の src/<版>/assets/web にあり、無い版では空になる差し込み口)。版のフォルダを見て決める
// app/src の場所 (版のフォルダが並ぶ)。
const SRC = path.resolve(WEB, '../../..');
// 版だけにあるファイルの集合。main 以外の版のフォルダを見て作る。
const EDITION_ONLY = new Set();
for (const ed of fs.readdirSync(SRC)) {
  const dir = path.join(SRC, ed, 'assets/web');
  if (ed === 'main' || !fs.existsSync(dir)) continue;
  // フォルダの中を再帰的にたどり、assets/web からの相対パスを集める。
  (function walkDir(d, rel) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walkDir(path.join(d, e.name), rel + e.name + '/');
      else EDITION_ONLY.add(rel + e.name);
    }
  })(dir, '');
}
// include の名前が、assets/web の外を指さない安全な形か。
const validName = (n) => n && !n.startsWith('/') && !n.includes('..') && !n.includes('//') && !n.endsWith('/');

// テストの一覧。末尾でまとめて実行する。
const tests = [];
const t = (name, fn) => tests.push([name, fn]);
// assets/web の中のファイルを読む。無ければ null。
const read = (n) => { const p = path.join(WEB, n); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; };
// テキストの中の include の名前を全部取り出す。
const includesOf = (text) => [...text.matchAll(INCLUDE)].map((m) => m[1]);

// ページ (HTML) から、入れ子も含めてたどった参照
function walk(page, seen = new Set(), depth = 0) {
  assert.ok(depth < 4, '入れ子が深すぎます: ' + page);
  for (const n of includesOf(read(page) || '')) {
    seen.add(n);
    if (read(n) !== null) walk(n, seen, depth + 1);
  }
  return seen;
}
// web 直下の HTML ページの一覧。
const pages = fs.readdirSync(WEB).filter((f) => f.endsWith('.html'));

// 名前の形が安全か (assets/web の外を指さないか)。
t('include の名前は、assets/web の外へ出ない形', () => {
  for (const p of pages) for (const n of walk(p)) assert.ok(validName(n), `${p}: ${n}`);
});

// 参照している部品が実際に存在するか (版だけの部品は除く)。
t('include の参照先がある (版によってだけある物は除く)', () => {
  for (const p of pages) for (const n of walk(p)) {
    if (EDITION_ONLY.has(n)) continue;
    assert.ok(read(n) !== null, `${p} が読み込む ${n} がありません`);
  }
});

// ページ名と同じ名前のフォルダ (settings/ list/) は、そのページを組み立てる部品。使われない部品・どのページにも属さない部品を残さない
const partDirs = fs.readdirSync(WEB, { withFileTypes: true }).filter((e) => e.isDirectory() && pages.includes(e.name + '.html')).map((e) => e.name);

// 部品のフォルダの中身が、対応するページから読み込まれているか (使われない部品の検出)。
t('部品のフォルダ (settings/ list/) の中身は、そのページから読み込まれている (使われない部品を残さない)', () => {
  assert.ok(partDirs.includes('settings') && partDirs.includes('list'));
  for (const dir of partDirs) {
    const used = walk(dir + '.html');
    for (const f of fs.readdirSync(path.join(WEB, dir))) assert.ok(used.has(dir + '/' + f), `${dir}/${f} はどこからも読み込まれていません`);
  }
});

// ページの HTML が長くなりすぎていないか (行数で確かめる。処理は部品に分ける)。
t('ページ (settings.html / list.html) は骨組みだけ (長い処理を直に書かない)', () => {
  for (const dir of partDirs) {
    const lines = read(dir + '.html').split('\n');
    assert.ok(lines.length < 120, `${dir}.html が ${lines.length} 行あります。ページ・処理は ${dir}/ のファイルに分けてください`);
  }
});

// web 直下のフォルダが、部品のフォルダか icons だけか。
t('web 直下以外のフォルダは、部品 (partDirs) と icons だけ', () => {
  const dirs = fs.readdirSync(WEB, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  for (const d of dirs) assert.ok(d === 'icons' || partDirs.includes(d), `${d}/ は、ページと同じ名前でも icons でもありません (AppAssets.isIncludeOnly の決まりと合わせる)`);
});

// settings/page-*.html の中の section の id が、ファイル名と合っているか。
t('ページの部品は 1 ファイル 1 ページ (id が p-<名前>)', () => {
  for (const f of fs.readdirSync(path.join(WEB, 'settings')).filter((x) => x.startsWith('page-'))) {
    const name = f.slice(5, -5);
    const text = read('settings/' + f);
    const ids = [...text.matchAll(/<section class="page"[^>]* id="p-([a-z-]+)"/g)].map((m) => m[1]);
    assert.ok(ids.length > 0, f);
    if (name === 'rank-sites') assert.ok(ids.every((i) => i.startsWith('rank-')), f);
    else assert.deepEqual(ids, [name], f);
  }
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
