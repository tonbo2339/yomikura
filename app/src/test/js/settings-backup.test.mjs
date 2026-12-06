// 設定画面の確かめ: 復元の取り消し (settings/backup.js の applyUndo) と、版ごとの設定画面の JS (src/<版>/assets/web/settings/*.js) が
// $('ID') で使う要素が、設定画面の HTML (共通とその版) にあるか。版の名前はフォルダを見て決める (公開版の書き出しに版の名前を残さない)。
// 実行: node app/src/test/js/settings-backup.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// app/src の場所。ここから版のフォルダとソースを読む。
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// app/src からの相対パスのファイルを、文字列で読む。
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

// テストの一覧 (名前と関数の組)。末尾でまとめて実行する。
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

// backup.js から関数を 1 つだけ取り出す (画面の部品に触る部分は動かさない)
function extractFunction(file, name) {
  // ファイルを読み、関数の書き出し位置 (function 名前() ) を探す。
  const text = read(file);
  const start = text.indexOf('function ' + name + '(');
  assert.ok(start >= 0, `${file} に ${name} がありません`);
  // 波括弧の深さを数え、関数の閉じ括弧で切り出して、関数として作り直す。
  let depth = 0;
  for (let i = text.indexOf('{', start); i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return new Function('return ' + text.slice(start, i + 1))();
  }
  throw new Error('関数の終わりが見つかりません');
}

t('復元の取り消し: 前にあった項目は元の中身に、前に無かった項目は消す。控えに無い項目には触らない', () => {
  const applyUndo = extractFunction('main/assets/web/settings/backup.js', 'applyUndo');
  const d = { settings: { a: 2 }, mute: { words: ['x'] }, readLater: [1] };
  applyUndo(d, { keys: ['settings', 'mute'], data: { settings: { a: 1 } } });
  assert.deepEqual(d, { settings: { a: 1 }, readLater: [1] });
});

t('復元の取り消し: keys の無い古い形の控えも戻せる', () => {
  const applyUndo = extractFunction('main/assets/web/settings/backup.js', 'applyUndo');
  const d = { settings: { a: 2 } };
  applyUndo(d, { data: { settings: { a: 1 } } });
  assert.deepEqual(d, { settings: { a: 1 } });
});

// 指定フォルダの HTML の中身を、文字列の配列にする (フォルダが無ければ空)。
const htmlIn = (dir) => (fs.existsSync(path.join(SRC, dir)) ? fs.readdirSync(path.join(SRC, dir)).filter((f) => f.endsWith('.html')).map((f) => read(dir + '/' + f)) : []);
// HTML の文字列の中の id を、すべて集める。
const idsIn = (texts) => new Set(texts.flatMap((h) => [...h.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1])));

t('版ごとの設定画面の JS が使う要素の ID は、設定画面の HTML (共通とその版) にある', () => {
  const common = [...htmlIn('main/assets/web'), ...htmlIn('main/assets/web/settings')];
  for (const ed of fs.readdirSync(SRC)) {
    const dir = ed + '/assets/web/settings';
    if (ed === 'main' || !fs.existsSync(path.join(SRC, dir))) continue;
    const ids = idsIn([...common, ...htmlIn(dir)]);
    for (const f of fs.readdirSync(path.join(SRC, dir)).filter((n) => n.endsWith('.js'))) {
      const used = new Set([...read(dir + '/' + f).matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]));
      for (const id of used) assert.ok(ids.has(id), `${dir}/${f} の $('${id}') に当たる要素がありません`);
    }
  }
});

t('バックアップの項目 (core/backup.js の NH.BACKUP_PARTS) は、すべて設定画面の数え方 (BACKUP_COUNT) がある', () => {
  const core = read('main/assets/js/core/backup.js');
  // NH.BACKUP_PARTS の配列の中から、項目名 (['名前', ...] の先頭) を集める。
  const keys = [...core.slice(core.indexOf('NH.BACKUP_PARTS = ['), core.indexOf('];', core.indexOf('NH.BACKUP_PARTS = ['))).matchAll(/\['([a-z]+)',/g)].map((m) => m[1]);
  assert.ok(keys.length >= 6, keys.join());
  // 設定画面の BACKUP_COUNT の中に、項目ごとの行 (名前:) があるかを確かめる。
  const ui = read('main/assets/web/settings/backup.js');
  const block = ui.slice(ui.indexOf('const BACKUP_COUNT = {'), ui.indexOf('};', ui.indexOf('const BACKUP_COUNT = {')));
  for (const k of keys) assert.ok(new RegExp('\n  ' + k + ':').test(block), `BACKUP_COUNT に ${k} がありません (設定の「書き出す」の画面が例外で止まります)`);
});

// 結果の集計。失敗は名前と理由を表示し、終了コードを 1 にする。
let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log('ok  ', name); } catch (e) { failed++; console.log('FAIL', name, '\n    ', e.message); }
}
console.log(failed ? `${failed} 件失敗` : `${tests.length} 件すべて成功`);
process.exit(failed ? 1 : 0);
