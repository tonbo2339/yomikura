// web/offline/start.js (保存した作品の画面で、一覧・目次・本文のどれを開くか) の単体テスト。実行: node app/src/test/js/offline-start.test.mjs
// NSFW モードがオンの間は、R18 の作品を URL で直接指しても開かない (通知の「保存しました」・ほかのアプリの Intent・履歴の「戻る」から来る。
// 一覧と保存キューは隠しているのに、直接開く道だけ確かめが抜けていた。セキュリティ監査 2026-12-24)
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { runGroup } from './scripts.mjs';

const START = fs.readFileSync(fileURLToPath(new URL('../../main/assets/web/offline/start.js', import.meta.url)), 'utf8');

// search の URL で開いたとき、どの画面を出したか (['library'] / ['work', key] / ['reader', key, ep]) と、お知らせの文
function open(search, data = {}) {
  const raw = JSON.stringify({ readLater: [], ...data });
  const screens = [], notes = [];
  const ctx = {
    __nhT: 'tok', NH_EDITION: { r18OptIn: true }, // どちらの版も、NSFW モードの初めの値はオン
    NHStore: { get: () => raw, set: () => {}, version: () => 1, setIf: () => true },
    NHOffline: { list: () => '[]' },
    localStorage: { getItem: () => null, setItem: () => {} },
    location: { href: 'https://yomikura.local/offline.html' + search, hostname: 'yomikura.local', pathname: '/offline.html', search, hash: '', origin: 'https://yomikura.local' },
    document: { addEventListener: () => {}, hidden: false },
    addEventListener: () => {}, setInterval: () => 0, setTimeout, clearTimeout, URL, URLSearchParams, console,
    library: () => screens.push(['library']), work: (key) => screens.push(['work', key]), reader: (key, ep) => screens.push(['reader', key, ep]),
    snack: (t) => notes.push(t), showFlash: () => {}, EXT: { onOpen: () => {} },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  runGroup(vm, ctx, 'core');
  vm.runInContext("const { load } = NH; const q = new URLSearchParams(location.search); const wkey = q.get('w');\n" + START, ctx, { filename: 'offline/start.js' });
  return { screens, notes };
}

const R18 = '?w=narou18%3An1234ab', OFF = { settings: { nsfw: false } }, ON = { settings: { nsfw: true } };
const tests = [
  ['NSFW モードがオンなら、R18 の作品の目次を開かず、一覧を出して理由を知らせる', () => {
    const r = open(R18, ON);
    assert.deepEqual(r.screens, [['library']]);
    assert.deepEqual(r.notes, ['NSFW モードがオンなので開きません']);
  }],
  ['本文 (ep つき) も、読む元の指定 (src) が付いていても開かない', () => {
    assert.deepEqual(open(R18 + '&ep=3', ON).screens, [['library']]);
    assert.deepEqual(open(R18 + '&ep=3&src=pc', ON).screens, [['library']]);
  }],
  ['設定がまだ無いとき (初めの値 = オン) も開かない', () => assert.deepEqual(open(R18).screens, [['library']])],
  ['ハーメルンの R18 (サイト名では分からない) は、リストか履歴の印で見分ける', () => {
    const it = { key: 'hameln:123', site: 'hameln', id: '123', url: 'https://syosetu.org/novel/123/', title: 'x', r18: true, kind: 'later' };
    assert.deepEqual(open('?w=hameln%3A123&ep=1', { ...ON, readLater: [it] }).screens, [['library']]);
    assert.deepEqual(open('?w=hameln%3A123&ep=1', { ...ON, history: [{ ...it, at: 1 }] }).screens, [['library']]);
  }],
  ['NSFW モードがオフなら、R18 の作品も目次と本文を開く', () => {
    assert.deepEqual(open(R18, OFF).screens, [['work', 'narou18:n1234ab']]);
    assert.deepEqual(open(R18 + '&ep=3', OFF), { screens: [['reader', 'narou18:n1234ab', '3']], notes: [] });
  }],
  ['ふつうの作品は、NSFW モードがオンでも、いままでどおり開く', () => {
    assert.deepEqual(open('?w=narou%3An1234ab', ON), { screens: [['work', 'narou:n1234ab']], notes: [] });
    assert.deepEqual(open('?w=narou%3An1234ab&ep=3', ON).screens, [['reader', 'narou:n1234ab', '3']]);
  }],
  ['作品の指定が無ければ一覧だけ (お知らせは出さない)', () => assert.deepEqual(open('', ON), { screens: [['library']], notes: [] })],
];
let failed = 0;
for (const [name, fn] of tests) { try { fn(); console.log('ok ' + name); } catch (e) { failed++; console.error('NG ' + name + '\n' + e.message.split('\n').slice(0, 12).join('\n')); } }
console.log(tests.length - failed + '/' + tests.length);
process.exitCode = failed ? 1 : 0;
