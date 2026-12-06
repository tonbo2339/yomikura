// 設定の「話ページの下の欄」の文が、畳むボタンの名前 (sites.js の NH_FOLDS の label) を 1 か所から引いているかを確かめる。
// 実行: node app/src/test/js/fold-labels.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { JS_DIR, scriptFiles } from './scripts.mjs';

// web の場所 (JS_DIR の 1 つ上)。
const WEB = path.join(JS_DIR, '..', 'web');
// 「話ページの下の欄」の設定ページと、設定画面の HTML。
const html = fs.readFileSync(path.join(WEB, 'settings', 'page-fold.html'), 'utf8');
const settingsHtml = fs.readFileSync(path.join(WEB, 'settings.html'), 'utf8');
// sites.js だけを読み込み、畳む欄の表 (NH_FOLDS) を取り出す。
const ctx = vm.createContext({ window: {} });
ctx.window = ctx;
vm.runInContext(fs.readFileSync(path.join(JS_DIR, 'site', 'sites.js'), 'utf8'), ctx);
const folds = ctx.NH_FOLDS.filter((f) => f.key !== 'ads'); // 広告の行は版によって有無が違うので除く

// テストの一覧 (名前と関数の組)。末尾でまとめて実行する。
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

// 欄の名前の枠 (data-fold-label) が、スイッチと説明の 2 か所に入っているか。
t('畳む欄の種類ごとに、スイッチと説明の両方で名前の枠 (data-fold-label) を使っている', () => {
  for (const f of folds) {
    const n = html.split(`data-fold-label="${f.key}"`).length - 1;
    assert.ok(n >= 2, `${f.key}: 枠が ${n} 個 (スイッチと説明で 2 個以上)`);
  }
});

// 名前を HTML に直接書くと sites.js と食い違うので、書かれていないことを確かめる。
t('ボタンの名前を HTML に直接書かない (名前の定義は NH_FOLDS の label だけ)', () => {
  for (const f of folds) assert.ok(!html.includes(f.label), `page-fold.html に「${f.label}」が直接書かれています`);
});

// 設定画面が、sites.js を読み込む scripts グループを指しているか。
t('設定画面は sites.js (fold-labels グループ) を読み込む', () => {
  assert.ok(settingsHtml.includes('<!--#scripts fold-labels-->'));
  assert.deepEqual(scriptFiles('fold-labels'), ['site/sites.js']);
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
if (failed) process.exitCode = 1;
