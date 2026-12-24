#!/usr/bin/env node
// アプリ内の画面 (app/src/main/assets/web) を、版ごと・ライト / ダークごとに描いて、axe-core でアクセシビリティを検査する。
// 違反があれば一覧を出して、終了コード 1 で終わる。画面を足したり、色を変えたりしたあとに流す。
//
//   npm i --no-save playwright axe-core      (最初の 1 回。Chromium は、環境の物を使うか、npx playwright install chromium)
//   node tools/a11y-check.mjs                (CHROMIUM=/path/to/chrome で、使う Chromium を指定できる)
//
// 版は app/src の main とテスト以外のフォルダを全部 (その版にだけある画面の差し込み = <!--#include--> も、アプリと同じに展開する)。
// 画面の読み込み中に JS の例外が出たときも失敗にする (版によってだけある画面の差し込みが、ほかの版で壊れていないかの確認にもなる)。
// 設定の画面は、ページごとに開いて検査する。ネイティブの窓口 (NHStore など) は無いので、中身が空の状態の画面を検査することになる。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { FIXED_PAGES, editions, read, serve, settingsIds } from './app-pages.mjs';

// playwright / axe-core は、カレントのフォルダから探す (npm i --no-save は、そこで入れる)。
const require = createRequire(path.join(process.cwd(), 'x.js'));
// 検査した画面の数 (0 なら、画面が見つからなかったとして失敗にする)。
let checked = 0;
// 検査に使う道具 (playwright と axe-core の本体)。下の try で読み込む。
let playwright, axeSource;
try {
  playwright = require('playwright');
  axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
} catch (e) {
  console.error('playwright と axe-core が見つかりません: npm i --no-save playwright axe-core');
  process.exit(2);
}
// 版の見つけ方・画面の組み立て方・配り方は app-pages.mjs (見た目の差分のチェックと共用)

const browser = await playwright.chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const found = new Map();
const jsErrors = [];
// 画面の JS の例外を集める (読み込み中に例外が出たら失敗にする)。
const watch = (label, page) => page.on('pageerror', (e) => jsErrors.push(`${label}: ${e.message}`));
// 1 画面を axe-core で検査し、違反を id ごとにまとめる。
async function audit(label, page) {
  checked++;
  // axe-core を画面に読み込んでから、違反を集める。
  await page.evaluate(axeSource);
  const vs = await page.evaluate(async () => (await axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => ({
    id: v.id, impact: v.impact, help: v.help,
    nodes: v.nodes.map((n) => n.target.join(' ') + ' :: ' + (n.html || '').slice(0, 90)),
  })));
  for (const v of vs) {
    const e = found.get(v.id) || { impact: v.impact, help: v.help, hits: [] };
    v.nodes.forEach((n) => e.hits.push(`${label} | ${n}`));
    found.set(v.id, e);
  }
}
// 版ごと・ライト / ダークごとに、画面を開いて検査する。
for (const ed of editions) {
  const srv = serve(ed), base = `http://localhost:${srv.address().port}`;
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme });
    // 固定の画面 (設定以外)。その版に無い画面は読めないので飛ばす。
    for (const name of FIXED_PAGES) {
      if (read(ed, name) === null) continue;
      const p = await ctx.newPage(); watch(`${ed}/${scheme}/${name}`, p);
      await p.goto(`${base}/${name}`); await p.waitForTimeout(300);
      await audit(`${ed}/${scheme}/${name}`, p); await p.close();
    }
    const p = await ctx.newPage(); watch(`${ed}/${scheme}/settings`, p);
    await p.goto(`${base}/`); await p.waitForTimeout(300);
    // 設定の画面の名前: section.page の id から、先頭 2 文字 (接頭辞) を外したもの。
    const ids = await settingsIds(p);
    // 設定の各画面を show() で開いてから検査する (描けなかった画面は次へ)。
    for (const id of ids) { await p.evaluate((i) => { try { show(i); } catch (e) { /* 描けなかった画面は次へ */ } }, id); await p.waitForTimeout(60); await audit(`${ed}/${scheme}/settings:${id}`, p); }
    await ctx.close();
  }
  srv.close();
}
await browser.close();

// 違反を種類ごとに表示する (件数と、最初の数件の場所)。
for (const [id, v] of found) {
  console.log(`\n[${v.impact}] ${id} (${v.hits.length}): ${v.help}`);
  [...new Set(v.hits)].slice(0, 8).forEach((h) => console.log('   ', h));
}
if (jsErrors.length) { console.log('\n画面の JS で例外が出ました:'); [...new Set(jsErrors)].slice(0, 10).forEach((e) => console.log('   ', e)); }
// 1 画面も検査できなかったら、画面が見つからないとして終了コード 2。
if (!checked) { console.error('検査した画面が 0 です (画面が見つかりません)'); process.exit(2); }
console.log(found.size ? `\n違反 ${found.size} 種類 (${checked} 画面を検査)` : `違反なし (版: ${editions.join(', ')} / ライト・ダーク / ${checked} 画面を検査)`);

// --known <ファイル>: 既知の違反の一覧と比べ、新しい違反だけを失敗にする (前からある違反で、ほかの変更のチェックを止めないため)。
// --update-known <ファイル>: いまの違反を、その一覧に書き込む。違反は「ルール | 画面 | 場所」で見分ける (版とライト / ダークは区別しない)。
const argOf = (flag) => { const i = process.argv.indexOf(flag); return i >= 0 ? process.argv[i + 1] : null; };
const knownFile = argOf('--known'), updateFile = argOf('--update-known');
const keyOf = (id, hit) => { const [label, node] = hit.split(' | '); return `${id} | ${label.split('/').slice(2).join('/')} | ${node.split(' :: ')[0]}`; };
const current = [...new Set([...found].flatMap(([id, v]) => v.hits.map((h) => keyOf(id, h))))].sort();
if (updateFile) {
  fs.writeFileSync(updateFile, ['# ヨミクラのアクセシビリティの既知の違反 (tools/a11y-check.mjs --update-known で書いた)。直したら書き直す', ...current].join('\n') + '\n');
  console.log(`既知の違反を書き込みました: ${current.length} 件 (${updateFile})`);
  process.exit(jsErrors.length ? 1 : 0);
}
if (knownFile) {
  const known = fs.existsSync(knownFile) ? fs.readFileSync(knownFile, 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#')) : [];
  const added = current.filter((k) => !known.includes(k)), fixed = known.filter((k) => !current.includes(k));
  if (fixed.length) { console.log(`\n直った既知の違反 ${fixed.length} 件 (--update-known で一覧から外す):`); fixed.forEach((k) => console.log('   ', k)); }
  if (added.length) { console.log(`\n新しい違反 ${added.length} 件:`); added.forEach((k) => console.log('   ', k)); }
  else console.log(`\n新しい違反はありません (既知 ${known.length} 件)`);
  process.exit(added.length || jsErrors.length ? 1 : 0);
}
// 違反か画面の JS の例外があれば終了コード 1 (CI などで失敗にする)。
process.exit(found.size || jsErrors.length ? 1 : 0);
