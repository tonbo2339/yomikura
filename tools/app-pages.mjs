// アプリ内の画面 (app/src/<版>/assets/web) を、アプリと同じに組み立てて、ローカルの HTTP サーバーで配る。
// tools/a11y-check.mjs (アクセシビリティ) と、手元の見た目の差分のテストで共用する。
// ネイティブの窓口 (NHStore など) は無いので、中身が空の状態の画面になる。
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ROOT はプロジェクトのルート (tools/ の 1 つ上)。SRC は版の元になる app/src。
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = path.join(ROOT, 'app/src');

// 版 = app/src の main とテスト以外のフォルダのうち、画面 (assets) を持つもの (debug = ビルドの種類の設定だけ、は除く)。1 つも無ければ main
const found = fs.readdirSync(SRC).filter((d) => d !== 'main' && !/^test/i.test(d) && fs.existsSync(path.join(SRC, d, 'assets')));
export const editions = found.length ? found : ['main'];

// 設定以外の、決まった画面 (その版に無いものは read が null を返す)
export const FIXED_PAGES = ['list.html', 'offline.html', 'queue.html', 'welcome.html', 'error.html'];

// 版の画面の置き場: 版のフォルダ → main の順に探す (版に無い画面は main から取る)。
const rootsOf = (ed) => [path.join(SRC, ed, 'assets/web'), path.join(SRC, 'main/assets/web')];
// 版の置き場から name の中身を読む。無い・外へ出るパスは null。
export const read = (ed, name) => {
  if (!name || name.startsWith('/') || name.includes('..') || name.includes('//')) return null; // Kotlin の Includes と同じ決まり
  for (const r of rootsOf(ed)) { const p = path.join(r, name); if (fs.existsSync(p) && fs.statSync(p).isFile()) return fs.readFileSync(p, 'utf8'); }
  return null;
};
// <!--#include 名前--> の書式。展開のときに名前を取り出す。
const INCLUDE = /<!--#include ([A-Za-z0-9._/-]+)-->/g;
// include を中身に置き換える。入れ子は深さ 4 まで (超えた分は消す)。
const expand = (ed, html, depth = 0) => depth >= 4 ? html.replace(INCLUDE, '') : html.replace(INCLUDE, (_, n) => { const b = read(ed, n); return b === null ? '' : expand(ed, b, depth + 1); });
// <!--#scripts 名前--> を、assets/js/scripts.json のグループの <script> の並びに置き換える (アプリの ScriptManifest.expand と同じ)。
const MANIFEST = JSON.parse(fs.readFileSync(path.join(SRC, 'main/assets/js/scripts.json'), 'utf8'));
const resolveGroup = (g, depth = 0) => {
  if (depth >= 4) throw new Error(`scripts.json: ${g} の展開が深すぎます`);
  if (!Array.isArray(MANIFEST[g])) throw new Error(`scripts.json: グループ ${g} がありません`);
  return MANIFEST[g].flatMap((n) => (n.startsWith('@') ? resolveGroup(n.slice(1), depth + 1) : [n]));
};
const expandScripts = (html) => html.replace(/<!--#scripts ([a-z0-9-]+)-->/g, (_, g) => resolveGroup(g).map((n) => `<script src="js/${n}"></script>`).join('\n'));
// 画面の head に差し込む版の設定 (window.NH_EDITION)。アプリが版ごとに渡す値と同じ形。
const EDITION_JS = '<script>window.NH_EDITION={"ads":"hide","r18OptIn":true,"appName":"x","backupApp":"x"};</script>';

/** 版ごとの画面を、ローカルの HTTP サーバーで配る (/ は設定の画面)。headExtra = head の頭に足す HTML (見た目の差分で動きを止めるなど) */
export function serve(ed, headExtra = '') {
  return http.createServer((q, r) => {
    const u = q.url.split('?')[0], name = u === '/' ? 'settings.html' : u.slice(1);
    // JS は版のフォルダー → main の順に探す (アプリの assets の重ね方と同じ)
    const asset = u.startsWith('/js/') && !u.includes('..') ? [ed, 'main'].map((d) => path.join(SRC, d, 'assets', u)).find((p) => fs.existsSync(p)) : null;
    if (asset) { r.setHeader('Content-Type', 'text/javascript'); return r.end(fs.readFileSync(asset)); }
    const text = read(ed, name);
    if (text === null) { r.statusCode = 404; return r.end(); }
    r.setHeader('Content-Type', name.endsWith('.html') ? 'text/html; charset=utf-8' : name.endsWith('.css') ? 'text/css' : name.endsWith('.js') ? 'text/javascript' : 'image/svg+xml');
    r.end(name.endsWith('.html') ? expandScripts(expand(ed, text)).replace('<head>', '<head>' + EDITION_JS + headExtra) : text);
  }).listen(0);
}

/** 設定の画面 (開いたページ) の、ページの名前の一覧 (section.page の id から、先頭 2 文字 = 接頭辞を外したもの)。show(名前) で開ける */
export const settingsIds = (page) => page.evaluate(() => [...document.querySelectorAll('section.page')].map((s) => s.id.slice(2)));
